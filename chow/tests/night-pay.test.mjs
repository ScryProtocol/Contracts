import test from "node:test";
import assert from "node:assert/strict";
import { changeGroup, cookCredit, coverage, createGroup, ledger, privateGroup, publicGroup, rollForward } from "../app/lib/domain.ts";
import { owedIn } from "../app/lib/calculations.ts";
import { changeDemoGroups, readDemoGroups, saveDemoGroups } from "../app/lib/demo-groups.ts";

// Paying someone to cook your night: Thursday is Sam's turn to cook, and Sam pays someone the group's £25 to cook it
// instead, offered to anyone in the group or asked of someone Sam chooses. Whoever accepts cooks it in Sam's place; it
// still counts as Sam's cooking that week, never theirs, and Sam owes them £25. Owing a night still covers a whole week
// (see tests/owed-cook.test.mjs); paying one cook for a whole week is no longer made (see tests/full-pay.test.mjs).

const sam = { name: "Sam", color: "yolk", diners: [{ id: "sam", name: "Sam", diet: "" }] };
const alex = { name: "Alex", color: "soda", diners: [{ id: "alex", name: "Alex", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "matcha", diners: [{ id: "cy", name: "Cy", diet: "" }] };
const alexJo = { name: "Alex & Jo", color: "soda", diners: [{ id: "alex", name: "Alex", diet: "" }, { id: "jo", name: "Jo", diet: "" }] };
const samKim = { name: "Sam & Kim", color: "yolk", diners: [{ id: "sam", name: "Sam", diet: "" }, { id: "kim", name: "Kim", diet: "" }] };
const base = (owner = sam, patch = {}) => createGroup("sam", owner, {
  name: "Supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 12, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Sam's kitchen", address: "1 Sam Street", area: "Camden", lat: 51.54, lng: -0.14 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function join(g, id, p) {
  g = run(g, id, p, "group.request", { inviteCode: g.inviteCode });
  return run(g, "sam", sam, "request.approve", { userId: id }, p);
}
const at = (t, day) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(day + "T12:00:00Z") }); };
const jump = (t, day) => t.mock.timers.setTime(Date.parse(day + "T12:00:00Z"));
const on = (g, date) => g.dinners.find(d => d.date === date);
const dinner = { menu: "Lasagne", ingredients: "Pasta, beef", allergens: "Gluten, dairy", note: "Bring a box", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 };
const cook = (g, who, p, date, extra = {}) => run(g, who, p, "meal.save", { date, ...dinner, ...extra });
const book = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id)) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds });
const placeFor = (g, who, p) => run(g, who, p, "venue.add", { name: `${p.name}'s flat`, address: `2 ${p.name} Road`, area: "Camden", lat: 51.55, lng: -0.15, makeDefault: true });
const pays = g => g.nightPays ?? [];
/** `who` (Sam unless said) offers `date`'s dinner to `to`, or to anyone, at the group's price as shown. */
const offer = (g, date, to = null, who = "sam", p = sam) => run(g, who, p, "night.ask", { mealId: on(g, date).id, toUserId: to, cents: g.weeklyPrice });
/** `who` answers an offer, the newest unless said, accepting to cook it at their own place. */
const answer = (g, action, who, p, payId = pays(g).at(-1)?.id) => run(g, who, p, action, {
  payId, ...(action === "night.accept" ? { venueId: g.venues.find(v => v.by === who)?.id } : {}),
});
const lines = (g, week) => ledger(g, week).map(l => [l.from, l.to, l.cents, l.kind ?? l.mealId ?? "spot"]);
/** Refused with `pattern` and status `code`, leaving the group exactly as it was. */
function refused(g, change, pattern, code = 422) {
  const before = JSON.stringify(g);
  assert.throws(change, e => (code === "zod" ? e.name === "ZodError" : e.status === code && pattern.test(e.message)), String(pattern));
  assert.equal(JSON.stringify(g), before);
}

// From Tuesday 1 January 2030. W is the week of 7 January; TUE2 is in the week after.
const W = "2030-01-07", WED = "2030-01-09", THU = "2030-01-10", FRI = "2030-01-11", TUE2 = "2030-01-15";
/** Sam's turn is Thursday, Bo's Wednesday. Bo books Sam's Thursday at the table; Sam books Bo's Wednesday. */
function setup(t, { price = 2500 } = {}) {
  at(t, "2030-01-01");
  let g = join(join(join(base(sam, { weeklyPrice: price }), "alex", alex), "bo", bo), "cy", cy);
  for (const [who, p] of [["alex", alex], ["bo", bo], ["cy", cy]]) g = placeFor(g, who, p);
  g = cook(g, "sam", sam, THU, { venueId: g.venues[0].id });
  g = cook(g, "bo", bo, WED);
  g = book(g, "bo", bo, THU, "table");
  return book(g, "sam", sam, WED);
}

