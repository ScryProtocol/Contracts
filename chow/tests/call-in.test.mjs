import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, coverage, cookCredit, ledger, privateGroup, publicGroup, returnMeals, rollForward } from "../app/lib/domain.ts";
import { changeDemoGroups, readDemoGroups, saveDemoGroups } from "../app/lib/demo-groups.ts";

// Calling in an owed night: Sam, owed a night by Alex, asks Alex to cook a coming dinner Sam is cooking, in Sam's place.

const sam = { name: "Sam", color: "yolk", diners: [{ id: "sam", name: "Sam", diet: "" }] };
const alex = { name: "Alex", color: "soda", diners: [{ id: "alex", name: "Alex", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "matcha", diners: [{ id: "cy", name: "Cy", diet: "" }] };
const dee = { name: "Dee", color: "sakura", diners: [{ id: "dee", name: "Dee", diet: "" }] };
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
const at = (t, day) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(day + "T12:00:00Z") });
const jump = (t, day) => t.mock.timers.setTime(Date.parse(day + "T12:00:00Z"));
const on = (g, date) => g.dinners.find(d => d.date === date);
const dinner = { menu: "Lasagne", ingredients: "Pasta, beef", allergens: "Gluten, dairy", note: "Bring a box", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 };
const cook = (g, who, p, date, extra = {}) => run(g, who, p, "meal.save", { date, ...dinner, ...extra });
const book = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id), extra = {}) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds, ...extra });
const placeFor = (g, who, p) => run(g, who, p, "venue.add", { name: `${p.name}'s flat`, address: `2 ${p.name} Road`, area: "Camden", lat: 51.55, lng: -0.15, makeDefault: true });
const turns = g => g.owedTurns ?? [];
const owedBy = (g, who) => turns(g).find(t => t.userId === who);
const calls = g => g.callIns ?? [];
/** Sam calls in the night `who` owes them, on `date`'s dinner. */
const ask = (g, who, date) => run(g, "sam", sam, "call.ask", { turnId: owedBy(g, who).id, mealId: on(g, date).id });
const reply = (g, action, who = "alex", p = alex, callId = calls(g)[0]?.id) => run(g, who, p, action, {
  callId, ...(action === "call.accept" ? { venueId: g.venues.find(v => v.by === who)?.id } : {}),
});
/** Refused with `pattern` and status `code`, leaving the group exactly as it was. */
function refused(g, change, pattern, code = 422) {
  const before = JSON.stringify(g);
  assert.throws(change, e => e.status === code && pattern.test(e.message), String(pattern));
  assert.equal(JSON.stringify(g), before);
}

// W1 is the week owed for; Sam cooks its Tuesday. W2 is the week of the dinners called in.
const W1 = "2030-01-07", TUE1 = "2030-01-08", THU1 = "2030-01-10";
const W2 = "2030-01-14", MON2 = "2030-01-14", WED2 = "2030-01-16", THU2 = "2030-01-17", FRI2 = "2030-01-18";
/**
 * From Tue 1 Jan 2030: Alex and Bo each owe Sam a night for W1, having eaten Sam's Tuesday; both are Sam's once
 * Wednesday 9 comes. In W2 Sam cooks Thursday with Bo booked at the table, and Bo cooks Wednesday with Sam booked.
 */
function owed(t, { rule = "household", debtor = alex, stay = false, place = true } = {}) {
  at(t, "2030-01-01");
  let g = join(join(base(sam, { contributionRule: rule }), "alex", debtor), "bo", bo);
  if (place) g = placeFor(g, "alex", debtor);
  g = cook(g, "sam", sam, TUE1);
  g = run(g, "alex", debtor, "week.cover", { week: W1, spots: 0, owed: rule === "household" ? 1 : debtor.diners.length });
  g = run(g, "bo", bo, "week.cover", { week: W1, spots: 0, owed: 1 });
  g = book(book(g, "alex", debtor, TUE1), "bo", bo, TUE1);
  g = cook(g, "sam", sam, THU2);
  g = cook(g, "bo", bo, WED2, { venueId: g.venues[0].id });
  g = book(g, "bo", bo, THU2, "table");
  g = book(g, "sam", sam, WED2);
  if (!stay) jump(t, "2030-01-09");
  return g;
}

