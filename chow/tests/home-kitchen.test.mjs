import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { changeGroup, createGroup, listingOf, privateGroup, publicGroup, windsDown } from "../app/lib/domain.ts";
import { findGroups } from "../app/lib/group-store.ts";
import {
  CATERING_PROBLEM, CDPH, HK_DISCLOSURE, HK_LIMITS, HK_LIMITS_LONG, HK_NEEDS_AGENCY, HK_NEEDS_CONSENT, HK_NOT_HERE, HK_PATH, HK_STATEMENT, LA_COUNTY,
  cateringWord, inCalifornia, isCaHomeKitchen, kitchenProblem, kitchenTagline, permitLine, postedKitchen,
} from "../app/lib/home-kitchen.ts";
import { fileReport, listReports, reportInput } from "../app/lib/moderation.ts";
import { plusFree, plusHolders, pricesSpots, runsPaid, spotTaker } from "../app/lib/plus-spots.ts";
import { schemaServes } from "../app/lib/schema-version.ts";
import { FOOD_SAFETY, REPORT_REASONS, reportReasons } from "../app/lib/words.ts";
import { migrate } from "../scripts/worker-host.mjs";
import { d1, migrated } from "./d1-sqlite.mjs";

// California's home kitchens (app/lib/home-kitchen.ts): where California is; which groups the law's words go beside (a
// paid group with a cook location there, and no other); the permit a host posts, and the consent it needs; the word
// such a group can't use; that its spots never wait on its owner's chow host; that only its reports can be about food
// safety; and
// that a database at 0013 takes 0014 with nothing changed but the listings that are made again.

const ada = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const LA = { lat: 34.0522, lng: -118.2437 }, LONDON = { lat: 51.54312, lng: -0.14222 };
const settings = (patch = {}, place = LA) => ({
  name: "Echo Park suppers", description: "Big pots, small kitchen.", area: "Echo Park", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 10, weeklyPrice: 4000, currency: "USD", nights: [0, 1, 2, 3, 4], timeZone: "America/Los_Angeles",
  venue: { name: "Ada's", address: "42 Private Road", area: "Echo Park", ...place }, ...patch,
});
const group = (patch, place) => createGroup("ada", ada, settings(patch, place));
const run = (g, who, action, data = {}, applicant) => changeGroup(g, who, who === "ada" ? ada : bo, action, data, applicant);
const says = (fn) => { try { fn(); } catch (e) { return e.message; } return ""; };
const PERMIT = { permit: "PR0012345", agency: LA_COUNTY.agency, consent: true };
const dinner = (g, more = {}) => ({ date: "2030-01-07", menu: "Pozole", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6, ...more });
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });

test("California is told from everywhere around it, border towns included", () => {
  const inside = {
    "Los Angeles": [34.05, -118.24], "San Francisco": [37.77, -122.42], "San Diego": [32.72, -117.16], Sacramento: [38.58, -121.49], "South Lake Tahoe": [38.94, -119.98],
    Needles: [34.848, -114.614], Blythe: [33.61, -114.596], Winterhaven: [32.739, -114.635], Calexico: [32.679, -115.499], "San Ysidro": [32.552, -117.043],
    "Crescent City": [41.756, -124.2], Tulelake: [41.955, -121.477], Truckee: [39.33, -120.18], Bishop: [37.36, -118.39], "Avalon, on Catalina": [33.34, -118.33], "Santa Cruz Island": [34, -119.75],
  };
  const outside = {
    Reno: [39.53, -119.81], "Stateline, Nevada": [38.96, -119.94], "Las Vegas": [36.17, -115.14], Laughlin: [35.17, -114.57], "Lake Havasu City": [34.48, -114.32], "Parker, Arizona": [34.15, -114.289],
    Ehrenberg: [33.604, -114.525], Yuma: [32.69, -114.63], Mexicali: [32.6245, -115.4523], Tijuana: [32.5149, -117.0382], "Brookings, Oregon": [42.05, -124.28], "Klamath Falls": [42.22, -121.78],
    Phoenix: [33.45, -112.07], Honolulu: [21.3, -157.86], London: [51.54, -0.14], "nowhere at all": [0, 0],
  };
  for (const [name, [lat, lng]] of Object.entries(inside)) assert.equal(inCalifornia(lat, lng), true, name);
  for (const [name, [lat, lng]] of Object.entries(outside)) assert.equal(inCalifornia(lat, lng), false, name);
  for (const [lat, lng] of [[NaN, -118], [34, NaN], [Infinity, -118], [undefined, undefined]]) assert.equal(inCalifornia(lat, lng), false, "not a place");
});

