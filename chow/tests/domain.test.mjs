import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, publicGroup, privateGroup, coverage, cookCredit, ledger, monday, returnMeals } from "../app/lib/domain.ts";
const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "No peanuts" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "Vegetarian" }, { id: "eli", name: "Eli", diet: "No dairy" }] };
const base = (patch = {}) => createGroup("owner", one, {
  name: "Supper", description: "Dinner together", area: "Camden", color: "matcha",
  eligibility: "mixed", contributionRule: "household", listed: false, accepting: true,
  maxDiners: 6, weeklyPrice: 2500, currency: "GBP", nights: [0,1,2,3,4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id = "couple", profile = two) {
  g = run(g, id, profile, "group.request", { inviteCode: g.inviteCode, message: "Hello" });
  return run(g, "owner", one, "request.approve", { userId: id }, profile);
}
const day = "2030-01-07";
function cook(g, who = "owner", p = one, when = day, seats = 4) {
  return run(g, who, p, "meal.save", { date: when, menu: "Rice bowls", ingredients: "Rice", allergens: "Soy", note: "", venueId: g.venues[0].id, time: "18:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats });
}
test("public hotspot includes all coarse locations without private data", () => {
  let g = base({ listed: true });
  g = run(g, "owner", one, "venue.add", { name: "Other home", address: "99 Hidden Street", area: "Kentish Town", lat: 51.5593, lng: -0.1431 });
  const listing = publicGroup(g);
  assert.equal(listing.locations.length, 2);
  assert.equal(listing.locations[0].lat, 51.54);
  const encoded = JSON.stringify(listing);
  for (const secret of ["42 Private", "99 Hidden", "peanuts", g.inviteCode, "owner"]) assert.ok(!encoded.includes(secret));
  assert.throws(() => privateGroup(g, "stranger"), /Join/);
});
test("invite is required and requests do not create membership", () => {
  const g = base();
  assert.throws(() => run(g, "couple", two, "group.request"), /valid invite/);
  const requested = run(g, "couple", two, "group.request", { inviteCode: g.inviteCode });
  assert.equal(requested.members.length, 1);
  assert.throws(() => privateGroup(requested, "couple"), /Join/);
  assert.throws(() => run(requested, "couple", two, "request.approve", { userId: "couple" }, two), /accepted/);
});
test("couple approval reserves both places atomically and checks current profile", () => {
  const g = base({ listed: true, maxDiners: 3 });
  const pending = run(g, "couple", two, "group.request", {});
  const other = { ...one, name: "Lee", diners: [{ ...one.diners[0], id: "lee" }] };
  const occupied = add(pending, "other", other);
  assert.throws(() => run(occupied, "owner", one, "request.approve", { userId: "couple" }, two), /room for both/);
  assert.equal(occupied.members.length, 2);
  const approved = run(pending, "owner", one, "request.approve", { userId: "couple" }, two);
  assert.equal(approved.members[1].diners.length, 2);
});
test("singles-only groups reject couples and membership rule changes", () => {
  assert.throws(() => add(base({ eligibility: "singles" })), /rule/);
  const g = add(base());
  assert.throws(() => run(g, "owner", one, "group.update", { eligibility: "singles" }), /every current/);
});
test("a couple cannot partially reserve a single remaining table seat", () => {
  let g = cook(add(base()), "owner", one, day, 2);
  g = run(g, "couple", two, "week.spots", { week: day, count: 2 });
  const data = { mealId: g.dinners[0].id, mode: "table", dinerIds: ["mo", "eli"] };
  assert.throws(() => run(g, "couple", two, "rsvp.set", data), /No partial/);
  assert.deepEqual(g.dinners[0].rsvps, {});
  g = run(g, "couple", two, "rsvp.set", { ...data, mode: "pickup" });
  assert.equal(g.dinners[0].rsvps.couple.dinerIds.length, 2);
  assert.throws(() => run(g, "couple", two, "rsvp.set", { ...data, dinerIds: ["ada"] }), /own diners/);
});
test("individual contribution needs two credits for two diners; household needs one", () => {
  let g = cook(add(base({ contributionRule: "individual" })), "couple", two);
  assert.equal(coverage(g, "couple", monday(day)), 1);
  g = run(g, "couple", two, "week.spots", { week: day, count: 1 });
  assert.equal(coverage(g, "couple", day), 2);
  const household = cook(add(base()), "couple", two);
  assert.equal(coverage(household, "couple", day), 2);
});
test("swaps preserve coverage obligations and protect cook authority", () => {
  let g = cook(add(base()), "couple", two);
  assert.throws(() => run(g, "owner", one, "meal.swap", { mealId: g.dinners[0].id, requested: true }), /Only the cook/);
  g = run(g, "couple", two, "meal.swap", { mealId: g.dinners[0].id, requested: true });
  g = run(g, "owner", one, "meal.take", { mealId: g.dinners[0].id });
  assert.equal(g.dinners[0].cookId, "owner");
  assert.deepEqual(g.dinners[0].rsvps, {});
});
test("ledger counts two paid diners, prorates nights, and restricts confirmations", () => {
  let g = cook(add(base()));
  g = run(g, "couple", two, "week.spots", { week: day, count: 2 });
  assert.equal(ledger(g, day)[0].cents, 1000);
  assert.throws(() => run(g, "owner", one, "payment.sent", { week: day, toUserId: "owner", cents: 1000, value: true }), /balance/);
  g = run(g, "couple", two, "payment.sent", { week: day, toUserId: "owner", cents: 1000, value: true });
  assert.equal(ledger(g, day)[0].sent, true);
  assert.throws(() => run(g, "owner", one, "meal.remove", { mealId: g.dinners[0].id }), /recorded transfer/);
});
test("ordinary members cannot read host inbox or change roles", () => {
  const g = add(base());
  const view = privateGroup(g, "couple");
  assert.deepEqual(view.requests, []);
  assert.equal(view.inviteCode, "");
  assert.throws(() => run(g, "couple", two, "member.role", { userId: "couple", role: "host" }), /Only the owner/);
});
test("giving away a cooking turn cannot silently uncover later bookings", () => {
  let g = cook(add(base()), "couple", two);
  const turn = g.dinners[0].id;
  g = cook(g, "owner", one, "2030-01-08");
  g = run(g, "couple", two, "rsvp.set", { mealId: g.dinners[1].id, mode: "table", dinerIds: ["mo", "eli"] });
  g = run(g, "couple", two, "meal.swap", { mealId: turn, requested: true });
  assert.throws(() => run(g, "owner", one, "meal.take", { mealId: turn }), /existing booking/);
  assert.equal(g.dinners[0].cookId, "couple");
});
test("cooking replaces paid spots and freeing bookings preserves capacity", () => {
  let g = cook(add(base()));
  g = run(g, "couple", two, "week.spots", { week: day, count: 2 });
  g = run(g, "couple", two, "rsvp.set", { mealId: g.dinners[0].id, mode: "table", dinerIds: ["mo", "eli"] });
  g = cook(g, "couple", two, "2030-01-08");
  assert.equal(g.paidSpots[day].couple, 0);
  assert.equal(coverage(g, "couple", day), 2);
  assert.equal(ledger(g, day).length, 0);
  g = run(g, "couple", two, "rsvp.set", { mealId: g.dinners[0].id, mode: "skip", dinerIds: [] });
  assert.deepEqual(g.dinners[0].rsvps.couple.dinerIds, []);
});

/* ---------- food style ---------- */

test("food style is an explicit host choice that survives projections; older groups stay unset", () => {
  for (const style of ["meat", "vegetarian", "vegan", "pescatarian"]) {
    const g = JSON.parse(JSON.stringify(base({ foodStyle: style, listed: true }))); // as stored
    assert.equal(g.foodStyle, style);
    assert.equal(publicGroup(g).foodStyle, style);
    assert.equal(privateGroup(g, "owner").foodStyle, style);
  }
  assert.throws(() => base({ foodStyle: "carnivore" }));
  const legacy = JSON.parse(JSON.stringify(base({ listed: true }))); // saved before food styles existed
  assert.equal("foodStyle" in legacy, false);
  assert.equal("foodStyle" in publicGroup(legacy), false, "no guessed meat or vegan default");
  let g = add(legacy);
  assert.throws(() => run(g, "couple", two, "group.update", { foodStyle: "vegan" }), /Only hosts/);
  assert.throws(() => run(g, "owner", one, "group.update", { foodStyle: "" }));
  g = cook(g); // a cooking style isn't a money rule, so commitments don't lock it
  g = run(g, "owner", one, "group.update", { foodStyle: "vegan" });
  assert.equal(publicGroup(g).foodStyle, "vegan");
  // The group's style never rewrites anyone's own food notes, and those stay out of public listings.
  assert.equal(g.members.find(m => m.userId === "couple").diners[0].diet, "Vegetarian");
  assert.ok(!JSON.stringify(publicGroup(g)).includes("No dairy"));
});

/* ---------- owed cooking nights ---------- */

const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
const cover = (g, who, p, week, spots, owed) => run(g, who, p, "week.cover", { week, spots, owed });
const turns = g => g.owedTurns ?? [];

test("owing a night covers the week: one night per household, one per diner under the individual rule", t => {
  at(t, "2030-01-01");
  let g = cook(add(base()));
  assert.throws(() => cover(g, "stranger", one, day, 0, 1), /accepted members/);
  g = cover(g, "couple", two, day, 0, 1);
  assert.equal(coverage(g, "couple", day), 2);
  assert.deepEqual(turns(g).map(x => [x.userId, x.week, x.status]), [["couple", day, "pending"]]);
  assert.equal(ledger(g, day).length, 0, "an owed night is not a payment");
  g = run(g, "couple", two, "rsvp.set", { mealId: g.dinners[0].id, mode: "pickup", dinerIds: ["mo", "eli"] });
  assert.throws(() => cover(g, "couple", two, day, 0, 2)); // household rule: one owed night already covers both
  assert.throws(() => cover(g, "couple", two, day, 1, 1), /not both/);
  assert.throws(() => cover(g, "owner", one, day, 0, 1), /already cover/);

  let i = cook(add(base({ contributionRule: "individual" })));
  i = cover(i, "couple", two, day, 0, 1);
  assert.equal(coverage(i, "couple", day), 1);
  assert.throws(() => run(i, "couple", two, "rsvp.set", { mealId: i.dinners[0].id, mode: "pickup", dinerIds: ["mo", "eli"] }), /owe a night/);
  i = cover(i, "couple", two, day, 0, 2);
  assert.equal(coverage(i, "couple", day), 2);
  assert.equal(turns(i).length, 2);
  const mixed = cover(i, "couple", two, day, 1, 1);
  assert.equal(mixed.paidSpots[day].couple, 1);
  assert.equal(turns(mixed).length, 1);
  assert.equal(coverage(mixed, "couple", day), 2);
  assert.throws(() => cover(i, "couple", two, day, 1, 2), /not both/);
  // Cooking once covers one diner, so only one more night can be owed.
  const cooked = cook(add(base({ contributionRule: "individual" })), "couple", two);
  assert.throws(() => cover(cooked, "couple", two, day, 0, 2), /already cover/);
  assert.equal(coverage(cover(cooked, "couple", two, day, 0, 1), "couple", day), 2);
});

test("switching between paid and owed cover is one atomic change that keeps payment and booking locks", t => {
  at(t, "2030-01-01");
  const g = cook(add(base()));
  const paid = cover(g, "couple", two, day, 2, 0);
  assert.equal(ledger(paid, day)[0].cents, 1000);
  const owed = cover(paid, "couple", two, day, 0, 1);
  assert.equal(owed.paidSpots[day].couple, 0);
  assert.equal(ledger(owed, day).length, 0, "no charge left behind");
  assert.equal(turns(owed).length, 1);
  assert.equal(coverage(owed, "couple", day), 2);
  // A rejected change leaves nothing half-applied.
  assert.throws(() => cover(paid, "couple", two, day, 2, 1), /not both/);
  assert.equal(turns(paid).length, 0);
  assert.equal(paid.paidSpots[day].couple, 2);
  // The older paid-only action respects owed cover too.
  assert.throws(() => run(owed, "couple", two, "week.spots", { week: day, count: 1 }), /not both/);
  // Recorded transfers can't be erased by switching to an owed night.
  const sent = run(paid, "couple", two, "payment.sent", { week: day, toUserId: "owner", cents: 1000, value: true });
  assert.throws(() => cover(sent, "couple", two, day, 0, 1), /recorded transfer/);
  // Dropping an owed night can't strand a booking; switching it to paid in one step can.
  const booked = run(owed, "couple", two, "rsvp.set", { mealId: owed.dinners[0].id, mode: "table", dinerIds: ["mo", "eli"] });
  assert.throws(() => cover(booked, "couple", two, day, 0, 0), /existing booking/);
  const back = cover(booked, "couple", two, day, 2, 0);
  assert.equal(turns(back).length, 0);
  assert.equal(coverage(back, "couple", day), 2);
  // Cooking that week replaces the owed night rather than stacking cover.
  const cooks = cook(owed, "couple", two, "2030-01-08");
  assert.equal(turns(cooks).length, 0);
  assert.equal(coverage(cooks, "couple", day), 2);
  // After a dinner that week has passed, cover can be added but not dropped or swapped.
  jump(t, "2030-01-08");
  assert.throws(() => cover(booked, "couple", two, day, 2, 0), /owed night can.t be dropped/);
  assert.throws(() => cover(paid, "couple", two, day, 0, 1), /cannot be reduced/);
  assert.equal(coverage(cover(g, "couple", two, day, 0, 1), "couple", day), 2);
});

test("an owed night is made up once, by its debtor, with a later dinner they cooked after it has passed", t => {
  at(t, "2030-01-01");
  let g = add(base({ contributionRule: "individual" }));
  for (const date of ["2030-01-07", "2030-01-14", "2030-01-21"]) g = cook(g, "owner", one, date);
  g = cook(g, "couple", two, "2030-01-08");            // week 1: cooking covers one of them...
  g = cover(g, "couple", two, day, 0, 1);              // ...and an owed night covers the other
  g = cover(g, "couple", two, "2030-01-14", 0, 1);     // week 2: one owed night, one diner
  const [weekOne, weekTwo] = turns(g).map(x => x.id);
  g = cook(g, "couple", two, "2030-01-22");
  g = cook(g, "couple", two, "2030-01-24");
  g = run(g, "couple", two, "rsvp.set", { mealId: g.dinners.find(d => d.date === "2030-01-21").id, mode: "pickup", dinerIds: ["mo"] });
  const meal = date => g.dinners.find(d => d.date === date).id;
  const settle = (state, who, p, turnId, date) => run(state, who, p, "turn.settle", { turnId, mealId: meal(date) });

  assert.throws(() => settle(g, "couple", two, weekOne, "2030-01-22"), /happened/);
  jump(t, "2030-01-25");
  assert.throws(() => settle(g, "owner", one, weekOne, "2030-01-22"), /Only the person/);
  assert.throws(() => settle(g, "couple", two, weekOne, "2030-01-21"), /cooked yourself/);
  assert.throws(() => settle(g, "couple", two, weekOne, "2030-01-08"), /later week/);
  g = settle(g, "couple", two, weekOne, "2030-01-22");
  const done = turns(g).find(x => x.id === weekOne);
  assert.deepEqual([done.status, done.mealId, done.mealDate], ["fulfilled", meal("2030-01-22"), "2030-01-22"]);
  assert.equal(coverage(g, "couple", day), 2, "the owed week stays covered");
  assert.equal(coverage(g, "couple", "2030-01-21"), 1, "the make-up dinner no longer counts for its own week");
  assert.throws(() => settle(g, "couple", two, weekOne, "2030-01-24"), /already made up/);
  assert.throws(() => settle(g, "couple", two, weekTwo, "2030-01-22"), /another owed night/);
  assert.throws(() => settle(g, "couple", two, weekTwo, "2030-01-24"), /covered your own plates/);
  assert.throws(() => run(g, "couple", two, "group.leave"), /owed cooking nights/);

  g = cook(g, "couple", two, "2030-01-29");
  jump(t, "2030-01-30");
  g = settle(g, "couple", two, weekTwo, "2030-01-29");
  g = run(g, "couple", two, "group.leave");
  assert.ok(!g.members.some(m => m.userId === "couple"));
  assert.deepEqual(turns(g).map(x => [x.userId, x.status]), [["couple", "fulfilled"], ["couple", "fulfilled"]], "settled history is kept");
});

test("owed nights block leaving and rule changes, but can be removed before their week starts", t => {
  at(t, "2030-01-01");
  let g = cover(add(base()), "couple", two, day, 0, 1);
  assert.throws(() => run(g, "couple", two, "group.leave"), /owed cooking nights/);
  assert.throws(() => run(g, "owner", one, "group.update", { contributionRule: "individual" }), /fixed after/);
  g = cover(g, "couple", two, day, 0, 0);
  assert.equal(turns(g).length, 0);
  assert.ok(!run(g, "couple", two, "group.leave").members.some(m => m.userId === "couple"));
});

/* ---------- pay the cook, or owe that cook a night ---------- */

const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "sakura", diners: [{ id: "cy", name: "Cy", diet: "" }] };
const mealOn = (g, date) => g.dinners.find(d => d.date === date).id;
const book = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id), extra = {}) =>
  run(g, who, p, "rsvp.set", { mealId: mealOn(g, date), mode, dinerIds, ...extra });
const skip = (g, who, p, date) => book(g, who, p, date, "skip", []);
/** What a screen from before sends to book as the cook a night is owed to, free with that night: always refused now. */
const free = (g, who, p, date, mode = "pickup") => book(g, who, p, date, mode, undefined, { owedBack: true });
/**
 * As an older version saved a free return dinner: owed night `turn` bound to `date`'s dinner, with the cook it repays,
 * `who`, booked there free.
 */
function reserved(g, who, p, date, mode = "pickup", turn = 0) {
  const s = JSON.parse(JSON.stringify(g));
  s.owedTurns[turn].returnMealId = mealOn(s, date);
  s.dinners.find(d => d.date === date).rsvps[who] = { mode, dinerIds: p.diners.map(d => d.id) };
  return s;
}
const NO_FREE = /no longer makes a dinner free/;
const lines = (g, week) => ledger(g, week).map(l => [l.to, l.cents]);
/** Refused with `pattern` and status `code`, leaving the group exactly as it was. */
function refused(g, change, pattern, code = 422) {
  const before = JSON.stringify(g);
  assert.throws(change, e => e.status === code && pattern.test(e.message), String(pattern));
  assert.equal(JSON.stringify(g), before);
}

/**
 * Mo and Eli owe a night (or two) for the week of 7 Jan, and their first dinner that week is Ada's Tuesday.
 * They cook 15, 16 and 17 Jan, and Bo cooks 14 Jan. The clock is still 1 Jan: jump past Tuesday to fix the cook.
 */
function owedToAda(t, patch = {}, owed = 1) {
  at(t, "2030-01-01");
  let g = add(add(base(patch)), "bo", bo);
  g = cook(g, "owner", one, "2030-01-08");
  g = cover(g, "couple", two, day, 0, owed);
  g = book(g, "couple", two, "2030-01-08");
  for (const date of ["2030-01-15", "2030-01-16", "2030-01-17"]) g = cook(g, "couple", two, date);
  return cook(g, "bo", bo, "2030-01-14");
}

test("paid spots split night by night: a swap moves that night's share, a skip changes nothing, recorded transfers stay", t => {
  at(t, "2030-01-01");
  // The plan's example: £25 a week, dinners Tuesday to Friday, so £6.25 a night per person.
  let g = add(add(add(base({ nights: [1, 2, 3, 4] })), "bo", bo), "cy", cy);
  g = cook(g, "owner", one, "2030-01-08");
  g = cook(g, "owner", one, "2030-01-09");
  g = cook(g, "bo", bo, "2030-01-11");
  g = cover(g, "couple", two, day, 2, 0);
  g = book(g, "couple", two, "2030-01-08", "table");
  g = book(g, "couple", two, "2030-01-11");
  assert.deepEqual(lines(g, day), [["owner", 2500], ["bo", 1250]], "Ada £25 for Tue and Wed, Bo £12.50 for Fri; nobody cooked Thursday");
  g = skip(g, "couple", two, "2030-01-11");
  assert.deepEqual(lines(g, day), [["owner", 2500], ["bo", 1250]], "skipping Friday doesn't change the weekly price");
  g = run(g, "couple", two, "payment.sent", { week: day, toUserId: "owner", cents: 2500, value: true });
  g = run(g, "owner", one, "meal.swap", { mealId: mealOn(g, "2030-01-09"), requested: true });
  assert.throws(() => run(g, "cy", cy, "meal.take", { mealId: mealOn(g, "2030-01-09") }), /recorded transfer/);
  g = run(g, "couple", two, "payment.sent", { week: day, toUserId: "owner", cents: 2500, value: false });
  g = run(g, "cy", cy, "meal.take", { mealId: mealOn(g, "2030-01-09") });
  assert.deepEqual(lines(g, day), [["owner", 1250], ["cy", 1250], ["bo", 1250]], "Wednesday's share moves to Cy");
});

test("an owed night is owed to the cook of the first dinner booked that week, and stays fixed once it has happened", t => {
  at(t, "2030-01-01");
  let g = add(add(add(base()), "bo", bo), "cy", cy);
  g = cook(g, "owner", one, "2030-01-08");
  g = cook(g, "bo", bo, "2030-01-09");
  g = cook(g, "owner", one, "2030-01-10");
  g = cover(g, "couple", two, day, 0, 1);
  const owedTo = s => turns(s).map(x => x.toUserId);
  assert.deepEqual(owedTo(g), [null], "nobody is named before a dinner is booked");
  assert.equal(turns(g)[0].fromMealId, undefined);
  g = book(g, "couple", two, "2030-01-09");
  assert.deepEqual(owedTo(g), ["bo"]);
  g = book(g, "couple", two, "2030-01-08");
  assert.deepEqual(owedTo(g), ["owner"], "the earliest dinner booked names the cook");
  assert.equal(turns(g)[0].fromMealId, mealOn(g, "2030-01-08"));
  g = book(g, "couple", two, "2030-01-10");
  assert.equal(turns(g).length, 1, "eating with three cooks is still one owed night");
  g = skip(g, "couple", two, "2030-01-08");
  assert.deepEqual(owedTo(g), ["bo"], "it moves on a skip");
  g = book(g, "couple", two, "2030-01-08");
  g = run(g, "owner", one, "meal.swap", { mealId: mealOn(g, "2030-01-08"), requested: true });
  g = run(g, "cy", cy, "meal.take", { mealId: mealOn(g, "2030-01-08") });
  assert.deepEqual(owedTo(g), ["bo"], "a takeover clears the booking, so it moves");
  g = book(g, "couple", two, "2030-01-08");
  assert.deepEqual(owedTo(g), ["cy"], "rebooking Tuesday owes the new cook");
  g = skip(g, "couple", two, "2030-01-08");
  g = run(g, "bo", bo, "meal.remove", { mealId: mealOn(g, "2030-01-09") });
  assert.deepEqual(owedTo(g), ["owner"], "giving up Wednesday moves it to the next booking");
  g = book(g, "couple", two, "2030-01-08");
  assert.deepEqual(owedTo(g), ["cy"]);
  jump(t, "2030-01-08"); // Tuesday itself hasn't happened yet
  g = skip(g, "couple", two, "2030-01-08");
  assert.deepEqual(owedTo(g), ["owner"]);
  g = book(g, "couple", two, "2030-01-08");
  jump(t, "2030-01-09");
  g = skip(g, "couple", two, "2030-01-10"); // the first action after Tuesday is a cancellation
  assert.deepEqual(owedTo(g), ["cy"], "fixed once Tuesday has happened");
  g = run(g, "owner", one, "meal.swap", { mealId: mealOn(g, "2030-01-10"), requested: true });
  g = run(g, "bo", bo, "meal.take", { mealId: mealOn(g, "2030-01-10") });
  assert.deepEqual(owedTo(g), ["cy"], "a swap elsewhere doesn't move it");
  assert.equal(turns(g)[0].fromMealId, mealOn(g, "2030-01-08"));
});

test("per diner, a couple's one cooking night covers one of them and the other owes the cook; per household it covers both", t => {
  at(t, "2030-01-01");
  let i = add(base({ contributionRule: "individual" }));
  i = cook(i, "owner", one, "2030-01-08");
  i = cook(i, "couple", two, "2030-01-10");
  assert.equal(coverage(i, "couple", day), 1);
  i = cover(i, "couple", two, day, 0, 1);
  i = book(i, "couple", two, "2030-01-08");
  assert.deepEqual(turns(i).map(x => x.toUserId), ["owner"]);
  let h = add(base());
  h = cook(h, "owner", one, "2030-01-08");
  h = cook(h, "couple", two, "2030-01-10");
  assert.equal(coverage(h, "couple", day), 2);
  assert.throws(() => cover(h, "couple", two, day, 0, 1), /already cover/);
});

test("an owed night never makes a dinner free: screens from before can't book one, and a free dinner saved before stays bound until it's let go", t => {
  let g = owedToAda(t);
  jump(t, "2030-01-09");
  assert.equal(turns(g)[0].toUserId, "owner");
  assert.equal(coverage(g, "owner", "2030-01-14"), 0, "Ada has no cover that week");
  // Unused, the night Mo and Eli owe Ada gives her no free dinner: it's repaid by covering one of her cooking nights.
  for (const date of ["2030-01-15", "2030-01-16"]) refused(g, () => free(g, "owner", one, date), NO_FREE, 409);
  refused(g, () => book(g, "owner", one, "2030-01-15"), /owe a night/);
  assert.throws(() => free(g, "stranger", one, "2030-01-15"), /accepted members/);
  assert.deepEqual([returnMeals(g).size, turns(g)[0].returnMealId, ledger(g, "2030-01-14")], [0, undefined, []]);
  // Saved before: Ada booked the 15th free with it. It stays free while she's booked there, whichever way she eats.
  g = reserved(g, "owner", one, "2030-01-15");
  assert.equal(returnMeals(g).get(mealOn(g, "2030-01-15")).toUserId, "owner");
  assert.equal(ledger(g, "2030-01-14").length, 0, "the saved return dinner creates no charge");
  g = book(g, "owner", one, "2030-01-15", "table");
  assert.equal(turns(g)[0].returnMealId, mealOn(g, "2030-01-15"), "changing the plan keeps it free");
  g = free(g, "owner", one, "2030-01-15");
  assert.equal(turns(g)[0].returnMealId, mealOn(g, "2030-01-15"), "an older screen rebooking that same one changes nothing either");
  refused(g, () => free(g, "owner", one, "2030-01-16"), NO_FREE, 409);
  // Skipping it lets it go for good: the night is owed again, and no dinner becomes free with it.
  g = skip(g, "owner", one, "2030-01-15");
  assert.equal(turns(g)[0].returnMealId, undefined);
  refused(g, () => free(g, "owner", one, "2030-01-15"), NO_FREE, 409);
  // Giving up or handing over a saved return dinner lets it go too. Given up, Ada's booking there stays for the
  // replacement cook, so it needs cover of its own first: only Ada can give it that, and nothing changes until then.
  const kept = reserved(g, "owner", one, "2030-01-16");
  refused(kept, () => run(kept, "couple", two, "meal.remove", { mealId: mealOn(kept, "2030-01-16") }), /leave Ada’s booking here without cover.*Only they can change/);
  const gone = run(cover(kept, "owner", one, "2030-01-14", 1, 0), "couple", two, "meal.remove", { mealId: mealOn(g, "2030-01-16") });
  assert.deepEqual([turns(gone)[0].returnMealId, gone.dinners.find(d => d.date === "2030-01-16").rsvps.owner], [undefined, { mode: "pickup", dinerIds: ["ada"] }]);
  let taken = reserved(g, "owner", one, "2030-01-17");
  taken = run(taken, "couple", two, "meal.swap", { mealId: mealOn(taken, "2030-01-17"), requested: true });
  taken = run(taken, "bo", bo, "meal.take", { mealId: mealOn(taken, "2030-01-17") });
  assert.deepEqual([turns(taken)[0].returnMealId, taken.dinners.find(d => d.date === "2030-01-17").rsvps], [undefined, {}]);
  // Made up with the saved return dinner once it has happened. It stays free afterwards.
  g = reserved(g, "owner", one, "2030-01-15");
  jump(t, "2030-01-16");
  const id = turns(g)[0].id;
  g = run(g, "couple", two, "turn.settle", { turnId: id, mealId: mealOn(g, "2030-01-15") });
  const [done] = turns(g);
  assert.deepEqual([done.status, done.mealId, done.returnMealId], ["fulfilled", mealOn(g, "2030-01-15"), mealOn(g, "2030-01-15")]);
  assert.equal(coverage(g, "couple", day), 2, "the owed week stays covered");
  g = cover(g, "owner", one, "2030-01-14", 1, 0);
  assert.deepEqual(lines(g, "2030-01-14"), [["couple", 1000], ["bo", 500]], "a paid spot added later still leaves the settled return dinner free");
});

test("a free return dinner saved before still waives only that night's share of a paid spot, and recorded transfers are protected", t => {
  let g = owedToAda(t);
  jump(t, "2030-01-09");
  g = cover(g, "owner", one, "2030-01-14", 1, 0);
  const week = "2030-01-14";
  assert.deepEqual(lines(g, week), [["couple", 1500], ["bo", 500]]);
  g = book(g, "owner", one, "2030-01-16");
  assert.deepEqual(lines(g, week), [["couple", 1500], ["bo", 500]], "an ordinary booking with the paid spot changes nothing");
  refused(g, () => free(g, "owner", one, "2030-01-15"), NO_FREE, 409);
  const back = reserved(g, "owner", one, "2030-01-15");
  assert.deepEqual(lines(back, week), [["couple", 1000], ["bo", 500]], "only Tuesday's share is waived");
  g = skip(back, "owner", one, "2030-01-15");
  assert.deepEqual(lines(g, week), [["couple", 1500], ["bo", 500]], "letting it go brings the share back, for good");
  refused(g, () => free(g, "owner", one, "2030-01-15"), NO_FREE, 409);
  g = run(back, "owner", one, "payment.sent", { week, toUserId: "couple", cents: 1000, value: true });
  assert.throws(() => skip(g, "owner", one, "2030-01-15"), /recorded transfer/);
  // Giving up the return dinner removes its night altogether, so the recorded amount still holds.
  g = run(g, "couple", two, "meal.remove", { mealId: mealOn(g, "2030-01-15") });
  assert.equal(turns(g)[0].returnMealId, undefined);
  assert.deepEqual(ledger(g, week).map(l => [l.to, l.cents, l.sent]), [["couple", 1000, true], ["bo", 500, false]]);
});

test("a couple a night is owed to keeps a free return dinner saved before together, under either rule, with or without paid spots", t => {
  at(t, "2030-01-01");
  const setup = rule => {
    let g = add(add(base({ contributionRule: rule })), "bo", bo);
    g = cook(g, "couple", two, "2030-01-08");
    g = cover(g, "bo", bo, day, 0, 1);
    g = book(g, "bo", bo, "2030-01-08");
    g = cook(g, "bo", bo, "2030-01-15");
    return cook(g, "bo", bo, "2030-01-16");
  };
  const groups = [setup("household"), setup("individual")];
  jump(t, "2030-01-09");
  for (let g of groups) {
    assert.equal(turns(g)[0].toUserId, "couple");
    refused(g, () => free(g, "couple", two, "2030-01-15", "table"), NO_FREE, 409);
    g = reserved(g, "couple", two, "2030-01-15", "table");
    assert.deepEqual(g.dinners.find(d => d.date === "2030-01-15").rsvps.couple.dinerIds, ["mo", "eli"]);
    assert.equal(ledger(g, "2030-01-14").length, 0);
    g = cover(g, "couple", two, "2030-01-14", 2, 0);
    assert.deepEqual(ledger(g, "2030-01-14").map(l => [l.from, l.to, l.cents]), [["couple", "bo", 1000]], "Tuesday is free for both spots; Wednesday is paid");
  }
});

test("per diner, two nights owed to the same cook: free dinners saved before each repay their own night, and no third is booked", t => {
  let g = owedToAda(t, { contributionRule: "individual" }, 2);
  jump(t, "2030-01-09");
  assert.deepEqual(turns(g).map(x => [x.toUserId, x.status]), [["owner", "pending"], ["owner", "pending"]]);
  assert.equal(coverage(g, "couple", day), 2);
  g = reserved(reserved(g, "owner", one, "2030-01-15", "pickup", 0), "owner", one, "2030-01-16", "pickup", 1);
  assert.deepEqual(turns(g).map(x => x.returnMealId), [mealOn(g, "2030-01-15"), mealOn(g, "2030-01-16")]);
  refused(g, () => free(g, "owner", one, "2030-01-17"), NO_FREE, 409);
  jump(t, "2030-01-18");
  const [first, second] = turns(g).map(x => x.id);
  const settle = (s, turnId, date) => run(s, "couple", two, "turn.settle", { turnId, mealId: mealOn(s, date) });
  assert.throws(() => settle(g, first, "2030-01-16"), /earlier booking already repays/, "each night is made up by its own return dinner");
  assert.throws(() => settle(g, first, "2030-01-17"), /earlier booking already repays/);
  g = settle(g, first, "2030-01-15");
  g = settle(g, second, "2030-01-16");
  assert.deepEqual(turns(g).map(x => x.status), ["fulfilled", "fulfilled"]);
});

test("a free return dinner saved before doesn't count as cooking for its own week, so it can't also cover the debtor's plates", t => {
  let g = owedToAda(t);
  jump(t, "2030-01-09");
  g = run(g, "couple", two, "meal.remove", { mealId: mealOn(g, "2030-01-16") });
  g = book(g, "couple", two, "2030-01-14"); // covered by cooking the 15th and the 17th
  g = reserved(g, "owner", one, "2030-01-15");
  assert.equal(cookCredit(g, "couple", "2030-01-14"), 2, "the 17th still covers them");
  assert.throws(() => run(g, "couple", two, "meal.remove", { mealId: mealOn(g, "2030-01-17") }), /existing booking/, "the return dinner can't cover them as well");
});

test("the cook marks a night made up only once the cooking night it was repaid with has happened: never with nothing to show for it", t => {
  let g = owedToAda(t);
  const id = turns(g)[0].id;
  const confirm = (s, who, p) => run(s, who, p, "turn.confirm", { turnId: id });
  assert.throws(() => confirm(g, "owner", one), /happened/, "not before Tuesday's dinner");
  jump(t, "2030-01-09");
  assert.throws(() => confirm(g, "bo", bo), /Only the cook/);
  assert.throws(() => confirm(g, "couple", two), /Only the cook/);
  assert.throws(() => confirm(g, "stranger", one), /accepted members/);
  // No calling it even: with nothing repaid, there's nothing to mark.
  refused(g, () => confirm(g, "owner", one), /Only covering one of your cooking nights makes this up/);
  // Ada asks Mo and Eli to cover her Tuesday the week after next; they accept, cooking it at Ada's.
  g = cook(g, "owner", one, "2030-01-22");
  g = run(g, "owner", one, "call.ask", { turnId: id, mealId: mealOn(g, "2030-01-22") });
  g = run(g, "couple", two, "call.accept", { callId: g.callIns[0].id, venueId: g.venues[0].id });
  refused(g, () => confirm(g, "owner", one), /once that’s happened/);
  jump(t, "2030-01-23");
  g = confirm(g, "owner", one);
  const [done] = turns(g);
  assert.deepEqual([done.status, done.confirmedBy, done.mealId, done.returnMealId], ["fulfilled", "owner", mealOn(g, "2030-01-22"), undefined]);
  assert.equal(coverage(g, "couple", day), 2, "the owed week stays covered");
  assert.deepEqual([coverage(g, "owner", "2030-01-21"), cookCredit(g, "couple", "2030-01-21")], [1, 0], "Ada's cooking that week, never Mo and Eli's");
  assert.throws(() => confirm(g, "owner", one), /already made up/);
  assert.throws(() => run(g, "couple", two, "turn.settle", { turnId: id, mealId: mealOn(g, "2030-01-22") }), /already made up/);
  assert.equal(ledger(g, "2030-01-21").length, 0);
});

test("a named night is made up only by covering that cook's night; once they've left, any extra later night will do", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(g, "bo", bo, "2030-01-08");
  g = cover(g, "couple", two, day, 0, 1);
  g = book(g, "couple", two, "2030-01-08");
  g = cook(g, "couple", two, "2030-01-15");
  g = cook(g, "couple", two, "2030-01-16");
  g = cover(g, "owner", one, "2030-01-14", 1, 0);
  g = book(g, "owner", one, "2030-01-16");
  jump(t, "2030-01-17");
  const id = turns(g)[0].id;
  const settle = (s, date) => run(s, "couple", two, "turn.settle", { turnId: id, mealId: mealOn(s, date) });
  assert.throws(() => settle(g, "2030-01-15"), /Only covering one of their cooking nights/);
  assert.throws(() => settle(g, "2030-01-16"), /Only covering one of their cooking nights/, "Ada ate that one, and the night is owed to Bo anyway");
  assert.throws(() => run(g, "owner", one, "turn.settle", { turnId: id, mealId: mealOn(g, "2030-01-16") }), /Only the person/);
  g = run(g, "bo", bo, "group.leave");
  assert.equal(turns(g)[0].toUserId, "bo", "the record keeps who it was owed to");
  g = settle(g, "2030-01-15");
  assert.equal(turns(g)[0].status, "fulfilled");
});