test("Sam calls in Alex's night on a Thursday Sam cooks: nothing changes until Alex accepts, then Alex cooks it in Sam's place", t => {
  let g = owed(t);
  const thu = on(g, THU2), turn = owedBy(g, "alex");
  assert.deepEqual([turn.toUserId, turn.status], ["sam", "pending"]);
  const asked = ask(g, "alex", THU2);
  const [call] = calls(asked);
  assert.deepEqual([call.byUserId, call.toUserId, call.turnId, call.mealId, call.date, call.status], ["sam", "alex", turn.id, thu.id, THU2, "pending"]);
  // A request alone changes no cook, guest, cover, money or debt.
  assert.deepEqual(on(asked, THU2), thu);
  assert.deepEqual(asked.owedTurns, g.owedTurns);
  assert.deepEqual([coverage(asked, "sam", W2), coverage(asked, "alex", W2), ledger(asked, W2)], [1, 0, []]);

  // Accepting hands that very dinner over: Alex's place, Bo still at the table, Sam's menu cleared for Alex's own.
  g = reply(asked, "call.accept");
  const after = on(g, THU2);
  const { id, cookId, venueId, menu, ingredients, allergens, note, time, pickupTime, seats, swapRequested, rsvps } = after;
  assert.deepEqual({ id, cookId, venueId, menu, ingredients, allergens, note, time, pickupTime, seats, swapRequested, rsvps }, {
    id: thu.id, cookId: "alex", venueId: g.venues.find(v => v.by === "alex").id, menu: "", ingredients: "", allergens: "", note: "",
    time: "19:00", pickupTime: "18:30", seats: 6, swapRequested: false, rsvps: { bo: { mode: "table", dinerIds: ["bo"] } },
  });
  assert.equal(calls(g)[0].status, "accepted");
  // Sam keeps that week's cooking cover; Alex earns none from it; the night stays owed until it has happened.
  assert.deepEqual([coverage(g, "sam", W2), cookCredit(g, "alex", W2), coverage(g, "alex", W2), coverage(g, "alex", W1)], [1, 0, 0, 1]);
  assert.deepEqual(on(g, WED2).rsvps.sam, { mode: "pickup", dinerIds: ["sam"] }, "Sam's own booking that week stays covered");
  assert.deepEqual(owedBy(g, "alex"), turn, "a promise doesn't make it up");
  assert.deepEqual([g.paidSpots, g.dinnerPays, turns(g).length], [{}, undefined, 2], "no paid spot, payment or new owed night");

  // It stays Alex's to cook, and only to cook: no giving it up, swapping or removing it, even as the host.
  refused(g, () => run(g, "alex", alex, "meal.remove", { mealId: thu.id }), /stays yours to cook/);
  refused(g, () => run(g, "alex", alex, "meal.swap", { mealId: thu.id, requested: true }), /stays yours to cook/);
  refused(g, () => run(g, "sam", sam, "meal.remove", { mealId: thu.id }), /Alex agreed to cover Sam’s cooking night here/);
  refused(g, () => run(g, "bo", bo, "meal.take", { mealId: thu.id }), /not available/);
  g = run(g, "alex", alex, "meal.save", { id: thu.id, date: THU2, ...dinner, menu: "Alex's dal", allergens: "Mustard" });
  assert.deepEqual([on(g, THU2).menu, on(g, THU2).cookId, on(g, THU2).rsvps.bo.mode], ["Alex's dal", "alex", "table"]);

  // Made up by cooking, not by promising: neither of them can mark it before Thursday has happened.
  refused(g, () => run(g, "sam", sam, "turn.confirm", { turnId: turn.id }), /once that’s happened/);
  refused(g, () => run(g, "alex", alex, "turn.settle", { turnId: turn.id, mealId: thu.id }), /Wait until that dinner has happened/);
  jump(t, "2030-01-18");
  const confirmed = run(g, "sam", sam, "turn.confirm", { turnId: turn.id });
  assert.deepEqual([owedBy(confirmed, "alex").status, owedBy(confirmed, "alex").confirmedBy, owedBy(confirmed, "alex").mealId], ["fulfilled", "sam", thu.id]);
  // Covering Thursday was the repayment: nobody's dinner became free by it, and Alex earned no cooking credit.
  assert.deepEqual([owedBy(confirmed, "alex").returnMealId, cookCredit(confirmed, "alex", W2), coverage(confirmed, "sam", W2)], [undefined, 0, 1]);
  g = run(g, "alex", alex, "turn.settle", { turnId: turn.id, mealId: thu.id });
  const done = owedBy(g, "alex");
  assert.deepEqual([done.status, done.mealId, done.mealDate, done.returnMealId], ["fulfilled", thu.id, THU2, undefined]);
  assert.deepEqual([coverage(g, "sam", W2), cookCredit(g, "alex", W2), coverage(g, "alex", W1), calls(g)[0].status], [1, 0, 1, "accepted"]);
  // Spent once: it can't be made up, called in or eaten free again.
  refused(g, () => run(g, "alex", alex, "turn.settle", { turnId: turn.id, mealId: thu.id }), /already made up/);
  g = cook(g, "sam", sam, "2030-01-24");
  refused(g, () => ask(g, "alex", "2030-01-24"), /already made up/);
});

