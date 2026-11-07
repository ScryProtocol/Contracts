import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, coverage, giveUpGap, ledger, rollForward } from "../app/lib/domain.ts";

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const base = (patch = {}) => createGroup("owner", one, {
  name: "Supper", description: "Dinner together", area: "Camden", color: "matcha",
  eligibility: "mixed", contributionRule: "household", listed: false, accepting: true,
  maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id = "couple", profile = two) {
  g = run(g, id, profile, "group.request", { inviteCode: g.inviteCode });
  return run(g, "owner", one, "request.approve", { userId: id }, profile);
}
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
const on = (g, date) => g.dinners.find(d => d.date === date);
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const book = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id), extra = {}) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds, ...extra });
const cover = (g, who, p, week, spots, owed) => run(g, who, p, "week.cover", { week, spots, owed });
/** Gives up `date`'s dinner; `replace` is the cover added to keep your own plates: { week, spots, owed }. */
const giveUp = (g, who, p, date, replace) => run(g, who, p, "meal.remove", { mealId: on(g, date).id, ...(replace === undefined ? {} : { replace }) });
/** Takes over `date`'s dinner, given up and waiting for a replacement cook, with the cooking form's fields. */
const accept = (g, who, p, date) => run(g, who, p, "meal.accept", { id: on(g, date).id, date, menu: "Soup", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const turns = g => g.owedTurns ?? [];
const lines = (g, week) => ledger(g, week).map(l => [l.from, l.to, l.cents]);
/** Refused with `pattern` and status `code` ("zod": malformed input), leaving the group exactly as it was. */
function refused(g, change, pattern, code = 422) {
  const before = JSON.stringify(g);
  assert.throws(change, e => (code === "zod" ? e.name === "ZodError" : e.status === code && pattern.test(e.message)));
  assert.equal(JSON.stringify(g), before);
}

// The clock starts on Tuesday 1 January 2030. The week in question runs Monday 7 to Friday 11 January.
const W = "2030-01-07", TUE = "2030-01-08", WED = "2030-01-09", THU = "2030-01-10", FRI = "2030-01-11";
const owe = (owed = 1, week = W) => ({ week, spots: 0, owed });
const pay = (spots = 1, week = W) => ({ week, spots, owed: 0 });

test("the reported deadlock: a cook whose own booking rides on cooking Thursday gives it up in one change, owing or paying as they choose", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(cook(g, "owner", one, WED), "bo", bo, THU);
  g = book(g, "bo", bo, WED);
  // Giving it up would strand Wednesday, and cooking already covers Bo, so no cover can be added first.
  refused(g, () => giveUp(g, "bo", bo, THU), /existing booking\. Change the booking, or choose to take a spot or owe a night/);
  refused(g, () => cover(g, "bo", bo, W, 0, 1), /already cover/);
  refused(g, () => cover(g, "bo", bo, W, 1, 0), /already cover/);
  // What it leaves missing, worked out the way the change itself does: one diner, for Wednesday.
  assert.deepEqual(giveUpGap(g, "bo", on(g, THU).id), { week: W, diners: 1, dates: [WED], spots: 1, owed: 1 });
  assert.equal(giveUpGap(g, "owner", on(g, THU).id), null, "only the cook has plates to keep with it");
  // Owing: Bo is off Thursday at once, and it waits for a replacement cook; Wednesday stays exactly as booked, and one
  // night is owed to Wednesday's cook. No money.
  const owed = giveUp(g, "bo", bo, THU, owe());
  assert.deepEqual([on(owed, THU).cookId, on(owed, THU).replacing.from, on(owed, THU).rsvps], ["", "bo", {}]);
  assert.deepEqual(on(owed, WED).rsvps.bo, { mode: "pickup", dinerIds: ["bo"] });
  assert.deepEqual(turns(owed).map(x => [x.userId, x.week, x.status, x.toUserId, x.date]), [["bo", W, "pending", "owner", undefined]]);
  assert.deepEqual([owed.paidSpots, lines(owed, W)], [{}, []]);
  // Paying: one spot, its share to Wednesday's cook. No debt.
  const paid = giveUp(g, "bo", bo, THU, pay());
  assert.deepEqual([paid.paidSpots[W].bo, turns(paid), lines(paid, W)], [1, [], [["bo", "owner", 500]]]);
  // Sent again, it finds the night already given up and adds nothing.
  refused(owed, () => run(owed, "bo", bo, "meal.remove", { mealId: on(g, THU).id, replace: owe() }), /already given this up/, 409);
});

test("couples under both rules get exactly the cover missing, on top of what they already pay or owe", t => {
  at(t, "2030-01-01");
  // Per household: cooking Thursday covers both. One owed night keeps both plates; paying takes a spot each.
  let h = add(base());
  h = cook(cook(h, "owner", one, WED), "couple", two, THU);
  h = book(h, "couple", two, WED, "table");
  assert.deepEqual(giveUpGap(h, "couple", on(h, THU).id), { week: W, diners: 2, dates: [WED], spots: 2, owed: 1 });
  const hOwed = giveUp(h, "couple", two, THU, owe());
  assert.deepEqual([turns(hOwed).length, coverage(hOwed, "couple", W), on(hOwed, WED).rsvps.couple], [1, 2, { mode: "table", dinerIds: ["mo", "eli"] }]);
  const hPaid = giveUp(h, "couple", two, THU, pay(2));
  assert.deepEqual([hPaid.paidSpots[W].couple, lines(hPaid, W)], [2, [["couple", "owner", 1000]]]);
  refused(h, () => giveUp(h, "couple", two, THU, pay(1)), /changed since you looked/, 409);
  refused(h, () => giveUp(h, "couple", two, THU, owe(2)), /changed since you looked/, 409);
  // Only Mo booked: one spot is all that's needed, and no more is taken.
  const mo = book(h, "couple", two, WED, "table", ["mo"]);
  assert.deepEqual(giveUpGap(mo, "couple", on(mo, THU).id), { week: W, diners: 1, dates: [WED], spots: 1, owed: 1 });
  refused(mo, () => giveUp(mo, "couple", two, THU, pay(2)), /changed since you looked/, 409);
  assert.equal(giveUp(mo, "couple", two, THU, pay(1)).paidSpots[W].couple, 1);

  // Per diner: Tuesday and Thursday each cover one of them, so giving up Thursday leaves one missing.
  let i = add(base({ contributionRule: "individual" }));
  i = cook(i, "owner", one, WED);
  i = cook(cook(i, "couple", two, TUE), "couple", two, THU);
  i = book(i, "couple", two, WED);
  assert.deepEqual(giveUpGap(i, "couple", on(i, THU).id), { week: W, diners: 1, dates: [WED], spots: 1, owed: 1 });
  const iOwed = giveUp(i, "couple", two, THU, owe());
  assert.deepEqual([turns(iOwed).map(x => x.toUserId), coverage(iOwed, "couple", W)], [["owner"], 2]);
  refused(i, () => giveUp(i, "couple", two, THU, owe(2)), /changed since you looked/, 409);
  // A paid spot they already had stays as it is, and only the missing diner is added beside it.
  let s = add(base({ contributionRule: "individual" }));
  s = cook(cook(s, "owner", one, WED), "couple", two, THU);
  s = cover(s, "couple", two, W, 1, 0);
  s = book(s, "couple", two, WED);
  const sOwed = giveUp(s, "couple", two, THU, owe());
  assert.deepEqual([sOwed.paidSpots[W].couple, turns(sOwed).length, coverage(sOwed, "couple", W)], [1, 1, 2]);
  const sPaid = giveUp(s, "couple", two, THU, pay(1));
  assert.deepEqual([sPaid.paidSpots[W].couple, turns(sPaid), lines(sPaid, W)], [2, [], [["couple", "owner", 1000]]]);
});

test("a replacement is checked against the week as it now stands: forged weeks, other amounts, mixed, malformed or stale cover change nothing", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(cook(g, "owner", one, WED), "bo", bo, THU);
  g = book(g, "bo", bo, WED);
  refused(g, () => giveUp(g, "bo", bo, THU, owe(1, "2030-01-14")), /week of the night/);
  refused(g, () => giveUp(g, "bo", bo, THU, { week: W, spots: 1, owed: 1 }), /take a spot or owe a night/);
  refused(g, () => giveUp(g, "bo", bo, THU, { week: W, spots: 0, owed: 0 }), /take a spot or owe a night/);
  // Paying one cook for the week, as older screens sent it, is refused: paying now covers your own night instead.
  refused(g, () => giveUp(g, "bo", bo, THU, { week: W, weekPay: { toUserId: "owner", basis: "household", diners: 1, cents: 2500 } }), /no longer pays a cook for your whole week/, 409);
  refused(g, () => giveUp(g, "bo", bo, THU, pay(2)), /changed since you looked/, 409);
  for (const replace of [null, "owe", 1, { ...owe(), userId: "owner" }, { week: W, spots: -1, owed: 1 }, { week: W, spots: 0, owed: 0.5 }, { week: W, owed: 1 }, { week: "2030-1-7", spots: 0, owed: 1 }]) {
    refused(g, () => giveUp(g, "bo", bo, THU, replace), null, "zod");
  }
  // Bo skips Wednesday after looking: nothing is missing any more, so the owed night they saw is refused, not added.
  const skipped = book(g, "bo", bo, WED, "skip", []);
  assert.equal(giveUpGap(skipped, "bo", on(skipped, THU).id), null);
  refused(skipped, () => giveUp(skipped, "bo", bo, THU, owe()), /changed since you looked/, 409);
  const plain = giveUp(skipped, "bo", bo, THU);
  assert.deepEqual([turns(plain), plain.paidSpots], [[], {}], "with nothing to keep, giving it up costs nothing");
});