test("owed nights saved before cooks were named stay owed to the group; one with no dinner booked names nobody", t => {
  at(t, "2030-01-01");
  let g = add(base());
  g = cook(g, "owner", one, "2030-01-08");
  g = cover(g, "couple", two, day, 0, 1);
  g = book(g, "couple", two, "2030-01-08");
  // As saved by the previous version: no toUserId at all, even though they ate Ada's Tuesday.
  g = JSON.parse(JSON.stringify(g));
  for (const x of g.owedTurns) { delete x.toUserId; delete x.fromMealId; }
  g = cover(g, "couple", two, "2030-01-14", 0, 1); // a new night for a week they eat nothing
  g = cook(g, "couple", two, "2030-01-22");
  g = cook(g, "couple", two, "2030-01-23");
  jump(t, "2030-01-24");
  g = run(g, "owner", one, "chat.send", { text: "Hi all" }); // any later action leaves both as they are
  const [old, unnamed] = turns(g);
  assert.equal("toUserId" in old, false, "no cook is guessed from old bookings");
  assert.equal(unnamed.toUserId, null);
  for (const turnId of [old.id, unnamed.id]) assert.throws(() => run(g, "owner", one, "turn.confirm", { turnId }), /Only the cook/);
  assert.equal(returnMeals(g).size, 0, "neither makes anyone's dinner free");
  g = run(g, "couple", two, "turn.settle", { turnId: old.id, mealId: mealOn(g, "2030-01-22") });
  g = run(g, "couple", two, "turn.settle", { turnId: unnamed.id, mealId: mealOn(g, "2030-01-23") });
  assert.deepEqual(turns(g).map(x => [x.status, "toUserId" in x]), [["fulfilled", false], ["fulfilled", true]]);
});

