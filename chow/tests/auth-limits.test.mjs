import test from "node:test";
import assert from "node:assert/strict";
import { refund, reserve } from "../app/lib/auth-limits.ts";
import { migrated } from "./d1-sqlite.mjs";

// The sign-in limits (app/lib/auth-limits.ts, used by app/api/auth): each attempt takes its unit from its address's
// bucket (100) and its email's (20) as it's let in, all or none, in one statement; an attempt that doesn't count gives
// it back. Attempts sent all at once can't read the same counts and all get through. There is no site-wide bucket.

const WINDOW = 15 * 60 * 1000;
const NOW = Date.parse("2030-01-01T12:00:00Z");
const ip = (n = 1) => ({ key: `ip:${n}`, max: 100 });
const email = (n = 1) => ({ key: `email:${n}`, max: 20 });
const attempts = (sqlite, id) => sqlite.prepare("SELECT attempts FROM chow_auth_limits WHERE id=?").get(id)?.attempts ?? 0;
const admitted = (results) => results.filter(Boolean).length;

test("520 attempts at once from one address at one email: exactly 20 get in, and another address and email still do", async () => {
  const { sqlite, db } = migrated();
  const results = await Promise.all(Array.from({ length: 520 }, () => reserve(db, [ip(), email()], NOW, WINDOW)));
  assert.equal(admitted(results), 20);
  assert.equal(attempts(sqlite, "email:1"), 20);
  assert.equal(attempts(sqlite, "ip:1"), 20, "the 500 refused took nothing from the address either");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM chow_auth_limits WHERE id='global'").get().n, 0, "no site-wide bucket");
  assert.ok(await reserve(db, [ip(2), email(2)], NOW, WINDOW), "someone else is let in as ever");
  assert.ok(await reserve(db, [ip(), email(3)], NOW, WINDOW), "and the same address, at another email");
});

test("130 attempts at once from one address at as many emails: exactly 100 get in", async () => {
  const { sqlite, db } = migrated();
  const results = await Promise.all(Array.from({ length: 130 }, (_, i) => reserve(db, [ip(), email(i)], NOW, WINDOW)));
  assert.equal(admitted(results), 100);
  assert.equal(attempts(sqlite, "ip:1"), 100);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM chow_auth_limits WHERE id LIKE 'email:%' AND attempts>0").get().n, 100, "the 30 refused took nothing from their emails");
  assert.ok(await reserve(db, [ip(2), email(200)], NOW, WINDOW), "another address is let in");
});

test("a full bucket refuses, and the attempt it refused takes nothing from the others", async () => {
  const { sqlite, db } = migrated();
  for (let i = 0; i < 20; i++) assert.ok(await reserve(db, [ip(i), email()], NOW, WINDOW));
  assert.equal(await reserve(db, [ip(99), email()], NOW, WINDOW), null);
  assert.equal(attempts(sqlite, "ip:99"), 0);
  assert.equal(attempts(sqlite, "email:1"), 20);
  // The address alone (a reset link, a Firebase sign-in): one bucket, its own cap.
  for (let i = 0; i < 100; i++) assert.ok(await reserve(db, [ip(50)], NOW, WINDOW));
  assert.equal(await reserve(db, [ip(50)], NOW, WINDOW), null);
  assert.equal(await reserve(db, [ip(50), email(8)], NOW, WINDOW), null);
  assert.equal(attempts(sqlite, "email:8"), 0);
});

test("a refund gives the units back; one from a window that has ended changes nothing; an ended window starts again at 1", async () => {
  const { sqlite, db } = migrated();
  const held = [];
  for (let i = 0; i < 20; i++) held.push(await reserve(db, [ip(), email()], NOW, WINDOW));
  assert.equal(await reserve(db, [ip(), email()], NOW, WINDOW), null);
  await refund(db, held[0]);
  assert.deepEqual([attempts(sqlite, "ip:1"), attempts(sqlite, "email:1")], [19, 19]);
  assert.ok(await reserve(db, [ip(), email()], NOW + 1000, WINDOW), "the place given back is taken again");
  // Past the window, the bucket starts again at 1 with a window of its own…
  const later = NOW + WINDOW + 1;
  const fresh = await reserve(db, [ip(), email()], later, WINDOW);
  assert.deepEqual(fresh.map((h) => h.until).sort(), [later + WINDOW, later + WINDOW]);
  assert.deepEqual([attempts(sqlite, "ip:1"), attempts(sqlite, "email:1")], [1, 1]);
  // …and a unit taken in the window before isn't given back to this one.
  await refund(db, held[1]);
  assert.deepEqual([attempts(sqlite, "ip:1"), attempts(sqlite, "email:1")], [1, 1]);
  await refund(db, fresh);
  assert.deepEqual([attempts(sqlite, "ip:1"), attempts(sqlite, "email:1")], [0, 0]);
  await refund(db, fresh);
  assert.equal(attempts(sqlite, "ip:1"), 0, "never below nothing");
});

test("attempts let in together and settled after a wait (as the route does) still count to exactly the limit", async () => {
  const { sqlite, db } = migrated();
  // Each wrong guess is let in, checked (a wait), then kept; each refused one never was. The old way read the counts,
  // waited, then counted: all 60 read 0 and all 60 were checked.
  const guess = async () => {
    const held = await reserve(db, [ip(), email()], NOW, WINDOW);
    if (!held) return 429;
    await new Promise((r) => setTimeout(r, 1));
    return 401;
  };
  const answers = await Promise.all(Array.from({ length: 60 }, guess));
  assert.deepEqual([answers.filter((a) => a === 401).length, answers.filter((a) => a === 429).length], [20, 40]);
  assert.equal(attempts(sqlite, "email:1"), 20);
  // Signing in right gives its unit back as it's settled: right ones never fill a bucket, however many at once.
  const right = async () => { const held = await reserve(db, [ip(3), email(3)], NOW, WINDOW); await new Promise((r) => setTimeout(r, 1)); await refund(db, held); return !!held; };
  for (let round = 0; round < 3; round++) assert.ok((await Promise.all(Array.from({ length: 20 }, right))).every(Boolean));
  assert.equal(attempts(sqlite, "email:3"), 0);
});