test("only the cook chooses: a host removing their night or someone taking it over can't add a debt or payment, and is told who can", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(cook(g, "owner", one, WED), "bo", bo, THU);
  g = book(g, "bo", bo, WED);
  const thu = on(g, THU).id;
  refused(g, () => run(g, "owner", one, "meal.remove", { mealId: thu }), /existing booking of Bo.s\. Only they can choose how to cover it/);
  refused(g, () => run(g, "owner", one, "meal.remove", { mealId: thu, replace: owe() }), /Only the cook can choose/, 403);
  refused(g, () => run(g, "owner", one, "meal.remove", { mealId: thu, replace: pay() }), /Only the cook can choose/, 403);
  g = run(g, "bo", bo, "meal.swap", { mealId: thu, requested: true });
  refused(g, () => run(g, "couple", two, "meal.take", { mealId: thu }), /existing booking of Bo.s, so this night can.t be taken over yet/);
  refused(g, () => run(g, "couple", two, "meal.take", { mealId: thu, replace: owe() }), /Only the cook can choose/, 403);
  // Bo can: give it up owing a night, and then anyone can take Thursday over.
  g = run(g, "bo", bo, "meal.remove", { mealId: thu, replace: owe() });
  g = accept(g, "couple", two, THU);
  assert.deepEqual([on(g, THU).cookId, turns(g).map(x => [x.userId, x.toUserId])], ["couple", [["bo", "owner"]]]);
});