test("declining or cancelling changes nothing: Sam still cooks, Alex still owes, and the night can be called in again", t => {
  const g = owed(t);
  const thu = on(g, THU2);
  const asked = ask(g, "alex", THU2);
  const callId = calls(asked)[0].id;
  const declined = reply(asked, "call.decline");
  assert.deepEqual([calls(declined).map(c => c.status), on(declined, THU2), declined.owedTurns, coverage(declined, "sam", W2)], [["declined"], thu, g.owedTurns, 1]);
  refused(declined, () => reply(declined, "call.accept"), /already declined/, 409);
  refused(declined, () => run(declined, "sam", sam, "call.cancel", { callId }), /already declined/, 409);
  // Calling it in again replaces the declined request.
  assert.deepEqual(calls(ask(declined, "alex", THU2)).map(c => c.status), ["pending"]);
  // Sam can cancel while it waits; then there's nothing to accept.
  const cancelled = run(asked, "sam", sam, "call.cancel", { callId });
  assert.deepEqual([calls(cancelled), on(cancelled, THU2), cancelled.owedTurns], [[], thu, g.owedTurns]);
  refused(cancelled, () => reply(cancelled, "call.accept", "alex", alex, callId), /isn’t there any more/, 404);
  // Once accepted it's Alex's to cook, so it can't be cancelled.
  const accepted = reply(asked, "call.accept");
  refused(accepted, () => run(accepted, "sam", sam, "call.cancel", { callId }), /already accepted/, 409);
  // A declined request says so to both of them until its dinner has passed, then goes.
  assert.deepEqual(["sam", "alex"].map(who => privateGroup(declined, who).callIns.length), [1, 1]);
  jump(t, "2030-01-18");
  assert.deepEqual(privateGroup(declined, "sam").callIns, []);
});

