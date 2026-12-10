import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { hashPassword } from "../app/lib/auth-crypto.ts";
import { OPERATOR, changeGroup, createGroup, listingOf } from "../app/lib/domain.ts";
import { sendChat } from "../app/lib/group-messages.ts";
import { fileReport, reportInput } from "../app/lib/moderation.ts";
import { moderate, storedKey } from "../scripts/moderate.mjs";
import { d1 } from "./d1-sqlite.mjs";

// The operator's side, end to end: the door (POST /api/moderation, app/api/moderation/route.ts) run as it is, and the
// tool that knocks on it (scripts/moderate.mjs) run as the operator runs it, against a database in a file laid out as
// the server keeps it and a listener on loopback that hands each request to the route. No key is set anywhere: the
// tool reads it off the file, which is the whole of what makes it the operator's. And the two places a report shows
// up besides: what /api/health says of them, and an account's own copy of its data and its deletion (/api/auth).
//
// The routes are the Worker's: node is told what `cloudflare:workers` is and where the extensionless imports are, that
// a JSON file is a module, and that the platform's own sign-in is nobody here, as in tests/plus-route.test.mjs.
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
const { POST: door } = await import("../app/api/moderation/route.ts");
const { GET: health } = await import("../app/api/health/route.ts");
const account = await import("../app/api/auth/route.ts");

const NOW = Date.parse("2030-01-10T12:00:00Z");
const PASSWORD = "correct horse battery";
const passwordHash = await hashPassword(PASSWORD);
const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
const token = (userId) => createHash("sha256").update(`token:${userId}`).digest("hex");
const cookie = (userId) => `chow_session=${token(userId)}`;
const profile = (id, name, diet = "") => ({ name, color: "yolk", diners: [{ id: `d-${id}`, name, diet }] });
const PEOPLE = { ada: profile("ada", "Ada"), bo: profile("bo", "Bo", "No nuts"), cy: profile("cy", "Cy"), dee: profile("dee", "Dee") };
const run = (g, who, action, data = {}, applicant) => changeGroup(g, who, PEOPLE[who], action, data, applicant);
const join = (g, id) => run(run(g, id, "group.request", { inviteCode: g.inviteCode, joiningRole: "cook" }), "ada", "request.approve", { userId: id }, PEOPLE[id]);

/**
 * Ada's group, on the map, with Bo and Cy in it as cooks, in a database file where the server keeps its own
 * (<data>/v3/d1/miniflare-D1DatabaseObject/), with every migration; Dee has an account and no group. The door listens
 * on loopback, and `tool` runs scripts/moderate.mjs against it with that data directory and nothing else.
 */