/* ---------- pick a day, owe a night, anyone cooks it ---------- */

const ask = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id)) => run(g, who, p, "day.request", { date, mode, dinerIds });
const withdraw = (g, who, p, date) => run(g, who, p, "day.withdraw", { date });
const waits = g => (g.dinnerRequests ?? []).map(r => [r.userId, r.date, r.mode, r.dinerIds.length]);
const claim = (g, who, p, date, patch = {}) => run(g, who, p, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4, ...patch });

test("pick a day and owe a night: any member can volunteer, and the night goes to that day's cook, not the first booking that week", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(g, "owner", one, "2030-01-08");
  assert.throws(() => ask(g, "stranger", one, "2030-01-10"), /accepted members/);
  g = ask(g, "couple", two, "2030-01-10", "table");
  assert.deepEqual(waits(g), [["couple", "2030-01-10", "table", 2]]);
  assert.deepEqual(turns(g).map(x => [x.userId, x.week, x.date, x.toUserId]), [["couple", day, "2030-01-10", null]]);
  assert.equal(coverage(g, "couple", day), 2, "one owed night covers the household all week");
  g = book(g, "couple", two, "2030-01-08");
  assert.equal(turns(g)[0].toUserId, null, "eating Ada's earlier dinner on that cover doesn't move the night to her");
  g = cook(g, "bo", bo, "2030-01-10");
  const thursday = g.dinners.find(d => d.date === "2030-01-10");
  assert.deepEqual(thursday.rsvps, { couple: { mode: "table", dinerIds: ["mo", "eli"] } }, "booked exactly as asked");
  assert.deepEqual(waits(g), []);
  assert.deepEqual(turns(g).map(x => [x.toUserId, x.fromMealId]), [["bo", thursday.id]]);
  assert.equal(turns(g).length, 1, "two dinners that week are still one owed night");
  assert.deepEqual(ledger(g, day), [], "an owed night isn't a payment");
  jump(t, "2030-01-09");
  assert.throws(() => run(g, "bo", bo, "turn.confirm", { turnId: turns(g)[0].id }), /happened/);
  jump(t, "2030-01-11");
  // Bo's Thursday has happened, so the night is Bo's: to ask Mo and Eli to cover a cooking night with, never to call even.
  assert.throws(() => run(g, "bo", bo, "turn.confirm", { turnId: turns(g)[0].id }), /Only covering one of your cooking nights/);
  assert.deepEqual([turns(g)[0].status, turns(g)[0].toUserId], ["pending", "bo"]);
});