test("only the cook a night is owed to calls it in, on a dinner they cook; only whoever owes it answers; a host stands in for neither", t => {
  let g = owed(t);
  g = run(g, "sam", sam, "member.role", { userId: "bo", role: "host" });
  const turnId = owedBy(g, "alex").id;
  refused(g, () => run(g, "alex", alex, "call.ask", { turnId, mealId: on(g, THU2).id }), /Only the cook this night is owed to/, 403);
  refused(g, () => run(g, "bo", bo, "call.ask", { turnId, mealId: on(g, WED2).id }), /Only the cook this night is owed to/, 403);
  refused(g, () => run(g, "sam", sam, "call.ask", { turnId, mealId: on(g, WED2).id }), /your own cooking nights/, 403);
  refused(g, () => run(g, "sam", sam, "call.ask", { turnId: "forged", mealId: on(g, THU2).id }), /wasn’t found/, 404);
  refused(g, () => run(g, "sam", sam, "call.ask", { turnId, mealId: "forged" }), /not found/, 404);
  for (const bad of [{}, { turnId }, { turnId, mealId: 7 }]) assert.throws(() => run(g, "sam", sam, "call.ask", bad), e => e.name === "ZodError");
  const asked = ask(g, "alex", THU2);
  const callId = calls(asked)[0].id;
  for (const [who, p] of [["sam", sam], ["bo", bo]]) {
    refused(asked, () => run(asked, who, p, "call.accept", { callId }), /Only the person who owes this night/, 403);
    refused(asked, () => run(asked, who, p, "call.decline", { callId }), /Only the person who owes this night/, 403);
  }
  for (const [who, p] of [["alex", alex], ["bo", bo]]) refused(asked, () => run(asked, who, p, "call.cancel", { callId }), /Only the cook who asked/, 403);
  refused(asked, () => run(asked, "stranger", cy, "call.accept", { callId }), /accepted members/, 403);
  for (const bad of [{}, { callId: 7 }, { callId: null }]) assert.throws(() => run(asked, "alex", alex, "call.accept", bad), e => e.name === "ZodError");
  refused(asked, () => reply(asked, "call.accept", "alex", alex, "forged"), /isn’t there any more/, 404);
});

test("a night is called in only once it's Sam's, on a coming dinner after the week it's owed for, and accepted only with a place to cook", t => {
  const early = owed(t, { stay: true, place: false });
  refused(early, () => ask(early, "alex", THU2), /once their dinner with you that week has happened/);
  jump(t, "2030-01-09");
  let g = cook(early, "sam", sam, THU1);
  refused(g, () => ask(g, "alex", THU1), /later week than the one they owe for/);
  refused(g, () => ask(g, "alex", TUE1), /passed/);
  // Asking doesn't select a place; acceptance must explicitly choose a group location.
  g = ask(g, "alex", THU2);
  refused(g, () => reply(g, "call.accept"), /Choose where you’ll cook this dinner/);
  g = reply(placeFor(g, "alex", alex), "call.accept");
  assert.equal(on(g, THU2).venueId, g.venues.find(v => v.by === "alex").id);
});