test("an owed handover creates a promise only on acceptance, keeps bookings and the original turn, then is repaid by accepting the replacement cook's own night", t => {
  let g = setup(t);
  const mealId = on(g, THU).id;
  g = run(g, "sam", sam, "night.ask", { mealId, toUserId: "alex", owe: true });
  assert.deepEqual([g.owedTurns ?? [], lines(g, W), on(g, THU).cookId], [[], [], "sam"]);
  g = answer(g, "night.accept", "alex", alex);
  const turn = g.owedTurns[0];
  assert.deepEqual([turn.userId, turn.toUserId, turn.night, turn.fromMealId, turn.status], ["sam", "alex", mealId, mealId, "pending"]);
  assert.deepEqual([on(g, THU).rsvps.bo, cookCredit(g, "sam", W), cookCredit(g, "alex", W), lines(g, W)], [{ mode: "table", dinerIds: ["bo"] }, 1, 0, []]);
  assert.deepEqual(owedIn(g, "sam", W), [], "the promise does not also count as weekly cover");
  g = run(g, "sam", sam, "week.cover", { week: W, spots: 0, owed: 0 });
  assert.equal(g.owedTurns[0].id, turn.id, "changing weekly cover cannot erase an accepted handover promise");
  g = cook(g, "alex", alex, TUE2);
  const before = JSON.stringify(g);
  assert.throws(() => run(g, "alex", alex, "call.ask", { turnId: turn.id, mealId: on(g, TUE2).id }), e => e.status === 422);
  assert.equal(JSON.stringify(g), before, "the original handover must happen before the replacement can call in the debt");
  jump(t, FRI);
  g = run(g, "alex", alex, "call.ask", { turnId: turn.id, mealId: on(g, TUE2).id });
  g = run(g, "sam", sam, "call.accept", { callId: g.callIns.at(-1).id, venueId: g.venues[0].id });
  assert.equal(on(g, TUE2).cookId, "sam");
  jump(t, "2030-01-16");
  g = run(g, "sam", sam, "turn.settle", { turnId: turn.id, mealId: on(g, TUE2).id });
  assert.deepEqual([g.owedTurns[0].status, cookCredit(g, "alex", "2030-01-14"), cookCredit(g, "sam", "2030-01-14"), lines(g, W)], ["fulfilled", 1, 0, []]);
});

test("owing for a handover is available in free groups and cannot also contain a price", t => {
  const g = setup(t, { price: 0 }), mealId = on(g, THU).id;
  refused(g, () => run(g, "sam", sam, "night.ask", { mealId, toUserId: "alex", owe: true, cents: 0 }), /pay or to owe/, 422);
  const taken = answer(run(g, "sam", sam, "night.ask", { mealId, toUserId: null, owe: true }), "night.accept", "alex", alex);
  assert.deepEqual([taken.nightPays[0].owe, taken.nightPays[0].cents, taken.owedTurns[0].toUserId, lines(taken, W)], [true, 0, "alex", []]);
});

