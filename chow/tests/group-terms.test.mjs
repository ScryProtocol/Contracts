import test from "node:test";
import assert from "node:assert/strict";
import { changeGroup, createGroup, ledger, publicGroup, spotParts, weekPays } from "../app/lib/domain.ts";

// Hosts can change the price and the dinner nights at any time. A change applies from now on, this week included, and
// everything already agreed stays on the terms it was agreed on: paid spots already taken keep their price and nights,
// payments to cook a night (offers still waiting included) and to one cook for the week their amount, payments for one
// dinner saved before their price, and dinners already claimed their night, bookings and all. How cooking counts and
// the currency stay fixed after the first commitment.
// tests/joining-roles.test.mjs covers ongoing paid spots across a new price.

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "sakura", diners: [{ id: "cy", name: "Cy", diet: "" }] };
// £25 a week and four dinner nights, Tuesday to Friday: a paid spot's share of one night is £6.25.
const base = (patch = {}) => createGroup("owner", one, {
  name: "Supper", description: "Dinner together", area: "Camden", color: "matcha",
  eligibility: "mixed", contributionRule: "household", listed: true, accepting: true,
  maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id = "couple", profile = two) {
  g = run(g, id, profile, "group.request", { inviteCode: g.inviteCode });
  return run(g, "owner", one, "request.approve", { userId: id }, profile);
}
const at = (t, when) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") }); };
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
const on = (g, date) => g.dinners.find(d => d.date === date);
const meal = (date, patch = {}) => ({ date, menu: "Dal", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6, ...patch });
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { ...meal(date), venueId: g.venues[0].id });
const book = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id), extra = {}) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds, ...extra });
const cover = (g, who, p, week, spots, owed, extra = {}) => run(g, who, p, "week.cover", { week, spots, owed, ...(g.termsRevision === undefined ? {} : { termsRevision: g.termsRevision }), ...extra });
const ask = (g, who, p, date, mode = "pickup") => run(g, who, p, "day.request", { date, mode, dinerIds: p.diners.map(d => d.id) });
const update = (g, patch) => run(g, "owner", one, "group.update", patch);
const lines = (g, week = W) => ledger(g, week).map(l => [l.from, l.to, l.cents, l.kind ?? l.mealId]);
const paid = g => weekPays(g).map(p => [p.week, p.userId, p.toUserId, p.basis, p.diners, p.cents]);
/** Refused with `pattern` and status `code`, leaving the group exactly as it was. */
function refused(g, change, pattern, code = 422) {
  const before = JSON.stringify(g);
  assert.throws(change, e => e.status === code && pattern.test(e.message), String(pattern));
  assert.equal(JSON.stringify(g), before);
}

// The clock starts on Tuesday 1 January 2030. The week in question runs Tuesday 8 to Friday 11 January; W2 is the next.
const W = "2030-01-07", TUE = "2030-01-08", WED = "2030-01-09", THU = "2030-01-10", FRI = "2030-01-11";
const NEXT_FRI = "2030-01-18", LATER_FRI = "2030-01-25";

test("the price and dinner nights change after the first commitment, from this week; how cooking counts and the currency don't", t => {
  at(t, "2030-01-01");
  let g = cover(cook(add(base()), "owner", one, WED), "couple", two, W, 2, 0);
  refused(g, () => update(g, { contributionRule: "individual" }), /fixed after the first commitment/);
  refused(g, () => update(g, { currency: "EUR" }), /fixed after the first commitment/);
  refused(g, () => run(g, "couple", two, "group.update", { weeklyPrice: 3000 }), /Only hosts/, 403);
  g = update(g, { weeklyPrice: 3000, nights: [1, 2, 3] });
  assert.deepEqual([g.weeklyPrice, g.nights, publicGroup(g).weeklyPrice, publicGroup(g).nights], [3000, [1, 2, 3], 3000, [1, 2, 3]]);
  // Nobody committed to anything yet: nothing to keep.
  const fresh = update(base(), { weeklyPrice: 3000, nights: [0, 2] });
  assert.deepEqual([fresh.weeklyPrice, fresh.nights, "keptSpots" in fresh, "dinnerPays" in fresh], [3000, [0, 2], false, false]);
});