test("a home kitchen is a paid group with a cook location in California; a listing says so only by the server's word", () => {
  assert.equal(isCaHomeKitchen(group()), true);
  assert.equal(isCaHomeKitchen(group({ weeklyPrice: 0 })), false, "free spots sell nothing");
  assert.equal(isCaHomeKitchen(group({}, LONDON)), false);
  // Any one of its places: a London group that starts cooking in Oakland is one from then on, and stops being one with it.
  let moved = run(group({}, LONDON), "ada", "venue.add", { name: "Oakland flat", address: "9 Hidden Street", area: "Temescal", lat: 37.83, lng: -122.26 });
  assert.equal(isCaHomeKitchen(moved), true);
  moved = run(moved, "ada", "venue.remove", { venueId: moved.venues[1].id });
  assert.equal(isCaHomeKitchen(moved), false);

  // What anyone outside is shown: `homeKitchen` there at all means it is one, read from the places as they are.
  assert.deepEqual(publicGroup(group()).homeKitchen, {}, "nothing posted yet");
  for (const g of [group({ weeklyPrice: 0 }), group({}, LONDON)]) assert.equal("homeKitchen" in publicGroup(g), false);
  assert.equal(isCaHomeKitchen(publicGroup(group())), true);
  assert.equal(isCaHomeKitchen(publicGroup(group({}, LONDON))), false);
  assert.equal(isCaHomeKitchen({ ...publicGroup(group()), weeklyPrice: 0 }), false);
  // Never from a listing's own places, which are rounded for the map: one moved across the state line reads as the server said.
  assert.equal(isCaHomeKitchen({ ...publicGroup(group({}, LONDON)), locations: [{ ...LA, area: "Echo Park" }] }), false);
  // A London group's listing is exactly as it always was.
  assert.deepEqual(Object.keys(publicGroup(group({}, LONDON))).filter(k => /kitchen/i.test(k)), []);
});

test("the words and numbers are the ones the law and the state give", () => {
  assert.equal(HK_STATEMENT, "Made in a Home Kitchen");
  assert.deepEqual(HK_LIMITS, { year: 2026, mealsPerDay: 30, mealsPerWeek: 90, salesPerYear: 110442 });
  assert.equal(HK_LIMITS_LONG, "30 meals/day · 90/week · $110,442/year");
  assert.equal(HK_DISCLOSURE, "Diners pay cooks directly. Betterrr, Inc. (chow) does not carry liability insurance covering food prepared, sold or eaten through chow. No third-party delivery (§114367.5).");
  assert.equal(LA_COUNTY.agency, "Los Angeles County Department of Public Health");
  assert.equal(HK_PATH, "/california-home-kitchens");
  for (const url of Object.values(CDPH)) assert.match(url, /^https:\/\/www\.cdph\.ca\.gov\/Programs\/CEH\/DFDCS\/Pages\/FDBPrograms\/FoodSafetyProgram\/\w+\.aspx$/);
  assert.equal(permitLine({ permit: "#PR0012345", agency: LA_COUNTY.agency }), "Permit #PR0012345, issued by Los Angeles County Department of Public Health");
  assert.equal(permitLine({ agency: LA_COUNTY.agency }), "", "an agency alone is no permit");
  assert.equal(kitchenTagline({ permit: "PR0012345", agency: "Riverside County" }), "Made in a Home Kitchen · Permit #PR0012345, issued by Riverside County");
  assert.equal(kitchenTagline({}), "Made in a Home Kitchen");
});