test("Sam offers Thursday to anyone: nothing changes until Alex takes it, then Alex cooks it in Sam's place, it's still Sam's cooking, and Sam owes Alex £25", t => {
  let g = setup(t);
  const thu = on(g, THU);
  assert.deepEqual([cookCredit(g, "sam", W), coverage(g, "sam", W), lines(g, W)], [1, 1, []]);
  const offered = offer(g, THU);
  const [p] = pays(offered);
  assert.deepEqual([p.byUserId, p.toUserId, p.mealId, p.date, p.cents, p.status], ["sam", null, thu.id, THU, 2500, "pending"]);
  // An offer alone changes no cook, guest, cover or money, and everyone in the group can see it to take it.
  assert.deepEqual([on(offered, THU), coverage(offered, "sam", W), lines(offered, W)], [thu, 1, []]);
  assert.deepEqual(["sam", "alex", "bo", "cy"].map(who => privateGroup(offered, who).nightPays.length), [1, 1, 1, 1]);

  // Alex takes it, cooking at Alex's flat: Bo stays at the table, Sam's menu clears for Alex's own.
  g = answer(offered, "night.accept", "alex", alex);
  const after = on(g, THU);
  const { id, cookId, venueId, menu, allergens, note, time, pickupTime, seats, rsvps } = after;
  assert.deepEqual({ id, cookId, venueId, menu, allergens, note, time, pickupTime, seats, rsvps }, {
    id: thu.id, cookId: "alex", venueId: g.venues.find(v => v.by === "alex").id, menu: "", allergens: "", note: "",
    time: "19:00", pickupTime: "18:30", seats: 6, rsvps: { bo: { mode: "table", dinerIds: ["bo"] } },
  });
  assert.deepEqual([pays(g)[0].status, pays(g)[0].toUserId], ["accepted", "alex"]);
  // Still Sam's cooking turn that week, never Alex's; Sam owes Alex the £25, on a line of its own.
  assert.deepEqual([cookCredit(g, "sam", W), coverage(g, "sam", W), cookCredit(g, "alex", W), coverage(g, "alex", W)], [1, 1, 0, 0]);
  assert.deepEqual(lines(g, W), [["sam", "alex", 2500, "night"]]);
  assert.deepEqual(on(g, WED).rsvps.sam, { mode: "pickup", dinerIds: ["sam"] }, "Sam's own booking that week stays covered");
  assert.deepEqual([g.paidSpots, g.owedTurns ?? [], g.weekPays ?? []], [{}, [], []], "no spot, owed night or weekly payment");

  // Alex cooks it, and only cooks it: no giving it up or swapping it, nor Sam removing it as the host.
  refused(g, () => run(g, "alex", alex, "meal.remove", { mealId: thu.id }), /for pay, so it stays yours to cook/);
  refused(g, () => run(g, "alex", alex, "meal.swap", { mealId: thu.id, requested: true }), /stays yours to cook/);
  refused(g, () => run(g, "sam", sam, "meal.remove", { mealId: thu.id }), /Alex agreed to cover Sam’s cooking night here, for pay/);
  g = run(g, "alex", alex, "meal.save", { id: thu.id, date: THU, ...dinner, menu: "Alex's dal" });
  assert.deepEqual([on(g, THU).menu, on(g, THU).cookId], ["Alex's dal", "alex"]);

  // Settled like any payment: Sam marks it sent, Alex marks it paid.
  g = run(g, "sam", sam, "payment.sent", { week: W, toUserId: "alex", cents: 2500, night: thu.id, value: true });
  g = run(g, "alex", alex, "payment.received", { week: W, fromUserId: "sam", cents: 2500, night: thu.id, value: true });
  assert.deepEqual(ledger(g, W).map(l => [l.kind, l.night, l.sent, l.received]), [["night", thu.id, true, true]]);
  // Once it has happened it stays that way: Sam's cooking, Alex's £25.
  jump(t, "2030-01-12");
  g = run(g, "bo", bo, "chat.send", { text: "Thanks Alex" });
  assert.deepEqual([cookCredit(g, "sam", W), cookCredit(g, "alex", W), lines(g, W)], [1, 0, [["sam", "alex", 2500, "night"]]]);
});

