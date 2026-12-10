import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { changeGroup, createGroup, ledger } from "../app/lib/domain.ts";
import { insertGroup, updateGroup } from "../app/lib/group-store.ts";
import { migrated } from "./d1-sqlite.mjs";

// Settling up with one person in one tap, through POST /api/chow itself against the real schema: every line the button
// names is marked in one save of the group or none is, a refusal writes nothing, and a save that loses to another
// change is tried again on the group as it then stands, never on the amounts it had. tests/settle-up.test.mjs covers
// the rule ("payment.settle"); the route is the Worker's, loaded as in tests/spots-plus-route.test.mjs.
const env = {};
globalThis.__chowRouteEnv = env;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") return { url: "data:text/javascript,export const env = globalThis.__chowRouteEnv;", shortCircuit: true };
    if (/\/chatgpt-auth$/.test(specifier)) return { url: "data:text/javascript,export const getChatGPTUser = async () => null;", shortCircuit: true };
    if (/^\.{1,2}\//.test(specifier) && context.parentURL?.startsWith("file:")) {
      const file = fileURLToPath(new URL(specifier, context.parentURL));
      if (!existsSync(file) && existsSync(file + ".ts")) return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("file:") && url.endsWith(".json")) return { format: "json", source: readFileSync(fileURLToPath(url)), shortCircuit: true };
    return nextLoad(url, context);
  },
});
const { POST } = await import("../app/api/chow/route.ts");

const ORIGIN = "http://127.0.0.1:5174";
const DAY = 86_400_000;
// Tuesday 1 January 2030: both weeks are still ahead, so their amounts can still move.
const NOW = Date.parse("2030-01-01T12:00:00Z");
const W1 = "2030-01-07", W2 = "2030-01-14";
const ADA = "email:ada", CY = "email:cy";
const household = (name) => ({ name, color: "yolk", diners: [{ id: name.toLowerCase(), name, diet: "" }] });
const PEOPLE = { [ADA]: household("Ada"), [CY]: household("Cy") };
const dinner = (date) => ({ date, menu: "Dal", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const token = (userId) => createHash("sha256").update(`token:${userId}`).digest("hex");
const CHANGED = { error: "The balance has changed. Refresh before recording a transfer." };

/** Ada's group, where Cy's paid spot owes her 500p for the Monday of each of two weeks. */
async function setUp(t) {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const { sqlite, db } = migrated();
  for (const name of Object.keys(env)) delete env[name];
  env.DB = db;
  for (const [userId, profile] of Object.entries(PEOPLE)) {
    sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES (?,?,?,?,1)").run(userId, `${userId.slice(6)}@example.test`, "x", "x");
    sqlite.prepare("INSERT INTO chow_sessions (id,account_id,version,expires) VALUES (?,?,1,?)")
      .run(createHash("sha256").update(`session:${token(userId)}`).digest("hex"), userId, Date.now() + 365 * DAY);
    sqlite.prepare("INSERT INTO profiles (id,data,version) VALUES (?,?,1)").run(userId, JSON.stringify(profile));
  }
  const g = createGroup(ADA, PEOPLE[ADA], {
    name: "Supper", description: "Dinner together", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
    listed: true, accepting: true, maxDiners: 12, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
    venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 },
  });
  assert.equal(await insertGroup(db, g, 1), true);
  const groupId = g.id;
  const row = () => ({ ...sqlite.prepare("SELECT data, version FROM groups WHERE id=?").get(groupId) });
  const doc = () => JSON.parse(row().data);
  /** A change saved with the rules alone, past the route: how the group got to where the test begins, or someone else's meanwhile. */
  const save = async (who, action, data = {}, applicant) => {
    const next = changeGroup(doc(), who, PEOPLE[who], action, data, applicant);
    assert.equal((await db.batch([updateGroup(db, next, row().version)]))[0].results.length, 1, `${action} saved`);
  };
  await save(CY, "group.request", {});
  await save(ADA, "request.approve", { userId: CY }, PEOPLE[CY]);
  for (const week of [W1, W2]) {
    await save(ADA, "meal.save", { ...dinner(week), venueId: doc().venues[0].id });
    await save(CY, "week.cover", { week, spots: 1, owed: 0 });
  }
  /** The marks as the group now holds them. */
  const marks = () => [W1, W2].flatMap(w => ledger(doc(), w)).map(l => [l.week, l.cents, l.sent, l.received]);
  /** What the one button sends for everything Cy owes Ada, as the screen showing `shown` would. */
  const tap = (mark, shown = doc()) => {
    const lines = [W1, W2].flatMap(w => ledger(shown, w)).map(({ week, key, cents }) => ({ week, key, cents }));
    return { groupId, mark, userId: mark === "sent" ? ADA : CY, lines, cents: lines.reduce((sum, l) => sum + l.cents, 0), value: true };
  };
  const notices = () => sqlite.prepare("SELECT COUNT(*) AS n FROM notices").get().n;
  /** The next save of the group from the route loses to `meanwhile`, saved just ahead of it. */
  const race = (meanwhile) => {
    let raced = false;
    env.DB = { ...db, batch: async (statements) => {
      if (!raced && statements.some(s => /^UPDATE groups SET data/.test(s.sql))) { raced = true; await meanwhile(); }
      return db.batch(statements);
    } };
    return () => { env.DB = db; return raced; };
  };
  return { groupId, row, doc, save, marks, tap, notices, race };
}
/** One change, as the app's own page sends it. */
async function post(userId, action, fields = {}) {
  const res = await POST(new Request(`${ORIGIN}/api/chow`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: `chow_session=${token(userId)}` }, body: JSON.stringify({ action, ...fields }),
  }));
  return { status: res.status, data: await res.json() };
}