test("“catering” and its forms are found as whole words, and nothing that only starts like them", () => {
  for (const [text, word] of [["Mia's Catering", "Catering"], ["we cater to all", "cater"], ["catered lunch", "catered"], ["Caterers welcome", "Caterers"], ["CATERING!", "CATERING"], ["full-service catering.", "catering"]]) {
    assert.equal(cateringWord(text), word, text);
  }
  for (const text of ["caterpillar roll", "Caterina's kitchen", "scattered herbs", "education", "", null, undefined]) assert.equal(cateringWord(text), "", String(text));
});

test("a paid group cooking in California can't be called catering, nor its dinners; anywhere else the word is nobody's business", t => {
  at(t, "2030-01-01");
  assert.equal(says(() => group({ name: "Ada's Catering" })), CATERING_PROBLEM);
  assert.equal(says(() => group({ description: "Home cooking, catered to you" })), CATERING_PROBLEM);
  assert.equal(says(() => group({ homeKitchen: { business: "Echo Park Caterers" } })), CATERING_PROBLEM);
  for (const g of [group({ name: "Ada's Catering" }, LONDON), group({ name: "Ada's Catering", weeklyPrice: 0 })]) assert.equal(g.name, "Ada's Catering");
  assert.equal(group({ name: "Caterpillar rolls" }).name, "Caterpillar rolls");

  const g = group();
  assert.equal(says(() => run(g, "ada", "group.update", { name: "Supper catering" })), CATERING_PROBLEM);
  assert.equal(says(() => run(g, "ada", "group.update", { description: "We cater." })), CATERING_PROBLEM);
  assert.equal(says(() => run(g, "ada", "group.update", { homeKitchen: { business: "Ada Catering Co" } })), CATERING_PROBLEM);
  assert.equal(says(() => run(g, "ada", "meal.save", dinner(g, { menu: "Catering trays" }))), CATERING_PROBLEM);
  assert.equal(says(() => run(g, "ada", "meal.save", dinner(g, { note: "Also catering your party" }))), CATERING_PROBLEM);
  assert.equal(run(g, "ada", "meal.save", dinner(g)).dinners[0].menu, "Pozole");
  const london = group({}, LONDON);
  assert.equal(run(london, "ada", "meal.save", dinner(london, { menu: "Catering trays" })).dinners[0].menu, "Catering trays");

  // A free group there may say it; setting a price is what makes it a home kitchen, so that is when it's refused.
  const free = group({ name: "Ada's Catering", weeklyPrice: 0 });
  assert.equal(says(() => run(free, "ada", "group.update", { weeklyPrice: 4000 })), CATERING_PROBLEM);
  assert.equal(run(free, "ada", "group.update", { weeklyPrice: 4000, name: "Ada's table" }).weeklyPrice, 4000);
  // One named so before any of this can still be taken off the map or closed to requests: nothing is held up but new words.
  const old = { ...group(), name: "Ada's Catering" };
  const quiet = run(old, "ada", "group.update", { listed: false, accepting: false });
  assert.deepEqual([quiet.listed, quiet.accepting, quiet.name], [false, false, "Ada's Catering"]);
  assert.equal(windsDown(old, quiet, "group.update", { listed: false, accepting: false }), true);

  // A dinner given up and taken over is said in its new cook's words, which are held to the same.
  let two = run(run(g, "bo", "group.request", { joiningRole: "cook" }), "ada", "request.approve", { userId: "bo" }, bo);
  two = run(two, "ada", "meal.save", dinner(two));
  two = run(two, "bo", "rsvp.set", { mealId: two.dinners[0].id, mode: "pickup", dinerIds: ["bo"] });
  two = run(two, "ada", "meal.remove", { mealId: two.dinners[0].id });
  const waiting = two.dinners.find(d => d.replacing);
  assert.ok(waiting, "given up with someone booked, it waits for a replacement cook");
  assert.equal(says(() => run(two, "bo", "meal.accept", dinner(two, { id: waiting.id, menu: "Catered tacos" }))), CATERING_PROBLEM);
  assert.equal(run(two, "bo", "meal.accept", dinner(two, { id: waiting.id, menu: "Tacos" })).dinners[0].cookId, "bo");
});