test("recorded transfers hold: paying more that week waits while a payment is marked, and owing leaves it as recorded", t => {
  at(t, "2030-01-01");
  let g = add(base({ contributionRule: "individual" }));
  g = cook(cook(g, "owner", one, WED), "couple", two, THU);
  g = cover(g, "couple", two, W, 1, 0);
  g = book(g, "couple", two, WED);
  g = run(g, "couple", two, "payment.sent", { week: W, toUserId: "owner", cents: 500, value: true });
  refused(g, () => giveUp(g, "couple", two, THU, pay(1)), /recorded transfer/);
  const owed = giveUp(g, "couple", two, THU, owe());
  assert.deepEqual(ledger(owed, W).map(l => [l.from, l.to, l.cents, l.sent]), [["couple", "owner", 500, true]]);
  assert.deepEqual([owed.paidSpots[W].couple, turns(owed).map(x => x.toUserId)], [1, ["owner"]]);
});

test("in a started week only coming plates count, and older debts stay exactly as they were", t => {
  at(t, "2030-01-01");
  let g = add(base({ contributionRule: "individual" }));
  g = cook(cook(g, "owner", one, W), "owner", one, WED); // Ada cooks Monday and Wednesday
  g = cook(g, "couple", two, THU);
  g = cover(g, "couple", two, W, 0, 1);
  g = book(book(g, "couple", two, W), "couple", two, WED);
  // As saved before owed nights had a cook: owed to the group.
  g = JSON.parse(JSON.stringify(g));
  delete g.owedTurns[0].toUserId;
  delete g.owedTurns[0].fromMealId;
  jump(t, "2030-01-08"); // Monday's dinner has happened
  refused(g, () => giveUp(g, "couple", two, THU), /existing booking/);
  assert.deepEqual(giveUpGap(g, "couple", on(g, THU).id), { week: W, diners: 1, dates: [WED], spots: 1, owed: 1 });
  const owed = giveUp(g, "couple", two, THU, owe());
  const [legacy, fresh] = turns(owed);
  assert.deepEqual([legacy, "toUserId" in legacy], [g.owedTurns[0], false], "the older night is untouched");
  assert.deepEqual([fresh.toUserId, fresh.fromMealId], ["owner", on(g, W).id], "the new one goes to the cook of their first dinner that week, already fixed");
  assert.throws(() => cover(owed, "couple", two, W, 0, 1), /can.t be dropped/, "like any owed night in a started week, it stays");
  // Paying in a started week buys that week's spot, Monday's share included, as shown before saving.
  assert.deepEqual(lines(giveUp(g, "couple", two, THU, pay(1)), W), [["couple", "owner", 1000]]);
});