test("owing from a dinner already posted owes that cook, whatever else is booked that week", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(g, "owner", one, "2030-01-08");
  g = cook(g, "bo", bo, "2030-01-10", 3);
  assert.throws(() => ask(g, "bo", bo, "2030-01-10"), /cooking this one/);
  assert.throws(() => ask(claim(g, "owner", one, "2030-01-09", { allowPickup: false }), "couple", two, "2030-01-09"), /Pickup is not available/);
  g = ask(g, "couple", two, "2030-01-10", "table");
  assert.deepEqual(g.dinners.find(d => d.date === "2030-01-10").rsvps.couple, { mode: "table", dinerIds: ["mo", "eli"] });
  g = book(g, "couple", two, "2030-01-08");
  assert.deepEqual(turns(g).map(x => [x.toUserId, x.fromMealId]), [["bo", mealOn(g, "2030-01-10")]]);
  assert.throws(() => ask(g, "owner", one, "2030-01-10", "table"), /No partial booking/, "seats still count: Bo, Mo and Eli fill three");
  assert.equal(g.dinners.find(d => d.date === "2030-01-10").rsvps.owner, undefined);
});

test("whichever lands first, asking for a night and claiming it book the same plate and owe the same cook", t => {
  at(t, "2030-01-01");
  const g = add(add(base()), "bo", bo);
  const askFirst = claim(ask(g, "couple", two, "2030-01-10", "table"), "owner", one, "2030-01-10");
  const claimFirst = ask(claim(g, "owner", one, "2030-01-10"), "couple", two, "2030-01-10", "table");
  for (const s of [askFirst, claimFirst]) {
    assert.deepEqual(s.dinners[0].rsvps, { couple: { mode: "table", dinerIds: ["mo", "eli"] } });
    assert.deepEqual(turns(s).map(x => [x.userId, x.date, x.toUserId]), [["couple", "2030-01-10", "owner"]]);
    assert.deepEqual(waits(s), []);
  }
  // Either way the plate asked for must fit: no table that's turned off.
  assert.throws(() => ask(claim(g, "owner", one, "2030-01-10", { allowTable: false }), "couple", two, "2030-01-10", "table"), /Eating together is not available/);
  assert.throws(() => claim(ask(g, "couple", two, "2030-01-10", "table"), "owner", one, "2030-01-10", { allowTable: false }), /asked for that option/);
  // Two volunteers: the second finds the night taken, and the plate is booked once.
  const first = claim(ask(g, "couple", two, "2030-01-10"), "owner", one, "2030-01-10");
  assert.throws(() => claim(first, "bo", bo, "2030-01-10"), /already claimed/);
});

