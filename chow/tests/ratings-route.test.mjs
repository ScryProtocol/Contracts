import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { migrated } from "./d1-sqlite.mjs";

// POST /api/ratings itself (app/api/ratings/route.ts), run as it is against the real schema: what it turns away before
// reading anything (not JSON, another site's page, a body too large), who it lets score (signed in, a member of an open
// group, booked for a dinner that has happened), how often, and that its answer is a count, an average once two
// households have scored and the asker's own score, with nothing else in it.
//
// The route is the Worker's, so it imports `cloudflare:workers` for its database and leaves the extensions off its own
// imports, as the build resolves them. Here node is told the same two things: that module is this file's `env`, and
// "../../lib/origin" is origin.ts. Nothing of the route is stood in for.
const env = {};
globalThis.__chowRouteEnv = env;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") return { url: "data:text/javascript,export const env = globalThis.__chowRouteEnv;", shortCircuit: true };
    if (/^\.{1,2}\//.test(specifier) && context.parentURL?.startsWith("file:")) {
      const file = fileURLToPath(new URL(specifier, context.parentURL));
      if (!existsSync(file) && existsSync(file + ".ts")) return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  },
});
const { POST } = await import("../app/api/ratings/route.ts");

const ORIGIN = "http://127.0.0.1:5174";
const G = "00000000-0000-4000-8000-0000000000aa", MEAL = "meal-wed", COMING = "meal-fri";
const WED = "2030-01-02", THU = "2030-01-03", FRI = "2030-01-04";
const member = (userId) => ({ userId, name: userId, color: "yolk", role: userId === "u-ada" ? "owner" : "member", joinedAt: 1, diners: [{ id: `d-${userId}`, name: userId, diet: "" }] });
const dinner = (id, date, rsvps) => ({ id, date, menu: "Dal", ingredients: "", allergens: "", note: "", cookId: "u-ada", venueId: "v", time: "19:00", pickupTime: "18:30",
  allowTable: true, allowPickup: true, seats: 6, swapRequested: false, rsvps });
const booked = (userId, mode = "table") => ({ mode, dinerIds: mode === "skip" ? [] : [`d-${userId}`] });
/** Ada's group: she cooked Wednesday's dinner, which Bo and Cy ate and Dee skipped, and cooks Friday's, which Bo is booked for. */
const group = (more = {}) => ({
  id: G, ownerId: "u-ada", name: "Supper", listed: false, inviteCode: "code", members: ["u-ada", "u-bo", "u-cy", "u-dee"].map(member), requests: [],
  dinners: [dinner(MEAL, WED, { "u-bo": booked("u-bo"), "u-cy": booked("u-cy", "pickup"), "u-dee": booked("u-dee", "skip") }), dinner(COMING, FRI, { "u-bo": booked("u-bo") })],
  ...more,
});
const token = (userId) => createHash("sha256").update(`token:${userId}`).digest("hex");
const cookie = (userId) => `chow_session=${token(userId)}`;