test("a free return dinner saved before needs no cover, so giving up your own night beside it costs nothing and a replacement is refused", t => {
  at(t, "2030-01-01");
  let g = add(base());
  g = cook(g, "owner", one, TUE);
  g = cover(g, "couple", two, W, 0, 1);
  g = book(g, "couple", two, TUE);
  g = cook(cook(g, "couple", two, "2030-01-16"), "owner", one, "2030-01-17");
  jump(t, "2030-01-09");
  // No new one can be booked: the night Mo and Eli owe never makes a dinner free by itself.
  refused(g, () => book(g, "owner", one, "2030-01-16", "pickup", ["ada"], { owedBack: true }), /no longer makes a dinner free/, 409);
  // As an older version saved it: Ada booked Mo and Eli's Wednesday free with that night.
  g = JSON.parse(JSON.stringify(g));
  g.owedTurns[0].returnMealId = on(g, "2030-01-16").id;
  on(g, "2030-01-16").rsvps.owner = { mode: "pickup", dinerIds: ["ada"] };
  const [back] = turns(g);
  assert.equal(back.returnMealId, on(g, "2030-01-16").id);
  assert.equal(giveUpGap(g, "owner", on(g, "2030-01-17").id), null);
  refused(g, () => giveUp(g, "owner", one, "2030-01-17", owe(1, "2030-01-14")), /changed since you looked/, 409);
  const plain = giveUp(g, "owner", one, "2030-01-17");
  assert.deepEqual([turns(plain), plain.paidSpots, on(plain, "2030-01-16").rsvps.owner], [[back], {}, { mode: "pickup", dinerIds: ["ada"] }]);
});