async function setUp(t, { upTo } = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "chow-moderate-"));
  const dir = path.join(dataDir, "v3", "d1", "miniflare-D1DatabaseObject");
  mkdirSync(dir, { recursive: true });
  const sqlite = new DatabaseSync(path.join(dir, "chow.sqlite"));
  for (const { tag } of journal.entries) if (!upTo || tag <= upTo) sqlite.exec(readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8"));
  const db = d1(sqlite);
  for (const name of Object.keys(env)) delete env[name];
  env.DB = db;
  const g = join(join(createGroup("ada", PEOPLE.ada, {
    name: "Supper", description: "Big pots, small kitchen.", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
    listed: true, accepting: true, maxDiners: 10, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
    venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 },
  }), "bo"), "cy");
  for (const id of Object.keys(PEOPLE)) {
    sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES (?,?,?,?,1)").run(id, `${id}@example.test`, passwordHash, "x");
    sqlite.prepare("INSERT INTO chow_sessions (id,account_id,version,expires) VALUES (?,?,1,?)").run(createHash("sha256").update(`session:${token(id)}`).digest("hex"), id, NOW + 86_400_000);
    sqlite.prepare("INSERT INTO profiles (id,data,version) VALUES (?,?,1)").run(id, JSON.stringify(PEOPLE[id]));
  }
  sqlite.prepare("INSERT INTO groups (id,data,listing,version) VALUES (?,?,?,1)").run(g.id, JSON.stringify(g), listingOf(g));

  // The server, as far as the tool can tell: whatever arrives for the door is handed to the route itself.
  const asked = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    asked.push({ method: req.method, path: req.url, authorization: req.headers.authorization ?? null });
    const headers = new Headers(Object.entries(req.headers).filter(([, v]) => typeof v === "string"));
    const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
    const answer = req.method === "POST" && req.url === "/api/moderation" ? await door(request) : Response.json({ error: "Not found." }, { status: 404 });
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    sqlite.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  /** One run of the tool: its exit code, and what it said to each of its two streams. */
  const tool = async (...argv) => {
    const out = [], err = [];
    const code = await moderate([...argv, "--data", dataDir, "--url", url], { env: {}, out: (line) => out.push(line), fail: (line) => err.push(line) });
    return { code, out, err, text: out.join("\n") };
  };
  /** One knock on the door itself, with `key` when there is one. */
  const knock = async (body, key, headers = {}) => {
    const res = await door(new Request(`${url}/api/moderation`, {
      method: "POST", headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}), ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }));
    return { status: res.status, data: await res.json(), headers: res.headers };
  };
  let n = 0;
  const say = async (who, text) => {
    const message = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, userId: who, name: PEOPLE[who].name, text, at: NOW - 3 * 3600_000 + n };
    assert.equal(await sendChat(db, g.id, message), "sent");
    return message;
  };
  /** `who` reports something in the group, two hours ago unless `at` says when: each a moment after the one before. */
  const report = (who, kind, more = {}, at = NOW - 2 * 3600_000 + ++n) => fileReport(db, who, reportInput.parse({ kind, groupId: g.id, reason: "abuse", ...more }), at);
  const rows = (sql, ...values) => sqlite.prepare(sql).all(...values).map((r) => ({ ...r }));
  const stored = () => JSON.parse(sqlite.prepare("SELECT data FROM groups WHERE id=?").get(g.id).data);
  const logged = t.mock.method(console, "log", () => {});
  return { sqlite, db, g, dataDir, url, asked, tool, knock, say, report, rows, stored, logged };
}

test("without the key the door says one thing, whoever knocks and whatever for, and the first knock makes the key", async t => {
  const { knock, rows, say, report, stored, dataDir, g } = await setUp(t);
  const hello = await say("bo", "You’ll regret this");
  await report("cy", "message", { targetId: hello.id });
  assert.equal(storedKey(dataDir), null, "no key until anyone knocks");
  const first = await knock({ action: "list" });
  assert.deepEqual([first.status, first.data], [401, { error: "Not allowed." }]);
  assert.deepEqual([first.headers.get("Cache-Control"), first.headers.get("X-Content-Type-Options")], ["no-store", "nosniff"]);
  const key = storedKey(dataDir);
  assert.match(key, /^[0-9a-f]{64}$/, "and now there is one, for whoever can read the database file");

  // The same answer for a wrong key, somebody's session, an owner's session, and things that aren't actions at all.
  const nothing = [401, { error: "Not allowed." }];
  const tried = async (...args) => { const r = await knock(...args); return [r.status, r.data]; };
  assert.deepEqual(await tried({ action: "list" }, "0".repeat(64)), nothing);
  assert.deepEqual(await tried({ action: "list" }, key.slice(0, 63)), nothing);
  assert.deepEqual(await tried({ action: "list" }, null, { Authorization: key }), [200, { reports: (await knock({ action: "list" }, key)).data.reports }], "the key by itself is the key");
  assert.deepEqual(await tried({ action: "list" }, null, { Authorization: `Basic ${key}` }), nothing);
  for (const who of ["ada", "bo", "dee"]) {
    assert.deepEqual(await tried({ action: "message.delete", messageId: hello.id }, null, { Cookie: cookie(who), Origin: "http://127.0.0.1:5174" }), nothing, `${who}'s session opens nothing`);
    assert.deepEqual(await tried({ action: "household.remove", groupId: g.id, userId: "bo" }, null, { Cookie: cookie(who) }), nothing);
  }
  assert.deepEqual(await tried("{not json"), nothing, "nothing sent is read before the key");
  assert.deepEqual(await tried({ action: "delete-everything" }), nothing);
  assert.deepEqual(await tried({ action: "list" }, key, { "Content-Type": "text/plain" }), [415, { error: "Send JSON." }]);
  assert.deepEqual(await tried(JSON.stringify({ action: "list", padding: "x".repeat(3000) }), key), [413, { error: "This is too large." }]);
  // And nothing was done by any of it.
  assert.deepEqual(rows("SELECT id FROM messages"), [{ id: hello.id }]);
  assert.equal(stored().members.length, 3);
  assert.deepEqual(rows("SELECT resolved FROM reports"), [{ resolved: null }]);
  assert.equal(rows("SELECT * FROM operator_key").length, 1);
});

