import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { OPERATOR, changeGroup, createGroup, ledger, ledgerWeeks, listingOf, removeByOperator } from "../app/lib/domain.ts";
import { changesTransfer } from "../app/lib/calculations.ts";
import { sendChat } from "../app/lib/group-messages.ts";
import { findGroups, updateGroup } from "../app/lib/group-store.ts";
import {
  REPORTS_KEPT_DAYS, dismissReport, fileReport, forgetReporter, isOperator, listReports, operate, operatorKey, ownReports, relistGroup, removeHousehold, removeMessage,
  reportInput, showReport, unlistGroup,
} from "../app/lib/moderation.ts";
import { noticeWords } from "../app/lib/notify-text.ts";
import { schemaServes } from "../app/lib/schema-version.ts";
import { REPORT_KINDS, REPORT_NOTE_MAX, REPORT_REASONS } from "../app/lib/words.ts";
import { migrate } from "../scripts/worker-host.mjs";
import { d1, migrated } from "./d1-sqlite.mjs";

// Reports, and what whoever runs chow does about them (app/lib/moderation.ts, used by app/api/reports, app/api/moderation
// and app/api/auth), against the real schema and groups made through the rules themselves: who can report what, and
// that a report is one row that changes nothing and tells nobody; the operator's key; what the operator is shown; and
// each thing the operator does (delete a message, take a group off the map and hold it off, remove a household, dismiss
// a report), with the reports about it closed as it's done. And that a database at 0012 takes 0013 whole.