test("a host posts the permit with its agency and their consent; it's kept with when they agreed, and shown without it", t => {
  at(t, "2030-01-01");
  const g = group();
  assert.equal(kitchenProblem({ permit: "PR1" }, true), HK_NEEDS_AGENCY);
  assert.equal(kitchenProblem({ permit: "PR1", agency: "Riverside County" }, false), HK_NEEDS_CONSENT);
  assert.equal(kitchenProblem({ agency: "Riverside County", business: "Ada's table" }, false), "", "only a permit's number needs either");
  assert.equal(says(() => run(g, "ada", "group.update", { homeKitchen: { permit: "PR0012345", consent: true } })), HK_NEEDS_AGENCY);
  assert.equal(says(() => run(g, "ada", "group.update", { homeKitchen: { permit: "PR0012345", agency: LA_COUNTY.agency, consent: false } })), HK_NEEDS_CONSENT);
  assert.equal(says(() => run(g, "ada", "group.update", { homeKitchen: { permit: "PR0012345", agency: LA_COUNTY.agency } })), HK_NEEDS_CONSENT, "saying nothing of consent is not consent");
  assert.throws(() => run(g, "ada", "group.update", { homeKitchen: { ...PERMIT, licence: "x" } }), /Unrecognized key/);

  const agreed = Date.now();
  let posted = run(g, "ada", "group.update", { homeKitchen: { ...PERMIT, permit: "  PR0012345 ", business: "Ada's table", address: "" } });
  assert.deepEqual(posted.homeKitchen, { permit: "PR0012345", agency: LA_COUNTY.agency, business: "Ada's table", consentAt: agreed }, "trimmed, and nothing kept of what was left empty");
  assert.deepEqual(publicGroup(posted).homeKitchen, { permit: "PR0012345", agency: LA_COUNTY.agency, business: "Ada's table" }, "anyone is shown the permit, never when they consented");
  assert.equal(JSON.stringify(publicGroup(posted)).includes("consent"), false);
  assert.deepEqual(postedKitchen(posted.homeKitchen), publicGroup(posted).homeKitchen);
  assert.deepEqual(privateGroup(posted, "ada").homeKitchen, posted.homeKitchen, "its members have it whole");
  assert.equal(JSON.stringify(publicGroup(posted)).includes("42 Private Road"), false, "and a cook location's address is still nobody's but theirs");

  // Changed later, the consent is still the first one; an address they choose to show everyone is shown.
  t.mock.timers.tick(86_400_000);
  posted = run(posted, "ada", "group.update", { homeKitchen: { ...PERMIT, address: "Echo Park, Los Angeles" } });
  assert.deepEqual(posted.homeKitchen, { permit: "PR0012345", agency: LA_COUNTY.agency, address: "Echo Park, Los Angeles", consentAt: agreed });
  assert.equal(publicGroup(posted).homeKitchen.address, "Echo Park, Los Angeles");
  // Consent taken back takes the permit's number with it, or it isn't taken back.
  assert.equal(says(() => run(posted, "ada", "group.update", { homeKitchen: { ...PERMIT, consent: false } })), HK_NEEDS_CONSENT);
  assert.deepEqual(run(posted, "ada", "group.update", { homeKitchen: { agency: LA_COUNTY.agency, consent: false } }).homeKitchen, { agency: LA_COUNTY.agency });
  // Agreed to again later, it's from then.
  const again = run(run(posted, "ada", "group.update", { homeKitchen: { consent: false } }), "ada", "group.update", { homeKitchen: PERMIT });
  assert.equal(again.homeKitchen.consentAt, Date.now());
  // Taken down: null, or nothing left in it.
  for (const gone of [null, {}, { permit: "", agency: "", consent: false }]) {
    const next = run(posted, "ada", "group.update", { homeKitchen: gone });
    assert.equal("homeKitchen" in next, false, JSON.stringify(gone));
    assert.deepEqual(publicGroup(next).homeKitchen, {}, "still a home kitchen, with nothing posted");
  }

  // A new group can post it as it starts; only hosts ever do; and nowhere but a paid group cooking in California.
  assert.deepEqual(group({ homeKitchen: PERMIT }).homeKitchen, { permit: "PR0012345", agency: LA_COUNTY.agency, consentAt: Date.now() });
  const withBo = run(run(g, "bo", "group.request", { joiningRole: "cook" }), "ada", "request.approve", { userId: "bo" }, bo);
  assert.throws(() => run(withBo, "bo", "group.update", { homeKitchen: PERMIT }), /Only hosts/);
  assert.equal(says(() => group({ homeKitchen: PERMIT }, LONDON)), HK_NOT_HERE);
  assert.equal(says(() => run(group({ weeklyPrice: 0 }), "ada", "group.update", { homeKitchen: PERMIT })), HK_NOT_HERE);
  assert.deepEqual(run(group({ weeklyPrice: 0 }), "ada", "group.update", { weeklyPrice: 4000, homeKitchen: PERMIT }).homeKitchen, { permit: "PR0012345", agency: LA_COUNTY.agency, consentAt: Date.now() }, "priced and posted in one save");
  // Made free later, what was posted is kept and shown to nobody; priced again, it is back as it was.
  const freed = run(posted, "ada", "group.update", { weeklyPrice: 0, joiningRoles: ["cook", "paid"] });
  assert.deepEqual([freed.homeKitchen, "homeKitchen" in publicGroup(freed)], [posted.homeKitchen, false]);
  assert.deepEqual(publicGroup(run(freed, "ada", "group.update", { weeklyPrice: 4000 })).homeKitchen, publicGroup(posted).homeKitchen);
});