test("with the key the door looks and acts, and what was done is one line in the log", async t => {
  const { knock, say, report, g, dataDir, logged, stored, rows } = await setUp(t);
  const hello = await say("bo", "You’ll regret this");
  await report("cy", "message", { targetId: hello.id, note: "Second time" });
  await report("dee", "group", { reason: "spam" });
  await knock({ action: "list" });
  const key = storedKey(dataDir);
  const ask = async (body) => { const r = await knock(body, key); return [r.status, r.data]; };

  const [status, listed] = await ask({ action: "list" });
  assert.deepEqual([status, listed.reports.map((r) => [r.kind, r.reporter, r.reason])], [200, [["message", "cy", "abuse"], ["group", "dee", "spam"]]]);
  const id = listed.reports[0].id;
  assert.equal((await ask({ action: "show", report: id.slice(0, 8) }))[1].report.now.household.email, "bo@example.test");
  assert.deepEqual(logged.mock.calls, [], "looking is not logged");

  assert.deepEqual(await ask({ action: "message.delete", messageId: hello.id }), [200, { ok: true, deleted: true, groupId: g.id, resolved: 1 }]);
  assert.deepEqual(await ask({ action: "group.unlist", groupId: g.id }), [200, { ok: true, name: "Supper", resolved: 1 }]);
  assert.deepEqual(await ask({ action: "household.remove", groupId: g.id, userId: "bo" }), [200, { ok: true, name: "Bo", group: "Supper", resolved: 0 }]);
  assert.deepEqual(await ask({ action: "group.relist", groupId: g.id }), [200, { ok: true, name: "Supper", held: true }]);
  assert.deepEqual([rows("SELECT * FROM messages"), stored().members.map((m) => m.userId), stored().listed, stored().mapHold], [[], ["ada", "cy"], false, undefined]);
  // Which report, message, group or household: never what any of them said, and never the key.
  const lines = logged.mock.calls.map((c) => JSON.parse(c.arguments[0]));
  assert.deepEqual(lines, [
    { level: "info", where: "moderation", action: "message.delete", messageId: hello.id },
    { level: "info", where: "moderation", action: "group.unlist", groupId: g.id },
    { level: "info", where: "moderation", action: "household.remove", groupId: g.id, userId: "bo" },
    { level: "info", where: "moderation", action: "group.relist", groupId: g.id },
  ]);
  assert.ok(!JSON.stringify(lines).includes(key) && !JSON.stringify(lines).includes("regret"));

  // What can't be done says why, as the rules say it; what isn't an action says which part.
  assert.deepEqual(await ask({ action: "household.remove", groupId: g.id, userId: "ada" }), [409, { error: "Ada owns this group, and a group is its owner’s until they hand it over. Take it off the map instead." }]);
  assert.deepEqual(await ask({ action: "household.remove", groupId: g.id, userId: "bo" }), [404, { error: "That household isn’t in this group." }]);
  assert.deepEqual(await ask({ action: "show", report: "0000dead" }), [404, { error: "No report with that id." }]);
  assert.deepEqual(await ask({ action: "dismiss", report: id }), [409, { error: "That report is closed already." }]);
  assert.match((await ask({ action: "delete-everything" }))[1].error, /^action: Invalid discriminator value/);
  assert.match((await ask({ action: "group.unlist", groupId: "nope" }))[1].error, /^groupId: /);
  assert.deepEqual(await ask("{not json"), [400, { error: "Invalid JSON." }]);
  assert.deepEqual(await ask("[]"), [400, { error: "Say what to do." }]);
  assert.equal(logged.mock.calls.length, 4, "and what wasn't done isn't logged as done");
});

