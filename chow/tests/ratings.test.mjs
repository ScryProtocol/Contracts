import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { changeGroup, createGroup, listingOf, privateGroup, publicGroup } from "../app/lib/domain.ts";
import { changeDemoGroups, readDemoGroups, saveDemoGroups, withDemoGroups } from "../app/lib/demo-groups.ts";
import { findGroups, updateGroup } from "../app/lib/group-store.ts";
import { NO_RATING, RATING_SCORES, canRate, forgetRatings, groupRatings, isScore, memberGroup, ownRatings, rateMeal, ratingProblem, shownRating } from "../app/lib/ratings.ts";
import { schemaServes } from "../app/lib/schema-version.ts";
import { migrate } from "../scripts/worker-host.mjs";
import { d1, migrated } from "./d1-sqlite.mjs";

// What households make of a dinner once it has happened (app/lib/ratings.ts, used by app/api/ratings, app/api/chow and
// app/api/auth), against the real schema: who can score a dinner; that all anyone is ever given is its count, its
// average once two households have scored, and their own score, never who gave what; that a score given again
// replaces the one before; that the write itself turns away whoever has left, or a group that has closed; that a
// database at 0009 takes 0010 with everything else as it was; and that no listing, invite preview or group document
// ever carries a score.

const profile = (id, name, color = "yolk") => ({ name, color, diners: [{ id: `d-${id}`, name, diet: "" }] });
const ada = profile("ada", "Ada"), bo = profile("bo", "Bo", "ube"), dee = profile("dee", "Dee", "soda"), eve = profile("eve", "Eve"), fay = profile("fay", "Fay");
const cy = { name: "Cy & Di", color: "matcha", diners: [{ id: "d-cy", name: "Cy", diet: "" }, { id: "d-di", name: "Di", diet: "" }] };
const PEOPLE = { "u-ada": ada, "u-bo": bo, "u-cy": cy, "u-dee": dee, "u-eve": eve, "u-fay": fay };
const settings = (patch = {}) => ({
  name: "Supper", description: "Dinner together", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
});
const run = (g, who, action, data = {}, applicant) => changeGroup(g, who, PEOPLE[who], action, data, applicant);
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
const TUE = "2030-01-01", WED = "2030-01-02", THU = "2030-01-03";

/**
 * A group Ada owns with five more households in it, all taking part as cooks, and one dinner: Ada's, on Wednesday the
 * 2nd. Bo and Dee ate at the table, Cy and Di picked up, Eve skipped and Fay never answered. Made on Tuesday the 1st
 * through the rules themselves; the clock is left there, so each test moves it on to when its dinner has happened.
 */
