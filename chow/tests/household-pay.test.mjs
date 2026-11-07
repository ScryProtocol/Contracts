import test from "node:test";
import assert from "node:assert/strict";
import { autoPlate, changeGroup, coverage, createGroup, ledger, payBasis, privateGroup, publicGroup, rollForward, weekPays } from "../app/lib/domain.ts";
import { readDemoGroups, saveDemoGroups, changeDemoGroups } from "../app/lib/demo-groups.ts";

// Payments saved before paying covered your own night instead (see tests/night-pay.test.mjs). A payment to one cook for
// the week was priced on the group's rule: per household, the group's price once for the whole household, one or both
// of them; per diner, the price for each diner paid for. A payment for one dinner, saved before that, keeps the one
// dinner and amount it was agreed at. Each keeps covering exactly what it was agreed for, at its amount, and no new ones
// are made. tests/full-pay.test.mjs covers the rest of a payment to one cook for the week as saved.

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
// £25 a week and four dinner nights, Tuesday to Friday: a weekly spot's share of one night is £6.25.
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
const on = (g, date) => g.dinners.find(d => d.date === date);
const cook = (g, who, p, date, seats = 6) => run(g, who, p, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats });
const book = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id), extra = {}) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds, ...extra });
const cover = (g, who, p, week, spots, owed, extra = {}) => run(g, who, p, "week.cover", { week, spots, owed, ...extra });
/** Paying Ada for the week, as older screens sent it. */
const pay = (diners, cents, basis = "household", toUserId = "owner") => ({ weekPay: { toUserId, basis, diners, cents } });
const agreed = g => weekPays(g).map(p => [p.week, p.userId, p.toUserId, p.basis, p.diners, p.cents]);
const saved = g => (g.dinnerPays ?? []).map(p => [p.mealId, p.userId, p.diners, p.basis]);
const lines = (g, week = W) => ledger(g, week).map(l => [l.from, l.to, l.cents, l.kind ?? l.mealId]);
/**
 * As an older version saved a payment for `date`'s dinner only: `who`'s plate there, `diners` of them paid for, on
 * `basis` (none, as saved before households paid once, means per diner).
 */
function paidDinner(g, who, date, dinerIds, diners, basis) {
  const s = JSON.parse(JSON.stringify(g));
  const d = s.dinners.find(x => x.date === date);
  d.rsvps[who] = { mode: "table", dinerIds };
  s.dinnerPays = [...(s.dinnerPays ?? []), { mealId: d.id, userId: who, diners, at: 1, ...(basis ? { basis } : {}) }];
  return s;
}
/** As saved before paying covered your own night: `who` pays Ada `cents` for the week of W, for `diners` of them, on `basis`. */
function paidWeek(g, who, diners, cents, basis = "household") {
  const s = JSON.parse(JSON.stringify(g));
  s.weekPays = [...(s.weekPays ?? []), { id: `wp-${who}`, week: W, userId: who, toUserId: "owner", basis, diners, cents, at: 1 }];
  return s;
}
function refused(g, change, pattern, code = 422) {
  const before = JSON.stringify(g);
  assert.throws(change, e => e.status === code && pattern.test(e.message), String(pattern));
  assert.equal(JSON.stringify(g), before);
}
const NO_WEEK = /no longer pays a cook for your whole week/;

// The clock starts on Tuesday 1 January 2030. The week in question runs Tuesday 8 to Friday 11 January.
const W = "2030-01-07", WED = "2030-01-09", FRI = "2030-01-11";

test("per household, a payment for the week saved before covers the whole household at its one price, one or both of them, and none is made now", t => {
  at(t, "2030-01-01");
  const g = cook(add(base()), "owner", one, WED);
  const both = paidWeek(g, "couple", 2, 2500);
  assert.deepEqual([lines(both), agreed(both), coverage(both, "couple", W)], [[["couple", "owner", 2500, "week"]], [[W, "couple", "owner", "household", 2, 2500]], 2]);
  // Only Mo comes on Wednesday, both of them on Friday: the same one price, never twice.
  const mo = book(both, "couple", two, WED, "pickup", ["mo"]);
  const fri = book(cook(mo, "owner", one, FRI), "couple", two, FRI, "table", ["mo", "eli"]);
  assert.deepEqual([lines(fri), agreed(fri)], [[["couple", "owner", 2500, "week"]], agreed(both)], "both of them on Friday, on that same £25");
  // No new one is made, on any terms: paying covers your own night now.
  for (const terms of [pay(2, 2500), pay(2, 5000, "diner"), pay(1, 2500)]) refused(g, () => book(g, "couple", two, WED, "table", ["mo", "eli"], terms), NO_WEEK, 409);
  refused(g, () => book(g, "couple", two, WED, "table", ["mo", "eli"]), /owe a night/);
});