test("the tool finds its own way in, with nothing set: it reads the key off the database it was pointed at", async t => {
  const { tool, asked, report, dataDir } = await setUp(t);
  assert.equal(storedKey(dataDir), null);
  const empty = await tool();
  assert.deepEqual([empty.code, empty.out, empty.err], [0, ["No open reports."], []]);
  // It knocked once with no key, which made one; then asked with it.
  const key = storedKey(dataDir);
  assert.deepEqual(asked, [{ method: "POST", path: "/api/moderation", authorization: null }, { method: "POST", path: "/api/moderation", authorization: `Bearer ${key}` }]);
  await report("dee", "group", { reason: "spam", note: "Sells\ndiet pills" });
  assert.equal((await tool("list")).code, 0);
  assert.equal(asked.length, 3, "from then on it asks once, with the key that is there");
  assert.ok(!(await tool("list")).text.includes(key), "and never says it");
});

test("the tool lists what is open and shows one report with what it is about now and what can be done", async t => {
  const { tool, say, report, g } = await setUp(t);
  const hello = await say("bo", "You’ll regret this,\nall of you");
  await report("cy", "message", { targetId: hello.id, note: "Second time\nthis week" });
  await report("dee", "group", { reason: "spam" }, NOW - 26 * 3600_000);
  await report("ada", "member", { targetId: "bo", reason: "unsafe" }, NOW - 60_000);
  const listed = await tool("list");
  const ids = listed.out.filter((l) => /^[0-9a-f]{8} {2}/.test(l)).map((l) => l.slice(0, 8));
  assert.deepEqual(listed.out, [
    "3 open reports, oldest first.",
    "",
    `${ids[0]}  group    spam    26 h ago`,
    "          Supper · the group itself",
    "",
    `${ids[1]}  message  abuse   2 h ago`,
    "          Supper · Bo said “You’ll regret this, all of you”",
    "          note: “Second time this week”",
    "",
    `${ids[2]}  member   unsafe  just now`,
    "          Supper · the household Bo",
    "",
    "Look at one with: node scripts/moderate.mjs show <the first characters of its id>",
  ]);

  const shown = await tool("show", ids[1]);
  assert.equal(shown.code, 0);
  const full = shown.out[0].match(/^Report ([0-9a-f-]{36}) {2}\(open\)$/)[1];
  assert.deepEqual(shown.out, [
    `Report ${full}  (open)`,
    "  message, abuse, 2 h ago",
    "  reported by cy <cy@example.test>",
    "  note: “Second time this week”",
    "",
    "  Supper · Bo said “You’ll regret this, all of you”",
    `  said 3 h ago; the message is still there (${hello.id})`,
    "",
    `  The group now: Supper (${g.id}), around Camden, 3 households, on the map`,
    "    “Big pots, small kitchen.”",
    "  The household now: Bo (bo) <bo@example.test>, in the group",
    "    Bo: “No nuts”",
    "",
    "What can be done (each closes the reports about it):",
    `  node scripts/moderate.mjs delete-message ${hello.id}`,
    `  node scripts/moderate.mjs remove-household ${g.id} bo`,
    `  node scripts/moderate.mjs unlist ${g.id}`,
    `  node scripts/moderate.mjs dismiss ${ids[1]}        # nothing to do`,
  ]);
  // A report about the group itself offers taking it off the map, and nothing about a household.
  const group = (await tool("show", ids[0])).out;
  assert.ok(group.includes("  reported by dee <dee@example.test>") && group.includes(`  node scripts/moderate.mjs unlist ${g.id}`));
  assert.ok(!group.some((l) => /remove-household|delete-message|The household now/.test(l)));
  // The server's own answer, for a script to read.
  const raw = JSON.parse((await tool("list", "--json")).text);
  assert.deepEqual(raw.reports.map((r) => [r.kind, r.id.slice(0, 8)]), [["group", ids[0]], ["message", ids[1]], ["member", ids[2]]]);
});