test("spots in a California home kitchen never wait on its owner's chow host, and none pauses for want of it", t => {
  at(t, "2030-01-01");
  const terms = { diners: 1, cents: 4000, currency: "USD" };
  const ask = (g) => run(g, "bo", "group.request", { joiningRole: "paid", spot: terms });
  const london = group({}, LONDON), ca = group();
  assert.deepEqual([plusFree(ca), plusFree(london), plusFree(group({ weeklyPrice: 0 })), plusFree(publicGroup(ca)), plusFree(publicGroup(london))], [true, false, false, true, false]);
  // Which groups run paid spots that take chow host: the ones whose spots cost, anywhere but here. A listing says the same.
  assert.deepEqual([runsPaid(ca), runsPaid(london), runsPaid(group({ weeklyPrice: 0 })), runsPaid(group({ weeklyPrice: 0 }, LONDON)), runsPaid(publicGroup(ca)), runsPaid(publicGroup(london))],
    [false, true, false, false, false, true]);
  // Asking to join with a paid spot, and being let in with one: a spot taken in London, which waits on Ada's chow host; nobody's in Los Angeles.
  assert.deepEqual(spotTaker(london, ask(london), "bo"), { who: "bo", ongoing: false });
  assert.equal(spotTaker(ca, ask(ca), "bo"), null);
  const inLondon = run(ask(london), "ada", "request.approve", { userId: "bo" }, bo), inCa = run(ask(ca), "ada", "request.approve", { userId: "bo" }, bo);
  assert.deepEqual(spotTaker(ask(london), inLondon, "ada"), { who: "bo", ongoing: true });
  assert.equal(spotTaker(ask(ca), inCa, "ada"), null);
  // Paused and resumed, and a week's spots added by hand.
  const paused = run(inCa, "bo", "member.spot", { spot: null });
  assert.equal(spotTaker(paused, run(paused, "bo", "member.spot", { spot: terms, from: "2030-01-07" }), "bo"), null);
  // Its price is its hosts' to set and change with no chow host: free to paid, and one price to another. In London each waits.
  const reprice = (g, weeklyPrice) => pricesSpots(g, run(g, "ada", "group.update", { weeklyPrice }));
  assert.deepEqual([reprice(ca, 5000), reprice(group({ weeklyPrice: 0 }), 4000), reprice(london, 5000), reprice(group({ weeklyPrice: 0 }, LONDON), 4000)], [false, false, true, true]);
  // A spot marked while chow host was needed (before the group cooked in California) pauses for nobody there.
  const marked = (g) => ({ ...g, members: g.members.map(m => (m.userId === "bo" ? { ...m, spot: { ...m.spot, plusplus: true } } : m)) });
  assert.deepEqual([plusHolders(marked(inLondon)), plusHolders(marked(inCa))], [["bo"], []]);
  // And the mark of the chow Plus there was before pauses for nobody anywhere.
  const old = (g) => ({ ...g, members: g.members.map(m => (m.userId === "bo" ? { ...m, spot: { ...m.spot, plus: true } } : m)) });
  assert.deepEqual([plusHolders(old(inLondon)), plusHolders(old(inCa))], [[], []]);
});

