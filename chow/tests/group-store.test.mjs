import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { changeGroup, createGroup, listingOf, publicGroup } from "../app/lib/domain.ts";
import { findGroups, insertGroup, keepUp, OWNED_GROUPS, updateGroup, updateProfile } from "../app/lib/group-store.ts";
import { markPlus } from "../app/lib/plus-spots.ts";
import { schemaServes } from "../app/lib/schema-version.ts";
import { migrate } from "../scripts/worker-host.mjs";
import { d1, migrated } from "./d1-sqlite.mjs";

// Groups as the database keeps them (app/lib/group-store.ts), against the real schema: each listed group's listing
// written with it, so Find reads listings and nobody's history; a database from before 0009 taking it with every listed
// group still on the map; whose each listed group is, told to the route and to nobody else; closed groups holding
// nobody and owned by nobody; a read saving usual weeks rolled forward; and, where paid spots need their group owner's
// chow host, that day's save pausing the ones in a group whose owner's has ended.

const ada = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "No peanuts" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const settings = (patch = {}) => ({
  name: "Supper", description: "Dinner together", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));

function setUp() {
  const { sqlite, db } = migrated();
  const profile = (id, p) => sqlite.prepare("INSERT INTO profiles (id,data,version) VALUES (?,?,1)").run(id, JSON.stringify(p));
  profile("ada", ada);
  profile("bo", bo);
  const row = (id) => ({ ...sqlite.prepare("SELECT id, data, version, listing, closed_at FROM groups WHERE id=?").get(id) });
  const read = (id) => { const r = row(id); return { group: JSON.parse(r.data), version: r.version }; };
  /** A change saved as the route saves it: compare-and-swap, listing and all. */
  const save = async (id, who, p, action, data = {}, applicant) => {
    const { group, version } = read(id);
    const next = run(group, who, p, action, data, applicant);
    const [wrote] = await db.batch([updateGroup(db, next, version)]);
    assert.equal(wrote.results.length, 1, `${action} saved`);
    return next;
  };
  return { sqlite, db, row, read, save };
}
/** A group Ada owns, saved; `bo` joins it as a cook when asked. */
async function group(db, save, patch = {}, withBo = false) {
  const g = createGroup("ada", ada, settings(patch));
  assert.equal(await insertGroup(db, g, 1), true);
  if (!withBo) return g;
  await save(g.id, "bo", bo, "group.request", { inviteCode: g.inviteCode, joiningRole: "cook" });
  return save(g.id, "ada", ada, "request.approve", { userId: "bo" }, bo);
}
/** `db`, telling `seen` about every row any read gives back. */
function watched(db) {
  const seen = [];
  const look = (result) => { for (const r of result?.results ?? (result ? [result] : [])) seen.push(r); return result; };
  const wrap = (s) => ({ ...s, bind: (...v) => wrap(s.bind(...v)), all: async () => look(await s.all()), first: async () => look(await s.first()), run: async () => look(await s.run()) });
  return { seen, db: { ...db, prepare: (sql) => wrap(db.prepare(sql)), batch: async (statements) => { const out = await db.batch(statements); out.forEach(look); return out; } } };
}
const PRIVATE = ["42 Private Road", "No peanuts", "inviteCode", "Ada's", "members", "dinners", "requests"];

test("a listed group's listing is written in the same statement as the group, as anyone outside sees it, and goes when it's off the map", async t => {
  at(t, "2030-01-01");
  const { db, row, save } = setUp();
  const g = await group(db, save);
  const kept = JSON.parse(row(g.id).listing);
  assert.deepEqual(kept, { ...publicGroup(g), createdAt: g.createdAt });
  assert.equal(kept.relationship, "none");
  for (const secret of [...PRIVATE, g.inviteCode]) assert.ok(!row(g.id).listing.includes(secret), secret);
  await save(g.id, "ada", ada, "group.update", { description: "Soup on Mondays" });
  assert.equal(JSON.parse(row(g.id).listing).description, "Soup on Mondays", "changed with the group");
  await save(g.id, "ada", ada, "group.update", { listed: false });
  assert.equal(row(g.id).listing, null, "off the map: no listing");
  await save(g.id, "ada", ada, "group.update", { listed: true });
  assert.ok(row(g.id).listing);
  const closed = await save(g.id, "ada", ada, "group.close");
  assert.deepEqual([row(g.id).listing, row(g.id).closed_at], [null, closed.closed.at], "closed: no listing, and the close is indexed");
});