test("the tool deletes a message, takes a group off the map, removes a household and dismisses a report, saying what it did", async t => {
  const { tool, say, report, g, rows, stored } = await setUp(t);
  const hello = await say("bo", "You’ll regret this");
  await report("cy", "message", { targetId: hello.id });
  await report("ada", "message", { targetId: hello.id, reason: "other" });
  await report("dee", "group", { reason: "spam" });
  await report("ada", "member", { targetId: "bo", reason: "unsafe" });
  await report("bo", "member", { targetId: "cy", reason: "other" });
  const said = async (...argv) => { const r = await tool(...argv); return [r.code, r.out, r.err]; };

  assert.deepEqual(await said("delete-message", hello.id), [0, ["Message deleted from its group’s chat. 2 open reports about it closed."], []]);
  assert.deepEqual(rows("SELECT * FROM messages"), []);
  assert.deepEqual(await said("delete-message", hello.id), [1, [], ["No message with that id."]]);
  assert.deepEqual(await said("unlist", g.id), [0, ["Supper is off the map and held off: its hosts can’t list it again until you relist it. 1 open report about it closed."], []]);
  assert.deepEqual([stored().listed, !!stored().mapHold], [false, true]);
  assert.deepEqual(await said("remove-household", g.id, "bo"), [0, ["Bo is out of Supper, told so by chow, with what was owed with them on it written off. 1 open report about it closed."], []]);
  assert.deepEqual(stored().members.map((m) => m.userId), ["ada", "cy"]);
  assert.deepEqual(rows("SELECT account_id, json_extract(payload, '$.by') AS by FROM notices WHERE kind='removed'"), [{ account_id: "bo", by: "chow" }]);
  assert.deepEqual(await said("remove-household", g.id, "ada"), [1, [], ["Ada owns this group, and a group is its owner’s until they hand it over. Take it off the map instead."]]);
  assert.deepEqual(await said("relist", g.id), [0, ["The hold on Supper is lifted. It stays off the map until one of its hosts lists it again."], []]);
  assert.deepEqual(await said("relist", g.id), [0, ["Supper wasn’t held off the map: nothing changed."], []]);

  // One left: Bo's report of Cy, made before Bo went. Looked at, and nothing to do.
  const left = (await tool("list")).out;
  assert.equal(left[0], "1 open report, oldest first.");
  const id = left[2].slice(0, 8);
  assert.deepEqual(await said("dismiss", id), [0, [`Dismissed ${id}: closed, with nothing done.`], []]);
  assert.deepEqual(await said("dismiss", id), [1, [], ["That report is closed already."]]);
  assert.deepEqual(await said(), [0, ["No open reports."], []]);
  const all = (await tool("list", "--all")).out;
  assert.equal(all[0], "5 reports, 0 of them open, oldest first.");
  assert.deepEqual(all.filter((l) => /^[0-9a-f]{8} {2}/.test(l)).map((l) => l.replace(/^.*\((.*)\)$/, "$1")),
    ["closed just now: message deleted", "closed just now: message deleted", "closed just now: taken off the map", "closed just now: household removed", "closed just now: dismissed"]);
  // Whoever is in the group reads chow's hand in it by name, wherever a household's would be (see nameOf in components/kit.tsx).
  assert.equal(OPERATOR, "operator:chow");
});