function supper(t, patch = {}) {
  at(t, TUE);
  let g = createGroup("u-ada", ada, settings(patch));
  for (const id of ["u-bo", "u-cy", "u-dee", "u-eve", "u-fay"]) {
    g = run(g, id, "group.request", { inviteCode: g.inviteCode, joiningRole: "cook" });
    g = run(g, "u-ada", "request.approve", { userId: id }, PEOPLE[id]);
  }
  g = run(g, "u-ada", "meal.save", { date: WED, menu: "Dal", ingredients: "Lentils", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
  const mealId = g.dinners[0].id;
  g = run(g, "u-bo", "rsvp.set", { mealId, mode: "table", dinerIds: ["d-bo"] });
  g = run(g, "u-cy", "rsvp.set", { mealId, mode: "pickup", dinerIds: ["d-cy", "d-di"] });
  g = run(g, "u-dee", "rsvp.set", { mealId, mode: "table", dinerIds: ["d-dee"] });
  g = run(g, "u-eve", "rsvp.set", { mealId, mode: "skip", dinerIds: [] });
  return { g, mealId };
}
/** That group saved in a database with every migration, the day after its dinner. */
function setUp(t, patch = {}) {
  const { g, mealId } = supper(t, patch);
  const { sqlite, db } = migrated();
  sqlite.prepare("INSERT INTO groups (id,data,listing,version) VALUES (?,?,?,1)").run(g.id, JSON.stringify(g), listingOf(g));
  jump(t, THU);
  const row = () => ({ ...sqlite.prepare("SELECT data, version, listing FROM groups WHERE id=?").get(g.id) });
  /** A change saved as the route saves it: compare-and-swap, listing and all. */
  const save = async (who, action, data = {}) => {
    const { data: text, version } = row();
    const next = run(JSON.parse(text), who, action, data);
    const [wrote] = await db.batch([updateGroup(db, next, version)]);
    assert.equal(wrote.results.length, 1, `${action} saved`);
    return next;
  };
  const rows = (sql, ...values) => sqlite.prepare(sql).all(...values).map((r) => ({ ...r }));
  /** What `who` is shown of the dinner's scores, as the bootstrap asks. */
  const shown = async (who) => (await groupRatings(db, [g.id], who)).get(g.id)?.[mealId];
  return { sqlite, db, g, mealId, row, save, rows, shown };
}

test("a dinner is scored by the households booked for it, once it has happened: never its cook, a household that skipped or didn't answer, or anyone outside", t => {
  const { g, mealId } = supper(t);
  // On the night itself it hasn't happened yet, as everywhere else in chow: it has from the day after.
  for (const day of [TUE, WED]) assert.match(ratingProblem(g, mealId, "u-bo", day), /once it has happened/, day);
  assert.equal(ratingProblem(g, mealId, "u-bo", THU), "", "ate at the table");
  assert.equal(ratingProblem(g, mealId, "u-cy", THU), "", "picked up: one score for the household, both of them or not");
  assert.equal(ratingProblem(g, mealId, "u-dee", "2031-06-01"), "", "and long after, too");
  assert.match(ratingProblem(g, mealId, "u-ada", THU), /You cooked this one/);
  assert.match(ratingProblem(g, mealId, "u-eve", THU), /Only households booked/, "skipped");
  assert.match(ratingProblem(g, mealId, "u-fay", THU), /Only households booked/, "never answered");
  assert.equal(ratingProblem(g, mealId, "u-stranger", THU), "Join this group first.");
  assert.equal(ratingProblem(g, "no-such-dinner", "u-bo", THU), "Dinner not found.");
  assert.equal(ratingProblem({ ...g, closed: { at: 1, by: "u-ada" } }, mealId, "u-bo", THU), "This group has closed.");
  // Left the group since: their booking is still on the dinner, but it isn't theirs to score any more.
  assert.equal(ratingProblem({ ...g, members: g.members.filter(m => m.userId !== "u-bo") }, mealId, "u-bo", THU), "Join this group first.");
  // Given up, and nobody took it over before its night: it never happened, whoever was booked.
  const givenUp = { ...g, dinners: [{ ...g.dinners[0], cookId: "", venueId: "", replacing: { from: "u-ada", at: 1 } }] };
  assert.match(ratingProblem(givenUp, mealId, "u-bo", THU), /Nobody cooked this one/);
  // A booking with nobody in it is no booking.
  const empty = { ...g, dinners: [{ ...g.dinners[0], rsvps: { ...g.dinners[0].rsvps, "u-bo": { mode: "table", dinerIds: [] } } }] };
  assert.match(ratingProblem(empty, mealId, "u-bo", THU), /Only households booked/);
  assert.deepEqual(["u-bo", "u-cy", "u-dee", "u-ada", "u-eve", "u-fay"].map(id => canRate(g, mealId, id, THU)), [true, true, true, false, false, false]);
});

test("a score is a whole number from 1 to 10, and the table itself holds to it", async t => {
  const { sqlite, db, g, mealId, rows } = setUp(t);
  assert.deepEqual(RATING_SCORES, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual([1, 10, 0, 11, 7.5, -3, "8", null, NaN, Infinity].map(isScore), [true, true, false, false, false, false, false, false, false, false]);
  for (const bad of [0, 11, 7.5, -1, "8", null, undefined, NaN]) {
    await assert.rejects(rateMeal(db, g.id, mealId, "u-bo", bad), RangeError, String(bad));
  }
  assert.deepEqual(rows("SELECT * FROM meal_ratings"), []);
  // Whatever writes to it, the table takes nothing else (drizzle/0010_ratings.sql).
  const insert = (score) => sqlite.prepare("INSERT INTO meal_ratings (group_id,meal_id,account_id,score,at) VALUES (?,?,?,?,1)").run(g.id, mealId, "u-bo", score);
  for (const bad of [0, 11, -4]) assert.throws(() => insert(bad), /CHECK constraint failed: meal_ratings_score/, String(bad));
  assert.equal(insert(10).changes, 1);
  assert.throws(() => insert(3), /UNIQUE constraint failed/, "and one score a household a dinner");
});

test("nobody is shown an average until two households have scored: with none or one there's only the count, and each household its own score", async t => {
  const { db, g, mealId, rows, shown } = setUp(t);
  assert.deepEqual(NO_RATING, { count: 0, average: null, mine: null });
  assert.equal((await groupRatings(db, [g.id], "u-bo")).size, 0, "nobody has scored anything: there is nothing to send");

  assert.deepEqual(await rateMeal(db, g.id, mealId, "u-bo", 9), { count: 1, average: null, mine: 9 }, "the one who scored is told only what they gave");
  for (const who of ["u-cy", "u-dee", "u-ada", "u-eve", "u-fay"]) {
    assert.deepEqual(await shown(who), { count: 1, average: null, mine: null }, `${who}: one score in, and nothing of what it was`);
    assert.ok(!JSON.stringify(await shown(who)).includes("9"), who);
  }
  assert.deepEqual(await shown("u-bo"), { count: 1, average: null, mine: 9 });

  assert.deepEqual(await rateMeal(db, g.id, mealId, "u-cy", 6), { count: 2, average: 7.5, mine: 6 }, "the second score shows the average");
  assert.deepEqual(await shown("u-bo"), { count: 2, average: 7.5, mine: 9 });
  assert.deepEqual(await shown("u-ada"), { count: 2, average: 7.5, mine: null }, "the cook sees how it went, never who gave what");
  assert.deepEqual(await shown("u-eve"), { count: 2, average: 7.5, mine: null }, "so does everyone else in the group");

  assert.deepEqual(await rateMeal(db, g.id, mealId, "u-dee", 8), { count: 3, average: 7.7, mine: 8 }, "23 over 3, to one decimal place");
  // All that ever leaves the table is those three fields: no account, no household, no list of who has scored.
  const sent = JSON.stringify([...(await groupRatings(db, [g.id], "u-ada")).entries()]);
  assert.deepEqual(JSON.parse(sent), [[g.id, { [mealId]: { count: 3, average: 7.7, mine: null } }]]);
  for (const id of ["u-bo", "u-cy", "u-dee", "d-bo", "d-cy", "account"]) assert.ok(!sent.includes(id), id);
  assert.deepEqual(rows("SELECT account_id, score FROM meal_ratings ORDER BY account_id"),
    [{ account_id: "u-bo", score: 9 }, { account_id: "u-cy", score: 6 }, { account_id: "u-dee", score: 8 }], "who gave what stays in the table");
});

test("an average is to one decimal place, and there is none below two scores", () => {
  assert.deepEqual(shownRating(0, 0, null), { count: 0, average: null, mine: null });
  assert.deepEqual(shownRating(1, 10, 10), { count: 1, average: null, mine: 10 }, "one score is never an average");
  const averages = [[2, 17, 8.5], [2, 20, 10], [2, 2, 1], [3, 25, 8.3], [3, 20, 6.7], [4, 19, 4.8], [6, 49, 8.2], [7, 50, 7.1]];
  for (const [count, total, average] of averages) assert.equal(shownRating(count, total, null).average, average, `${total} over ${count}`);
});

test("a score given again replaces the one before: one row a household a dinner, and the average follows", async t => {
  const { db, g, mealId, rows, shown } = setUp(t);
  await rateMeal(db, g.id, mealId, "u-bo", 9, 1000);
  await rateMeal(db, g.id, mealId, "u-cy", 6, 2000);
  assert.deepEqual(await rateMeal(db, g.id, mealId, "u-bo", 4, 3000), { count: 2, average: 5, mine: 4 }, "still two households, and the average moved");
  assert.deepEqual(rows("SELECT account_id, score, at FROM meal_ratings ORDER BY account_id"), [{ account_id: "u-bo", score: 4, at: 3000 }, { account_id: "u-cy", score: 6, at: 2000 }]);
  assert.deepEqual(await rateMeal(db, g.id, mealId, "u-bo", 4, 4000), { count: 2, average: 5, mine: 4 }, "the same score again changes nothing");
  assert.deepEqual(await shown("u-cy"), { count: 2, average: 5, mine: 6 });
  // Scores for another dinner are that dinner's own.
  assert.deepEqual(await rateMeal(db, g.id, "another-dinner", "u-bo", 10, 5000), { count: 1, average: null, mine: 10 });
  assert.deepEqual(await shown("u-cy"), { count: 2, average: 5, mine: 6 });
});

test("scores are rows of their own: the group's document never holds one, and its version never moves", async t => {
  const { db, g, mealId, row } = setUp(t);
  const before = row();
  await rateMeal(db, g.id, mealId, "u-bo", 9);
  await rateMeal(db, g.id, mealId, "u-cy", 6);
  assert.deepEqual(row(), before, "not a byte of the group, its listing or its version changed");
  assert.ok(!before.data.includes("ratings") && !before.data.includes("score"));
  assert.ok(!("ratings" in (await memberGroup(db, g.id, "u-bo"))), "nor does the document a score is checked against");
  // What a member's screens are sent is the group as it's kept, with what they're shown of its scores set beside it.
  const sent = privateGroup({ ...JSON.parse(before.data), ratings: (await groupRatings(db, [g.id], "u-bo")).get(g.id) }, "u-bo");
  assert.deepEqual(sent.ratings, { [mealId]: { count: 2, average: 7.5, mine: 9 } });
});

test("the write itself asks who's still a member of an open group: someone outside, removed or closed as it lands writes nothing", async t => {
  const { sqlite, db, g, mealId, rows } = setUp(t);
  assert.equal(await rateMeal(db, g.id, mealId, "u-stranger", 9), null, "never a member");
  assert.equal(await rateMeal(db, "00000000-0000-4000-8000-000000000000", mealId, "u-bo", 9), null, "no such group");
  const change = (next) => sqlite.prepare("UPDATE groups SET data=?, version=version+1 WHERE id=?").run(JSON.stringify(next), g.id);
  // Bo is removed just as the score is written: after anything the route read, before the batch.
  const removed = { ...db, batch: async (statements) => { change({ ...g, members: g.members.filter(m => m.userId !== "u-bo") }); return db.batch(statements); } };
  assert.equal(await rateMeal(removed, g.id, mealId, "u-bo", 9), null);
  assert.equal(await rateMeal(db, g.id, mealId, "u-cy", 6) && true, true, "everyone still in it scores as before");
  // And the group closes as Dee's is written.
  const closing = { ...db, batch: async (statements) => { change({ ...g, closed: { at: Date.now(), by: "u-ada" } }); return db.batch(statements); } };
  assert.equal(await rateMeal(closing, g.id, mealId, "u-dee", 8), null);
  assert.equal(await rateMeal(db, g.id, mealId, "u-cy", 2), null, "closed: the score already there stays as it was");
  assert.deepEqual(rows("SELECT account_id, score FROM meal_ratings"), [{ account_id: "u-cy", score: 6 }]);
});

test("the group a score is checked against is found by membership: nobody outside it is given it, and a closed one says so", async t => {
  const { db, g, save } = setUp(t);
  assert.deepEqual(await memberGroup(db, g.id, "u-bo"), g);
  assert.equal(await memberGroup(db, g.id, "u-stranger"), null);
  assert.equal(await memberGroup(db, "00000000-0000-4000-8000-000000000000", "u-bo"), null);
  // Someone who only asked to join is not a member.
  const asker = { ...g, requests: [{ userId: "u-asker", name: "Asker", diners: [], message: "", status: "pending", at: 1 }] };
  await db.batch([updateGroup(db, asker, 1)]);
  assert.equal(await memberGroup(db, g.id, "u-asker"), null);
  const closed = await save("u-ada", "group.close");
  assert.deepEqual((await memberGroup(db, g.id, "u-bo")).closed, closed.closed, "still given, for the route to say it has closed");
});

test("scores are only ever shown to a group's members, which the statement asks itself; a household that leaves keeps its score in the count", async t => {
  const { db, g, mealId, save, shown } = setUp(t);
  await rateMeal(db, g.id, mealId, "u-bo", 9);
  await rateMeal(db, g.id, mealId, "u-cy", 6);
  assert.equal((await groupRatings(db, [g.id], "u-stranger")).size, 0, "asked about a group that isn't theirs: nothing");
  assert.equal((await groupRatings(db, [], "u-bo")).size, 0);
  await save("u-bo", "group.leave");
  assert.equal((await groupRatings(db, [g.id], "u-bo")).size, 0, "gone from the group: shown nothing of it, their own score included");
  assert.deepEqual(await shown("u-cy"), { count: 2, average: 7.5, mine: 6 }, "what they made of the dinner they ate stays part of how it went");
  assert.equal(await rateMeal(db, g.id, mealId, "u-bo", 1), null, "and isn't theirs to change from outside");
  assert.deepEqual(await shown("u-ada"), { count: 2, average: 7.5, mine: null });
});

test("every group an account is in comes back in one answer, however many there are", async t => {
  const { sqlite, db, g, mealId } = setUp(t);
  const others = Array.from({ length: 90 }, (_, i) => ({ ...g, id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, listed: false, inviteCode: `code-${i}` }));
  for (const o of others) sqlite.prepare("INSERT INTO groups (id,data,version) VALUES (?,?,1)").run(o.id, JSON.stringify(o));
  await rateMeal(db, g.id, mealId, "u-bo", 9);
  for (const o of [others[0], others[45], others[89]]) {
    await rateMeal(db, o.id, mealId, "u-bo", 3);
    await rateMeal(db, o.id, mealId, "u-cy", 4);
  }
  const all = await groupRatings(db, [...others.map(o => o.id), g.id], "u-bo");
  assert.deepEqual([...all.keys()].sort(), [others[0].id, others[45].id, others[89].id, g.id].sort(), "only the groups with a scored dinner, past the first batch too");
  assert.deepEqual(all.get(others[89].id), { [mealId]: { count: 2, average: 3.5, mine: 3 } });
  assert.deepEqual(all.get(g.id), { [mealId]: { count: 1, average: null, mine: 9 } });
});

test("no listing, invite preview or shared page ever carries a score: they're made from the group alone", async t => {
  const { db, g, mealId, row } = setUp(t);
  for (const [who, score] of [["u-bo", 9], ["u-cy", 6], ["u-dee", 8]]) await rateMeal(db, g.id, mealId, who, score);
  const scored = (await groupRatings(db, [g.id], "u-bo")).get(g.id);
  assert.deepEqual(scored, { [mealId]: { count: 3, average: 7.7, mine: 9 } });
  const clean = (value, what) => {
    const text = JSON.stringify(value);
    for (const secret of ["ratings", "average", "mine", "7.7", mealId]) assert.ok(!text.includes(secret), `${what}: ${secret}`);
  };
  // Signed out, signed in from outside, and by the invite's link: listings only, as anyone outside sees the group.
  for (const [userId, invite] of [[null, null], ["u-stranger", null], [null, g.inviteCode], ["u-stranger", g.inviteCode]]) {
    const found = await findGroups(db, userId, invite);
    assert.equal(found.listings.length, 1);
    clean(found.listings, `listings for ${userId} with ${invite ? "the invite" : "no invite"}`);
    // The invite brings the group whole, for its preview alone (see GET /api/chow): made by publicGroup, like a listing.
    for (const s of found.groups) clean(publicGroup(s.group, userId ?? undefined), "the invite's preview");
    assert.equal((await groupRatings(db, found.groups.map(s => s.group.id), userId ?? "")).size, 0, "and nobody outside is shown its scores");
  }
  clean(row().listing, "the listing the table keeps");
  // Even handed a group with its scores set beside it, as a member's is, the public projection takes none of them.
  const withScores = { ...g, ratings: scored };
  clean(publicGroup(withScores), "publicGroup");
  clean(publicGroup(withScores, "u-bo"), "publicGroup, for a member");
  clean(listingOf(withScores), "listingOf");
  assert.deepEqual(Object.keys(publicGroup(withScores)).sort(), Object.keys(publicGroup(g)).sort());
});

test("an account's own scores come with its data, and go with the account: nobody else's, and each dinner's count follows", async t => {
  const { db, g, mealId, rows, shown, save } = setUp(t);
  await rateMeal(db, g.id, mealId, "u-bo", 9, 1000);
  await rateMeal(db, g.id, mealId, "u-cy", 6, 2000);
  await rateMeal(db, g.id, mealId, "u-dee", 8, 3000);
  await rateMeal(db, g.id, "gone-dinner", "u-bo", 5, 4000);
  assert.deepEqual(await ownRatings(db, "u-bo"), [
    { groupId: g.id, group: "Supper", mealId, date: WED, menu: "Dal", score: 9, at: 1000 },
    { groupId: g.id, group: "Supper", mealId: "gone-dinner", date: "", menu: "", score: 5, at: 4000 },
  ], "theirs alone, oldest first, each with the dinner it was for");
  assert.deepEqual(await ownRatings(db, "u-ada"), []);
  // A group they've left is still in their own copy: the score was theirs.
  await save("u-cy", "group.leave");
  assert.deepEqual((await ownRatings(db, "u-cy")).map(r => [r.group, r.date, r.score]), [["Supper", WED, 6]]);

  // Deleting the account (see DELETE /api/auth) takes its scores in the same batch as the rest.
  await db.batch([forgetRatings(db, "u-bo")]);
  assert.deepEqual(rows("SELECT account_id FROM meal_ratings ORDER BY account_id"), [{ account_id: "u-cy" }, { account_id: "u-dee" }]);
  assert.deepEqual(await ownRatings(db, "u-bo"), []);
  assert.deepEqual(await shown("u-dee"), { count: 2, average: 7, mine: 8 });
  await db.batch([forgetRatings(db, "u-cy")]);
  assert.deepEqual(await shown("u-dee"), { count: 1, average: null, mine: 8 }, "down to one score: the average goes again");
  assert.deepEqual(await shown("u-ada"), { count: 1, average: null, mine: null });
});

test("a database at 0009 takes 0010 whole: nothing else changes, /api/health finds what it looks for, and scores can be given", async t => {
  const { g, mealId } = supper(t);
  // A database as production has it: every migration to 0009 applied and recorded, with a group in it.
  const sqlite = new DatabaseSync(":memory:");
  const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
  const tags = journal.entries.map(e => e.tag);
  assert.deepEqual(tags.slice(9, 11), ["0009_listing", "0010_ratings"]);
  const before = tags.filter(tag => tag < "0010");
  for (const tag of before) sqlite.exec(readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8"));
  sqlite.exec("CREATE TABLE schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  for (const tag of before) sqlite.prepare("INSERT INTO schema_migrations VALUES (?, 1)").run(tag);
  sqlite.prepare("INSERT INTO groups (id,data,listing,version) VALUES (?,?,?,7)").run(g.id, JSON.stringify(g), listingOf(g));
  const everything = () => sqlite.prepare("SELECT id, data, listing, version, owner_id, listed, closed_at FROM groups").all().map(r => ({ ...r }));
  const made = () => sqlite.prepare("SELECT type, name FROM sqlite_master").all().map(r => `${r.type}:${r.name}`);
  const kept = everything(), people = sqlite.prepare("SELECT * FROM group_people ORDER BY account_id").all().map(r => ({ ...r }));

  // What /api/health looks for, read off the route itself, as tests/group-store.test.mjs reads it.
  const source = readFileSync(new URL("../app/api/health/route.ts", import.meta.url), "utf8");
  const names = (list) => JSON.parse(new RegExp(`const ${list} = (\\[[^\\]]*\\])`).exec(source)[1]);
  const missing = () => [...names("TABLES").map(n => `table:${n}`), ...names("TRIGGERS").map(n => `trigger:${n}`), ...names("INDEXES").map(n => `index:${n}`)].filter(n => !made().includes(n));
  assert.ok(missing().includes("table:meal_ratings") && missing().includes("index:meal_ratings_account"), "at 0009 this build is missing what 0010 makes");
  assert.equal(schemaServes("0009_listing", tags.at(-1)), false, "and its schema doesn't serve it: /api/health answers 503 until the migration runs");

  const db = d1(sqlite), done = await migrate(db, { log: () => {} });
  assert.deepEqual(done.applied, tags.filter(tag => tag >= "0010"), "only what it hasn't had runs");
  assert.equal(done.applied[0], "0010_ratings");
  const latest = sqlite.prepare("SELECT tag FROM schema_migrations ORDER BY tag DESC LIMIT 1").get().tag;
  assert.deepEqual([latest, schemaServes(latest, tags.at(-1)), schemaServes(latest, "0009_listing")], [tags.at(-1), true, true],
    "recorded, as /api/health reads it; and a build rolled back to 0009 is still served by it");
  assert.deepEqual(missing(), []);
  assert.deepEqual((await migrate(db, { log: () => {} })).applied, [], "and it runs once");

  assert.deepEqual(everything(), kept, "every group is exactly as it was: its document, listing and version");
  assert.deepEqual(sqlite.prepare("SELECT * FROM group_people ORDER BY account_id").all().map(r => ({ ...r })), people);
  assert.deepEqual(sqlite.prepare("SELECT * FROM meal_ratings").all(), [], "no dinner had a score before: nothing is filled in");
  const columns = sqlite.prepare("SELECT name, type, \"notnull\" AS required, pk FROM pragma_table_info('meal_ratings')").all().map(r => ({ ...r }));
  assert.deepEqual(columns, [
    { name: "group_id", type: "TEXT", required: 1, pk: 1 }, { name: "meal_id", type: "TEXT", required: 1, pk: 2 }, { name: "account_id", type: "TEXT", required: 1, pk: 3 },
    { name: "score", type: "INTEGER", required: 1, pk: 0 }, { name: "at", type: "INTEGER", required: 1, pk: 0 },
  ], "one row a group, a dinner and an account");
  const plan = sqlite.prepare("EXPLAIN QUERY PLAN SELECT score FROM meal_ratings WHERE account_id=?").all("u-bo").map(r => r.detail).join(" ");
  assert.match(plan, /USING INDEX meal_ratings_account/, "an account's own scores are found by index");

  // The group that was there before can be scored straight away.
  jump(t, THU);
  assert.deepEqual(await rateMeal(db, g.id, mealId, "u-bo", 9), { count: 1, average: null, mine: 9 });
  assert.deepEqual(await rateMeal(db, g.id, mealId, "u-cy", 8), { count: 2, average: 8.5, mine: 8 });
});

/* ---------- practice spaces: a household's own score, kept on its device ---------- */

const PRACTICE = "sample:peckham-potluck";
const deviceStorage = () => {
  const values = new Map();
  return { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
};
const practiceData = (actor, p) => ({ user: { id: actor, name: p.name }, auth: {}, profile: p, listings: [], groups: [], inviteGroup: null });
/** A practice space its household has joined, with a dinner the practice host cooked on Wednesday that they ate at. */
function practice(t) {
  at(t, TUE);
  let groups = changeDemoGroups([], "u-bo", bo, "group.request", { groupId: PRACTICE, joiningRole: "cook" });
  groups = changeDemoGroups(groups, "u-bo", bo, "demo.approve", { groupId: PRACTICE });
  const g = groups[0];
  const dinner = { id: "practice-dinner", date: WED, menu: "Curry", ingredients: "", allergens: "", note: "", cookId: "demo:host", venueId: g.venues[0].id,
    time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6, swapRequested: false, rsvps: { "u-bo": { mode: "table", dinerIds: ["d-bo"] } } };
  return [{ ...g, dinners: [dinner] }];
}

test("a practice dinner is scored by the same rule, and its score stays on the device with the rest of the space", t => {
  let groups = practice(t);
  const rate = (score, mealId = "practice-dinner") => changeDemoGroups(groups, "u-bo", bo, "meal.rate", { groupId: PRACTICE, mealId, score });
  assert.throws(() => rate(8), /once it has happened/, "not before the day after, as in a real group");
  jump(t, THU);
  for (const bad of [0, 11, 7.5, "8", undefined]) assert.throws(() => rate(bad), { name: "ZodError" }, String(bad));
  assert.throws(() => rate(8, "no-such-dinner"), /Dinner not found/);
  groups = rate(8);
  assert.deepEqual(groups[0].ratings, { "practice-dinner": { count: 1, average: null, mine: 8 } }, "the only score there can be: never an average");
  groups = rate(5);
  assert.deepEqual(groups[0].ratings, { "practice-dinner": { count: 1, average: null, mine: 5 } }, "changed, like any score");

  // Saved with the space and read back, and shown to the screens as a real group's scores are.
  const storage = deviceStorage();
  saveDemoGroups(storage, "u-bo", groups);
  assert.deepEqual(readDemoGroups(storage, "u-bo")[0].ratings, groups[0].ratings);
  assert.deepEqual(withDemoGroups(practiceData("u-bo", bo), readDemoGroups(storage, "u-bo")).groups[0].ratings, groups[0].ratings);
  assert.deepEqual(readDemoGroups(storage, "u-someone-else"), [], "and only ever for the account that gave it");
  // Any later change keeps it, as the space is saved whole.
  const later = changeDemoGroups(groups, "u-bo", bo, "chat.send", { groupId: PRACTICE, text: "Lovely curry" });
  assert.deepEqual(later[0].ratings, groups[0].ratings);
  // A space on the device claiming an average, a crowd or a score off the scale isn't one chow saved: none of it loads.
  for (const forged of [{ count: 4, average: 9.5, mine: 5 }, { count: 1, average: 5, mine: 5 }, { count: 1, average: null, mine: 12 }, { count: 1, average: null, mine: null }]) {
    saveDemoGroups(storage, "u-bo", [{ ...groups[0], ratings: { "practice-dinner": forged } }]);
    assert.deepEqual(readDemoGroups(storage, "u-bo"), [], JSON.stringify(forged));
  }
  // Leaving resets the space, its scores with it.
  assert.deepEqual(changeDemoGroups(groups, "u-bo", bo, "group.leave", { groupId: PRACTICE }), []);
});

test("in a practice space you cook yourself there is nobody to score your dinner, and you don't score your own", t => {
  at(t, TUE);
  let groups = changeDemoGroups([], "u-bo", bo, "group.request", { groupId: PRACTICE, joiningRole: "cook" });
  groups = changeDemoGroups(groups, "u-bo", bo, "demo.approve", { groupId: PRACTICE });
  groups = changeDemoGroups(groups, "u-bo", bo, "meal.save", { groupId: PRACTICE, date: WED, menu: "Dal", ingredients: "", allergens: "", note: "",
    venueId: groups[0].venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 });
  jump(t, THU);
  assert.throws(() => changeDemoGroups(groups, "u-bo", bo, "meal.rate", { groupId: PRACTICE, mealId: groups[0].dinners[0].id, score: 10 }), /You cooked this one/);
  assert.equal(withDemoGroups(practiceData("u-bo", bo), groups).groups[0].ratings, undefined, "no scores: the screens show none yet");
});