test("paid spots already taken keep the price and nights they were taken on, marks and all; spots taken since are on the new ones", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(cook(g, "owner", one, WED), "bo", bo, FRI);
  g = cover(g, "couple", two, W, 2, 0);
  assert.deepEqual(lines(g), [["couple", "owner", 1250, undefined], ["couple", "bo", 1250, undefined]], "£6.25 a night each for Ada's Wednesday and Bo's Friday");
  g = run(g, "couple", two, "payment.sent", { week: W, toUserId: "owner", cents: 1250, value: true });
  // £30 from now on, and Friday is no longer a dinner night. Bo's Friday dinner stays, and so does what the couple owes for it.
  g = update(g, { weeklyPrice: 3000, nights: [1, 2, 3] });
  assert.deepEqual(ledger(g, W).map(l => [l.to, l.cents, l.sent]), [["owner", 1250, true], ["bo", 1250, false]]);
  assert.deepEqual(g.keptSpots, { [W]: { couple: [{ spots: 2, cents: 2500, nights: [1, 2, 3, 4] }] } });
  assert.equal(on(g, FRI).cookId, "bo");
  // Cy takes a spot this week after the change: £30 over Tuesday to Thursday, so £10 for Ada's Wednesday and nothing for
  // Friday, which isn't one of the nights any more.
  g = cover(add(g, "cy", cy), "cy", cy, W, 1, 0);
  assert.deepEqual(lines(g).filter(([from]) => from === "cy"), [["cy", "owner", 1000, undefined]]);
  assert.deepEqual(lines(g).filter(([from]) => from === "couple"), [["couple", "owner", 1250, undefined], ["couple", "bo", 1250, undefined]]);
});

test("spots that go, go newest first, and a spot taken again once they've all gone is on the terms then", t => {
  at(t, "2030-01-01");
  let g = cook(add(base({ contributionRule: "individual" })), "owner", one, WED);
  g = cover(g, "couple", two, W, 1, 0);
  g = update(g, { weeklyPrice: 3000 });
  g = cover(g, "couple", two, W, 2, 0);
  assert.deepEqual(spotParts(g, W, "couple"), [{ spots: 1, cents: 2500, nights: [1, 2, 3, 4] }, { spots: 1, cents: 3000, nights: [1, 2, 3, 4] }]);
  assert.deepEqual(lines(g), [["couple", "owner", 1375, undefined]], "£6.25 for the spot taken at £25, £7.50 for the one at £30");
  const fewer = cover(g, "couple", two, W, 1, 0);
  assert.deepEqual(lines(fewer), [["couple", "owner", 625, undefined]], "the newest goes: the spot at £25 stays");
  const none = cover(fewer, "couple", two, W, 0, 0);
  assert.equal("keptSpots" in none, false, "nothing kept once its spots have gone");
  assert.deepEqual(lines(cover(none, "couple", two, W, 1, 0)), [["couple", "owner", 750, undefined]], "taken again, it's at £30");
});

test("weeks that are over keep what they owed, and a price changed back keeps nothing", t => {
  at(t, "2030-01-01");
  let g = cover(cook(add(base()), "owner", one, WED), "couple", two, W, 1, 0);
  assert.deepEqual(lines(g), [["couple", "owner", 625, undefined]]);
  const back = update(update(g, { weeklyPrice: 3000 }), { weeklyPrice: 2500 });
  assert.deepEqual(["keptSpots" in back, lines(back)], [false, [["couple", "owner", 625, undefined]]]);
  jump(t, "2030-01-15");
  const before = ledger(g, W);
  g = update(g, { weeklyPrice: 4000, nights: [2] });
  assert.deepEqual(ledger(g, W), before, "not £40 for a single Wednesday");
});