test("one request per night and per dinner; racing answers and changes made meanwhile never apply twice or in part", t => {
  let g = owed(t);
  g = cook(g, "sam", sam, FRI2);
  const asked = ask(g, "alex", THU2);
  const callId = calls(asked)[0].id;
  refused(asked, () => ask(asked, "bo", THU2), /already been asked to cover this dinner/);
  refused(asked, () => ask(asked, "alex", FRI2), /already asked them to cover a night for this one/);
  assert.deepEqual(calls(ask(asked, "bo", FRI2)).map(c => [c.toUserId, c.date, c.status]), [["alex", THU2, "pending"], ["bo", FRI2, "pending"]]);
  // Accept and cancel at once: whichever is saved first wins, and the other finds it answered or gone.
  const accepted = reply(asked, "call.accept");
  refused(accepted, () => run(accepted, "sam", sam, "call.cancel", { callId }), /already accepted/, 409);
  refused(accepted, () => reply(accepted, "call.accept"), /already accepted/, 409);
  refused(accepted, () => reply(accepted, "call.decline"), /already accepted/, 409);
  const cancelled = run(asked, "sam", sam, "call.cancel", { callId });
  refused(cancelled, () => reply(cancelled, "call.accept", "alex", alex, callId), /isn’t there any more/, 404);
  // Alex cooks Thursday now, so nobody else's night can be asked for on it.
  refused(accepted, () => ask(accepted, "bo", THU2), /your own cooking nights/, 403);
  // Sam gives Thursday up while it waits; Friday still covers Wednesday's plate. The request goes with Thursday.
  const gone = run(asked, "sam", sam, "meal.remove", { mealId: on(asked, THU2).id });
  assert.deepEqual(calls(gone), []);
  refused(gone, () => reply(gone, "call.accept", "alex", alex, callId), /isn’t there any more/, 404);
  // There's no calling it even instead, while it waits or before, nor settling it with another dinner of Alex's.
  for (const s of [g, asked]) refused(s, () => run(s, "sam", sam, "turn.confirm", { turnId: owedBy(s, "alex").id }), /Only covering one of your cooking nights makes this up/);
  let other = cook(asked, "alex", alex, MON2);
  other = book(other, "sam", sam, MON2);
  jump(t, "2030-01-15");
  refused(other, () => run(other, "alex", alex, "turn.settle", { turnId: owedBy(other, "alex").id, mealId: on(other, MON2).id }), /Only covering one of their cooking nights makes this up/);
  assert.deepEqual([calls(other).map(c => c.status), owedBy(other, "alex").status], [["pending"], "pending"]);
});

test("couples under either rule: Sam keeps exactly their cooking cover, and Alex never earns weekly credit for a night cooked in Sam's place", t => {
  // Per diner: Alex & Jo owe Sam & Kim two nights for W1. Sam & Kim cook Thursday and Friday in W2, covering both of them;
  // Alex & Jo cook Monday in W2, covering one of them.
  at(t, "2030-01-01");
  let g = placeFor(join(base(samKim, { contributionRule: "individual" }), "alex", alexJo), "alex", alexJo);
  g = cook(g, "sam", samKim, TUE1);
  g = run(g, "alex", alexJo, "week.cover", { week: W1, spots: 0, owed: 2 });
  g = book(g, "alex", alexJo, TUE1);
  g = cook(cook(g, "sam", samKim, THU2), "sam", samKim, FRI2);
  g = cook(g, "alex", alexJo, MON2);
  jump(t, "2030-01-09");
  assert.deepEqual([coverage(g, "sam", W2), cookCredit(g, "alex", W2), coverage(g, "alex", W1)], [2, 1, 2]);
  const [first, second] = turns(g).filter(x => x.userId === "alex");
  const callOn = (s, turn, date) => run(s, "sam", samKim, "call.ask", { turnId: turn.id, mealId: on(s, date).id });
  g = callOn(g, first, THU2);
  g = reply(g, "call.accept", "alex", alexJo, calls(g)[0].id);
  g = callOn(g, second, FRI2);
  g = reply(g, "call.accept", "alex", alexJo, calls(g)[1].id);
  assert.deepEqual([on(g, THU2).cookId, on(g, FRI2).cookId], ["alex", "alex"]);
  assert.deepEqual([coverage(g, "sam", W2), cookCredit(g, "alex", W2), coverage(g, "alex", W2)], [2, 1, 1], "Monday is still Alex & Jo's only cooking that week");
  jump(t, "2030-01-19");
  refused(g, () => run(g, "alex", alexJo, "turn.settle", { turnId: first.id, mealId: on(g, FRI2).id }), /covering another of their cooking nights/);
  g = run(g, "alex", alexJo, "turn.settle", { turnId: first.id, mealId: on(g, THU2).id });
  g = run(g, "alex", alexJo, "turn.settle", { turnId: second.id, mealId: on(g, FRI2).id });
  assert.deepEqual(turns(g).map(x => x.status), ["fulfilled", "fulfilled"]);
  assert.deepEqual([coverage(g, "sam", W2), cookCredit(g, "alex", W2), coverage(g, "alex", W1)], [2, 1, 2]);
});