test("a volunteer keeps every waiting plate as asked: options and seats can't be bypassed, and a refused claim changes nothing", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = ask(g, "couple", two, "2030-01-10", "table");
  g = ask(g, "bo", bo, "2030-01-10", "pickup");
  assert.deepEqual(waits(g), [["couple", "2030-01-10", "table", 2], ["bo", "2030-01-10", "pickup", 1]]);
  assert.throws(() => claim(g, "owner", one, "2030-01-10", { allowTable: false }), /asked for that option/);
  assert.throws(() => claim(g, "owner", one, "2030-01-10", { allowPickup: false }), /asked for that option/);
  assert.throws(() => claim(g, "owner", one, "2030-01-10", { seats: 2 }), /everyone waiting to eat together/);
  assert.deepEqual([g.dinners.length, waits(g).length], [0, 2]);
  g = claim(g, "owner", one, "2030-01-10", { seats: 3 });
  assert.deepEqual(g.dinners[0].rsvps, { couple: { mode: "table", dinerIds: ["mo", "eli"] }, bo: { mode: "pickup", dinerIds: ["bo"] } });
  assert.deepEqual(turns(g).map(x => [x.userId, x.toUserId]), [["couple", "owner"], ["bo", "owner"]]);
  // A request is as explicit as a booking.
  assert.throws(() => ask(g, "couple", two, "2030-01-09", "skip"));
  assert.throws(() => ask(g, "couple", two, "2030-01-09", "table", []));
  assert.throws(() => ask(g, "couple", two, "2030-01-09", "table", ["ada"]), /own diners/);
  assert.throws(() => ask(g, "couple", two, "2030-01-12"), /dinner nights/, "Saturday isn't one of this group's nights");
  jump(t, "2030-01-09");
  assert.throws(() => ask(g, "couple", two, "2030-01-08"), /passed/);
});