test("a wrong command line asks nothing of the server, and a server that isn't there or isn't this database's says so", async t => {
  const { tool, asked, dataDir, url } = await setUp(t);
  for (const argv of [["delete-everything"], ["show"], ["show", "a", "b"], ["dismiss"], ["delete-message"], ["unlist"], ["relist", "a", "b"], ["remove-household", "g"], ["list", "extra"], ["list", "--force"], ["list", "--port"]]) {
    const r = await tool(...argv);
    assert.equal(r.code, 2, argv.join(" "));
    assert.match(r.err[0], /\nusage: node scripts\/moderate\.mjs /, argv.join(" "));
  }
  assert.deepEqual(asked, []);
  const help = await tool("help");
  assert.deepEqual([help.code, help.out.length, /^usage: /.test(help.out[0])], [0, 1, true]);

  const run = async (argv) => { const err = []; return [await moderate(argv, { env: {}, out: () => {}, fail: (l) => err.push(l) }), err]; };
  // Nothing listening there.
  const quiet = http.createServer();
  await new Promise((resolve) => quiet.listen(0, "127.0.0.1", resolve));
  const { port } = quiet.address();
  await new Promise((resolve) => quiet.close(resolve));
  await tool("list");
  assert.deepEqual(await run(["list", "--data", dataDir, "--port", String(port)]), [1, [`No server answering at http://127.0.0.1:${port}/api/moderation. Is chow running there? (--port, --host, --url)`]]);
  // A key that isn't this server's: another database's, or one typed in.
  assert.deepEqual(await run(["list", "--url", url, "--key", "0".repeat(64)]), [1, [`The server at ${url}/api/moderation didn’t take the key from --key. Is that the database it is serving? (--data, --port)`]]);
  assert.equal((await run(["list", "--url", `${url}/`, "--key", storedKey(dataDir)]))[0], 0, "the key by itself is enough, wherever the database is");
  // No database where it was told to look.
  const nowhere = mkdtempSync(path.join(os.tmpdir(), "chow-moderate-none-"));
  t.after(() => rmSync(nowhere, { recursive: true, force: true }));
  const [code, [why]] = await run(["list", "--data", nowhere, "--url", url]);
  assert.deepEqual([code, /^Expected one database in .*, found 0\.$/.test(why)], [1, true], why);
});

test("run as the operator runs it, from anywhere, the script answers and leaves with the right code", () => {
  const script = fileURLToPath(new URL("../scripts/moderate.mjs", import.meta.url));
  const run = (...argv) => spawnSync(process.execPath, ["--no-warnings", script, ...argv], { cwd: os.tmpdir(), encoding: "utf8", timeout: 30_000 });
  const help = run("help");
  assert.deepEqual([help.status, help.stdout.startsWith("usage: node scripts/moderate.mjs "), help.stderr], [0, true, ""]);
  const wrong = run("delete-everything");
  assert.deepEqual([wrong.status, wrong.stdout, wrong.stderr.startsWith("delete-everything isn’t something this does.\nusage: ")], [2, "", true]);
  // Pointed at a data directory with no database in it: said, with nothing asked of any server.
  const nowhere = run("list", "--data", path.join(os.tmpdir(), "chow-moderate-nothing-here"), "--port", "9");
  assert.deepEqual([nowhere.status, nowhere.stdout, /^Expected one database in .*, found 0\.\n$/.test(nowhere.stderr)], [1, "", true], nowhere.stderr);
});

test("a database that hasn't had 0013 says so, rather than anything about keys", async t => {
  const { tool, asked } = await setUp(t, { upTo: "0012_plus" });
  const r = await tool("list");
  assert.deepEqual([r.code, r.out, r.err], [1, [], ["This database hasn’t had the 0013_reports migration yet. Start the server once on this build: it applies it as it starts."]]);
  assert.deepEqual(asked, []);
});

