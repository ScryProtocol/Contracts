import test from "node:test";
import assert from "node:assert/strict";
import { CHAT_KEEP, sendChat, sendReminder } from "../app/lib/group-messages.ts";
import { migrated } from "./d1-sqlite.mjs";

// What one person says to a group, and the cook's nudge (app/lib/group-messages.ts, used by app/api/chow): each
// written with the check that allows it, in one statement, against the real schema (group_people kept by its
// triggers). A removal or a close that lands after the route has looked but before it writes lets nothing through,
// and nudges sent at once land as one.

const G = "00000000-0000-4000-8000-0000000000aa";
const NOW = Date.parse("2030-01-01T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const group = (members, more = {}) => JSON.stringify({ id: G, ownerId: "ada", listed: false, inviteCode: "code", members: members.map((userId) => ({ userId })), requests: [], ...more });

function setUp() {
  const { sqlite, db } = migrated();
  sqlite.prepare("INSERT INTO groups (id,data,version) VALUES (?,?,1)").run(G, group(["ada", "bo", "cy"]));
  const change = (data) => sqlite.prepare("UPDATE groups SET data=?, version=version+1 WHERE id=?").run(data, G);
  const rows = (sql, ...values) => sqlite.prepare(sql).all(...values).map((r) => ({ ...r }));
  return { sqlite, db, change, rows };
}
let n = 0;
const said = (userId, text = "hello", at = NOW) => ({ id: `m-${++n}`, userId, name: userId.toUpperCase(), text, at });

test("a member's message lands: everyone else hears of it, and it counts as read by whoever said it", async () => {
  const { db, rows } = setUp();
  const m = said("ada");
  assert.equal(await sendChat(db, G, m), "sent");
  assert.deepEqual(rows("SELECT id, account_id, text FROM messages"), [{ id: m.id, account_id: "ada", text: "hello" }]);
  assert.deepEqual(rows("SELECT account_id, kind, json_extract(payload, '$.text') AS text FROM notices ORDER BY account_id"),
    [{ account_id: "bo", kind: "chat", text: "hello" }, { account_id: "cy", kind: "chat", text: "hello" }]);
  assert.deepEqual(rows("SELECT account_id, at FROM chat_seen"), [{ account_id: "ada", at: NOW }]);
});

test("removed between the route's look and the write: nothing is said, and nobody hears of it", async () => {
  const { db, change, rows } = setUp();
  // The removal lands just as the message is written: after anything the route read, before the batch.
  const racing = { ...db, batch: async (statements) => { change(group(["ada", "cy"])); return db.batch(statements); } };
  assert.equal(await sendChat(racing, G, said("bo")), "member");
  assert.deepEqual(rows("SELECT * FROM messages"), []);
  assert.deepEqual(rows("SELECT * FROM notices"), []);
  assert.deepEqual(rows("SELECT * FROM chat_seen"), []);
  // Someone who never was a member, the same.
  assert.equal(await sendChat(db, G, said("stranger")), "member");
  assert.deepEqual(rows("SELECT * FROM messages"), []);
});

test("closed as the message is written: nothing is said", async () => {
  const { db, change, rows } = setUp();
  const racing = { ...db, batch: async (statements) => { change(group(["ada", "bo", "cy"], { closed: { at: NOW, by: "ada" } })); return db.batch(statements); } };
  assert.equal(await sendChat(racing, G, said("bo")), "closed");
  assert.deepEqual(rows("SELECT * FROM messages"), []);
  assert.deepEqual(rows("SELECT * FROM notices"), []);
  assert.equal(await sendChat(db, G, said("cy")), "closed", "and after");
});

test("a group keeps its last CHAT_KEEP messages: the oldest go as a new one arrives", async () => {
  const { sqlite, db, rows } = setUp();
  const insert = sqlite.prepare("INSERT INTO messages (id,group_id,account_id,name,text,at) VALUES (?,?,?,?,?,?)");
  for (let i = 0; i < CHAT_KEEP; i++) insert.run(`old-${i}`, G, "bo", "BO", "old", NOW - CHAT_KEEP + i);
  assert.equal(await sendChat(db, G, said("ada")), "sent");
  assert.equal(rows("SELECT COUNT(*) AS n FROM messages")[0].n, CHAT_KEEP);
  assert.deepEqual(rows("SELECT id FROM messages WHERE id='old-0'"), []);
});

const nudges = (rows, mealId = "meal-1") => rows("SELECT account_id, json_extract(payload, '$.mealId') AS meal FROM notices WHERE kind='remind' AND json_extract(payload, '$.mealId')=? ORDER BY account_id", mealId);
const facts = { group: "Supper", date: "2030-01-02", cook: "Ada", menu: "Dal" };

test("a nudge tells each who hasn't answered, once a day a dinner", async () => {
  const { db, rows } = setUp();
  assert.equal(await sendReminder(db, G, "meal-1", ["bo", "cy"], facts, NOW), true);
  assert.deepEqual(nudges(rows), [{ account_id: "bo", meal: "meal-1" }, { account_id: "cy", meal: "meal-1" }], "everyone it's for, not just the first");
  assert.deepEqual(JSON.parse(rows("SELECT payload FROM notices LIMIT 1")[0].payload), { ...facts, mealId: "meal-1" });
  assert.equal(await sendReminder(db, G, "meal-1", ["bo", "cy"], facts, NOW + DAY - 1), false, "not again that day");
  assert.equal(nudges(rows).length, 2);
  assert.equal(await sendReminder(db, G, "meal-2", ["bo"], facts, NOW + 1), true, "another dinner is its own");
  assert.equal(await sendReminder(db, G, "meal-1", ["cy"], facts, NOW + DAY + 1), true, "and the next day, again");
  assert.equal(nudges(rows).length, 3);
});

test("nudges pressed at once land as one: each person is told once", async () => {
  const { db, rows } = setUp();
  const results = await Promise.all(Array.from({ length: 8 }, () => sendReminder(db, G, "meal-1", ["bo", "cy"], facts, NOW)));
  assert.equal(results.filter(Boolean).length, 1);
  assert.deepEqual(nudges(rows), [{ account_id: "bo", meal: "meal-1" }, { account_id: "cy", meal: "meal-1" }]);
});