test("asking keeps the weekly rules: one owed night per household, one per diner, never a debt per dinner or anyone covered twice", t => {
  at(t, "2030-01-01");
  let h = add(base());
  h = ask(h, "couple", two, "2030-01-08");
  h = ask(h, "couple", two, "2030-01-10", "table");
  assert.deepEqual(turns(h).map(x => x.date), ["2030-01-08"], "a second day that week rides on the same night");
  assert.equal(waits(h).length, 2);
  // A night already owed for the week moves to the day picked instead of adding another.
  let c = cover(add(base()), "couple", two, day, 0, 1);
  c = ask(c, "couple", two, "2030-01-09");
  assert.deepEqual(turns(c).map(x => [x.date, x.toUserId]), [["2030-01-09", null]]);
  // A paid spot for one of a couple: a household night for both would cover that one twice.
  let p = cover(add(base()), "couple", two, day, 1, 0);
  assert.throws(() => ask(p, "couple", two, "2030-01-09"), /paid spot already covers one of you/);
  p = ask(p, "couple", two, "2030-01-09", "pickup", ["mo"]);
  assert.deepEqual([turns(p).length, waits(p).length], [0, 1], "the paid spot covers Mo, so nothing is owed");
  // Per diner: a night per person asked for, and changing the request never stacks.
  let i = add(base({ contributionRule: "individual" }));
  i = ask(i, "couple", two, "2030-01-09", "table", ["mo"]);
  assert.deepEqual([turns(i).length, coverage(i, "couple", day)], [1, 1]);
  i = ask(i, "couple", two, "2030-01-09", "table");
  assert.deepEqual(turns(i).map(x => x.date), ["2030-01-09", "2030-01-09"]);
  assert.equal(waits(i).length, 1, "one request per household and day");
  i = ask(i, "couple", two, "2030-01-09", "pickup", ["eli"]);
  assert.deepEqual([turns(i).length, waits(i)], [1, [["couple", "2030-01-09", "pickup", 1]]], "asking for fewer releases the extra night");
  // Older nights owed to the group, and nights whose cook is already fixed, are never moved.
  let l = JSON.parse(JSON.stringify(cover(add(base()), "couple", two, "2030-01-14", 0, 1)));
  delete l.owedTurns[0].toUserId;
  l = ask(l, "couple", two, "2030-01-15");
  assert.deepEqual([turns(l).length, "toUserId" in turns(l)[0], turns(l)[0].date], [1, false, undefined]);
  let f = add(base());
  f = cook(f, "owner", one, "2030-01-08");
  f = cover(f, "couple", two, day, 0, 1);
  f = book(f, "couple", two, "2030-01-08");
  jump(t, "2030-01-09");
  f = ask(f, "couple", two, "2030-01-10");
  assert.deepEqual(turns(f).map(x => [x.toUserId, x.date]), [["owner", undefined]], "Ada's Tuesday has happened, so the night stays hers");
});