test("per diner, a payment for the week saved before covers the diners paid for; it can't be raised now, and stops before the week starts", t => {
  at(t, "2030-01-01");
  const g = cook(add(base({ contributionRule: "individual" })), "owner", one, WED);
  const mo = paidWeek(g, "couple", 1, 2500, "diner");
  assert.deepEqual([lines(mo), coverage(mo, "couple", W)], [[["couple", "owner", 2500, "week"]], 1]);
  const booked = book(mo, "couple", two, WED, "pickup", ["mo"]);
  refused(booked, () => book(booked, "couple", two, WED, "pickup", ["mo", "eli"]), /owe a night/);
  // Bringing Eli onto it, as screens could before, is refused: Eli is covered another way, beside it.
  const was = { toUserId: "owner", cents: 2500 };
  refused(booked, () => cover(booked, "couple", two, W, 0, 0, { weekPay: { toUserId: "owner", basis: "diner", diners: 2, cents: 5000 }, was }), NO_WEEK, 409);
  const eli = cover(booked, "couple", two, W, 0, 1, { owedTo: "owner" });
  assert.deepEqual([coverage(eli, "couple", W), agreed(eli), eli.owedTurns.map(x => x.toUserId)], [2, agreed(mo), ["owner"]]);
  assert.deepEqual(on(book(eli, "couple", two, WED, "pickup", ["mo", "eli"]), WED).rsvps.couple.dinerIds, ["mo", "eli"]);
  // Before the week starts it can stop, an owed night taking its place in the same save, as it was shown.
  const owing = cover(booked, "couple", two, W, 0, 1, { owedTo: "owner", weekPay: null, was });
  assert.deepEqual([agreed(owing), lines(owing), coverage(owing, "couple", W)], [[], [], 1]);
});

test("joining automatically never takes on a payment, and books every dinner a payment for the week saved before covers, only that week", t => {
  at(t, "2030-01-01");
  let g = add(base());
  g = cook(g, "owner", one, WED);
  g = run(g, "couple", two, "plan.save", { cook: null, join: { dinerIds: ["mo", "eli"], mode: "pickup" } });
  assert.deepEqual([on(g, WED).rsvps.couple, autoPlate(g, "couple", on(g, WED), "2030-01-01"), agreed(g)], [undefined, "cover", []]);
  g = run(paidWeek(g, "couple", 2, 2500), "owner", one, "chat.send", { text: "Paid for the week" });
  g = cook(g, "owner", one, FRI);
  const auto = { mode: "pickup", dinerIds: ["mo", "eli"], auto: true };
  assert.deepEqual([on(g, WED).rsvps.couple, on(g, FRI).rsvps.couple, lines(g)], [auto, auto, [["couple", "owner", 2500, "week"]]], "booked on the payment, with nothing new to pay");
  g = cook(g, "owner", one, "2030-01-15");
  assert.deepEqual([on(g, "2030-01-15").rsvps.couple, lines(g, "2030-01-14")], [undefined, []], "the week after isn't covered");
  assert.equal(rollForward(g), null);
});

