import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { migrated } from "./d1-sqlite.mjs";

// POST /api/reports itself (app/api/reports/route.ts), run as it is against the real schema: what it turns away before
// reading anything (not JSON, another site's page, a body too long), that only someone signed in reports and only as
// themselves, what a report has to say, how often one account can make one, and that its answer says it was taken
// and nothing more. Who can report what is app/lib/moderation.ts's to decide (tests/moderation.test.mjs); here its
// refusals come through as they are.
//
// The route is the Worker's: node is told what `cloudflare:workers` is and where the extensionless imports are, as in
// tests/ratings-route.test.mjs. Nothing of the route is stood in for.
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
const { POST } = await import("../app/api/reports/route.ts");

const ORIGIN = "http://127.0.0.1:5174";
const G = "00000000-0000-4000-8000-0000000000aa", MESSAGE = "00000000-0000-4000-8000-00000000000m";
const NOW = Date.parse("2030-01-03T12:00:00Z");
const member = (userId) => ({ userId, name: userId, color: "yolk", role: userId === "u-ada" ? "owner" : "member", joinedAt: 1, diners: [{ id: `d-${userId}`, name: userId, diet: "" }] });
/** Ada's group, on the map, with Bo and Cy in it; Dee has an account and is in no group. */
const group = (more = {}) => ({ id: G, ownerId: "u-ada", name: "Supper", listed: true, inviteCode: "code", members: ["u-ada", "u-bo", "u-cy"].map(member), requests: [], dinners: [], ...more });
const token = (userId) => createHash("sha256").update(`token:${userId}`).digest("hex");
const cookie = (userId) => `chow_session=${token(userId)}`;