test("withdrawing, skipping, cooking it yourself or a day passing unclaimed leave no phantom debts, and nobody owes themselves", t => {
  at(t, "2030-01-01");
  const g = cook(add(add(base()), "bo", bo), "owner", one, "2030-01-08");
  // Withdrawing with nothing else booked drops the night the request added.
  let w = withdraw(ask(g, "couple", two, "2030-01-10"), "couple", two, "2030-01-10");
  assert.deepEqual([waits(w), turns(w)], [[], []]);
  assert.throws(() => withdraw(w, "couple", two, "2030-01-10"), /haven’t asked/);
  assert.throws(() => withdraw(ask(g, "couple", two, "2030-01-10"), "bo", bo, "2030-01-10"), /haven’t asked/, "nobody withdraws someone else's request");
  // A night their other bookings that week rely on stays, owed as usual to the cook of their first dinner.
  w = book(ask(g, "couple", two, "2030-01-10"), "couple", two, "2030-01-08");
  w = withdraw(w, "couple", two, "2030-01-10");
  assert.deepEqual(turns(w).map(x => [x.toUserId, x.date]), [["owner", undefined]]);
  // Cooking the day you asked for replaces your request: no booking with yourself, no debt to yourself.
  const s = cook(ask(g, "couple", two, "2030-01-10", "table"), "couple", two, "2030-01-10");
  assert.deepEqual([s.dinners.find(d => d.date === "2030-01-10").rsvps, waits(s), turns(s)], [{}, [], []]);
  const si = cook(ask(add(base({ contributionRule: "individual" })), "couple", two, "2030-01-10", "table"), "couple", two, "2030-01-10");
  assert.deepEqual(turns(si), [], "per diner too");
  // Skipping the dinner someone volunteered for lets the night go.
  let k = cook(ask(g, "couple", two, "2030-01-10"), "bo", bo, "2030-01-10");
  assert.equal(turns(k)[0].toUserId, "bo");
  k = skip(k, "couple", two, "2030-01-10");
  assert.deepEqual(turns(k), []);
  // Nobody claims Thursday. With nothing else eaten, the request and its night lapse with the day...
  const u = ask(g, "couple", two, "2030-01-10");
  let v = book(ask(g, "couple", two, "2030-01-10"), "couple", two, "2030-01-08");
  jump(t, "2030-01-11");
  const shown = privateGroup(u, "couple");
  assert.deepEqual([waits(shown), turns(shown)], [[], []], "shown that way before anyone saves");
  const saved = run(u, "owner", one, "chat.send", { text: "Anyone?" });
  assert.deepEqual([waits(saved), turns(saved)], [[], []]);
  // ...but having eaten Ada's Tuesday on it, they owe Ada: a real night, made up by covering one of hers, not by marking it.
  v = run(v, "owner", one, "chat.send", { text: "Thanks for coming" });
  assert.deepEqual(turns(v).map(x => [x.toUserId, x.date, x.status]), [["owner", undefined, "pending"]]);
  assert.throws(() => run(v, "owner", one, "turn.confirm", { turnId: turns(v)[0].id }), /Only covering one of your cooking nights/);
});