test("Find reads every listed group from its listing alone, and the account's own groups whole, oldest first", async t => {
  at(t, "2030-01-01");
  const { db, save } = setUp();
  const listed = await group(db, save, { name: "Listed" });
  jump(t, "2030-01-02");
  const unlisted = await group(db, save, { name: "Invite only", listed: false });
  jump(t, "2030-01-03");
  const boIn = await group(db, save, { name: "Bo's" }, true);
  jump(t, "2030-01-04");
  const closed = await group(db, save, { name: "Closed" });
  await save(closed.id, "ada", ada, "group.close");
  const anon = watched(db);
  const found = await findGroups(anon.db, null, null);
  assert.deepEqual(found.groups, []);
  assert.deepEqual(found.listings, [publicGroup(listed), publicGroup(boIn)], "listed and open, oldest first");
  assert.ok(anon.seen.every(r => !("data" in r)), "and not one group's document was read");

  const mine = watched(db);
  const asBo = await findGroups(mine.db, "bo", unlisted.inviteCode);
  assert.deepEqual(asBo.groups.map(s => s.group.name), ["Invite only", "Bo's"], "their own whole, with the invite's");
  assert.deepEqual(asBo.listings.map(l => [l.name, l.relationship]), [["Listed", "none"], ["Bo's", "member"]]);
  assert.deepEqual(mine.seen.filter(r => "data" in r).map(r => r.id).sort(), [boIn.id, unlisted.id].sort(), "only theirs and the invite's are read whole");
  await save(listed.id, "bo", bo, "group.request", { inviteCode: listed.inviteCode, joiningRole: "cook" });
  const asked = await findGroups(db, "bo", null);
  assert.deepEqual(asked.listings.map(l => [l.name, l.relationship, l.requestRole]), [["Listed", "pending", "cook"], ["Bo's", "member", undefined]], "asked to join: as it stands for them");
});

test("the listings Find reads come from the index alone, never a group's row, whatever else it asks of them", async t => {
  at(t, "2030-01-01");
  const { sqlite, db, save } = setUp();
  await group(db, save, { name: "Listed" });
  // The statement Find itself runs for every listed group, as it prepares it: nobody's document is opened to answer
  // it, in SQLite either, so a poll costs the same however long the listed groups' histories have grown.
  const asked = [];
  await findGroups({ ...db, prepare: (sql) => { asked.push(sql); return db.prepare(sql); } }, null, null);
  const listings = asked.filter(sql => /FROM groups WHERE listing IS NOT NULL/.test(sql));
  assert.equal(listings.length, 1, "one read lists them all");
  const plan = sqlite.prepare(`EXPLAIN QUERY PLAN ${listings[0]}`).all().map(r => r.detail).join(" ");
  assert.match(plan, /COVERING INDEX groups_listing/, "the listings come from the index, never a group's row");
});

test("Find tells the route whose each listed group is, and nobody else: no listing ever names its owner", async t => {
  at(t, "2030-01-01");
  const { sqlite, db, save } = setUp();
  const first = await group(db, save, { name: "First supper" });
  jump(t, "2030-01-02");
  const bos = createGroup("bo", bo, settings({ name: "Second supper" }));
  assert.equal(await insertGroup(db, bos, 1), true);
  jump(t, "2030-01-03");
  const hidden = await group(db, save, { name: "Invite only", listed: false });
  const whose = (found) => Object.fromEntries(found.owners);
  const unnamed = (found) => found.listings.every(l => !("ownerId" in l)) && !JSON.stringify(found.listings).includes("ownerId");

  // Signed out, every listing comes from its column: its owner beside it, by the listing's id, and not a word of it shown.
  const anon = await findGroups(db, null, null);
  assert.deepEqual([anon.listings.map(l => l.name), whose(anon), unnamed(anon)], [["First supper", "Second supper"], { [first.id]: "ada", [bos.id]: "bo" }, true]);
  assert.deepEqual(anon.listings, [publicGroup(first), publicGroup(bos)], "exactly what anyone outside sees, as ever");
  // Signed in, their own are read whole and say whose they are themselves; an invite's group is theirs to read whole
  // too, and is in no list until they ask.
  const asBo = await findGroups(db, "bo", hidden.inviteCode);
  assert.deepEqual([asBo.listings.map(l => [l.name, l.relationship]), whose(asBo), unnamed(asBo)], [[["First supper", "none"], ["Second supper", "member"]], { [first.id]: "ada", [bos.id]: "bo" }, true]);
  assert.deepEqual(asBo.groups.map(s => [s.group.name, s.group.ownerId]), [["Second supper", "bo"], ["Invite only", "ada"]]);
  // A group listed before its listing was kept is read whole once, and says the same.
  sqlite.prepare("UPDATE groups SET listing=NULL WHERE id=?").run(first.id);
  assert.deepEqual(whose(await findGroups(db, null, null)), { [first.id]: "ada", [bos.id]: "bo" });
  // Handed over, the group is its new owner's from the next read.
  await save(first.id, "bo", bo, "group.request", { inviteCode: first.inviteCode, joiningRole: "cook" });
  await save(first.id, "ada", ada, "request.approve", { userId: "bo" }, bo);
  await save(first.id, "ada", ada, "member.role", { userId: "bo", role: "host" });
  await save(first.id, "ada", ada, "group.transfer", { userId: "bo" });
  const handed = await findGroups(db, null, null);
  assert.deepEqual([whose(handed), unnamed(handed)], [{ [first.id]: "bo", [bos.id]: "bo" }, true]);
  // Closed, it is in no list, and nobody's to ask about.
  await save(bos.id, "bo", bo, "group.close");
  assert.deepEqual(whose(await findGroups(db, null, null)), { [first.id]: "bo" });
});