test("Sam asks Bo: only the two of them see it and only Bo answers; Bo declines, then takes it when it's offered to anyone", t => {
  const g = setup(t);
  const asked = offer(g, THU, "bo");
  const [p] = pays(asked);
  assert.deepEqual([p.toUserId, p.status], ["bo", "pending"]);
  assert.deepEqual(["sam", "bo", "alex", "cy"].map(who => privateGroup(asked, who).nightPays.length), [1, 1, 0, 0], "an ask is between its two people");
  for (const [who, pr] of [["alex", alex], ["cy", cy]]) {
    refused(asked, () => answer(asked, "night.accept", who, pr), /Only the member it was offered to/, 403);
    refused(asked, () => answer(asked, "night.decline", who, pr), /Only the member it was offered to/, 403);
  }
  refused(asked, () => answer(asked, "night.accept", "sam", sam), /your own night/, 403);
  const declined = answer(asked, "night.decline", "bo", bo);
  assert.deepEqual([pays(declined)[0].status, on(declined, THU).cookId, lines(declined, W)], ["declined", "sam", []]);
  refused(declined, () => answer(declined, "night.accept", "bo", bo), /already declined/, 409);
  refused(declined, () => run(declined, "sam", sam, "night.cancel", { payId: p.id }), /already declined/, 409);
  assert.deepEqual(["sam", "bo", "alex"].map(who => privateGroup(declined, who).nightPays.length), [1, 1, 0], "declined, it still says so to the two of them");

  // Offered to anyone, it replaces the declined ask. Only an ask can be declined.
  const again = offer(declined, THU);
  assert.deepEqual(pays(again).map(x => [x.toUserId, x.status]), [[null, "pending"]]);
  refused(again, () => answer(again, "night.decline", "alex", alex), /offered to anyone, so there’s nothing to decline/);
  // Bo takes it after all: Bo's own plate there goes, as the cook's household, and Bo's own cooking stays Wednesday.
  const taken = answer(again, "night.accept", "bo", bo);
  assert.deepEqual([on(taken, THU).cookId, on(taken, THU).rsvps, lines(taken, W)], ["bo", {}, [["sam", "bo", 2500, "night"]]]);
  assert.deepEqual([cookCredit(taken, "bo", W), cookCredit(taken, "sam", W)], [1, 1]);
});

test("cancelling while it waits changes nothing; taken, it can't be cancelled or taken twice; a swap and an offer never stand together", t => {
  const g = setup(t);
  const offered = offer(g, THU);
  const payId = pays(offered)[0].id;
  refused(offered, () => run(offered, "bo", bo, "night.cancel", { payId }), /Only the cook who offered/, 403);
  const cancelled = run(offered, "sam", sam, "night.cancel", { payId });
  assert.deepEqual([pays(cancelled), on(cancelled, THU)], [[], on(g, THU)]);
  refused(cancelled, () => answer(cancelled, "night.accept", "alex", alex, payId), /isn’t there any more/, 404);
  // Taken: whichever is saved first wins, and the rest find it answered.
  const taken = answer(offered, "night.accept", "alex", alex);
  refused(taken, () => run(taken, "sam", sam, "night.cancel", { payId }), /already been accepted/, 409);
  refused(taken, () => answer(taken, "night.accept", "bo", bo, payId), /Someone else has already taken it/, 409);
  refused(taken, () => answer(taken, "night.accept", "alex", alex, payId), /already accepted it/, 409);
  // One request to cover the night at a time: a swap, or an offer, never both, and one offer at a time.
  const swap = run(g, "sam", sam, "meal.swap", { mealId: on(g, THU).id, requested: true });
  refused(swap, () => offer(swap, THU), /asked for a swap/);
  refused(offered, () => run(offered, "sam", sam, "meal.swap", { mealId: on(g, THU).id, requested: true }), /Cancel that offer first/);
  refused(offered, () => offer(offered, THU, "bo"), /already offered this night/);
});

test("giving the night up takes a waiting offer with it, and a call-in and an offer never stand on the same night", t => {
  let g = setup(t);
  // Sam's own Wednesday plate rode on cooking Thursday, so it goes first.
  g = book(g, "sam", sam, WED, "skip", []);
  const gone = run(offer(g, THU), "sam", sam, "meal.remove", { mealId: on(g, THU).id });
  assert.deepEqual([pays(gone), on(gone, THU).cookId, on(gone, THU).replacing.from], [[], "", "sam"]);

  // Alex owes Sam a night for W, from Sam's Thursday; Sam cooks Tuesday the week after.
  g = run(setup(t), "alex", alex, "week.cover", { week: W, spots: 0, owed: 1, owedTo: "sam" });
  g = book(g, "alex", alex, THU);
  g = cook(g, "sam", sam, TUE2);
  jump(t, FRI);
  const turn = g.owedTurns.find(x => x.userId === "alex");
  const called = run(g, "sam", sam, "call.ask", { turnId: turn.id, mealId: on(g, TUE2).id });
  refused(called, () => offer(called, TUE2), /owes you a night to cover this one/);
  const offered = offer(g, TUE2);
  refused(offered, () => run(offered, "sam", sam, "call.ask", { turnId: turn.id, mealId: on(g, TUE2).id }), /offered this night for someone to cook/);
});