test("automatic plates go as before or stay by owing or paying; a day you're waiting on holds the night until you choose", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(cook(g, "owner", one, WED), "bo", bo, THU);
  g = run(g, "bo", bo, "plan.save", { cook: null, join: { dinerIds: ["bo"], mode: "pickup" } });
  assert.deepEqual(on(g, WED).rsvps.bo, { mode: "pickup", dinerIds: ["bo"], auto: true });
  assert.deepEqual(giveUpGap(g, "bo", on(g, THU).id), { week: W, diners: 1, dates: [WED], spots: 1, owed: 1 });
  // As before: giving it up plainly lets the automatic plate go, and never pays or owes for it.
  const plain = giveUp(g, "bo", bo, THU);
  assert.deepEqual([on(plain, WED).rsvps.bo, turns(plain), plain.paidSpots], [undefined, [], {}]);
  // Or the plate stays, still automatic, on an owed night, and nothing rolls back on top of it.
  const kept = giveUp(g, "bo", bo, THU, owe());
  assert.deepEqual([on(kept, WED).rsvps.bo, turns(kept).map(x => x.toUserId)], [{ mode: "pickup", dinerIds: ["bo"], auto: true }, ["owner"]]);
  assert.equal(rollForward(kept), null);

  // Waiting for a cook on Friday rides on cooking Thursday too.
  let r = add(add(base()), "bo", bo);
  r = cook(r, "bo", bo, THU);
  r = run(r, "bo", bo, "day.request", { date: FRI, mode: "table", dinerIds: ["bo"] });
  assert.deepEqual(turns(r), [], "cooking covered it, so nothing was owed");
  refused(r, () => giveUp(r, "bo", bo, THU), /waiting for a cook on\. Withdraw that request, or choose/);
  refused(r, () => run(r, "owner", one, "meal.remove", { mealId: on(r, THU).id }), /a dinner Bo is waiting for a cook on\. Only they can/);
  assert.deepEqual(giveUpGap(r, "bo", on(r, THU).id), { week: W, diners: 1, dates: [FRI], spots: 1, owed: 1 });
  r = giveUp(r, "bo", bo, THU, owe());
  assert.deepEqual([r.dinnerRequests.map(x => [x.userId, x.date, x.mode]), turns(r).map(x => [x.toUserId, x.date])], [[["bo", FRI, "table"]], [[null, undefined]]]);
  // Whoever cooks Friday books Bo in as asked, and is who the night is owed to.
  r = cook(r, "owner", one, FRI);
  assert.deepEqual([on(r, FRI).rsvps.bo, turns(r).map(x => x.toUserId), r.dinnerRequests], [{ mode: "table", dinerIds: ["bo"] }, ["owner"], []]);
});

test("skipping a week of your usual night offers the same choice: the skip and the cover land together, and the week stays skipped", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = run(g, "bo", bo, "venue.add", { name: "Bo's", address: "Somewhere private", area: "Camden", lat: 51.5, lng: -0.1 });
  g = run(g, "bo", bo, "plan.save", { cook: { night: 3, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 }, join: null });
  g = book(cook(g, "owner", one, WED), "bo", bo, WED);
  const skip = replace => run(g, "bo", bo, "plan.skipWeek", { week: W, skip: true, ...(replace ? { replace } : {}) });
  refused(g, () => skip(), /existing booking/);
  refused(g, () => skip(owe(1, "2030-01-14")), /week of the night/);
  refused(g, () => run(g, "bo", bo, "plan.skipWeek", { week: W, skip: false, replace: owe() }), /changed since you looked/, 409);
  assert.deepEqual(giveUpGap(g, "bo", on(g, THU).id), { week: W, diners: 1, dates: [WED], spots: 1, owed: 1 });
  const skipped = skip(owe());
  assert.deepEqual([on(skipped, THU), skipped.members.find(m => m.userId === "bo").plan.skipWeeks], [undefined, [W]]);
  assert.deepEqual([on(skipped, WED).rsvps.bo, turns(skipped).map(x => [x.week, x.toUserId])], [{ mode: "pickup", dinerIds: ["bo"] }, [[W, "owner"]]]);
  assert.equal(rollForward(skipped), null, "the skipped Thursday isn't claimed again on top of the owed night");
});