function setUp(t) {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const { sqlite, db } = migrated();
  env.DB = db;
  for (const userId of ["u-ada", "u-bo", "u-cy", "u-dee"]) {
    sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES (?,?,?,?,1)").run(userId, `${userId}@example.test`, "x", "x");
    sqlite.prepare("INSERT INTO chow_sessions (id,account_id,version,expires) VALUES (?,?,1,?)")
      .run(createHash("sha256").update(`session:${token(userId)}`).digest("hex"), userId, Date.now() + 86_400_000);
  }
  sqlite.prepare("INSERT INTO groups (id,data,listing,version) VALUES (?,?,?,1)").run(G, JSON.stringify(group()), "{}");
  sqlite.prepare("INSERT INTO messages (id,group_id,account_id,name,text,at) VALUES (?,?,?,?,?,?)").run(MESSAGE, G, "u-bo", "Bo", "You’ll regret this", NOW - 1000);
  const change = (data) => sqlite.prepare("UPDATE groups SET data=?, version=version+1 WHERE id=?").run(JSON.stringify(data), G);
  /** Every report there is, in the order they were first made. */
  const rows = () => sqlite.prepare("SELECT kind, target_id, reporter_id, reason, note FROM reports ORDER BY rowid").all().map((r) => ({ ...r }));
  const logged = t.mock.method(console, "log", () => {});
  return { sqlite, change, rows, logged };
}
/** One request, as the app's own page sends it unless told otherwise. */
async function post(userId, body, headers = {}) {
  const res = await POST(new Request(`${ORIGIN}/api/reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...(userId ? { Cookie: cookie(userId) } : {}), ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
  return { status: res.status, data: await res.json(), headers: res.headers };
}
const said = async (...args) => { const r = await post(...args); return [r.status, r.data.error]; };
const aboutGroup = (more = {}) => ({ kind: "group", groupId: G, reason: "spam", ...more });
const aboutMessage = (more = {}) => ({ kind: "message", groupId: G, targetId: MESSAGE, reason: "abuse", ...more });

test("a report is taken from whoever is signed in, and the answer says so and nothing more", async t => {
  const { rows, logged, sqlite } = setUp(t);
  const first = await post("u-cy", aboutMessage({ note: "Second time this week" }));
  assert.deepEqual([first.status, first.data], [200, { ok: true }]);
  assert.deepEqual([first.headers.get("Cache-Control"), first.headers.get("Vary"), first.headers.get("X-Content-Type-Options")], ["private, no-store", "Cookie", "nosniff"]);
  assert.deepEqual((await post("u-dee", aboutGroup())).data, { ok: true }, "someone outside it reports a group on the map");
  assert.deepEqual((await post("u-cy", { kind: "member", groupId: G, targetId: "u-bo", reason: "unsafe" })).data, { ok: true });
  assert.deepEqual((await post("u-cy", aboutMessage({ reason: "other" }))).data, { ok: true }, "said again, it is the same report with its new words");
  assert.deepEqual(rows(), [
    { kind: "message", target_id: MESSAGE, reporter_id: "u-cy", reason: "other", note: "" },
    { kind: "group", target_id: "", reporter_id: "u-dee", reason: "spam", note: "" },
    { kind: "member", target_id: "u-bo", reporter_id: "u-cy", reason: "unsafe", note: "" },
  ]);
  // Nothing in the group moved, and nobody in it was told.
  assert.deepEqual({ ...sqlite.prepare("SELECT version, (SELECT COUNT(*) FROM notices) AS notices, (SELECT COUNT(*) FROM messages) AS messages FROM groups").get() }, { version: 1, notices: 0, messages: 1 });
  // One line each for whoever watches the log: that there is something to look at, never what was said or by whom.
  const lines = logged.mock.calls.map((c) => JSON.parse(c.arguments[0]));
  assert.deepEqual(lines, [{ level: "info", where: "reports", kind: "message", reason: "abuse" }, { level: "info", where: "reports", kind: "group", reason: "spam" },
    { level: "info", where: "reports", kind: "member", reason: "unsafe" }, { level: "info", where: "reports", kind: "message", reason: "other" }]);
});

test("whose report it is comes from the session alone: a name in the body is nobody's", async t => {
  const { rows } = setUp(t);
  for (const extra of [{ reporter: "u-ada" }, { reporterId: "u-ada" }, { userId: "u-ada" }, { reporter_id: "u-ada" }, { resolved: 1 }, { snapshot: "{}" }]) {
    assert.equal((await post("u-cy", aboutGroup(extra))).status, 422, JSON.stringify(extra));
  }
  assert.deepEqual(rows(), []);
  await post("u-cy", aboutGroup());
  assert.deepEqual(rows().map((r) => r.reporter_id), ["u-cy"]);
});

test("turned away before anything is read: not JSON, another site's page, or too long", async t => {
  const { rows } = setUp(t);
  assert.deepEqual(await said("u-cy", aboutGroup(), { "Content-Type": "text/plain" }), [415, "Send JSON."]);
  assert.deepEqual(await said("u-cy", aboutGroup(), { "Content-Type": "application/x-www-form-urlencoded" }), [415, "Send JSON."]);
  for (const origin of ["https://evil.example", "http://127.0.0.1:9999", "null", ""]) {
    assert.deepEqual(await said("u-cy", aboutGroup(), { Origin: origin }), [403, "Open Chow in its own tab and try again."], origin);
  }
  assert.deepEqual(await said("u-cy", JSON.stringify(aboutGroup({ note: "x".repeat(5000) }))), [413, "This report is too long."]);
  assert.deepEqual(await said("u-cy", "{not json"), [400, "Invalid JSON."]);
  for (const raw of [JSON.stringify([aboutGroup()]), "null", "8", '"spam"']) assert.deepEqual(await said("u-cy", raw), [400, "Invalid report."], raw);
  assert.deepEqual(rows(), []);
});

test("only someone signed in reports anything", async t => {
  const { rows, sqlite } = setUp(t);
  assert.deepEqual(await said(null, aboutGroup()), [401, "Sign in to continue."]);
  assert.equal((await post(null, aboutGroup(), { Cookie: `chow_session=${"0".repeat(64)}` })).status, 401, "a session chow never made");
  sqlite.prepare("UPDATE chow_sessions SET expires=? WHERE account_id='u-cy'").run(Date.now() - 1);
  assert.equal((await post("u-cy", aboutGroup())).status, 401, "or one that has run out");
  assert.deepEqual(rows(), []);
});

test("a report says what is wrong, in the form's own words, with at most a few of the reporter's", async t => {
  const { rows } = setUp(t);
  assert.deepEqual(await said("u-cy", { kind: "group", groupId: G }), [422, "Say what’s wrong first."]);
  assert.deepEqual(await said("u-cy", aboutGroup({ reason: "because" })), [422, "Say what’s wrong first."]);
  assert.deepEqual(await said("u-cy", aboutGroup({ note: "x".repeat(501) })), [422, "Keep what you add to 500 characters."]);
  assert.match((await post("u-cy", aboutGroup({ kind: "dinner" }))).data.error, /^kind: /);
  assert.match((await post("u-cy", aboutGroup({ groupId: "not-a-group" }))).data.error, /^groupId: /);
  assert.deepEqual(rows(), []);
  // 500 of the reporter's own characters, in any script, are taken whole.
  assert.equal((await post("u-cy", aboutGroup({ note: "é".repeat(500) }))).status, 200);
  assert.equal(rows()[0].note, "é".repeat(500));
});

test("what can't be reported is refused in the rules' own words", async t => {
  const { rows, change } = setUp(t);
  assert.deepEqual(await said("u-dee", aboutMessage()), [403, "Join this group first."]);
  assert.deepEqual(await said("u-dee", { kind: "member", groupId: G, targetId: "u-bo", reason: "spam" }), [403, "Join this group first."]);
  assert.deepEqual(await said("u-bo", aboutMessage()), [422, "That’s your own message."]);
  assert.deepEqual(await said("u-cy", aboutMessage({ targetId: "no-such-message" })), [404, "That message has gone."]);
  assert.deepEqual(await said("u-cy", { kind: "member", groupId: G, targetId: "u-cy", reason: "spam" }), [422, "That’s your own household."]);
  assert.deepEqual(await said("u-dee", aboutGroup({ groupId: "11111111-1111-4111-8111-111111111111" })), [404, "Group not found."]);
  change(group({ listed: false }));
  assert.deepEqual(await said("u-dee", aboutGroup()), [404, "Group not found."]);
  assert.equal((await post("u-dee", aboutGroup({ invite: "code" }))).status, 200, "with the invite its page was opened by");
  change(group({ listed: false, closed: { at: 1, by: "u-ada" } }));
  assert.deepEqual(await said("u-cy", aboutMessage()), [410, "This group has closed."]);
  assert.deepEqual(rows().map((r) => [r.kind, r.reporter_id]), [["group", "u-dee"]]);
});

test("ten at once, then one every six minutes: each account its own", async t => {
  const { rows } = setUp(t);
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await post("u-cy", aboutGroup({ note: `again ${i}` }))).status);
  assert.deepEqual(statuses, [...Array(10).fill(200), 429, 429]);
  const held = await post("u-cy", aboutMessage());
  assert.deepEqual([held.status, held.data, held.headers.get("Retry-After")], [429, { error: "That’s a lot of reports at once. Give it a few minutes, then try again." }, "360"]);
  assert.deepEqual(rows(), [{ kind: "group", target_id: "", reporter_id: "u-cy", reason: "spam", note: "again 9" }], "the tenth stands: nothing past the limit was kept");
  assert.equal((await post("u-dee", aboutGroup())).status, 200, "someone else is not held up by it");
  // What can't be reported still takes its turn, so nobody tries groups or messages one after another.
  for (let i = 0; i < 9; i++) assert.equal((await post("u-dee", aboutGroup({ groupId: "11111111-1111-4111-8111-111111111111" }))).status, 404);
  assert.equal((await post("u-dee", aboutGroup({ groupId: "11111111-1111-4111-8111-111111111111" }))).status, 429);
  // What doesn't read as a report takes none.
  for (let i = 0; i < 20; i++) assert.equal((await post("u-ada", { kind: "group", groupId: G })).status, 422);
  assert.equal((await post("u-ada", aboutMessage())).status, 200);
  t.mock.timers.tick(6 * 60_000);
  assert.equal((await post("u-cy", aboutMessage())).status, 200, "six minutes on, one more");
  assert.equal((await post("u-cy", aboutMessage({ reason: "other" }))).status, 429);
});