test("only a California home kitchen's reports can be about food safety, and they keep the permit to pass on", async t => {
  at(t, "2030-01-10");
  assert.deepEqual(REPORT_REASONS.map(r => r.id), ["spam", "abuse", "unsafe", "food_safety", "other"]);
  assert.deepEqual(reportReasons().map(r => r.label), ["Spam or a scam", "Harassment or hate", "Unsafe or illegal", "Something else"], "the form everywhere else is as it was");
  assert.deepEqual(reportReasons(true).map(r => r.label), ["Spam or a scam", "Harassment or hate", "Unsafe or illegal", "Food safety or hygiene", "Something else"]);
  assert.equal(FOOD_SAFETY, "food_safety");

  const { sqlite, db } = migrated();
  const join = (g) => run(run(g, "bo", "group.request", { joiningRole: "cook" }), "ada", "request.approve", { userId: "bo" }, bo);
  const ca = join(run(group(), "ada", "group.update", { homeKitchen: PERMIT })), bare = join(group()), london = join(group({}, LONDON));
  for (const [id, p] of [["ada", ada], ["bo", bo], ["cy", { ...bo, name: "Cy" }]]) {
    sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES (?,?,?,?,1)").run(id, `${id}@example.test`, "x", "x");
    sqlite.prepare("INSERT INTO profiles (id,data,version) VALUES (?,?,1)").run(id, JSON.stringify(p));
  }
  for (const g of [ca, bare, london]) sqlite.prepare("INSERT INTO groups (id,data,listing,version) VALUES (?,?,?,1)").run(g.id, JSON.stringify(g), listingOf(g));
  const food = (kind, g, more = {}) => reportInput.parse({ kind, groupId: g.id, reason: "food_safety", ...more });
  const refused = async (promise) => { try { await promise; } catch (e) { return [e.status, e.message]; } return "taken"; };

  // From anyone who can see it, about the group; from a member, about a household in it.
  assert.equal(await refused(fileReport(db, "cy", food("group", ca, { note: "Chicken left out all afternoon" }), 1)), "taken");
  assert.equal(await refused(fileReport(db, "bo", food("member", ca, { targetId: "ada" }), 2)), "taken");
  assert.equal(await refused(fileReport(db, "cy", food("group", bare), 3)), "taken");
  const NOT = [422, "That reason is for home kitchens in California. Choose another."];
  assert.deepEqual(await refused(fileReport(db, "cy", food("group", london), 4)), NOT);
  assert.deepEqual(await refused(fileReport(db, "bo", food("member", london, { targetId: "ada" }), 5)), NOT);
  assert.deepEqual(await refused(fileReport(db, "cy", food("group", { id: "00000000-0000-4000-8000-000000000000" }), 6)), [404, "Group not found."], "and nothing of a group that isn't theirs to see");

  const listed = await listReports(db);
  assert.deepEqual(listed.map(r => [r.kind, r.reporter, r.reason, r.about]), [
    ["group", "cy", "food_safety", { group: ca.name, permit: "PR0012345", agency: LA_COUNTY.agency }],
    ["member", "bo", "food_safety", { group: ca.name, name: "Ada", permit: "PR0012345", agency: LA_COUNTY.agency }],
    ["group", "cy", "food_safety", { group: bare.name }],
  ], "with the permit as posted then, for whoever reads them to give its agency; none where none was posted");
  // Any other reason is as it always was, and keeps nothing of the permit.
  await fileReport(db, "bo", reportInput.parse({ kind: "group", groupId: ca.id, reason: "spam" }), 7);
  assert.deepEqual((await listReports(db)).at(-1).about, { group: ca.name });
});