test("a night that stops being a dinner night keeps the dinners and waits already on it, and takes nothing new", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(g, "owner", one, FRI);
  g = ask(g, "bo", bo, NEXT_FRI);
  g = update(g, { nights: [1, 2, 3] });
  // Ada's Friday is still hers to edit, and still bookable, here owing her a night for it.
  const edited = run(g, "owner", one, "meal.save", { ...meal(FRI, { menu: "Soup" }), id: on(g, FRI).id, venueId: on(g, FRI).venueId });
  assert.equal(on(edited, FRI).menu, "Soup");
  const booked = ask(g, "couple", two, FRI);
  assert.deepEqual(on(booked, FRI).rsvps.couple, { mode: "pickup", dinerIds: ["mo", "eli"] });
  assert.deepEqual(booked.owedTurns.filter(x => x.userId === "couple").map(x => [x.date, x.toUserId]), [[FRI, "owner"]]);
  // Bo, already waiting next Friday, can change that request, and anyone can still cook it for them.
  const changed = ask(g, "bo", bo, NEXT_FRI, "table");
  assert.deepEqual((changed.dinnerRequests ?? []).map(r => [r.userId, r.date, r.mode]), [["bo", NEXT_FRI, "table"]]);
  const claimed = run(g, "couple", two, "meal.save", { ...meal(NEXT_FRI), venueId: g.venues[0].id });
  assert.deepEqual([on(claimed, NEXT_FRI).cookId, on(claimed, NEXT_FRI).rsvps.bo], ["couple", { mode: "pickup", dinerIds: ["bo"] }]);
  // Nothing new starts on a Friday: no other claim, and no new request.
  refused(g, () => run(g, "couple", two, "meal.save", { ...meal(LATER_FRI), venueId: g.venues[0].id }), /configured cooking night/);
  refused(g, () => ask(g, "couple", two, LATER_FRI), /dinner nights/);
  refused(g, () => ask(g, "couple", two, NEXT_FRI), /dinner nights/);
});

test("a payment to cook a night, an offer still waiting, and a payment to one cook for the week each keep their amount", t => {
  at(t, "2030-01-01");
  let g = add(add(add(base({ contributionRule: "individual" })), "bo", bo), "cy", cy);
  g = cook(cook(cook(g, "owner", one, TUE), "owner", one, THU), "cy", cy, FRI);
  // Ada pays Bo £25 to cook her Thursday; Cy offers Friday to anyone at £25.
  g = run(g, "owner", one, "night.ask", { mealId: on(g, THU).id, toUserId: null, cents: 2500 });
  g = run(g, "bo", bo, "night.accept", { payId: g.nightPays[0].id, venueId: g.venues[0].id });
  g = run(g, "cy", cy, "night.ask", { mealId: on(g, FRI).id, toUserId: null, cents: 2500 });
  // Mo booked Tuesday on a payment to Ada for the week, as saved before paying covered your own night instead.
  g = JSON.parse(JSON.stringify(g));
  on(g, TUE).rsvps.couple = { mode: "table", dinerIds: ["mo"] };
  g.weekPays = [{ id: "wp-mo", week: W, userId: "couple", toUserId: "owner", basis: "diner", diners: 1, cents: 2500, at: Date.parse("2029-12-31T12:00:00Z") }];
  jump(t, WED);
  g = update(g, { weeklyPrice: 3000 });
  assert.deepEqual([paid(g), lines(g)], [[[W, "couple", "owner", "diner", 1, 2500]], [["couple", "owner", 2500, "week"], ["owner", "bo", 2500, "night"]]], "still £25 each, as agreed");
  // The offer still waiting is taken at the £25 it was made at, never repriced.
  g = run(g, "bo", bo, "night.accept", { payId: g.nightPays.find(p => p.status === "pending").id, venueId: g.venues[0].id });
  assert.deepEqual(lines(g).filter(l => l[3] === "night"), [["owner", "bo", 2500, "night"], ["cy", "bo", 2500, "night"]]);
  // Adding Eli to Mo's payment for the week is no longer done: Eli needs cover of their own.
  refused(g, () => cover(g, "couple", two, W, 0, 0, { weekPay: { toUserId: "owner", basis: "diner", diners: 2, cents: 5500 }, was: { toUserId: "owner", cents: 2500 } }), /no longer pays a cook for your whole week/, 409);
});

test("a payment for one dinner saved before keeps the price it was agreed at", t => {
  at(t, "2030-01-01");
  let g = cook(add(base({ contributionRule: "individual" })), "owner", one, WED);
  // As an older version saved it: Mo's plate on Wednesday, paid for on its own.
  g = JSON.parse(JSON.stringify(g));
  on(g, WED).rsvps.couple = { mode: "table", dinerIds: ["mo"] };
  g.dinnerPays = [{ mealId: on(g, WED).id, userId: "couple", diners: 1, at: 1, basis: "diner" }];
  assert.deepEqual(lines(g), [["couple", "owner", 2500, on(g, WED).id]]);
  g = update(g, { weeklyPrice: 3000 });
  assert.deepEqual([lines(g), g.dinnerPays.map(p => p.price)], [[["couple", "owner", 2500, on(g, WED).id]], [2500]]);
});