test("per household, a couple called in must fit at the table beside everyone booked, when asked and when answered; nobody's plate makes room", t => {
  let g = owed(t, { debtor: alexJo });
  const thu = on(g, THU2).id;
  g = run(g, "sam", sam, "meal.save", { id: thu, date: THU2, ...dinner, seats: 2 });
  refused(g, () => ask(g, "alex", THU2), /Alex & Jo’s household and everyone booked at the table wouldn’t fit its 2 seats\. Add seats/);
  g = run(g, "sam", sam, "meal.save", { id: thu, date: THU2, ...dinner, seats: 3 });
  g = ask(g, "alex", THU2);
  const tight = run(g, "sam", sam, "meal.save", { id: thu, date: THU2, ...dinner, seats: 2 });
  refused(tight, () => reply(tight, "call.accept", "alex", alexJo), /Your household and everyone booked at the table wouldn’t fit its 2 seats\. Ask Sam to add seats, or decline/);
  g = reply(g, "call.accept", "alex", alexJo);
  assert.deepEqual([on(g, THU2).cookId, on(g, THU2).rsvps, on(g, THU2).seats], ["alex", { bo: { mode: "table", dinerIds: ["bo"] } }, 3]);
  // One owed night covered the couple; Sam keeps their cover, Alex & Jo get none from Thursday.
  assert.deepEqual([coverage(g, "sam", W2), cookCredit(g, "alex", W2), coverage(g, "alex", W1)], [1, 0, 2]);
});

test("money follows whoever cooks, adding no spot, payment or debt; marked transfers hold the handover back; nobody pays its cook for the week", t => {
  let g = join(owed(t), "cy", cy);
  g = run(g, "cy", cy, "week.cover", { week: W2, spots: 1, owed: 0 });
  g = book(g, "cy", cy, THU2);
  const shares = s => ledger(s, W2).map(l => [l.from, l.to, l.cents, l.sent]).sort();
  assert.deepEqual(shares(g), [["cy", "bo", 500, false], ["cy", "sam", 500, false]]);
  const asked = ask(g, "alex", THU2);
  assert.deepEqual(shares(asked), shares(g), "a request moves no money");
  // Cy's Thursday share to Sam is marked sent: the handover would change it, so neither asking nor accepting goes ahead.
  const sentFirst = run(g, "cy", cy, "payment.sent", { week: W2, toUserId: "sam", cents: 500, value: true });
  refused(sentFirst, () => ask(sentFirst, "alex", THU2), /already marked sent or paid/);
  const sent = run(asked, "cy", cy, "payment.sent", { week: W2, toUserId: "sam", cents: 500, value: true });
  refused(sent, () => reply(sent, "call.accept"), /already marked sent or paid/);
  const unsent = run(sent, "cy", cy, "payment.sent", { week: W2, toUserId: "sam", cents: 500, value: false });
  const done = reply(unsent, "call.accept");
  assert.deepEqual(shares(done), [["cy", "alex", 500, false], ["cy", "bo", 500, false]], "Thursday's share goes to Alex, who cooks it");
  assert.deepEqual([done.paidSpots, done.dinnerPays, turns(done)], [g.paidSpots, g.dinnerPays, turns(g)]);
  // Paying Thursday's cook for the week, or for that dinner alone, as older screens did, is refused whoever cooks it:
  // paying now covers your own cooking night.
  const d = join(done, "dee", dee);
  refused(d, () => book(d, "dee", dee, THU2, "pickup", ["dee"], { weekPay: { toUserId: "alex", basis: "household", diners: 1, cents: 2500 } }), /no longer pays a cook for your whole week/, 409);
  refused(d, () => book(d, "dee", dee, THU2, "pickup", ["dee"], { pay: { cookId: "alex", diners: 1, cents: 2500 } }), /no longer paid dinner by dinner/, 409);
  // Alex had booked Thursday by paying Sam for that dinner alone, as saved before payments covered the week: as its
  // cook their plate and that payment go, unless it's marked sent.
  let a = JSON.parse(JSON.stringify(g));
  a.dinners.find(x => x.date === THU2).rsvps.alex = { mode: "pickup", dinerIds: ["alex"] };
  a.dinnerPays = [{ mealId: on(a, THU2).id, userId: "alex", diners: 1, at: 1, basis: "household" }];
  assert.deepEqual(ledger(a, W2).filter(l => l.mealId).map(l => [l.from, l.to, l.cents]), [["alex", "sam", 2500]]);
  a = ask(a, "alex", THU2);
  const marked = run(a, "alex", alex, "payment.sent", { week: W2, toUserId: "sam", cents: 2500, mealId: on(a, THU2).id, value: true });
  refused(marked, () => reply(marked, "call.accept"), /already marked sent or paid/);
  const took = reply(a, "call.accept");
  assert.deepEqual([on(took, THU2).rsvps.alex, took.dinnerPays], [undefined, []]);
});