function setUp(t, when = THU) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
  const { sqlite, db } = migrated();
  env.DB = db;
  for (const userId of ["u-ada", "u-bo", "u-cy", "u-dee", "u-out"]) {
    sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES (?,?,?,?,1)").run(userId, `${userId}@example.test`, "x", "x");
    sqlite.prepare("INSERT INTO chow_sessions (id,account_id,version,expires) VALUES (?,?,1,?)")
      .run(createHash("sha256").update(`session:${token(userId)}`).digest("hex"), userId, Date.now() + 86_400_000);
  }
  sqlite.prepare("INSERT INTO groups (id,data,version) VALUES (?,?,1)").run(G, JSON.stringify(group()));
  const change = (data) => sqlite.prepare("UPDATE groups SET data=?, version=version+1 WHERE id=?").run(JSON.stringify(data), G);
  const rows = () => sqlite.prepare("SELECT account_id, meal_id, score FROM meal_ratings ORDER BY account_id, meal_id").all().map((r) => ({ ...r }));
  return { sqlite, change, rows };
}
/** One request, as the app's own page sends it unless told otherwise. */
async function post(userId, body, headers = {}) {
  const res = await POST(new Request(`${ORIGIN}/api/ratings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...(userId ? { Cookie: cookie(userId) } : {}), ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
  return { status: res.status, data: await res.json(), headers: res.headers };
}
const score = (n, mealId = MEAL, groupId = G) => ({ groupId, mealId, score: n });

test("a score is saved for whoever is signed in, and the answer is the count, the average once two have scored, and their own score", async t => {
  const { rows } = setUp(t);
  const first = await post("u-bo", score(9));
  assert.deepEqual([first.status, first.data], [200, { ok: true, count: 1, average: null, mine: 9 }]);
  assert.deepEqual([first.headers.get("Cache-Control"), first.headers.get("Vary"), first.headers.get("X-Content-Type-Options")], ["private, no-store", "Cookie", "nosniff"]);
  assert.deepEqual((await post("u-cy", score(6))).data, { ok: true, count: 2, average: 7.5, mine: 6 });
  assert.deepEqual((await post("u-bo", score(8))).data, { ok: true, count: 2, average: 7, mine: 8 }, "given again: changed, not added");
  assert.deepEqual(rows(), [{ account_id: "u-bo", meal_id: MEAL, score: 8 }, { account_id: "u-cy", meal_id: MEAL, score: 6 }]);
  // Whose score it is comes from the session alone: a name in the body is nobody's.
  const named = await post("u-bo", { ...score(3), userId: "u-cy", accountId: "u-cy", account_id: "u-cy" });
  assert.deepEqual(named.data, { ok: true, count: 2, average: 4.5, mine: 3 });
  assert.deepEqual(rows(), [{ account_id: "u-bo", meal_id: MEAL, score: 3 }, { account_id: "u-cy", meal_id: MEAL, score: 6 }]);
});

test("turned away before anything is read: not JSON, another site's page, or too large", async t => {
  const { rows } = setUp(t);
  const said = async (...args) => { const r = await post(...args); return [r.status, r.data.error]; };
  assert.deepEqual(await said("u-bo", score(9), { "Content-Type": "text/plain" }), [415, "Send JSON."]);
  assert.deepEqual(await said("u-bo", score(9), { "Content-Type": "application/x-www-form-urlencoded" }), [415, "Send JSON."]);
  for (const origin of ["https://evil.example", "http://127.0.0.1:9999", "null", ""]) {
    assert.deepEqual(await said("u-bo", score(9), { Origin: origin }), [403, "Open Chow in its own tab and try again."], origin);
  }
  assert.deepEqual(await said("u-bo", JSON.stringify({ ...score(9), padding: "x".repeat(2000) })), [413, "This update is too large."]);
  assert.deepEqual(await said("u-bo", "{not json"), [400, "Invalid JSON."]);
  assert.deepEqual(rows(), []);
});

test("signed in, and a member of the group: nobody outside it learns whether a dinner is there", async t => {
  const { rows, sqlite } = setUp(t);
  assert.deepEqual([(await post(null, score(9))).status, (await post(null, score(9))).data], [401, { error: "Sign in to continue." }]);
  assert.equal((await post(null, score(9), { Cookie: `chow_session=${"0".repeat(64)}` })).status, 401, "a session chow never made");
  sqlite.prepare("UPDATE chow_sessions SET expires=? WHERE account_id='u-cy'").run(Date.now() - 1);
  assert.equal((await post("u-cy", score(9))).status, 401, "or one that has run out");
  const outside = await post("u-out", score(9));
  assert.deepEqual([outside.status, outside.data], [403, { error: "Join this group first." }]);
  assert.deepEqual((await post("u-out", score(9, "no-such-dinner"))).data, outside.data, "the same answer for a dinner that isn't there");
  assert.equal((await post("u-bo", score(9, MEAL, "11111111-1111-4111-8111-111111111111"))).status, 403, "and for a group that isn't");
  assert.deepEqual(rows(), []);
});

test("only a score from 1 to 10, for a dinner that has happened, from a household booked for it", async t => {
  const { rows } = setUp(t);
  const said = async (...args) => { const r = await post(...args); return [r.status, r.data.error]; };
  for (const bad of [0, 11, 7.5, -1, "8", null, true, [8]]) assert.deepEqual(await said("u-bo", score(bad)), [422, "Choose a score from 1 to 10."], JSON.stringify(bad));
  assert.deepEqual(await said("u-bo", { groupId: G, mealId: MEAL }), [422, "Choose a score from 1 to 10."]);
  assert.equal((await post("u-bo", { groupId: "not-a-group", mealId: MEAL, score: 8 })).status, 422);
  assert.equal((await post("u-bo", { groupId: G, mealId: "x".repeat(101), score: 8 })).status, 422);
  for (const raw of [JSON.stringify([score(8)]), "null", "8", '"8"']) assert.deepEqual(await said("u-bo", raw), [400, "Invalid update."], raw);
  assert.deepEqual(await said("u-bo", score(8, "no-such-dinner")), [404, "Dinner not found."]);
  assert.deepEqual(await said("u-bo", score(8, COMING)), [422, "You can rate a dinner once it has happened."]);
  assert.deepEqual(await said("u-ada", score(10)), [422, "You cooked this one, so its score is for the households who ate it to give."]);
  assert.deepEqual(await said("u-dee", score(2)), [422, "Only households booked for a dinner can rate it."]);
  assert.deepEqual(rows(), []);
  assert.equal((await post("u-cy", score(1))).status, 200, "the lowest there is");
  assert.equal((await post("u-bo", score(10))).status, 200, "and the highest");
});

test("a dinner is scored from the day after it, where the group is", async t => {
  const { rows } = setUp(t, WED);
  assert.deepEqual((await post("u-bo", score(9))).data, { error: "You can rate a dinner once it has happened." }, "on the night itself");
  t.mock.timers.setTime(Date.parse(THU + "T00:30:00Z"));
  assert.equal((await post("u-bo", score(9))).status, 200, "just past midnight in London");
  assert.deepEqual(rows(), [{ account_id: "u-bo", meal_id: MEAL, score: 9 }]);
});

test("a group that has closed takes no more scores, and a household that has left gives none", async t => {
  const { change, rows } = setUp(t);
  assert.equal((await post("u-bo", score(9))).status, 200);
  change(group({ members: ["u-ada", "u-cy", "u-dee"].map(member) }));
  assert.deepEqual([(await post("u-bo", score(1))).status, (await post("u-bo", score(1))).data], [403, { error: "Join this group first." }], "left: their booking is still on the dinner, but it isn't theirs to score");
  change(group({ closed: { at: 1, by: "u-ada" } }));
  const closed = await post("u-cy", score(6));
  assert.deepEqual([closed.status, closed.data], [410, { error: "This group has closed." }]);
  assert.deepEqual(rows(), [{ account_id: "u-bo", meal_id: MEAL, score: 9 }], "what was given before stays as it was");
});

test("removed, or the group closed, just as the score is written: nothing is saved, and the answer says which", async t => {
  const { change, rows } = setUp(t);
  const db = env.DB;
  /** The database, with `first` landing after everything the route read and checked, as its score is written. */
  const racing = (first) => { env.DB = { ...db, batch: async (statements) => { env.DB = db; first(); return db.batch(statements); } }; };
  racing(() => change(group({ members: ["u-ada", "u-cy", "u-dee"].map(member) })));
  const removed = await post("u-bo", score(9));
  assert.deepEqual([removed.status, removed.data], [403, { error: "Join this group first." }]);
  racing(() => change(group({ closed: { at: 1, by: "u-ada" } })));
  const closed = await post("u-cy", score(6));
  assert.deepEqual([closed.status, closed.data], [410, { error: "This group has closed." }]);
  assert.deepEqual(rows(), []);
});

test("fifteen at once, then one every four seconds: each account its own", async t => {
  const { rows } = setUp(t);
  const statuses = [];
  for (let i = 0; i < 17; i++) statuses.push((await post("u-bo", score(1 + (i % 10)))).status);
  assert.deepEqual(statuses, [...Array(15).fill(200), 429, 429]);
  const held = await post("u-bo", score(2));
  assert.deepEqual([held.status, held.data, held.headers.get("Retry-After")], [429, { error: "Give it a moment, then try again." }, "4"]);
  assert.deepEqual(rows(), [{ account_id: "u-bo", meal_id: MEAL, score: 5 }], "the fifteenth stands: nothing past the limit was written");
  assert.equal((await post("u-cy", score(7))).status, 200, "someone else is not held up by it");
  // What can't be scored still takes its turn, so the limit holds for anyone trying dinners one after another.
  assert.equal((await post("u-cy", score(7, "no-such-dinner"))).status, 404);
  // Somebody outside the group takes none: there is nothing for them to try.
  for (let i = 0; i < 20; i++) assert.equal((await post("u-out", score(7))).status, 403);
  t.mock.timers.tick(4_000);
  assert.equal((await post("u-bo", score(2))).status, 200, "four seconds on, one more");
  assert.equal((await post("u-bo", score(3))).status, 429);
});