test("a database at 0013 takes 0014 whole: only listings that could gain a home kitchen are made again, and nothing else moves", async t => {
  at(t, "2030-01-01");
  const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
  const tags = journal.entries.map(e => e.tag);
  assert.deepEqual(tags.slice(13, 15), ["0013_reports", "0014_home_kitchen"]);
  const sqlite = new DatabaseSync(":memory:");
  const before = tags.filter(tag => tag < "0014");
  for (const tag of before) sqlite.exec(readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8"));
  sqlite.exec("CREATE TABLE schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  for (const tag of before) sqlite.prepare("INSERT INTO schema_migrations VALUES (?, 1)").run(tag);
  sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES ('ada','ada@example.test','x','x',1)").run();
  sqlite.prepare("INSERT INTO profiles (id,data,version) VALUES ('ada',?,1)").run(JSON.stringify(ada));

  // As the build before this one saved them: every listed group with a listing that says nothing of home kitchens.
  const groups = {
    ca: group({ name: "Los Angeles, paid" }), free: group({ name: "Los Angeles, free", weeklyPrice: 0 }), london: group({ name: "London, paid" }, LONDON),
    vegas: group({ name: "Las Vegas, paid" }, { lat: 36.17, lng: -115.14 }), unlisted: group({ name: "Los Angeles, by invite", listed: false }),
  };
  const old = (g) => { const listing = JSON.parse(listingOf(g) ?? "null"); if (listing) delete listing.homeKitchen; return listing && JSON.stringify(listing); };
  for (const g of Object.values(groups)) sqlite.prepare("INSERT INTO groups (id,data,listing,version) VALUES (?,?,?,7)").run(g.id, JSON.stringify(g), old(g));
  const row = (g) => ({ ...sqlite.prepare("SELECT data, listing, version FROM groups WHERE id=?").get(g.id) });
  const made = () => sqlite.prepare("SELECT type, name FROM sqlite_master").all().map(r => `${r.type}:${r.name}`).sort();
  const was = Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, row(g)])), kept = made();
  assert.equal(schemaServes("0013_reports", tags.at(-1)), false, "at 0013 its schema doesn't serve this build: /api/health answers 503 until the migration runs");

  const db = d1(sqlite), done = await migrate(db, { log: () => {} });
  assert.deepEqual(done.applied, tags.filter(tag => tag >= "0014"));
  assert.deepEqual(made(), kept, "no table, column, index or trigger is added");
  // The box around California takes in Las Vegas too; the app, not the SQL, says which are in the state.
  for (const k of ["ca", "vegas"]) assert.deepEqual(row(groups[k]), { ...was[k], listing: null }, `${k}: its listing waits to be made again, its document and version untouched`);
  for (const k of ["free", "london", "unlisted"]) assert.deepEqual(row(groups[k]), was[k], `${k}: exactly as it was`);

  // The first read makes them again, as they now are, and every group is on the map throughout.
  const found = await findGroups(db, null, null);
  assert.deepEqual(found.listings.map(l => [l.name, l.homeKitchen]).sort(), [["Las Vegas, paid", undefined], ["London, paid", undefined], ["Los Angeles, free", undefined], ["Los Angeles, paid", {}]]);
  assert.deepEqual(JSON.parse(row(groups.ca).listing).homeKitchen, {});
  assert.equal("homeKitchen" in JSON.parse(row(groups.vegas).listing), false);
  assert.deepEqual([row(groups.ca).version, row(groups.vegas).version], [7, 7], "and no version moved");
  assert.deepEqual((await migrate(db, { log: () => {} })).applied, [], "it runs once");
});