test("one tap is one save of the group: both weeks sent, then both paid, and nobody is mailed", async t => {
  const { groupId, row, marks, tap, notices } = await setUp(t);
  t.mock.timers.tick(31 * DAY); // 1 February: both weeks are over, and due
  const before = row().version;
  assert.deepEqual(marks(), [[W1, 500, false, false], [W2, 500, false, false]]);
  assert.deepEqual(await post(CY, "payment.settle", tap("sent")), { status: 200, data: { ok: true, groupId } });
  assert.deepEqual([row().version, marks()], [before + 1, [[W1, 500, true, false], [W2, 500, true, false]]]);
  assert.deepEqual(await post(ADA, "payment.settle", tap("received")), { status: 200, data: { ok: true, groupId } });
  assert.deepEqual([row().version, marks(), notices()], [before + 2, [[W1, 500, true, true], [W2, 500, true, true]], 0]);
});

test("a refusal writes nothing: no line is marked when one of them isn't as the button said", async t => {
  const { row, tap, notices } = await setUp(t);
  const before = row(), told = notices();
  const sent = tap("sent");
  const refused = async (who, fields, why) => {
    assert.deepEqual(await post(who, "payment.settle", fields), { status: 422, data: CHANGED }, why);
    assert.deepEqual([row(), notices()], [before, told], `${why}: the group is as it was, at the same version`);
  };
  await refused(CY, { ...sent, lines: [sent.lines[0], { ...sent.lines[1], cents: 400 }], cents: 900 }, "an amount that isn't the line's");
  await refused(CY, { ...sent, cents: 999 }, "a total that isn't the lines'");
  await refused(CY, { ...sent, lines: [sent.lines[0], sent.lines[0]] }, "one line named twice");
  await refused(ADA, { ...sent, userId: CY }, "sent by whoever's owed it");
  await refused(CY, tap("received"), "confirmed by whoever owes it");
  const none = await post(CY, "payment.settle", { ...sent, lines: [] });
  assert.equal(none.status, 422);
  assert.deepEqual(row(), before);
});

test("a save that loses to another change is tried again on the group as it stands: saved once, or refused whole", async t => {
  const { groupId, row, doc, save, marks, tap, race } = await setUp(t);
  // Meanwhile Ada changes something else: the marks are made on top of it, in the one save that lands.
  let done = race(() => save(ADA, "group.update", { description: "Meanwhile" }));
  let before = row().version;
  assert.equal((await post(CY, "payment.settle", tap("sent"))).status, 200);
  assert.deepEqual([done(), row().version, doc().description, marks()], [true, before + 2, "Meanwhile", [[W1, 500, true, false], [W2, 500, true, false]]]);
  await save(CY, "payment.settle", { ...tap("sent"), value: false });

  // Meanwhile Ada takes on a second night of the second week, so that week's share is 1000p: the button's 1000p for
  // two weeks is no longer what's owed, and neither week is marked, the one whose amount held included.
  const shown = tap("sent");
  done = race(() => save(ADA, "meal.save", { ...dinner("2030-01-16"), venueId: doc().venues[0].id }));
  before = row().version;
  assert.deepEqual(await post(CY, "payment.settle", shown), { status: 422, data: CHANGED });
  assert.deepEqual([done(), row().version, marks()], [true, before + 1, [[W1, 500, false, false], [W2, 1000, false, false]]], "only Ada's change was saved");
  assert.deepEqual(await post(CY, "payment.settle", tap("sent")), { status: 200, data: { ok: true, groupId } });
  assert.deepEqual(marks(), [[W1, 500, true, false], [W2, 1000, true, false]]);
});