test("a usual night called in is skipped for Sam that week and never claimed again; joining automatically and your own answers carry on", t => {
  at(t, "2030-01-01");
  let g = placeFor(join(join(base(), "alex", alex), "bo", bo), "alex", alex);
  g = run(g, "sam", sam, "plan.save", { cook: { night: 3, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 }, join: { dinerIds: ["sam"], mode: "pickup" } });
  assert.equal(on(g, THU2)?.planned, true);
  g = cook(g, "sam", sam, TUE1);
  g = run(g, "alex", alex, "week.cover", { week: W1, spots: 0, owed: 1 });
  g = book(g, "alex", alex, TUE1);
  jump(t, "2030-01-09");
  g = reply(ask(g, "alex", THU2), "call.accept");
  const thu = on(g, THU2);
  assert.deepEqual([thu.cookId, thu.planned, g.members.find(m => m.userId === "sam").plan.skipWeeks], ["alex", undefined, [W2]]);
  // Sam is covered that week as if they'd cooked, so joining automatically books them in like any other dinner.
  assert.deepEqual(thu.rsvps.sam, { mode: "pickup", dinerIds: ["sam"], auto: true });
  const later = rollForward(g) ?? g;
  assert.deepEqual(later.dinners.filter(d => d.date === THU2).map(d => d.cookId), ["alex"], "Sam's usual Thursday doesn't come back that week");
  assert.equal(on(later, "2030-01-24")?.cookId, "sam", "and carries on the week after");
  const skipped = book(g, "sam", sam, THU2, "skip", []);
  assert.deepEqual(on(rollForward(skipped) ?? skipped, THU2).rsvps.sam, { mode: "skip", dinerIds: [] }, "Sam's own answer sticks");
});