test("only on your own coming nights, at the group's price as shown, where spots cost something, and never with forged or malformed requests", t => {
  const g = setup(t);
  const thu = on(g, THU).id;
  refused(g, () => offer(g, WED), /your own cooking nights/, 403);
  refused(g, () => run(g, "sam", sam, "night.ask", { mealId: thu, toUserId: null, cents: 2000 }), /price changed since you looked/, 409);
  refused(g, () => offer(g, THU, "sam"), /it’s your own night/);
  refused(g, () => offer(g, THU, "stranger"), /not in this group/);
  for (const bad of [{ mealId: thu, cents: 2500 }, { mealId: thu, toUserId: null }, { mealId: thu, toUserId: 7, cents: 2500 }]) {
    refused(g, () => run(g, "sam", sam, "night.ask", bad), null, "zod");
  }
  refused(g, () => run(g, "sam", sam, "night.ask", { mealId: "forged", toUserId: null, cents: 2500 }), /not found/, 404);
  refused(g, () => run(g, "stranger", cy, "night.ask", { mealId: thu, toUserId: null, cents: 2500 }), /accepted members/, 403);
  const offered = offer(g, THU);
  for (const bad of [{}, { payId: 7 }, { payId: null }]) assert.throws(() => run(offered, "alex", alex, "night.accept", bad), e => e.name === "ZodError");
  refused(offered, () => answer(offered, "night.accept", "alex", alex, "forged"), /isn’t there any more/, 404);
  // Accepting needs a place to cook it, chosen as they accept.
  refused(offered, () => run(offered, "alex", alex, "night.accept", { payId: pays(offered)[0].id }), /Choose where you’ll cook this dinner/);
  // Where spots are free there's nothing to pay.
  const free = setup(t, { price: 0 });
  refused(free, () => offer(free, THU), /nothing to pay/);
  // Once it has passed, it can't be offered.
  jump(t, FRI);
  refused(g, () => offer(g, THU), /passed/);
});

test("per diner, a couple keeps exactly the cover its cooking gave, and whoever covers earns none, for the group's price once", t => {
  at(t, "2030-01-01");
  let g = join(base(samKim, { contributionRule: "individual" }), "alex", alexJo);
  g = placeFor(g, "alex", alexJo);
  g = cook(cook(g, "sam", samKim, THU), "alex", alexJo, WED);
  assert.deepEqual([cookCredit(g, "sam", W), cookCredit(g, "alex", W)], [1, 1]);
  g = answer(offer(g, THU, null, "sam", samKim), "night.accept", "alex", alexJo);
  assert.deepEqual([on(g, THU).cookId, cookCredit(g, "sam", W), cookCredit(g, "alex", W), coverage(g, "alex", W)], ["alex", 1, 1, 1], "Wednesday is still Alex & Jo's only cooking");
  assert.deepEqual(lines(g, W), [["sam", "alex", 2500, "night"]], "one night's cooking, at the group's price once");
});

test("asking is tried first: a household that wouldn't fit beside everyone booked isn't asked, and taking it is refused the same way", t => {
  at(t, "2030-01-01");
  let g = join(join(base(), "alex", alexJo), "bo", bo);
  g = placeFor(placeFor(g, "alex", alexJo), "bo", bo);
  g = cook(g, "sam", sam, THU, { seats: 2 });
  g = cook(g, "bo", bo, WED);
  g = book(g, "bo", bo, THU, "table");
  refused(g, () => offer(g, THU, "alex"), /Alex & Jo’s household and everyone booked at the table wouldn’t fit its 2 seats/);
  const offered = offer(g, THU);
  refused(offered, () => answer(offered, "night.accept", "alex", alexJo), /Your household and everyone booked at the table wouldn’t fit its 2 seats\. Ask Sam to add seats, or leave it for someone else/);
  const taken = answer(offered, "night.accept", "bo", bo);
  assert.deepEqual([on(taken, THU).cookId, on(taken, THU).rsvps], ["bo", {}]);
});