const DAY = 24 * 60 * 60 * 1000;
const profile = (id, name, color = "yolk", diet = "") => ({ name, color, diners: [{ id: `d-${id}`, name, diet }] });
const ada = profile("ada", "Ada"), bo = profile("bo", "Bo", "ube", "No nuts: carries an adrenaline pen"), cy = profile("cy", "Cy", "soda"), dee = profile("dee", "Dee"), eve = profile("eve", "Eve");
const PEOPLE = { ada, bo, cy, dee, eve };
const settings = (patch = {}) => ({
  name: "Supper", description: "Big pots, small kitchen.", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 10, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
});
const run = (g, who, action, data = {}, applicant) => changeGroup(g, who, PEOPLE[who], action, data, applicant);
const join = (g, id, role = "cook") => {
  const asked = run(g, id, "group.request", { inviteCode: g.inviteCode, joiningRole: role, ...(role === "paid" ? { spot: { diners: 1, cents: g.weeklyPrice, currency: g.currency } } : {}) });
  return run(asked, "ada", "request.approve", { userId: id }, PEOPLE[id]);
};
const cook = (g, who, date) => run(g, who, "meal.save", { date, menu: "Soup", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const at = (t, when) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") }); };
// Monday 7 January 2030 starts the week W1.
const W1 = "2030-01-07";
const NOW = Date.parse("2030-01-10T12:00:00Z");

/**
 * Ada's group on Thursday of W1: Bo in it with a paid spot, Cy as a cook, and Eve waiting to be let in; Ada cooked
 * Wednesday and Cy cooks tonight, so Bo owes each of them for the week. Dee is somebody with an account and nothing
 * to do with the group. Saved in a database with every migration, with the households as they have them now, Bo's
 * under a name it took since joining.
 */
function setUp(t, patch = {}) {
  at(t, "2030-01-01");
  let g = join(join(createGroup("ada", ada, settings(patch)), "bo", "paid"), "cy");
  g = run(g, "eve", "group.request", { inviteCode: g.inviteCode, joiningRole: "cook" });
  at(t, "2030-01-08");
  g = cook(cook(g, "ada", "2030-01-09"), "cy", "2030-01-10");
  at(t, "2030-01-10");
  const { sqlite, db } = migrated();
  for (const id of Object.keys(PEOPLE)) {
    sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES (?,?,?,?,1)").run(id, `${id}@example.test`, "x", "x");
    sqlite.prepare("INSERT INTO profiles (id,data,version) VALUES (?,?,1)").run(id, JSON.stringify(id === "bo" ? { ...bo, name: "Bo & Co", payNote: "monzo.me/bo" } : PEOPLE[id]));
  }
  sqlite.prepare("INSERT INTO groups (id,data,listing,version) VALUES (?,?,?,1)").run(g.id, JSON.stringify(g), listingOf(g));
  const rows = (sql, ...values) => sqlite.prepare(sql).all(...values).map((r) => ({ ...r }));
  const stored = () => JSON.parse(sqlite.prepare("SELECT data FROM groups WHERE id=?").get(g.id).data);
  const column = (name) => sqlite.prepare(`SELECT ${name} AS v FROM groups WHERE id=?`).get(g.id).v;
  /** A change saved as the route saves it: under compare-and-swap, listing and all. */
  const save = async (who, action, data = {}) => {
    const { data: text, version } = sqlite.prepare("SELECT data, version FROM groups WHERE id=?").get(g.id);
    const next = run(JSON.parse(text), who, action, data);
    const [wrote] = await db.batch([updateGroup(db, next, version)]);
    assert.equal(wrote.results.length, 1, `${action} saved`);
    return next;
  };
  let n = 0;
  /** `who` says `text` in the group's chat, as the route says it. */
  const say = async (who, text, when = NOW - 60_000) => {
    const message = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, userId: who, name: PEOPLE[who].name, text, at: when + n };
    assert.equal(await sendChat(db, g.id, message), "sent");
    return message;
  };
  const reports = () => rows("SELECT kind, target_id, reporter_id, reason, note, resolved, outcome FROM reports ORDER BY at, id");
  return { sqlite, db, g, rows, stored, column, save, say, reports };
}
const report = (kind, groupId, more = {}) => reportInput.parse({ kind, groupId, reason: "abuse", ...more });
/** What a refusal says and the status it comes with. */
const refused = async (promise) => { try { await promise; } catch (e) { return [e.status, e.message]; } return "taken"; };

test("the form's words are the server's: three kinds of thing, four reasons, and a few words of your own", () => {
  assert.deepEqual([...REPORT_KINDS], ["group", "member", "message"]);
  // A fifth, "Food safety or hygiene", is only ever offered and taken for a home kitchen in California (tests/home-kitchen.test.mjs).
  assert.deepEqual(REPORT_REASONS.filter(r => r.id !== "food_safety").map(r => [r.id, r.label]), [["spam", "Spam or a scam"], ["abuse", "Harassment or hate"], ["unsafe", "Unsafe or illegal"], ["other", "Something else"]]);
  const G = "00000000-0000-4000-8000-0000000000aa";
  for (const r of REPORT_REASONS) assert.ok(reportInput.safeParse({ kind: "group", groupId: G, reason: r.id }).success, r.id);
  assert.deepEqual(reportInput.parse({ kind: "message", groupId: G, targetId: "m1", reason: "spam", note: "  twice a day  " }), { kind: "message", groupId: G, targetId: "m1", reason: "spam", note: "twice a day" });
  const said = (input) => reportInput.safeParse(input).error?.issues.map(i => i.message);
  assert.deepEqual(said({ kind: "group", groupId: G }), ["Say what’s wrong first."]);
  assert.deepEqual(said({ kind: "group", groupId: G, reason: "because" }), ["Say what’s wrong first."]);
  assert.deepEqual(said({ kind: "group", groupId: G, reason: "other", note: "x".repeat(REPORT_NOTE_MAX + 1) }), [`Keep what you add to ${REPORT_NOTE_MAX} characters.`]);
  assert.ok(reportInput.safeParse({ kind: "group", groupId: G, reason: "other", note: "x".repeat(REPORT_NOTE_MAX) }).success);
  for (const bad of [{ kind: "dinner", groupId: G, reason: "spam" }, { kind: "group", groupId: "not-a-group", reason: "spam" }, { kind: "group", groupId: G, reason: "spam", reporter: "dee" },
    { kind: "group", groupId: G, reason: "spam", userId: "ada" }, { kind: "member", groupId: G, reason: "spam", targetId: "x".repeat(101) }]) {
    assert.ok(!reportInput.safeParse(bad).success, JSON.stringify(bad));
  }
});

test("a group is reported by anyone who can see it: on the map, theirs, asked to join, or opened by its invite", async t => {
  const { db, g, reports, save, rows } = setUp(t);
  await fileReport(db, "dee", report("group", g.id, { reason: "spam", note: "Sells diet pills" }), NOW);
  assert.deepEqual(reports(), [{ kind: "group", target_id: "", reporter_id: "dee", reason: "spam", note: "Sells diet pills", resolved: null, outcome: null }]);
  assert.deepEqual(rows("SELECT snapshot, at, group_id FROM reports"), [{ snapshot: JSON.stringify({ group: "Supper" }), at: NOW, group_id: g.id }]);
  // A group has no part to name, and one that isn't there answers like one that isn't theirs to see.
  assert.deepEqual(await refused(fileReport(db, "dee", report("group", g.id, { targetId: "bo" }), NOW)), [422, "A group is reported as a whole."]);
  assert.deepEqual(await refused(fileReport(db, "dee", report("group", "11111111-1111-4111-8111-111111111111"), NOW)), [404, "Group not found."]);

  await save("ada", "group.update", { listed: false });
  assert.deepEqual(await refused(fileReport(db, "dee", report("group", g.id), NOW)), [404, "Group not found."], "off the map, it is nobody's outside it to see");
  assert.deepEqual(await refused(fileReport(db, "dee", report("group", g.id, { invite: "a-guess" }), NOW)), [404, "Group not found."]);
  await fileReport(db, "dee", report("group", g.id, { invite: g.inviteCode, reason: "unsafe" }), NOW + 1);
  await fileReport(db, "eve", report("group", g.id, { reason: "other" }), NOW + 2);
  await fileReport(db, "bo", report("group", g.id), NOW + 3);
  assert.deepEqual(reports().map(r => [r.reporter_id, r.reason]), [["dee", "unsafe"], ["eve", "other"], ["bo", "abuse"]], "by its invite, as someone who asked to join, and from inside it");
});

test("a household or a message is reported from inside its group, and never your own", async t => {
  const { db, g, reports, rows, say } = setUp(t);
  const hello = await say("ada", "Bring your own bowls,\nor else");
  const mine = await say("bo", "Will do");
  await fileReport(db, "bo", report("member", g.id, { targetId: "cy", reason: "other", note: "Never turns up" }), NOW);
  await fileReport(db, "cy", report("member", g.id, { targetId: "bo" }), NOW + 1);
  await fileReport(db, "bo", report("message", g.id, { targetId: hello.id }), NOW + 2);
  assert.deepEqual(reports().map(r => [r.kind, r.target_id, r.reporter_id]), [["member", "cy", "bo"], ["member", "bo", "cy"], ["message", hello.id, "bo"]]);
  // What it was about, as it stood: the household by the name it goes by now, the message as it was said.
  assert.deepEqual(rows("SELECT snapshot FROM reports ORDER BY at").map(r => JSON.parse(r.snapshot)), [
    { group: "Supper", name: "Cy" }, { group: "Supper", name: "Bo & Co" },
    { group: "Supper", name: "Ada", by: "ada", text: "Bring your own bowls,\nor else", at: hello.at },
  ]);
  // Never a food note, an address or a way to pay: a report copies no more than it needs.
  const kept = JSON.stringify(rows("SELECT * FROM reports"));
  for (const privateThing of ["adrenaline", "No nuts", "42 Private Road", "monzo", "51.54"]) assert.ok(!kept.includes(privateThing), privateThing);

  const said = (who, kind, more) => refused(fileReport(db, who, report(kind, g.id, more), NOW));
  assert.deepEqual(await said("bo", "member", { targetId: "bo" }), [422, "That’s your own household."]);
  assert.deepEqual(await said("bo", "message", { targetId: mine.id }), [422, "That’s your own message."]);
  assert.deepEqual(await said("bo", "member", {}), [422, "Choose the household to report."]);
  assert.deepEqual(await said("bo", "message", {}), [422, "Choose the message to report."]);
  assert.deepEqual(await said("bo", "member", { targetId: "dee" }), [404, "That household isn’t in this group any more."]);
  assert.deepEqual(await said("bo", "member", { targetId: "eve" }), [404, "That household isn’t in this group any more."], "someone only asking to join isn't in it");
  assert.deepEqual(await said("bo", "message", { targetId: "no-such-message" }), [404, "That message has gone."]);
  // Outside the group, nothing says whether a household, a message or the group itself is there.
  for (const who of ["dee", "eve"]) {
    assert.deepEqual(await said(who, "member", { targetId: "bo" }), [403, "Join this group first."], who);
    assert.deepEqual(await said(who, "message", { targetId: hello.id }), [403, "Join this group first."], who);
  }
  assert.deepEqual(await refused(fileReport(db, "bo", report("member", "11111111-1111-4111-8111-111111111111", { targetId: "cy" }), NOW)), [403, "Join this group first."]);
  assert.equal(reports().length, 3, "and nothing was kept of any of that");
});

test("a message in another group's chat is not this group's to report, and a closed group takes no reports", async t => {
  const { sqlite, db, g, reports, say } = setUp(t);
  const hello = await say("ada", "Hello");
  const other = { ...createGroup("ada", ada, settings({ name: "Other" })) };
  sqlite.prepare("INSERT INTO groups (id,data,version) VALUES (?,?,1)").run(other.id, JSON.stringify(other));
  assert.deepEqual(await refused(fileReport(db, "ada", report("message", other.id, { targetId: hello.id }), NOW)), [404, "That message has gone."]);
  sqlite.prepare("UPDATE groups SET data=json_set(data, '$.closed', json('{\"at\":1,\"by\":\"ada\"}'), '$.listed', json('false')), listing=NULL WHERE id=?").run(g.id);
  assert.deepEqual(await refused(fileReport(db, "bo", report("message", g.id, { targetId: hello.id }), NOW)), [410, "This group has closed."]);
  assert.deepEqual(await refused(fileReport(db, "bo", report("member", g.id, { targetId: "cy" }), NOW)), [410, "This group has closed."]);
  assert.deepEqual(await refused(fileReport(db, "bo", report("group", g.id, { invite: g.inviteCode }), NOW)), [404, "Group not found."]);
  assert.deepEqual(reports(), []);
});

test("one open report per reporter and thing: again changes its words, and nothing about the group changes or is told", async t => {
  const { db, g, reports, rows, say, column } = setUp(t);
  const hello = await say("ada", "Hello");
  const before = { data: column("data"), version: column("version"), listing: column("listing"), notices: rows("SELECT * FROM notices"), messages: rows("SELECT * FROM messages") };
  await fileReport(db, "bo", report("message", g.id, { targetId: hello.id, reason: "spam" }), NOW);
  await fileReport(db, "bo", report("message", g.id, { targetId: hello.id, reason: "abuse", note: "On reflection" }), NOW + 5);
  await fileReport(db, "bo", report("message", g.id, { targetId: hello.id, reason: "abuse" }), NOW + 9);
  await fileReport(db, "cy", report("message", g.id, { targetId: hello.id, reason: "other" }), NOW + 10);
  await fileReport(db, "bo", report("group", g.id), NOW + 11);
  assert.deepEqual(reports().map(r => [r.kind, r.reporter_id, r.reason, r.note]), [["message", "bo", "abuse", ""], ["message", "cy", "other", ""], ["group", "bo", "abuse", ""]]);
  assert.deepEqual(rows("SELECT at FROM reports WHERE reporter_id='bo' AND kind='message'"), [{ at: NOW }], "it is still the report it was");
  assert.deepEqual({ data: column("data"), version: column("version"), listing: column("listing"), notices: rows("SELECT * FROM notices"), messages: rows("SELECT * FROM messages") }, before,
    "the group, its chat and what anyone is told are exactly as they were");
  // Once theirs is closed, the same thing can be reported afresh.
  await dismissReport(db, (await listReports(db))[0].id, NOW + 20);
  await fileReport(db, "bo", report("message", g.id, { targetId: hello.id, reason: "spam" }), NOW + 30);
  assert.deepEqual(rows("SELECT reason, resolved FROM reports WHERE reporter_id='bo' AND kind='message' ORDER BY at"), [{ reason: "abuse", resolved: NOW + 20 }, { reason: "spam", resolved: null }]);
});

test("someone's own reports come back with their data, and stay without them when their account goes", async t => {
  const { db, g, rows, say } = setUp(t);
  const hello = await say("ada", "Hello there");
  await fileReport(db, "bo", report("message", g.id, { targetId: hello.id, note: "Bo's words" }), NOW);
  await fileReport(db, "cy", report("message", g.id, { targetId: hello.id, note: "Cy's words" }), NOW + 1);
  await fileReport(db, "bo", report("group", g.id, { reason: "spam" }), NOW + 2);
  await dismissReport(db, (await listReports(db))[2].id, NOW + 3);
  assert.deepEqual(await ownReports(db, "bo"), [
    { kind: "message", groupId: g.id, group: "Supper", reason: "abuse", note: "Bo's words", at: NOW, resolved: null, outcome: null },
    { kind: "group", groupId: g.id, group: "Supper", reason: "spam", note: "", at: NOW + 2, resolved: NOW + 3, outcome: "dismissed" },
  ]);
  assert.ok(!JSON.stringify(await ownReports(db, "bo")).includes("Hello there"), "never what a report quoted of someone else");
  assert.deepEqual(await ownReports(db, "ada"), [], "and never a report someone made about them");

  // Both of them delete their accounts: two reports of one thing, each now nobody's, and neither in the other's way.
  await db.batch([forgetReporter(db, "bo")]);
  await db.batch([forgetReporter(db, "cy")]);
  assert.deepEqual(rows("SELECT kind, reporter_id, note, reason, resolved FROM reports ORDER BY at"), [
    { kind: "message", reporter_id: null, note: "", reason: "abuse", resolved: null }, { kind: "message", reporter_id: null, note: "", reason: "abuse", resolved: null },
    { kind: "group", reporter_id: null, note: "", reason: "spam", resolved: NOW + 3 },
  ]);
  assert.deepEqual([await ownReports(db, "bo"), await ownReports(db, "cy")], [[], []]);
  assert.equal((await listReports(db)).length, 2, "what was reported is still there to be dealt with");
  assert.equal((await showReport(db, (await listReports(db))[0].id)).about.text, "Hello there");
});

test("the operator's key is made once, the first time anyone asks, and nothing else opens the door", async t => {
  const { db, rows } = setUp(t);
  assert.deepEqual(rows("SELECT * FROM operator_key"), [], "there is none until it is needed");
  assert.equal(await isOperator(db, ""), false);
  const [{ id, key, made }] = rows("SELECT * FROM operator_key");
  assert.deepEqual([id, made], [1, NOW]);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.deepEqual(await Promise.all([operatorKey(db), operatorKey(db), operatorKey(db)]), [key, key, key], "and it is the same from then on, whoever asks at once");
  assert.equal(await isOperator(db, key), true);
  for (const guess of ["", " ", key.slice(0, 63), key + "0", key.toUpperCase(), "0".repeat(64), "undefined", "null"]) assert.equal(await isOperator(db, guess), false, guess);
  assert.equal(rows("SELECT * FROM operator_key").length, 1);
  // Another deployment's key is its own.
  const other = migrated();
  assert.notEqual(await operatorKey(other.db), key);
  assert.throws(() => other.sqlite.prepare("INSERT INTO operator_key (id,key,made) VALUES (2,'x',1)").run(), /CHECK constraint failed: operator_key_one/);
});

test("the operator lists what is open, oldest first, and looks at one with what it is about as that stands now", async t => {
  const { db, g, say, save } = setUp(t);
  const hello = await say("bo", "You’ll regret this,\nall of you");
  await fileReport(db, "cy", report("message", g.id, { targetId: hello.id, note: "Second time this week" }), NOW);
  await fileReport(db, "ada", report("message", g.id, { targetId: hello.id, reason: "other" }), NOW + 1);
  await fileReport(db, "dee", report("group", g.id, { reason: "spam" }), NOW + 2);
  await fileReport(db, "ada", report("member", g.id, { targetId: "bo", reason: "unsafe" }), NOW + 3);
  const listed = await listReports(db);
  assert.deepEqual(listed.map(r => [r.kind, r.reporter, r.reason, r.targetId]), [["message", "cy", "abuse", hello.id], ["message", "ada", "other", hello.id], ["group", "dee", "spam", ""], ["member", "ada", "unsafe", "bo"]]);
  assert.deepEqual(listed[0], { id: listed[0].id, kind: "message", groupId: g.id, targetId: hello.id, reporter: "cy", reason: "abuse", note: "Second time this week", at: NOW, resolved: null, outcome: null,
    about: { group: "Supper", name: "Bo", by: "bo", text: "You’ll regret this,\nall of you", at: hello.at } });

  // By its id, or by enough of the start of it to be the only one.
  const whole = await showReport(db, listed[0].id);
  assert.deepEqual(await showReport(db, listed[0].id.slice(0, 13).toUpperCase()), whole);
  assert.deepEqual(whole.now, {
    group: { name: "Supper", description: "Big pots, small kitchen.", area: "Camden", listed: true, held: false, closed: false, households: 3, owner: "ada" },
    household: { id: "bo", email: "bo@example.test", name: "Bo & Co", diners: [{ name: "Bo", diet: "No nuts: carries an adrenaline pen" }], payNote: "monzo.me/bo", inGroup: true, owner: false },
    message: true, reporterEmail: "cy@example.test", others: 1,
  });
  assert.deepEqual((await showReport(db, listed[2].id)).now, { group: whole.now.group, household: null, message: null, reporterEmail: "dee@example.test", others: 0 });
  const member = await showReport(db, listed[3].id);
  assert.deepEqual([member.now.household.id, member.now.household.inGroup, member.now.message, member.now.others], ["bo", true, null, 0]);
  assert.deepEqual(await refused(showReport(db, "zz")), [400, "Name a report by its id, or the first few characters of it."]);
  assert.deepEqual(await refused(showReport(db, "%%%%")), [400, "Name a report by its id, or the first few characters of it."]);
  assert.deepEqual(await refused(showReport(db, "00000000-dead")), [404, "No report with that id."]);

  // Things move on: the message goes, Bo's household is made a host, and the reports still read.
  await removeMessage(db, hello.id, NOW + 10);
  await save("ada", "member.role", { userId: "bo", role: "host" });
  const later = await showReport(db, listed[3].id);
  assert.deepEqual([later.resolved, later.now.household.inGroup, later.about], [null, true, { group: "Supper", name: "Bo & Co" }]);
  assert.deepEqual((await listReports(db)).map(r => r.kind), ["group", "member"]);
  const closed = (await listReports(db, true)).filter(r => r.resolved);
  assert.deepEqual(closed.map(r => [r.kind, r.outcome, r.resolved, r.about.text]), [["message", "message deleted", NOW + 10, hello.text], ["message", "message deleted", NOW + 10, hello.text]]);
  assert.equal((await showReport(db, closed[0].id)).now.message, false);
});

test("two reports whose ids start alike need more of the id", async t => {
  const { sqlite, db, g } = setUp(t);
  for (const id of ["abcd1111-0000-4000-8000-000000000001", "abcd2222-0000-4000-8000-000000000002"]) {
    sqlite.prepare("INSERT INTO reports (id,kind,group_id,target_id,reporter_id,reason,note,snapshot,at) VALUES (?,?,?,?,?,?,?,?,?)").run(id, "group", g.id, "", id, "spam", "", "{\"group\":\"Supper\"}", NOW);
  }
  assert.deepEqual(await refused(showReport(db, "abcd")), [409, "More than one report starts like that. Give more of its id."]);
  assert.equal((await showReport(db, "abcd1")).id, "abcd1111-0000-4000-8000-000000000001");
  assert.equal((await dismissReport(db, "ABCD2", NOW)).id, "abcd2222-0000-4000-8000-000000000002");
});

test("deleting a message takes it out of the chat and out of what anyone is still to be told, and closes its reports", async t => {
  const { db, g, rows, say, reports } = setUp(t);
  const bad = await say("bo", "You’ll regret this"), fine = await say("ada", "See you Thursday"), also = await say("bo", "You’ll regret this");
  await fileReport(db, "cy", report("message", g.id, { targetId: bad.id }), NOW);
  await fileReport(db, "ada", report("message", g.id, { targetId: bad.id, reason: "other" }), NOW + 1);
  await fileReport(db, "cy", report("message", g.id, { targetId: also.id }), NOW + 2);
  await fileReport(db, "cy", report("member", g.id, { targetId: "bo" }), NOW + 3);
  assert.equal(rows("SELECT * FROM notices WHERE kind='chat'").length, 6, "two others hear of each message");

  assert.deepEqual(await removeMessage(db, bad.id, NOW + 10), { deleted: true, groupId: g.id, resolved: 2 });
  assert.deepEqual(rows("SELECT id FROM messages ORDER BY at"), [{ id: fine.id }, { id: also.id }], "that message, and no other saying the same");
  assert.deepEqual(rows("SELECT account_id, json_extract(payload, '$.text') AS text, created FROM notices WHERE kind='chat' ORDER BY created, account_id"), [
    { account_id: "bo", text: "See you Thursday", created: fine.at }, { account_id: "cy", text: "See you Thursday", created: fine.at },
    { account_id: "ada", text: "You’ll regret this", created: also.at }, { account_id: "cy", text: "You’ll regret this", created: also.at },
  ]);
  assert.deepEqual(reports().map(r => [r.kind, r.target_id, r.resolved, r.outcome]), [
    ["message", bad.id, NOW + 10, "message deleted"], ["message", bad.id, NOW + 10, "message deleted"], ["message", also.id, null, null], ["member", "bo", null, null],
  ]);
  // Asked again, or of one a group's chat has since let go of: nothing to delete, and nothing left open about it.
  assert.deepEqual(await refused(removeMessage(db, bad.id, NOW + 11)), [404, "No message with that id."]);
  await db.prepare("DELETE FROM messages WHERE id=?").bind(also.id).run();
  assert.deepEqual(await removeMessage(db, also.id, NOW + 12), { deleted: false, groupId: null, resolved: 1 });
  assert.deepEqual(reports().map(r => r.outcome), ["message deleted", "message deleted", "message already gone", null]);
  assert.deepEqual(await refused(removeMessage(db, "no-such-message", NOW)), [404, "No message with that id."]);
});

test("a group taken off the map leaves the Find screen at once and stays off, whatever its hosts choose, until the hold is lifted", async t => {
  const { db, g, stored, column, save, reports } = setUp(t);
  await fileReport(db, "dee", report("group", g.id, { reason: "spam" }), NOW);
  await fileReport(db, "bo", report("group", g.id), NOW + 1);
  await fileReport(db, "bo", report("member", g.id, { targetId: "cy" }), NOW + 2);
  assert.deepEqual((await findGroups(db, "dee", null)).listings.map(l => l.name), ["Supper"]);
  const version = column("version");

  assert.deepEqual(await unlistGroup(db, g.id, NOW + 10), { name: "Supper", resolved: 2 });
  assert.deepEqual([stored().listed, stored().mapHold, column("listing"), column("listed"), column("version")], [false, { at: NOW + 10 }, null, 0, version + 1]);
  assert.deepEqual((await findGroups(db, "dee", null)).listings, [], "nobody outside it finds it");
  assert.deepEqual((await findGroups(db, "bo", null)).groups.map(s => s.group.name), ["Supper"], "and everyone in it still has it");
  assert.deepEqual(reports().map(r => [r.kind, r.resolved, r.outcome]), [["group", NOW + 10, "taken off the map"], ["group", NOW + 10, "taken off the map"], ["member", null, null]]);
  // Everything else about it carries on: only listing it again is refused, for its owner as for any host.
  assert.equal((await save("ada", "group.update", { description: "Still cooking" })).description, "Still cooking");
  assert.throws(() => run(stored(), "ada", "group.update", { listed: true }), /chow has taken this group off the map, so it can’t go back on for now/);
  assert.throws(() => run(stored(), "ada", "group.update", { listed: true, description: "Please" }), /off the map/);
  assert.equal((await save("ada", "group.update", { listed: false, accepting: false })).accepting, false);
  assert.deepEqual(await refused(fileReport(db, "dee", report("group", g.id), NOW + 11)), [404, "Group not found."], "off the map, it is no longer a stranger's to see or report");

  // Done again it is still held from the first time; lifted, its hosts list it again themselves.
  assert.deepEqual(await unlistGroup(db, g.id, NOW + 20), { name: "Supper", resolved: 0 });
  assert.deepEqual(stored().mapHold, { at: NOW + 10 });
  assert.deepEqual(await relistGroup(db, g.id), { name: "Supper", held: true });
  assert.deepEqual([stored().mapHold, stored().listed, column("listing")], [undefined, false, null], "the hold goes; the group stays off until a host says otherwise");
  assert.deepEqual(await relistGroup(db, g.id), { name: "Supper", held: false });
  assert.equal((await save("ada", "group.update", { listed: true })).listed, true);
  assert.deepEqual((await findGroups(db, "dee", null)).listings.map(l => l.name), ["Supper"]);
  assert.deepEqual(await refused(unlistGroup(db, "11111111-1111-4111-8111-111111111111", NOW)), [404, "No group with that id."]);
});

test("a group that has closed is off the map already", async t => {
  const { sqlite, db, g } = setUp(t);
  sqlite.prepare("UPDATE groups SET data=json_set(data, '$.closed', json('{\"at\":1,\"by\":\"ada\"}'), '$.listed', json('false')), listing=NULL WHERE id=?").run(g.id);
  assert.deepEqual(await refused(unlistGroup(db, g.id, NOW)), [410, "This group has closed, so it is off the map already."]);
  assert.deepEqual(await refused(removeHousehold(db, g.id, "bo", NOW)), [410, "This group has closed."]);
});

test("a household the operator removes goes as one a host removes anyway, with what was owed written off by chow", async t => {
  const { db, g, stored, rows, reports, column, save } = setUp(t);
  const lines = (group) => ledger(group, W1).map(l => `${l.from}->${l.to} ${l.cents}`).sort();
  assert.deepEqual(lines(g), ["bo->ada 500", "bo->cy 500"]);
  await fileReport(db, "cy", report("member", g.id, { targetId: "bo" }), NOW);
  await fileReport(db, "ada", report("member", g.id, { targetId: "bo", reason: "unsafe" }), NOW + 1);
  await fileReport(db, "bo", report("member", g.id, { targetId: "cy", reason: "other" }), NOW + 2);
  const version = column("version");

  assert.deepEqual(await removeHousehold(db, g.id, "bo", NOW + 10), { name: "Bo", group: "Supper", resolved: 2 });
  const after = stored();
  assert.deepEqual(after.members.map(m => m.userId), ["ada", "cy"]);
  assert.equal(column("version"), version + 1);
  assert.deepEqual(rows("SELECT account_id FROM group_people WHERE group_id=? AND kind='member' ORDER BY account_id", g.id), [{ account_id: "ada" }, { account_id: "cy" }], "the index of who is in follows");
  // The week under way keeps their spot and its lines, each marked paid as written off: by chow, who owes nobody.
  assert.deepEqual(lines(after), ["bo->ada 500", "bo->cy 500"]);
  assert.deepEqual(after.payments.map(p => [p.key, p.cents, p.sent, p.received, p.writtenOff]).sort(),
    [[`${W1}|bo|ada`, 500, true, true, { by: OPERATOR, at: NOW + 10 }], [`${W1}|bo|cy`, 500, true, true, { by: OPERATOR, at: NOW + 10 }]]);
  assert.ok(!changesTransfer(after, after), "the group agrees with its own marks");
  assert.equal(ledgerWeeks(after).flatMap(w => ledger(after, w)).filter(l => !l.received).length, 0);
  // Whoever went is told, and told whose doing it was; nobody else is told anything.
  const told = rows("SELECT account_id, kind, group_id, payload FROM notices WHERE kind<>'chat'");
  assert.deepEqual(told, [{ account_id: "bo", kind: "removed", group_id: g.id, payload: JSON.stringify({ group: "Supper", by: "chow" }) }]);
  assert.deepEqual(noticeWords({ kind: "removed", payload: JSON.parse(told[0].payload) }),
    { subject: "You’ve been removed from Supper", body: "chow removed your household from Supper. Anything still owed with you on it was marked paid." });
  assert.match(noticeWords({ kind: "removed", payload: { group: "Supper" } }).body, /^A host removed your household from Supper\./, "a host's removal still says so");
  assert.deepEqual(reports().map(r => [r.target_id, r.resolved, r.outcome]), [["bo", NOW + 10, "household removed"], ["bo", NOW + 10, "household removed"], ["cy", null, null]],
    "the reports about them are closed; the one they made stays open");
  // And the group goes on working.
  assert.equal((await save("ada", "group.update", { description: "On we go" })).description, "On we go");
  assert.deepEqual(await refused(removeHousehold(db, g.id, "bo", NOW + 11)), [404, "That household isn’t in this group."]);
  assert.deepEqual(await refused(removeHousehold(db, g.id, "dee", NOW + 11)), [404, "That household isn’t in this group."]);
  assert.deepEqual(await refused(removeHousehold(db, "11111111-1111-4111-8111-111111111111", "bo", NOW)), [404, "No group with that id."]);
});

test("a cook the operator removes leaves their coming night waiting for a replacement, and the owner can't be removed at all", async t => {
  const { db, g, stored, rows, say } = setUp(t);
  // Friday's dinner is Cy's too, with Ada booked for it.
  at(t, "2030-01-10");
  let next = cook(stored(), "cy", "2030-01-11");
  next = run(next, "ada", "rsvp.set", { mealId: next.dinners.find(d => d.date === "2030-01-11").id, mode: "table", dinerIds: ["d-ada"] });
  await db.batch([updateGroup(db, next, 1)]);
  await say("cy", "I’ll bring pudding");

  assert.deepEqual(await refused(removeHousehold(db, g.id, "ada", NOW)), [409, "Ada owns this group, and a group is its owner’s until they hand it over. Take it off the map instead."]);
  await removeHousehold(db, g.id, "cy", NOW + 10);
  const after = stored(), friday = after.dinners.find(d => d.date === "2030-01-11");
  assert.deepEqual(after.members.map(m => m.userId), ["ada", "bo"]);
  assert.deepEqual([friday.cookId, friday.replacing.from, Object.keys(friday.rsvps)], ["", "cy", ["ada"]], "nobody cooks it yet, and Ada's plate is kept for whoever does");
  assert.deepEqual(rows("SELECT account_id, kind FROM notices WHERE kind<>'chat' ORDER BY kind, account_id").filter(n => n.kind === "removed" || n.kind === "givenUp"),
    [{ account_id: "ada", kind: "givenUp" }, { account_id: "cy", kind: "removed" }]);
  assert.equal(rows("SELECT COUNT(*) AS n FROM messages")[0].n, 1, "what they said stays, for the operator to delete or leave");
  // A host goes as readily as a member: the operator is nobody's host to answer to.
  assert.equal(removeByOperator(run(after, "ada", "member.role", { userId: "bo", role: "host" }), "bo", NOW).members.length, 1);
});

test("a change landing as the operator's is saved is not lost: theirs is made again on the group as it then stands", async t => {
  const { db, g, stored, save } = setUp(t);
  let raced = 0;
  const racing = { ...db, batch: async (statements) => {
    if (!raced++ && statements.some(s => /UPDATE groups SET data=/.test(s.sql))) await save("ada", "group.update", { description: "Changed meanwhile" });
    return db.batch(statements);
  } };
  assert.deepEqual(await unlistGroup(racing, g.id, NOW), { name: "Supper", resolved: 0 });
  assert.deepEqual([stored().description, stored().listed, stored().mapHold], ["Changed meanwhile", false, { at: NOW }]);
  raced = 0;
  await removeHousehold(racing, g.id, "bo", NOW + 1);
  assert.deepEqual(stored().members.map(m => m.userId), ["ada", "cy"]);
  const told = db.prepare("SELECT COUNT(*) AS n FROM notices WHERE kind='removed'");
  assert.equal((await told.first()).n, 1, "and whoever went is told once, by the save that landed");
});

test("a report dismissed is closed with nothing done, and ones dealt with long ago are let go as others are", async t => {
  const { db, g, reports, rows, say } = setUp(t);
  const hello = await say("ada", "Hello");
  await fileReport(db, "bo", report("message", g.id, { targetId: hello.id }), NOW);
  await fileReport(db, "bo", report("group", g.id), NOW + 1);
  await fileReport(db, "cy", report("group", g.id), NOW + 2);
  const [first, second] = await listReports(db);
  const closed = await dismissReport(db, first.id.slice(0, 8), NOW + 10);
  assert.deepEqual([closed.id, closed.resolved, closed.outcome], [first.id, NOW + 10, "dismissed"]);
  assert.deepEqual(await refused(dismissReport(db, first.id, NOW + 11)), [409, "That report is closed already."]);
  assert.deepEqual(reports().map(r => [r.kind, r.reporter_id, r.resolved, r.outcome]), [["message", "bo", NOW + 10, "dismissed"], ["group", "bo", null, null], ["group", "cy", null, null]],
    "only that one: someone else's report of the same thing is its own");
  assert.equal(rows("SELECT COUNT(*) AS n FROM messages")[0].n, 1, "and nothing was done to what it was about");

  // Kept for a while once dealt with, then gone the next time anything is dealt with. Open ones wait as long as it takes.
  const later = NOW + 10 + REPORTS_KEPT_DAYS * DAY;
  await dismissReport(db, second.id, later);
  assert.equal(reports().length, 3, "to the day, it is still there");
  await unlistGroup(db, g.id, later + 1);
  assert.deepEqual(reports().map(r => [r.kind, r.reporter_id, r.outcome]), [["group", "bo", "dismissed"], ["group", "cy", "taken off the map"]]);
});

test("the door does one named thing at a time, with what it needs and nothing else", async t => {
  const { db, g, say, stored } = setUp(t);
  const hello = await say("bo", "Hello");
  await fileReport(db, "cy", report("message", g.id, { targetId: hello.id }), NOW);
  const listed = await operate(db, { action: "list" }, NOW);
  assert.deepEqual([listed.action, listed.answer.reports.length], ["list", 1]);
  const id = listed.answer.reports[0].id;
  assert.equal((await operate(db, { action: "show", report: id.slice(0, 8) }, NOW)).answer.report.id, id);
  assert.deepEqual((await operate(db, { action: "message.delete", messageId: hello.id }, NOW)).answer, { ok: true, deleted: true, groupId: g.id, resolved: 1 });
  assert.deepEqual((await operate(db, { action: "list" }, NOW)).answer, { reports: [] });
  assert.equal((await operate(db, { action: "list", all: true }, NOW)).answer.reports.length, 1);
  assert.deepEqual((await operate(db, { action: "group.unlist", groupId: g.id }, NOW)).answer, { ok: true, name: "Supper", resolved: 0 });
  assert.deepEqual((await operate(db, { action: "group.relist", groupId: g.id }, NOW)).answer, { ok: true, name: "Supper", held: true });
  assert.deepEqual((await operate(db, { action: "household.remove", groupId: g.id, userId: "bo" }, NOW)).answer, { ok: true, name: "Bo", group: "Supper", resolved: 0 });
  assert.deepEqual(stored().members.map(m => m.userId), ["ada", "cy"]);
  for (const bad of [null, "list", [], {}, { action: "delete-everything" }, { action: "list", all: "yes" }, { action: "list", groupId: g.id }, { action: "show" }, { action: "message.delete" },
    { action: "group.unlist", groupId: "not-a-group" }, { action: "household.remove", groupId: g.id }, { action: "household.remove", groupId: g.id, userId: "cy", writeOff: false },
    { action: "group.close", groupId: g.id }, { action: "member.remove", groupId: g.id, userId: "cy" }]) {
    await assert.rejects(operate(db, bad, NOW), { name: "ZodError" }, JSON.stringify(bad));
  }
  assert.deepEqual(stored().members.map(m => m.userId), ["ada", "cy"]);
});

test("what the operator does is nobody's to ask for through a group's own changes", t => {
  const { g } = setUp(t);
  // Whatever anyone sends as an action, the operator's way of removing is not among a group's changes.
  for (const action of ["operator.remove", "household.remove", "member.remove"]) {
    assert.throws(() => changeGroup(g, "bo", bo, action, { userId: "cy", writeOff: true }), /Unknown action|Only hosts can remove a household/, action);
  }
  assert.throws(() => changeGroup(g, OPERATOR, ada, "member.remove", { userId: "cy", writeOff: true }), /Only accepted members can do this/);
  // A hold is no setting of the group's: its owner can't lift it, or get round it, by naming it.
  const held = { ...g, listed: false, mapHold: { at: 1 } };
  const changed = changeGroup(held, "ada", ada, "group.update", { mapHold: null, description: "Trying" });
  assert.deepEqual([changed.mapHold, changed.listed, changed.description], [{ at: 1 }, false, "Trying"]);
  assert.throws(() => changeGroup(held, "ada", ada, "group.update", { mapHold: null, listed: true }), /off the map/);
  // And a group nobody holds lists and unlists as it always did.
  assert.equal(changeGroup({ ...g, listed: false }, "ada", ada, "group.update", { listed: true }).listed, true);
});

test("a database at 0012 takes 0013 whole: nothing else changes, /api/health finds what it looks for, and reports can be made", async t => {
  const { g } = setUp(t);
  const sqlite = new DatabaseSync(":memory:");
  const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
  const tags = journal.entries.map(e => e.tag);
  assert.deepEqual(tags.slice(12, 14), ["0012_plus", "0013_reports"]);
  const before = tags.filter(tag => tag < "0013");
  for (const tag of before) sqlite.exec(readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8"));
  sqlite.exec("CREATE TABLE schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  for (const tag of before) sqlite.prepare("INSERT INTO schema_migrations VALUES (?, 1)").run(tag);
  sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES ('dee','dee@example.test','x','x',1)").run();
  sqlite.prepare("INSERT INTO groups (id,data,listing,version) VALUES (?,?,?,7)").run(g.id, JSON.stringify(g), listingOf(g));
  const everything = () => sqlite.prepare("SELECT id, data, listing, version, owner_id, listed, closed_at FROM groups").all().map(r => ({ ...r }));
  const made = () => sqlite.prepare("SELECT type, name FROM sqlite_master").all().map(r => `${r.type}:${r.name}`);
  const kept = made(), groups = everything(), people = sqlite.prepare("SELECT * FROM group_people ORDER BY account_id, kind").all().map(r => ({ ...r }));

  // What /api/health looks for, read off the route itself, as tests/group-store.test.mjs reads it.
  const source = readFileSync(new URL("../app/api/health/route.ts", import.meta.url), "utf8");
  const names = (list) => JSON.parse(new RegExp(`const ${list} = (\\[[^\\]]*\\])`).exec(source)[1]);
  const missing = () => [...names("TABLES").map(n => `table:${n}`), ...names("TRIGGERS").map(n => `trigger:${n}`), ...names("INDEXES").map(n => `index:${n}`)].filter(n => !made().includes(n));
  assert.deepEqual(missing(), ["table:reports", "table:operator_key", "index:reports_once", "index:reports_reporter"], "at 0012 this build is missing exactly what 0013 makes");
  assert.equal(schemaServes("0012_plus", tags.at(-1)), false, "and its schema doesn't serve it: /api/health answers 503 until the migration runs");

  const db = d1(sqlite), done = await migrate(db, { log: () => {} });
  assert.deepEqual(done.applied, tags.filter(tag => tag >= "0013"), "only what it hasn't had runs");
  assert.equal(done.applied[0], "0013_reports");
  const latest = sqlite.prepare("SELECT tag FROM schema_migrations ORDER BY tag DESC LIMIT 1").get().tag;
  assert.deepEqual([latest, schemaServes(latest, tags.at(-1)), schemaServes(latest, "0012_plus")], [tags.at(-1), true, true],
    "recorded, as /api/health reads it; and a build rolled back to 0012 is still served by it");
  assert.deepEqual(missing(), []);
  assert.deepEqual((await migrate(db, { log: () => {} })).applied, [], "and it runs once");
  // What the migrations after 0013 make is theirs to say: each has a test of its own.
  const since = tags.filter(tag => tag > "0013_reports").map(tag => readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8")).join("\n");
  assert.deepEqual(made().filter(n => !kept.includes(n) && !n.includes("sqlite_autoindex") && !since.includes(`\`${n.split(":")[1]}\``)).sort(),
    ["index:reports_once", "index:reports_reporter", "table:operator_key", "table:reports"], "nothing else is made");
  assert.deepEqual(everything(), groups, "every group is exactly as it was: its document, listing and version");
  assert.deepEqual(sqlite.prepare("SELECT * FROM group_people ORDER BY account_id, kind").all().map(r => ({ ...r })), people);
  assert.deepEqual([sqlite.prepare("SELECT * FROM reports").all(), sqlite.prepare("SELECT * FROM operator_key").all()], [[], []], "nothing had been reported before, and there is no key until it's needed");

  const columns = (table) => sqlite.prepare(`SELECT name, type, "notnull" AS required, pk FROM pragma_table_info('${table}')`).all().map(r => ({ ...r }));
  assert.deepEqual(columns("reports"), [
    { name: "id", type: "TEXT", required: 1, pk: 1 }, { name: "kind", type: "TEXT", required: 1, pk: 0 }, { name: "group_id", type: "TEXT", required: 1, pk: 0 },
    { name: "target_id", type: "TEXT", required: 1, pk: 0 }, { name: "reporter_id", type: "TEXT", required: 0, pk: 0 }, { name: "reason", type: "TEXT", required: 1, pk: 0 },
    { name: "note", type: "TEXT", required: 1, pk: 0 }, { name: "snapshot", type: "TEXT", required: 1, pk: 0 }, { name: "at", type: "INTEGER", required: 1, pk: 0 },
    { name: "resolved", type: "INTEGER", required: 0, pk: 0 }, { name: "outcome", type: "TEXT", required: 0, pk: 0 },
  ]);
  assert.deepEqual(columns("operator_key"), [{ name: "id", type: "INTEGER", required: 1, pk: 1 }, { name: "key", type: "TEXT", required: 1, pk: 0 }, { name: "made", type: "INTEGER", required: 1, pk: 0 }]);
  // And it works: a report is taken, kept to one, found by who made it through the index, and the door has its key.
  await fileReport(db, "dee", report("group", g.id), NOW);
  await fileReport(db, "dee", report("group", g.id, { reason: "spam" }), NOW + 1);
  assert.deepEqual((await listReports(db)).map(r => [r.reporter, r.reason]), [["dee", "spam"]]);
  assert.equal(sqlite.prepare("EXPLAIN QUERY PLAN SELECT * FROM reports WHERE reporter_id='dee'").all().some(r => /reports_reporter|reports_once/.test(r.detail)), true, "an account's own reports are found by index");
  assert.equal(await isOperator(db, await operatorKey(db)), true);
});