test("older groups and free return dinners saved before load as they were; no new free dinner is made, and a night already in use is never asked for", t => {
  let g = owed(t);
  assert.equal("callIns" in g, false, "groups without call-ins gain no list until a night is asked for");
  assert.equal("callIns" in privateGroup(g, "bo"), false);
  g = cook(g, "alex", alex, FRI2);
  // Sam can't book one of Alex's later dinners free with the night any more, from any screen, before or during a request.
  refused(g, () => book(g, "sam", sam, FRI2, "pickup", ["sam"], { owedBack: true }), /no longer makes a dinner free/, 409);
  const asked = ask(g, "alex", THU2);
  refused(asked, () => book(asked, "sam", sam, FRI2, "pickup", ["sam"], { owedBack: true }), /no longer makes a dinner free/, 409);
  // One saved that way before stays bound to the night: it's spent, and can't be asked for as well.
  const saved = JSON.parse(JSON.stringify(g));
  saved.owedTurns.find(x => x.userId === "alex").returnMealId = on(saved, FRI2).id;
  on(saved, FRI2).rsvps.sam = { mode: "pickup", dinerIds: ["sam"] };
  assert.equal(returnMeals(saved).get(on(saved, FRI2).id)?.userId, "alex");
  refused(saved, () => ask(saved, "alex", THU2), /earlier booking with one of their dinners already repays this night/);
  // Accepted, Thursday repays Alex's night alone: it can't be anyone's free dinner.
  const accepted = reply(asked, "call.accept");
  refused(accepted, () => book(accepted, "bo", bo, THU2, "table", ["bo"], { owedBack: true }), /no longer makes a dinner free/, 409);
  // A night saved as owed to the group names nobody who could ask for it.
  const legacy = JSON.parse(JSON.stringify(g));
  delete legacy.owedTurns.find(x => x.userId === "alex").toUserId;
  refused(legacy, () => ask(legacy, "alex", THU2), /Only the cook this night is owed to/, 403);
  // A night already made up the old way, marked by its cook, has nothing left to ask for.
  const even = JSON.parse(JSON.stringify(g));
  Object.assign(even.owedTurns.find(x => x.userId === "bo"), { status: "fulfilled", confirmedBy: "sam", fulfilledAt: 1 });
  refused(even, () => ask(even, "bo", THU2), /already made up/);
});

test("a request is seen only by its two people until accepted, never in public listings, and survives storage as saved", t => {
  const g = owed(t);
  // As the server stores and reads it back.
  const asked = JSON.parse(JSON.stringify(ask(g, "alex", THU2)));
  const callId = asked.callIns[0].id;
  assert.deepEqual(["sam", "alex", "bo"].map(who => privateGroup(asked, who).callIns.length), [1, 1, 0]);
  const accepted = JSON.parse(JSON.stringify(reply(asked, "call.accept")));
  assert.deepEqual(["sam", "alex", "bo"].map(who => privateGroup(accepted, who).callIns.map(c => c.status)), [["accepted"], ["accepted"], ["accepted"]]);
  assert.equal(on(accepted, THU2).cookId, "alex");
  for (const view of [publicGroup(asked), publicGroup(accepted, "bo")]) {
    const text = JSON.stringify(view);
    for (const secret of ["callIns", callId, on(g, THU2).id, "2 Alex Road"]) assert.ok(!text.includes(secret), secret);
  }
});

test("practice spaces keep a call-in through a reload only when it's the member's own night, and older spaces still load", t => {
  at(t, "2030-01-01");
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const groupId = "sample:peckham-potluck";
  let groups = changeDemoGroups([], "user-a", sam, "group.request", { groupId });
  groups = changeDemoGroups(groups, "user-a", sam, "demo.approve", { groupId });
  groups = changeDemoGroups(groups, "user-a", sam, "week.cover", { groupId, week: W1, spots: 0, owed: 1 });
  const [turn] = groups[0].owedTurns;
  const named = { ...turn, toUserId: "demo:host", fromMealId: "tue" };
  const call = { id: "call-1", turnId: turn.id, mealId: "thu", date: THU2, byUserId: "demo:host", toUserId: "user-a", status: "pending", at: 1 };
  const kept = [{ ...groups[0], owedTurns: [named], callIns: [call] }];
  saveDemoGroups(storage, "user-a", kept);
  assert.deepEqual(readDemoGroups(storage, "user-a"), kept);
  for (const bad of [{ ...call, toUserId: "demo:host" }, { ...call, turnId: "someone-else" }, { ...call, byUserId: "user-b" }, { ...call, status: "maybe" }]) {
    saveDemoGroups(storage, "user-a", [{ ...groups[0], owedTurns: [named], callIns: [bad] }]);
    assert.deepEqual(readDemoGroups(storage, "user-a"), [], JSON.stringify(bad));
  }
  saveDemoGroups(storage, "user-a", groups);
  assert.equal("callIns" in readDemoGroups(storage, "user-a")[0], false, "spaces saved before call-ins still load");
});