test("a cook giving up keeps everyone's bookings for a replacement cook; a takeover keeps their night with the day; taking it yourself owes nobody", t => {
  at(t, "2030-01-01");
  let g = add(add(add(base()), "bo", bo), "cy", cy);
  g = ask(g, "couple", two, "2030-01-10", "table");
  g = cook(g, "bo", bo, "2030-01-10");
  g = book(cover(g, "owner", one, day, 1, 0), "owner", one, "2030-01-10");
  assert.equal(turns(g)[0].toUserId, "bo");
  g = run(g, "bo", bo, "meal.remove", { mealId: mealOn(g, "2030-01-10") });
  const left = g.dinners.find(d => d.date === "2030-01-10");
  assert.deepEqual([left.cookId, left.rsvps, waits(g)], ["", { couple: { mode: "table", dinerIds: ["mo", "eli"] }, owner: { mode: "pickup", dinerIds: ["ada"] } }, []],
    "Mo and Eli, and Ada, keep their plates for whoever takes it over");
  assert.deepEqual(turns(g).map(x => [x.date, x.toUserId]), [["2030-01-10", null]], "nobody to owe until then");
  g = run(g, "cy", cy, "meal.accept", { id: mealOn(g, "2030-01-10"), date: "2030-01-10", menu: "Rice bowls", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "18:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 });
  assert.equal(turns(g)[0].toUserId, "cy");
  g = run(g, "cy", cy, "meal.swap", { mealId: mealOn(g, "2030-01-10"), requested: true });
  g = run(g, "owner", one, "meal.take", { mealId: mealOn(g, "2030-01-10") });
  assert.deepEqual(g.dinners.find(d => d.date === "2030-01-10").rsvps, {}, "bookings clear on a takeover, as always");
  assert.deepEqual(turns(g).map(x => [x.date, x.toUserId]), [["2030-01-10", null]], "the night stays with Thursday");
  g = book(g, "couple", two, "2030-01-10", "table");
  assert.equal(turns(g)[0].toUserId, "owner");
  let m = ask(add(add(base()), "bo", bo), "bo", bo, "2030-01-10");
  m = cook(m, "owner", one, "2030-01-10");
  assert.equal(turns(m)[0].toUserId, "owner");
  m = run(m, "owner", one, "meal.swap", { mealId: mealOn(m, "2030-01-10"), requested: true });
  m = run(m, "bo", bo, "meal.take", { mealId: mealOn(m, "2030-01-10") });
  assert.deepEqual(turns(m), [], "Bo cooks it now, so Bo owes nobody for it");
});

test("a waiting request is a commitment: its cover can't be pulled, recorded transfers hold, and only members take part", t => {
  at(t, "2030-01-01");
  const g = ask(add(add(base()), "bo", bo), "couple", two, "2030-01-10");
  assert.throws(() => cover(g, "couple", two, day, 0, 0), /waiting for a cook/);
  const paid = cover(g, "couple", two, day, 2, 0);
  assert.deepEqual([turns(paid).length, waits(paid).length], [0, 1], "switching to paid spots keeps the request, owed to nobody");
  assert.throws(() => run(g, "couple", two, "group.leave"), /owed cooking nights/);
  assert.equal("dinnerRequests" in publicGroup(g), false, "never in the public listing");
  assert.throws(() => privateGroup(g, "stranger"), /Join/);
  assert.throws(() => run(g, "stranger", one, "day.withdraw", { date: "2030-01-10" }), /accepted members/);
  // A covered request goes when its household leaves.
  const left = run(ask(cover(g, "bo", bo, day, 1, 0), "bo", bo, "2030-01-09"), "bo", bo, "group.leave");
  assert.deepEqual(waits(left), [["couple", "2030-01-10", "pickup", 2]]);
  // Bo's paid spot pays each night's cook; once Bo marks Ada's share sent, a claim that would change it is refused.
  let r = cover(cook(g, "owner", one, "2030-01-08"), "bo", bo, day, 1, 0);
  r = run(r, "bo", bo, "payment.sent", { week: day, toUserId: "owner", cents: 500, value: true });
  assert.throws(() => claim(r, "owner", one, "2030-01-10"), /recorded transfer/);
  assert.deepEqual(waits(r), [["couple", "2030-01-10", "pickup", 2]], "the request still waits");
});