test("/api/health says how many reports are open, and nothing of what they say", async t => {
  const { say, report, tool, g } = await setUp(t);
  // The file's database has no schema_migrations of its own (the server's runner makes it): as the runner would leave it.
  env.DB.prepare("CREATE TABLE schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)").run();
  for (const { tag } of journal.entries) await env.DB.prepare("INSERT INTO schema_migrations VALUES (?, 1)").bind(tag).run();
  const says = async () => { const res = await health(); const body = await res.json(); return [res.status, body.ok, body.reports, JSON.stringify(body)]; };
  assert.deepEqual((await says()).slice(0, 3), [200, true, { open: 0 }]);
  const hello = await say("bo", "You’ll regret this");
  // What the chat had to tell the others has gone out: the sender is not what this is about.
  await env.DB.prepare("UPDATE notices SET sent=1, pushed=1").run();
  await report("cy", "message", { targetId: hello.id, note: "A private note" });
  await report("dee", "group", { reason: "spam" });
  const [status, ok, reports, text] = await says();
  assert.deepEqual([status, ok, reports], [200, true, { open: 2 }], "waiting reports are nothing wrong with the deployment");
  for (const secret of ["regret", "private note", "cy", "dee", g.id]) assert.ok(!text.includes(secret), secret);
  await tool("delete-message", hello.id);
  assert.deepEqual((await says())[2], { open: 1 });
});

/** GET /api/auth?export=1 and DELETE /api/auth, as the household sheet sends them. */
async function exported(userId) {
  const res = await account.GET(new Request("http://127.0.0.1:5174/api/auth?export=1", { headers: { Cookie: cookie(userId) } }));
  return { status: res.status, data: await res.json() };
}
async function remove(userId) {
  const res = await account.DELETE(new Request("http://127.0.0.1:5174/api/auth", {
    method: "DELETE", headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:5174", Cookie: cookie(userId) }, body: JSON.stringify({ password: PASSWORD }),
  }));
  return { status: res.status, data: await res.json() };
}

test("an account's own copy of its data has the reports it made, and deleting it leaves them to be dealt with as nobody's", async t => {
  const { say, report, tool, rows, g } = await setUp(t);
  const hello = await say("bo", "You’ll regret this");
  await report("dee", "group", { reason: "spam", note: "Dee's words" }, NOW - 5000);
  await report("cy", "message", { targetId: hello.id, note: "Cy's words" }, NOW - 4000);
  const mine = await exported("dee");
  assert.deepEqual([mine.status, mine.data.reports], [200, [{ kind: "group", groupId: g.id, group: "Supper", reason: "spam", note: "Dee's words", at: NOW - 5000, resolved: null, outcome: null }]]);
  assert.deepEqual((await exported("bo")).data.reports, [], "never a report someone made about them");
  assert.ok(!JSON.stringify((await exported("cy")).data.reports).includes("regret"), "nor what a report quoted of someone else");

  // Dee is in no group, so nothing holds the account: it goes, and the report stays without Dee or Dee's words.
  assert.deepEqual(await remove("dee"), { status: 200, data: { ok: true } });
  assert.deepEqual(rows("SELECT COUNT(*) AS n FROM chow_accounts WHERE id='dee'"), [{ n: 0 }]);
  assert.deepEqual(rows("SELECT kind, reporter_id, reason, note, resolved FROM reports ORDER BY at"), [
    { kind: "group", reporter_id: null, reason: "spam", note: "", resolved: null }, { kind: "message", reporter_id: "cy", reason: "abuse", note: "Cy's words", resolved: null },
  ]);
  const listed = (await tool("list")).out;
  assert.equal(listed[0], "2 open reports, oldest first.");
  assert.ok((await tool("show", listed[2].slice(0, 8))).out.includes("  reported by an account since deleted"));
});