test("money follows whoever cooks: paid-spot shares go to the new cook, Sam's £25 on a line of its own, and a marked share holds the handover back", t => {
  let g = setup(t);
  g = run(g, "cy", cy, "week.cover", { week: W, spots: 1, owed: 0 });
  g = book(g, "cy", cy, THU);
  // Five dinner nights a week at £25: each night's share is £5.
  const shares = s => ledger(s, W).filter(l => !l.kind).map(l => [l.from, l.to, l.cents]).sort();
  assert.deepEqual(shares(g), [["cy", "bo", 500], ["cy", "sam", 500]]);
  const offered = offer(g, THU);
  assert.deepEqual(shares(offered), shares(g), "an offer moves no money");
  const sent = run(offered, "cy", cy, "payment.sent", { week: W, toUserId: "sam", cents: 500, value: true });
  refused(sent, () => answer(sent, "night.accept", "alex", alex), /already marked sent or paid/);
  const marked = run(g, "cy", cy, "payment.sent", { week: W, toUserId: "sam", cents: 500, value: true });
  refused(marked, () => offer(marked, THU, "alex"), /already marked sent or paid/);
  const taken = answer(offered, "night.accept", "alex", alex);
  assert.deepEqual(shares(taken), [["cy", "alex", 500], ["cy", "bo", 500]], "Thursday's share goes to Alex, who cooks it");
  assert.deepEqual(ledger(taken, W).filter(l => l.kind).map(l => [l.from, l.to, l.cents, l.kind]), [["sam", "alex", 2500, "night"]]);
});

test("a usual night paid for is skipped for Sam that week and never claimed again, and joining automatically books Sam in on it", t => {
  at(t, "2030-01-01");
  let g = placeFor(join(join(base(), "alex", alex), "bo", bo), "alex", alex);
  g = run(g, "sam", sam, "plan.save", { cook: { night: 3, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 }, join: { dinerIds: ["sam"], mode: "pickup" } });
  assert.equal(on(g, THU)?.planned, true);
  g = answer(offer(g, THU), "night.accept", "alex", alex);
  const thu = on(g, THU);
  assert.deepEqual([thu.cookId, thu.planned, g.members.find(m => m.userId === "sam").plan.skipWeeks], ["alex", undefined, [W]]);
  assert.deepEqual(thu.rsvps.sam, { mode: "pickup", dinerIds: ["sam"], auto: true }, "covered as if Sam had cooked, so booked in like any dinner");
  const later = rollForward(g) ?? g;
  assert.deepEqual(later.dinners.filter(d => d.date === THU).map(d => d.cookId), ["alex"], "Sam's usual Thursday doesn't come back that week");
  assert.equal(on(later, "2030-01-17")?.cookId, "sam", "and carries on the week after");
});

test("groups without offers load as they were; offers survive storage, stay among members, and practice spaces keep only the member's own", t => {
  const g = setup(t);
  assert.equal("nightPays" in g, false, "groups gain no list until a night is offered");
  assert.equal("nightPays" in privateGroup(g, "bo"), false);
  const stored = JSON.parse(JSON.stringify(answer(offer(g, THU), "night.accept", "alex", alex)));
  assert.deepEqual(["sam", "alex", "bo"].map(who => privateGroup(stored, who).nightPays.map(p => p.status)), [["accepted"], ["accepted"], ["accepted"]]);
  assert.deepEqual(lines(stored, W), [["sam", "alex", 2500, "night"]]);
  assert.equal(rollForward(stored), null);
  for (const view of [publicGroup(stored), publicGroup(stored, "bo")]) {
    const text = JSON.stringify(view);
    for (const secret of ["nightPays", on(g, THU).id, "2 Alex Road"]) assert.ok(!text.includes(secret), secret);
  }

  // Practice: the member's own offer round-trips through device storage; anyone else's is rejected.
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const groupId = "sample:peckham-potluck";
  let groups = changeDemoGroups([], "user-a", sam, "group.request", { groupId });
  groups = changeDemoGroups(groups, "user-a", sam, "demo.approve", { groupId });
  groups = changeDemoGroups(groups, "user-a", sam, "meal.save", { groupId, date: THU, ...dinner, venueId: groups[0].venues[0].id });
  groups = changeDemoGroups(groups, "user-a", sam, "night.ask", { groupId, mealId: groups[0].dinners[0].id, toUserId: null, cents: groups[0].weeklyPrice });
  assert.deepEqual(groups[0].nightPays.map(p => [p.byUserId, p.toUserId, p.cents, p.status]), [["user-a", null, 2500, "pending"]]);
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(readDemoGroups(storage, "user-a"), groups);
  const own = groups[0].nightPays[0];
  for (const bad of [{ ...own, byUserId: "demo:host" }, { ...own, toUserId: "user-a" }, { ...own, status: "maybe" }]) {
    saveDemoGroups(storage, "user-a", [{ ...groups[0], nightPays: [bad] }]);
    assert.deepEqual(readDemoGroups(storage, "user-a"), [], JSON.stringify(bad));
  }
});