test("payments for one dinner saved before keep that dinner and amount: shrinking, the household price, marked transfers, and no new ones", t => {
  at(t, "2030-01-01");
  let g = add(base());
  g = cook(g, "owner", one, WED);
  const wed = on(g, WED).id;
  // As v19 saved it: the household price, for Mo.
  const v19 = paidDinner(g, "couple", WED, ["mo"], 1, "household");
  assert.deepEqual([payBasis(v19, "couple", wed), lines(v19)], ["household", [["couple", "owner", 2500, wed]]]);
  // Eli joins on that one price, and leaving costs no less; other changes never convert it.
  const both = book(v19, "couple", two, WED, "table", ["mo", "eli"]);
  assert.deepEqual([lines(both), saved(both)], [[["couple", "owner", 2500, wed]], [[wed, "couple", 2, "household"]]]);
  const later = run(v19, "owner", one, "chat.send", { text: "Hi" });
  assert.deepEqual([lines(later), later.dinnerPays, "weekPays" in later], [lines(v19), v19.dinnerPays, false]);
  // Skipping lets an unmarked one go, and nothing makes a new one: older screens' payments for one dinner are refused.
  const skipped = book(v19, "couple", two, WED, "skip", []);
  assert.deepEqual([lines(skipped), saved(skipped)], [[], []]);
  refused(skipped, () => book(skipped, "couple", two, WED, "pickup", ["mo"]), /owe a night/);
  refused(skipped, () => book(skipped, "couple", two, WED, "pickup", ["mo"], { pay: { cookId: "owner", diners: 1, cents: 2500 } }), /no longer paid dinner by dinner/, 409);
  // Marked sent, it holds as recorded: the dinner can't be skipped or removed under it.
  const sent = run(v19, "couple", two, "payment.sent", { week: W, toUserId: "owner", cents: 2500, mealId: wed, value: true });
  assert.deepEqual(ledger(book(sent, "couple", two, WED, "table", ["mo", "eli"]), W).map(l => [l.cents, l.sent]), [[2500, true]]);
  refused(sent, () => book(sent, "couple", two, WED, "skip", []), /recorded transfer/);
  refused(sent, () => run(sent, "owner", one, "meal.remove", { mealId: wed }), /recorded transfer/);

  // As v18 saved it: no basis, which always meant per diner, £50 for the two of them.
  const v18 = paidDinner(g, "couple", WED, ["mo", "eli"], 2);
  assert.deepEqual([payBasis(v18, "couple", wed), lines(v18)], ["diner", [["couple", "owner", 5000, wed]]]);
  const mo = book(v18, "couple", two, WED, "table", ["mo"]);
  assert.deepEqual([lines(mo), saved(mo)], [[["couple", "owner", 2500, wed]], [[wed, "couple", 1, undefined]]]);
  // Bringing Eli back takes cover for the week now: never another payment for that dinner, nor one for the week.
  refused(mo, () => book(mo, "couple", two, WED, "table", ["mo", "eli"]), /owe a night/);
  refused(mo, () => book(mo, "couple", two, WED, "table", ["mo", "eli"], { pay: { cookId: "owner", diners: 1, cents: 2500 } }), /no longer paid dinner by dinner/, 409);
  refused(mo, () => book(mo, "couple", two, WED, "table", ["mo", "eli"], pay(2, 2500)), NO_WEEK, 409);
  // An owed night covers both of them: it takes over from the unmarked payment for Wednesday, never charging twice.
  const owed = book(cover(mo, "couple", two, W, 0, 1), "couple", two, WED, "table", ["mo", "eli"]);
  assert.deepEqual([lines(owed), saved(owed)], [[], []]);
  // Marked sent, that payment holds as recorded, so the owed night can't take it over until the mark is undone.
  const marked = run(mo, "couple", two, "payment.sent", { week: W, toUserId: "owner", cents: 2500, mealId: wed, value: true });
  refused(marked, () => cover(marked, "couple", two, W, 0, 1), /recorded transfer/);
});

test("both kinds survive saving and loading, stay among members, and practice spaces keep them on the device", t => {
  at(t, "2030-01-01");
  let g = add(base());
  g = cook(g, "owner", one, WED);
  const wed = on(g, WED).id;
  const stored = JSON.parse(JSON.stringify(paidDinner(g, "couple", WED, ["mo"], 1, "household")));
  assert.deepEqual(saved(stored), [[wed, "couple", 1, "household"]]);
  assert.deepEqual(lines(book(stored, "couple", two, WED, "table", ["mo", "eli"])), [["couple", "owner", 2500, wed]], "reloaded, Eli still joins on that price");
  assert.deepEqual(saved(privateGroup(stored, "owner")), saved(stored), "members see it");
  const week = paidWeek(g, "couple", 2, 2500);
  assert.deepEqual(agreed(privateGroup(week, "owner")), [[W, "couple", "owner", "household", 2, 2500]]);
  for (const listing of [JSON.stringify(publicGroup(stored)), JSON.stringify(publicGroup(week))]) {
    for (const secret of ["dinnerPays", "weekPays", "basis", wed]) assert.ok(!listing.includes(secret), secret);
  }

  // Practice: a household payment, and an older one without a basis, each round-trip through device storage as saved.
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  let groups = changeDemoGroups([], "user-a", one, "group.request", { groupId: "sample:peckham-potluck" });
  groups = changeDemoGroups(groups, "user-a", one, "demo.approve", { groupId: "sample:peckham-potluck" });
  const host = { id: "practice-dinner", date: WED, menu: "Practice dal", ingredients: "", allergens: "", note: "",
    cookId: "demo:host", venueId: groups[0].venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4, swapRequested: false,
    rsvps: { "user-a": { mode: "pickup", dinerIds: ["ada"] } } };
  const practice = { ...groups[0], dinners: [host], dinnerPays: [{ mealId: host.id, userId: "user-a", diners: 1, at: 1, basis: "household" }] };
  saveDemoGroups(storage, "user-a", [practice]);
  assert.deepEqual(readDemoGroups(storage, "user-a"), [practice]);
  assert.deepEqual(ledger(readDemoGroups(storage, "user-a")[0], W).map(l => l.cents), [practice.weeklyPrice]);
  const older = { ...practice, dinnerPays: [{ mealId: host.id, userId: "user-a", diners: 1, at: 1 }] };
  saveDemoGroups(storage, "user-a", [older]);
  assert.deepEqual(readDemoGroups(storage, "user-a"), [older], "an older payment stays without a basis");
  saveDemoGroups(storage, "user-a", [{ ...practice, dinnerPays: [{ ...practice.dinnerPays[0], basis: "everyone" }] }]);
  assert.deepEqual(readDemoGroups(storage, "user-a"), [], "an unknown basis is rejected");
});