test("a database from before 0009 takes it whole: listed groups stay on the map, and their listings are saved as they're read", async t => {
  at(t, "2030-01-01");
  // A database as production has it now: every migration to 0008 applied and recorded, groups saved without listings.
  const sqlite = new DatabaseSync(":memory:");
  const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
  const before = journal.entries.map(e => e.tag).filter(tag => tag < "0009");
  for (const tag of before) sqlite.exec(readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8"));
  sqlite.exec("CREATE TABLE schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  for (const tag of before) sqlite.prepare("INSERT INTO schema_migrations VALUES (?, 1)").run(tag);
  const listed = createGroup("ada", ada, settings({ name: "On the map" }));
  const hidden = createGroup("ada", ada, settings({ name: "Invite only", listed: false }));
  const closed = { ...createGroup("ada", ada, settings({ name: "Closed", listed: false, accepting: false })), closed: { at: 7, by: "ada" } };
  for (const g of [listed, hidden, closed]) sqlite.prepare("INSERT INTO groups (id,data,version) VALUES (?,?,1)").run(g.id, JSON.stringify(g));

  const db = d1(sqlite), done = await migrate(db, { log: () => {} });
  // 0009 and whatever has come since (tests/ratings.test.mjs takes a database from 0009 on).
  const since = journal.entries.map(e => e.tag).filter(tag => tag >= "0009");
  assert.deepEqual([done.applied, since[0]], [since, "0009_listing"], "only the migrations it hasn't had run, 0009 first");
  const latest = sqlite.prepare("SELECT tag FROM schema_migrations ORDER BY tag DESC LIMIT 1").get().tag;
  assert.deepEqual([latest, schemaServes(latest, journal.entries.at(-1).tag), schemaServes("0008_push", latest)], [since.at(-1), true, false],
    "/api/health expects the build's last migration: a database at 0008 doesn't serve this build, one that has had them all does");
  const columns = (id) => ({ ...sqlite.prepare("SELECT listing, closed_at, version FROM groups WHERE id=?").get(id) });
  assert.deepEqual([listed, hidden, closed].map(g => columns(g.id)), [
    { listing: null, closed_at: null, version: 1 }, { listing: null, closed_at: null, version: 1 }, { listing: null, closed_at: 7, version: 1 },
  ]);

  // The very first read lists it, read whole once more, and saves its listing without moving its version.
  const first = await findGroups(db, null, null);
  assert.deepEqual(first.listings, [publicGroup(listed)]);
  assert.deepEqual(columns(listed.id), { listing: listingOf(listed), closed_at: null, version: 1 });
  assert.equal(columns(hidden.id).listing, null);
  const next = watched(db);
  assert.deepEqual((await findGroups(next.db, null, null)).listings, [publicGroup(listed)], "and every read after lists it from its listing");
  assert.ok(next.seen.every(r => !("data" in r)));

  // A listing is only ever saved for the group as it was read: one changed meanwhile keeps the listing its change wrote.
  const other = createGroup("ada", ada, settings({ name: "Racing" }));
  sqlite.prepare("INSERT INTO groups (id,data,version) VALUES (?,?,1)").run(other.id, JSON.stringify(other));
  const renamed = { ...other, name: "Renamed meanwhile" };
  const racing = { ...db, batch: async (statements) => {
    if (statements.some(s => /SET listing=\?1/.test(s.sql))) await db.batch([updateGroup(db, renamed, 1)]);
    return db.batch(statements);
  } };
  await findGroups(racing, null, null);
  assert.equal(JSON.parse(columns(other.id).listing).name, "Renamed meanwhile");
});

test("what /api/health looks for is all there once every migration has run", () => {
  const { sqlite } = migrated();
  const source = readFileSync(new URL("../app/api/health/route.ts", import.meta.url), "utf8");
  const names = (list) => JSON.parse(new RegExp(`const ${list} = (\\[[^\\]]*\\])`).exec(source)[1]);
  const made = sqlite.prepare("SELECT type, name FROM sqlite_master").all().map(r => `${r.type}:${r.name}`);
  for (const [list, type] of [["TABLES", "table"], ["TRIGGERS", "trigger"], ["INDEXES", "index"]]) {
    const wanted = names(list);
    assert.ok(wanted.length, list);
    // schema_migrations is the migration runner's own (see scripts/worker-host.mjs), not a migration's.
    for (const name of wanted) assert.ok(made.includes(`${type}:${name}`) || name === "schema_migrations", `${type} ${name}`);
  }
  assert.ok(names("INDEXES").includes("groups_listing"));
});

test("closing your last group lets you change your household's size: closed groups hold nobody", async t => {
  at(t, "2030-01-01");
  const { sqlite, db, save } = setUp();
  const g = await group(db, save, {}, true);
  const version = (id) => sqlite.prepare("SELECT version FROM profiles WHERE id=?").get(id).version;
  const bigger = JSON.stringify({ ...ada, diners: [...ada.diners, { id: "sam", name: "Sam", diet: "" }] });
  assert.equal(await updateProfile(db, "ada", bigger, version("ada"), true), false, "while they're in an open group, the size stays");
  assert.equal(await updateProfile(db, "ada", JSON.stringify({ ...ada, name: "Ada L." }), version("ada"), false), true, "names can always change");
  await save(g.id, "bo", bo, "group.leave");
  await save(g.id, "ada", ada, "group.close");
  assert.equal(await updateProfile(db, "ada", bigger, version("ada"), true), true, "their last group closed, it can");
  assert.equal(JSON.parse(sqlite.prepare("SELECT data FROM profiles WHERE id='ada'").get().data).diners.length, 2);
  assert.equal(await updateProfile(db, "ada", bigger, version("ada") - 1, false), false, "and a stale copy still can't overwrite it");
});

test("closed groups don't count toward the open groups an account can own", async t => {
  at(t, "2030-01-01");
  const { db, save } = setUp();
  const owned = [];
  for (let i = 0; i < OWNED_GROUPS; i++) owned.push(await group(db, save, { name: `Group ${i}` }));
  assert.equal(await insertGroup(db, createGroup("ada", ada, settings({ name: "One too many" })), 1), false);
  await save(owned[0].id, "ada", ada, "group.close");
  assert.equal(await insertGroup(db, createGroup("ada", ada, settings({ name: "In its place" })), 1), true, "a closed one makes room");
  assert.equal(await insertGroup(db, createGroup("ada", ada, settings({ name: "One too many" })), 1), false);
  assert.equal(await insertGroup(db, createGroup("ada", ada, settings({ name: "Stale household" })), 2), false, "the household it's made for is checked too");
});

test("a read saves usual weeks rolled forward once a day, and never over a newer change", async t => {
  at(t, "2030-01-01");
  const { db, row, read, save } = setUp();
  const g = await group(db, save, {}, true);
  await save(g.id, "ada", ada, "plan.save", { cook: { night: 0, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 }, join: null });
  const dates = () => JSON.parse(row(g.id).data).dinners.map(d => d.date).sort();
  assert.deepEqual(dates(), ["2030-01-07", "2030-01-14", "2030-01-21"]);

  jump(t, "2030-01-22");
  const v = row(g.id).version, [shown] = await keepUp(db, [read(g.id)]);
  assert.deepEqual([row(g.id).version, JSON.parse(row(g.id).data).rolledOn], [v + 1, "2030-01-22"], "saved as shown");
  assert.deepEqual(dates(), ["2030-01-07", "2030-01-14", "2030-01-21", "2030-01-28", "2030-02-04", "2030-02-11"]);
  assert.deepEqual(shown.dinners.map(d => d.date).sort(), dates());
  assert.equal(row(g.id).listing, listingOf(shown), "with its listing");
  await keepUp(db, [read(g.id)]);
  assert.equal(row(g.id).version, v + 1, "once a day: a second read saves nothing");

  // A week on, the group moves on between a read and its save: the read still shows today's, and saves nothing over it.
  jump(t, "2030-01-28");
  const stale = read(g.id);
  const newer = await save(g.id, "ada", ada, "group.update", { description: "Soup on Mondays" });
  const [view] = await keepUp(db, [stale]);
  assert.ok(view.dinners.some(d => d.date === "2030-02-18"), "the read shows the week come into reach");
  assert.deepEqual(JSON.parse(row(g.id).data), newer, "the newer change stands as it saved itself, rolled forward too");
  assert.ok(newer.dinners.some(d => d.date === "2030-02-18"));
});

test("a read's save lands with the notices it means, and neither lands when a change got there first", async t => {
  at(t, "2030-01-22");
  const { db, row, read, save } = setUp();
  const g = await group(db, save, {}, true);
  await save(g.id, "ada", ada, "plan.save", { cook: { night: 0, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 }, join: null });
  await save(g.id, "bo", bo, "day.request", { date: "2030-02-18", mode: "table", dinerIds: ["bo"] });
  assert.ok(!JSON.parse(row(g.id).data).dinners.some(d => d.date === "2030-02-18"), "beyond reach on the 22nd: Bo waits");
  jump(t, "2030-01-28");
  const notices = async () => (await db.prepare("SELECT account_id, kind FROM notices WHERE kind IN ('menu','booked') ORDER BY kind").all()).results.map(r => `${r.kind}:${r.account_id}`);
  // Lost to a newer change: nothing saved, nobody told by the read.
  const stale = { ...read(g.id), version: read(g.id).version - 1 };
  await keepUp(db, [stale]);
  assert.deepEqual(await notices(), []);
  await keepUp(db, [read(g.id)]);
  assert.ok(JSON.parse(row(g.id).data).dinners.some(d => d.date === "2030-02-18" && d.cookId === "ada" && d.rsvps.bo), "claimed for Ada with Bo booked in");
  assert.deepEqual(await notices(), ["booked:ada", "menu:bo"], "Ada hears Bo is booked, Bo hears dinner is on");
});

// Where paid spots need their group owner's chow host (app/lib/plus-spots.ts), the day's roll also pauses the ongoing
// spots started under it once the owner's has ended. Ada owns the group; three households have a paid spot in it: Bo,
// Lee and Cy, none of whom needs a subscription of their own.
const lee = { name: "Lee", color: "matcha", diners: [{ id: "lee", name: "Lee", diet: "" }] };
const cy = { name: "Cy", color: "soda", diners: [{ id: "cy", name: "Cy", diet: "" }] };
const W1 = "2030-01-07", W2 = "2030-01-14", W3 = "2030-01-21";
const TERMS = { diners: 1, cents: 2500, currency: "GBP" };
const dinner = (date) => ({ date, menu: "Dal", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
async function spots(t) {
  at(t, "2030-01-01");
  const world = setUp();
  const { sqlite, db, read, save } = world;
  const g = await group(db, save);
  for (const [id, p] of [["bo", bo], ["lee", lee], ["cy", cy]]) {
    await save(g.id, id, p, "group.request", { inviteCode: g.inviteCode, joiningRole: "paid", spot: TERMS });
    await save(g.id, "ada", ada, "request.approve", { userId: id }, p);
  }
  // As the route saves a spot started while it needed the owner's chow host: marked.
  const mark = async (...ids) => {
    const s = read(g.id);
    for (const id of ids) markPlus(s.group, id);
    assert.equal((await db.batch([updateGroup(db, s.group, s.version)]))[0].results.length, 1);
  };
  /** The account's row as Stripe last gave it: `status`, and which of the two its subscription is for (chow host unless told). */
  const plus = (id, status, tier = "plusplus") => sqlite.prepare(`INSERT INTO chow_plus (account_id,customer_id,status,tier) VALUES (?,?,?,?)
    ON CONFLICT(account_id) DO UPDATE SET status=excluded.status, tier=excluded.tier`).run(id, `cus_${id}`, status, tier);
  const spot = (id) => read(g.id).group.members.find(m => m.userId === id).spot;
  const weeks = (id) => Object.keys(read(g.id).group.paidSpots).filter(w => read(g.id).group.paidSpots[w][id] > 0).sort();
  const logged = t.mock.method(console, "error", () => {});
  return { ...world, g, mark, plus, spot, weeks, logged };
}

test("the day's roll pauses every spot started under the owner's chow host once that has ended, in the same save, as each household pausing it would", async t => {
  const { db, row, read, save, g, mark, plus, spot, weeks, logged } = await spots(t);
  // Bo's and Lee's spots were started under Ada's chow host, and Cy's was going before anything needed it.
  await mark("bo", "lee");
  plus("ada", "active");
  // Bo booked Monday's dinner themselves, and joins the rest automatically.
  await save(g.id, "ada", ada, "meal.save", dinner(W1));
  await save(g.id, "ada", ada, "meal.save", dinner(W2));
  const monday = read(g.id).group.dinners.find(d => d.date === W1).id;
  await save(g.id, "bo", bo, "rsvp.set", { mealId: monday, mode: "pickup", dinerIds: ["bo"] });
  await save(g.id, "bo", bo, "plan.save", { cook: null, join: { dinerIds: ["bo"], mode: "pickup" } });
  assert.deepEqual([weeks("bo"), read(g.id).group.dinners.find(d => d.date === W2).rsvps.bo], [[W1, W2, W3], { mode: "pickup", dinerIds: ["bo"], auto: true }]);

  // Already rolled today: nothing is due, so nothing is read, paused or saved.
  let v = row(g.id).version;
  await keepUp(db, [read(g.id)], undefined, true);
  assert.deepEqual([row(g.id).version, spot("bo").paused], [v, undefined]);

  // While Ada is on chow host the day's roll pauses nobody, whatever the households themselves are on: Bo's own
  // subscription ended, Lee never had one, and neither was ever theirs to need.
  plus("bo", "canceled");
  jump(t, "2030-01-02");
  await keepUp(db, [read(g.id)], undefined, true);
  assert.deepEqual([row(g.id).version, read(g.id).group.rolledOn, spot("bo").paused, spot("lee").paused, spot("cy").paused], [v + 1, "2030-01-02", undefined, undefined, undefined]);
  // Her chow host ends after today's roll: the spots wait for tomorrow's.
  plus("ada", "canceled");
  await keepUp(db, [read(g.id)], undefined, true);
  assert.deepEqual([row(g.id).version, spot("bo").paused, spot("lee").paused], [v + 1, undefined, undefined]);

  // The next day's first read rolls the group forward, and pauses both spots with it.
  jump(t, "2030-01-03");
  v = row(g.id).version;
  const stale = { ...read(g.id), version: v - 1 };
  const [lost] = await keepUp(db, [stale], undefined, true);
  assert.deepEqual([row(g.id).version, lost.rolledOn, lost.members.find(m => m.userId === "bo").spot.paused], [v, "2030-01-03", undefined],
    "a save that loses to a newer change saves nothing, and shows no pause that didn't land");
  const [shown] = await keepUp(db, [read(g.id)], undefined, true);
  assert.deepEqual([row(g.id).version, read(g.id).group.rolledOn], [v + 1, "2030-01-03"], "one save: the roll and the pauses together");
  assert.deepEqual(shown, read(g.id).group, "shown as saved");
  assert.equal(row(g.id).listing, listingOf(shown), "with its listing");
  // Paused as Bo would have paused it: the week their own booking relies on keeps its spot, the rest let go, and the
  // plate that was booked for them goes with its cover. The mark stays, so the screen can say why.
  assert.deepEqual([spot("bo").paused, spot("bo").plusplus, spot("bo").weeks, weeks("bo")], [true, true, [W1], [W1]]);
  assert.deepEqual([shown.dinners.find(d => d.date === W1).rsvps.bo, shown.dinners.find(d => d.date === W2).rsvps.bo], [{ mode: "pickup", dinerIds: ["bo"] }, undefined]);
  // Lee's goes the same way, with nothing holding any week of it; Cy's spot never needed chow host, and carries on.
  assert.deepEqual([spot("lee").paused, spot("lee").plusplus, weeks("lee")], [true, true, []]);
  assert.deepEqual([spot("cy").paused, spot("cy").plusplus, weeks("cy")], [undefined, undefined, [W1, W2, W3]]);
  assert.equal(logged.mock.callCount(), 0);
  assert.deepEqual((await db.prepare("SELECT kind FROM notices").all()).results, [], "nobody is sent a notice of it");

  // Once a day: a second read saves nothing, and a paused spot is nobody's to pause again.
  await keepUp(db, [read(g.id)], undefined, true);
  assert.equal(row(g.id).version, v + 1);
  jump(t, "2030-01-04");
  await keepUp(db, [read(g.id)], undefined, true);
  assert.deepEqual([row(g.id).version, read(g.id).group.rolledOn, spot("bo").weeks, weeks("cy").slice(0, 3)], [v + 2, "2030-01-04", [W1], [W1, W2, W3]]);
  // Started again, it is a fresh spot with no mark (where it still needs chow host, the route marks it as it saves).
  await save(g.id, "lee", lee, "member.spot", { spot: TERMS, from: W1 });
  assert.deepEqual([spot("lee").paused, "plusplus" in spot("lee")], [undefined, false]);
});

test("only chow host going keeps them: on trial or behind on a payment counts, and chow+, however paid up, runs no paid spots", async t => {
  const { sqlite, db, row, read, mark, plus, spot, g } = await spots(t);
  await mark("bo");
  // The group as it stood on the 1st, put back before each roll, so every one of them is the 2nd's first.
  const asItWas = row(g.id).data;
  jump(t, "2030-01-02");
  /** The day's roll with Ada's row as given: whether it paused Bo's spot. */
  const rolls = async (status, tier) => {
    if (status) plus("ada", status, tier);
    sqlite.prepare("UPDATE groups SET data=? WHERE id=?").run(asItWas, g.id);
    const v = row(g.id).version;
    await keepUp(db, [read(g.id)], undefined, true);
    assert.deepEqual([row(g.id).version, read(g.id).group.rolledOn], [v + 1, "2030-01-02"], "the roll saves either way");
    return spot("bo").paused === true;
  };
  // No row at all: Ada never set off for Checkout.
  assert.equal(await rolls(), true);
  for (const status of ["active", "trialing", "past_due"]) assert.equal(await rolls(status), false, status);
  for (const status of ["canceled", "unpaid", "incomplete", "incomplete_expired", "paused", "none"]) assert.equal(await rolls(status), true, status);
  // chow+ is a person's own, for planning recipes: it runs nobody's paid spots. Nor does a subscription to neither.
  assert.equal(await rolls("active", "plus"), true, "chow+");
  assert.equal(await rolls("active", null), true, "a subscription on some other price");
  assert.equal(await rolls("active", "plusplus"), false, "and back on chow host, they carry on");
  // A household's own subscription is never looked at: Bo on chow host themselves changes nothing while Ada is on none.
  plus("bo", "active");
  assert.equal(await rolls("canceled"), true);
  // Nor Bo with none while Ada is on it.
  plus("bo", "canceled");
  assert.equal(await rolls("active"), false);
});

test("without the flag, where chow host isn't offered, the roll pauses nothing and reads no one's row", async t => {
  const { db, row, read, g, mark, plus, spot, weeks } = await spots(t);
  plus("ada", "canceled");
  const asked = [];
  const watching = { ...db, prepare: (sql) => { asked.push(sql); return db.prepare(sql); } };
  const v = row(g.id).version;
  // With the flag and no spot started under chow host, there is nobody to ask about: spots going from before carry on.
  jump(t, "2030-01-02");
  await keepUp(watching, [read(g.id)], undefined, true);
  assert.deepEqual([row(g.id).version, read(g.id).group.rolledOn, spot("bo").paused], [v + 1, "2030-01-02", undefined]);
  assert.ok(asked.length > 0 && !asked.some(sql => /chow_plus/.test(sql)));
  // Nor for a spot with the mark of the chow Plus there was before, which a household held for itself: it carries on
  // as agreed, and nobody's row is read for it.
  const old = read(g.id);
  old.group.members.find(m => m.userId === "lee").spot.plus = true;
  assert.equal((await db.batch([updateGroup(db, old.group, old.version)]))[0].results.length, 1);
  jump(t, "2030-01-03");
  await keepUp(watching, [read(g.id)], undefined, true);
  assert.deepEqual([row(g.id).version, read(g.id).group.rolledOn, spot("lee").paused, spot("lee").plus], [v + 3, "2030-01-03", undefined, true]);
  assert.ok(!asked.some(sql => /chow_plus/.test(sql)));
  // And without the flag, a spot that was started under chow host rolls on, whatever its owner's row says.
  await mark("bo");
  jump(t, "2030-01-08");
  const [shown] = await keepUp(watching, [read(g.id)]);
  assert.deepEqual([row(g.id).version, shown.rolledOn, spot("bo").paused, spot("bo").plusplus], [v + 5, "2030-01-08", undefined, true], "rolled, and the mark is inert");
  assert.deepEqual(weeks("bo"), [W1, W2, W3, "2030-01-28"], "the spot carries on into the week come into reach");
  assert.ok(!asked.some(sql => /chow_plus/.test(sql)));
});

test("every group due is asked about in one read, by its owner, and a pause the rules refuse is logged while the day's roll still saves", async t => {
  const { sqlite, db, row, read, save, g, mark, plus, spot, logged } = await spots(t);
  await mark("bo", "lee");
  plus("ada", "canceled");
  // A second group of Ada's, where Bo's spot was started under her chow host too.
  const second = createGroup("ada", ada, settings({ name: "Second supper" }));
  assert.equal(await insertGroup(db, second, 1), true);
  await save(second.id, "bo", bo, "group.request", { inviteCode: second.inviteCode, joiningRole: "paid", spot: TERMS });
  const joined = await save(second.id, "ada", ada, "request.approve", { userId: "bo" }, bo);
  markPlus(joined, "bo");
  await db.batch([updateGroup(db, joined, read(second.id).version)]);
  // A third, which Lee owns and is on chow host for: Bo's spot there was started under it, and is none of Ada's business.
  sqlite.prepare("INSERT INTO profiles (id,data,version) VALUES (?,?,1)").run("lee", JSON.stringify(lee));
  const third = createGroup("lee", lee, settings({ name: "Lee's supper" }));
  assert.equal(await insertGroup(db, third, 1), true);
  await save(third.id, "bo", bo, "group.request", { inviteCode: third.inviteCode, joiningRole: "paid", spot: TERMS });
  const inThird = await save(third.id, "lee", lee, "request.approve", { userId: "bo" }, bo);
  markPlus(inThird, "bo");
  await db.batch([updateGroup(db, inThird, read(third.id).version)]);
  plus("lee", "active");
  // And a fourth of Cy's, with a spot going from before and nothing marked: nobody is asked about its owner.
  sqlite.prepare("INSERT INTO profiles (id,data,version) VALUES (?,?,1)").run("cy", JSON.stringify(cy));
  const fourth = createGroup("cy", cy, settings({ name: "Cy's supper" }));
  assert.equal(await insertGroup(db, fourth, 1), true);
  await save(fourth.id, "bo", bo, "group.request", { inviteCode: fourth.inviteCode, joiningRole: "paid", spot: TERMS });
  await save(fourth.id, "cy", cy, "request.approve", { userId: "bo" }, bo);
  // In the first, a plate saved with nothing covering it (as no change would leave it) makes every change there refuse.
  await save(g.id, "ada", ada, "meal.save", dinner(W1));
  const broken = read(g.id).group;
  broken.members.push({ ...ada, userId: "dee", name: "Dee", diners: [{ id: "dee", name: "Dee", diet: "" }], role: "member", joinedAt: 1 });
  broken.dinners[0].rsvps.dee = { mode: "pickup", dinerIds: ["dee"] };
  sqlite.prepare("UPDATE groups SET data=? WHERE id=?").run(JSON.stringify(broken), g.id);

  jump(t, "2030-01-02");
  const reads = [];
  const watching = { ...db, prepare: (sql) => { const s = db.prepare(sql); return /chow_plus/.test(sql) ? { ...s, bind: (...values) => { reads.push(values); return s.bind(...values); } } : s; } };
  const ids = [g.id, second.id, third.id, fourth.id];
  const versions = ids.map(id => row(id).version);
  const [first, other, lees, cys] = await keepUp(watching, ids.map(read), undefined, true);
  assert.deepEqual(reads.map(values => [...values].sort()), [["ada", "lee"]], "one read, each owner once: never a household, nor the owner of a group with nothing marked");
  // The first group's pauses were refused, one at a time; its roll saved all the same, and both spots are left going.
  assert.deepEqual([row(g.id).version, first.rolledOn, spot("bo").paused, spot("lee").paused], [versions[0] + 1, "2030-01-02", undefined, undefined]);
  const lines = logged.mock.calls.map(c => JSON.parse(c.arguments[0]));
  const refusal = "This would remove cooking cover for an existing booking of Dee’s. Only they can change that booking or its cover.";
  assert.deepEqual(lines.map(l => [l.where, l.saving, l.groupId, l.message]), [["group-store", "lapse", g.id, refusal], ["group-store", "lapse", g.id, refusal]]);
  // And the second group's went through.
  assert.deepEqual([row(second.id).version, other.members.find(m => m.userId === "bo").spot.paused, read(second.id).group.members.find(m => m.userId === "bo").spot.paused], [versions[1] + 1, true, true]);
  // Lee's group rolled with Bo's spot going, as its owner is on chow host; Cy's too, as nothing there ever needed it.
  const bosSpot = (id) => read(id).group.members.find(m => m.userId === "bo").spot;
  assert.deepEqual([row(third.id).version, lees.rolledOn, bosSpot(third.id).paused, bosSpot(third.id).plusplus], [versions[2] + 1, "2030-01-02", undefined, true]);
  assert.deepEqual([row(fourth.id).version, cys.rolledOn, bosSpot(fourth.id).paused], [versions[3] + 1, "2030-01-02", undefined]);

  // Who is on chow host can't be read just then: logged, and the roll saves with nothing paused, to try again tomorrow.
  jump(t, "2030-01-03");
  const failing = { ...db, prepare: (sql) => { if (/chow_plus/.test(sql)) throw new Error("D1_ERROR: no such table: chow_plus"); return db.prepare(sql); } };
  await keepUp(failing, [read(g.id)], undefined, true);
  assert.deepEqual([row(g.id).version, read(g.id).group.rolledOn, spot("bo").paused], [versions[0] + 2, "2030-01-03", undefined]);
  const last = JSON.parse(logged.mock.calls.at(-1).arguments[0]);
  assert.deepEqual([last.where, last.reading, last.message], ["group-store", "plus", "D1_ERROR: no such table: chow_plus"]);
});
