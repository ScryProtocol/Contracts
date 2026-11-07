import test from "node:test";
import assert from "node:assert/strict";
import { autoPlate, changeGroup, cookCredit, coverage, createGroup, ledger, privateGroup, publicGroup, rollForward, weekPays } from "../app/lib/domain.ts";
import { readDemoGroups, saveDemoGroups, changeDemoGroups } from "../app/lib/demo-groups.ts";

// Paying one cook for your whole week is no longer made: paying covers your own cooking night instead, cooked by someone
// else in your place (see tests/night-pay.test.mjs), and every screen that sent a payment for the week is refused. Ones
// saved before keep covering every dinner their payer books that week, whoever cooks it, and no other week, at the
// amount agreed, all to the cook chosen. Only their payer stops one, while it's unmarked and its week hasn't started.
// tests/household-pay.test.mjs covers how they were priced.

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "sakura", diners: [{ id: "cy", name: "Cy", diet: "" }] };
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
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
const on = (g, date) => g.dinners.find(d => d.date === date);
const cook = (g, who, p, date, seats = 6) => run(g, who, p, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats });
const book = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id), extra = {}) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds, ...extra });
const cover = (g, who, p, week, spots, owed, extra = {}) => run(g, who, p, "week.cover", { week, spots, owed, ...extra });
const giveUp = (g, who, p, date, replace) => run(g, who, p, "meal.remove", { mealId: on(g, date).id, ...(replace === undefined ? {} : { replace }) });
/** Paying `to` for the week, as older screens sent it. */
const weekPay = (to, patch = {}) => ({ toUserId: to, basis: "household", diners: 1, cents: 2500, ...patch });
/** As saved before paying covered your own night: `who` pays `to` £25 for `week`, once for the household. */
function paidWeek(g, who, to, week = W) {
  const s = JSON.parse(JSON.stringify(g));
  s.weekPays = [...(s.weekPays ?? []), { id: `wp-${who}-${week}`, week, userId: who, toUserId: to, basis: "household", diners: 1, cents: 2500, at: Date.parse("2030-01-01T12:00:00Z") }];
  return s;
}
const turns = g => g.owedTurns ?? [];
const paid = g => weekPays(g).map(p => [p.week, p.userId, p.toUserId, p.basis, p.diners, p.cents]);
const lines = (g, week = W) => ledger(g, week).map(l => [l.from, l.to, l.cents, l.kind ?? l.mealId]);
function refused(g, change, pattern, code = 422) {
  const before = JSON.stringify(g);
  assert.throws(change, e => (code === "zod" ? e.name === "ZodError" : e.status === code && pattern.test(e.message)), String(pattern));
  assert.equal(JSON.stringify(g), before);
}
const NO_WEEK = /no longer pays a cook for your whole week/;

// The clock starts on Tuesday 1 January 2030. The week in question runs Tuesday 8 to Friday 11 January; W2 is the next.
const W = "2030-01-07", MON = "2030-01-07", TUE = "2030-01-08", WED = "2030-01-09", THU = "2030-01-10", FRI = "2030-01-11";
const W2 = "2030-01-14", TUE2 = "2030-01-15";
/** The reported case: Bo's Wednesday plate at Ada's rides on Bo cooking Thursday. */
function reported(t) {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(cook(g, "owner", one, WED), "bo", bo, THU);
  return book(g, "bo", bo, WED);
}

test("paying one cook for the whole week is refused from every screen that sent it: giving up a night, skipping a usual one, booking, or the week itself", t => {
  const g = reported(t);
  // Giving up Thursday on it, to any cook, at any amount: refused, and Thursday and Wednesday's plate stay as they were.
  for (const to of ["owner", "bo", "couple", "stranger"]) refused(g, () => giveUp(g, "bo", bo, THU, { week: W, weekPay: weekPay(to) }), NO_WEEK, 409);
  refused(g, () => giveUp(g, "bo", bo, THU, { week: W, weekPay: weekPay("owner", { cents: 625 }) }), NO_WEEK, 409);
  for (const replace of [{ week: W, weekPay: weekPay("owner", { diners: 0 }) }, { week: W, weekPay: { ...weekPay("owner"), userId: "owner" } }, { week: W, weekPay: "owner" }]) {
    refused(g, () => giveUp(g, "bo", bo, THU, replace), null, "zod");
  }
  // Owing a night, or giving it up with nothing to keep, as ever.
  const owed = giveUp(g, "bo", bo, THU, { week: W, spots: 0, owed: 1, owedTo: "owner" });
  assert.deepEqual([on(owed, THU).replacing.from, on(owed, WED).rsvps.bo, turns(owed).map(x => x.toUserId), paid(owed), lines(owed)], ["bo", { mode: "pickup", dinerIds: ["bo"] }, ["owner"], [], []]);

  // Booking on one, or setting a week to one: refused too.
  const c = add(g, "cy", cy);
  refused(c, () => book(c, "cy", cy, WED, "pickup", ["cy"], { weekPay: weekPay("owner") }), NO_WEEK, 409);
  refused(c, () => cover(c, "cy", cy, W, 0, 0, { weekPay: weekPay("owner") }), NO_WEEK, 409);
  refused(c, () => book(c, "cy", cy, WED), /owe a night/);

  // Skipping a week of a usual night on one: the skip and its cover land together or not at all.
  at(t, "2030-01-01");
  let u = add(add(base()), "bo", bo);
  u = run(u, "bo", bo, "venue.add", { name: "Bo's", address: "Somewhere private", area: "Camden", lat: 51.5, lng: -0.1 });
  u = run(u, "bo", bo, "plan.save", { cook: { night: 3, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 }, join: null });
  u = book(cook(u, "owner", one, WED), "bo", bo, WED);
  refused(u, () => run(u, "bo", bo, "plan.skipWeek", { week: W, skip: true, replace: { week: W, weekPay: weekPay("owner") } }), NO_WEEK, 409);
  const skipped = run(u, "bo", bo, "plan.skipWeek", { week: W, skip: true, replace: { week: W, spots: 0, owed: 1, owedTo: "owner" } });
  assert.deepEqual([on(skipped, THU), on(skipped, WED).rsvps.bo, turns(skipped).map(x => x.toUserId), paid(skipped)], [undefined, { mode: "pickup", dinerIds: ["bo"] }, ["owner"], []]);
  assert.equal(rollForward(skipped), null, "the skipped Thursday isn't claimed again on top of the owed night");
});

test("one saved before covers every dinner its payer books that week, whoever cooks it, days asked for and joining automatically included, and no other week", t => {
  at(t, "2030-01-01");
  let g = add(add(add(base()), "bo", bo), "cy", cy);
  g = paidWeek(cook(g, "owner", one, WED), "bo", "owner");
  assert.deepEqual([lines(g), coverage(g, "bo", W)], [[["bo", "owner", 2500, "week"]], 1]);
  g = book(g, "bo", bo, WED);
  g = book(cook(g, "cy", cy, FRI), "bo", bo, FRI);
  // Joining automatically books another cook's dinner that week on it; asking for a day owes nobody.
  g = run(g, "bo", bo, "plan.save", { cook: null, join: { dinerIds: ["bo"], mode: "pickup" } });
  g = cook(g, "couple", two, TUE);
  assert.deepEqual([on(g, TUE).rsvps.bo, autoPlate(g, "bo", on(g, TUE), "2030-01-01")], [{ mode: "pickup", dinerIds: ["bo"], auto: true }, "joined"]);
  g = run(g, "bo", bo, "day.request", { date: THU, mode: "pickup", dinerIds: ["bo"] });
  g = cook(g, "couple", two, THU);
  assert.deepEqual([on(g, THU).rsvps.bo, turns(g)], [{ mode: "pickup", dinerIds: ["bo"] }, []]);
  assert.deepEqual(lines(g), [["bo", "owner", 2500, "week"]], "four dinners with three cooks, one payment, all to Ada");
  // Never another week.
  g = cook(g, "owner", one, TUE2);
  assert.deepEqual([on(g, TUE2).rsvps.bo, autoPlate(g, "bo", on(g, TUE2), "2030-01-01"), coverage(g, "bo", W2), lines(g, W2)], [undefined, "cover", 0, []]);
  assert.equal(rollForward(g), null);
});

test("it stays as agreed whatever happens to the dinners; only its payer stops it, while it's unmarked and before the week starts, and nobody moves or raises it", t => {
  at(t, "2030-01-01");
  let g = add(add(add(base()), "bo", bo), "cy", cy);
  g = cook(cook(g, "owner", one, WED), "cy", cy, FRI);
  g = book(paidWeek(g, "bo", "owner"), "bo", bo, WED);
  const agreed = [["bo", "owner", 2500, "week"]];
  const was = { toUserId: "owner", cents: 2500 };
  // Nothing about the dinners moves the payment, refunds it or hands it to another cook.
  assert.deepEqual(lines(book(g, "bo", bo, WED, "skip", [])), agreed, "skipped");
  assert.deepEqual(lines(run(g, "owner", one, "meal.remove", { mealId: on(g, WED).id })), agreed, "given up");
  const swapped = run(g, "owner", one, "meal.swap", { mealId: on(g, WED).id, requested: true });
  const taken = run(swapped, "cy", cy, "meal.take", { mealId: on(g, WED).id });
  assert.deepEqual([on(taken, WED).cookId, lines(taken)], ["cy", agreed], "taken over: still Ada's");
  // Moving it to another cook, or raising it, would be a new payment for the week: refused.
  refused(g, () => cover(g, "bo", bo, W, 0, 0, { weekPay: weekPay("cy"), was }), NO_WEEK, 409);
  refused(g, () => cover(g, "bo", bo, W, 0, 0, { weekPay: weekPay("owner", { cents: 3000 }), was }), NO_WEEK, 409);
  // Keeping it as it is, or leaving it out as older screens do, changes nothing; stale or someone else's changes nothing.
  assert.deepEqual(paid(cover(g, "bo", bo, W, 0, 0, { weekPay: weekPay("owner"), was })), paid(g));
  assert.deepEqual(paid(cover(g, "bo", bo, W, 0, 0)), paid(g));
  refused(g, () => cover(g, "bo", bo, W, 0, 0, { weekPay: null }), /changed since you looked/, 409);
  refused(g, () => cover(g, "bo", bo, W, 0, 0, { weekPay: null, was: { ...was, cents: 625 } }), /changed since you looked/, 409);
  refused(g, () => cover(g, "owner", one, W, 0, 0, { weekPay: null, was }), /changed since you looked/, 409);
  // Stopping it can't take away cover a booking relies on, but switching to an owed night in the same change can.
  refused(g, () => cover(g, "bo", bo, W, 0, 0, { weekPay: null, was }), /existing booking/);
  const owed = cover(g, "bo", bo, W, 0, 1, { weekPay: null, was, owedTo: "owner" });
  assert.deepEqual([paid(owed), lines(owed), turns(owed).map(x => x.toUserId), on(owed, WED).rsvps.bo.mode], [[], [], ["owner"], "pickup"]);
  assert.deepEqual(paid(cover(book(g, "bo", bo, WED, "skip", []), "bo", bo, W, 0, 0, { weekPay: null, was })), [], "with nothing booked on it, it just stops");
  // Not on top of it: an owed night for the same diner would cover them twice.
  refused(g, () => cover(g, "bo", bo, W, 0, 1), /payment to the cook already covers/);
  // Marked sent, it holds as recorded: no stopping it.
  refused(g, () => run(g, "bo", bo, "payment.sent", { week: W, toUserId: "owner", cents: 2500, value: true }), /balance has changed/);
  const sent = run(g, "bo", bo, "payment.sent", { week: W, toUserId: "owner", cents: 2500, weekPay: true, value: true });
  assert.deepEqual(ledger(sent, W).map(l => [l.kind, l.cents, l.sent]), [["week", 2500, true]]);
  refused(sent, () => cover(sent, "bo", bo, W, 0, 1, { weekPay: null, was, owedTo: "owner" }), /recorded transfer/);
  const received = run(sent, "owner", one, "payment.received", { week: W, fromUserId: "bo", cents: 2500, weekPay: true, value: true });
  assert.deepEqual(ledger(received, W).map(l => [l.sent, l.received]), [[true, true]]);
  // Once the week has started, it stays as agreed.
  jump(t, THU);
  refused(g, () => cover(g, "bo", bo, W, 0, 1, { weekPay: null, was, owedTo: "owner" }), /stays as agreed/);
});

test("one agreed once its week had started leaves a payment for a dinner already eaten as agreed: same amount, same cook, through the week", t => {
  at(t, "2030-01-01");
  let g = add(add(base({ nights: [0, 1, 2, 3, 4] })), "bo", bo);
  g = cook(cook(cook(g, "owner", one, MON), "owner", one, THU), "bo", bo, FRI);
  // As saved before: Mo and Eli paid Ada for Monday's dinner alone, then paid Bo for the week on Wednesday.
  g = JSON.parse(JSON.stringify(g));
  on(g, MON).rsvps.couple = { mode: "table", dinerIds: ["mo", "eli"] };
  g.dinnerPays = [{ mealId: on(g, MON).id, userId: "couple", diners: 2, basis: "household", at: Date.parse("2030-01-06T12:00:00Z") }];
  g.weekPays = [{ id: "wp-couple", week: W, userId: "couple", toUserId: "bo", basis: "household", diners: 2, cents: 2500, at: Date.parse("2030-01-09T12:00:00Z") }];
  jump(t, WED);
  assert.deepEqual(lines(g), [["couple", "bo", 2500, "week"], ["couple", "owner", 2500, on(g, MON).id]]);
  // It holds through later bookings on the week's payment, and once the week is over.
  let later = book(book(g, "couple", two, THU), "couple", two, FRI);
  jump(t, "2030-01-15");
  later = run(later, "owner", one, "chat.send", { text: "Thanks all" });
  assert.deepEqual(lines(later), lines(g));
});

test("covering a cooking night for a night owed, beside one saved before: the payment stays with the cook it was agreed with, and covering earns no credit", t => {
  at(t, "2030-01-01");
  let g = add(add(add(base()), "bo", bo), "cy", cy);
  // Bo owes Ada a night for W, from Ada's Tuesday. In W2, Cy pays Ada for the week, as saved before.
  g = cook(g, "owner", one, TUE);
  g = cover(g, "bo", bo, W, 0, 1);
  g = book(g, "bo", bo, TUE);
  const THU2 = "2030-01-17", FRI2 = "2030-01-18";
  g = cook(cook(g, "owner", one, THU2), "couple", two, FRI2);
  g = book(paidWeek(g, "cy", "owner", W2), "cy", cy, THU2, "table", ["cy"]);
  jump(t, WED);
  // Ada asks Bo to cover Thursday; Bo accepts, cooking it at the hall.
  const turn = turns(g).find(x => x.userId === "bo");
  g = run(g, "owner", one, "call.ask", { turnId: turn.id, mealId: on(g, THU2).id });
  g = run(g, "bo", bo, "call.accept", { callId: g.callIns[0].id, venueId: g.venues[0].id });
  assert.deepEqual([on(g, THU2).cookId, on(g, THU2).rsvps.cy], ["bo", { mode: "table", dinerIds: ["cy"] }]);
  assert.deepEqual(lines(g, W2), [["cy", "owner", 2500, "week"]], "Cy still pays Ada, as agreed: it isn't moved to Bo");
  assert.deepEqual([coverage(g, "owner", W2), cookCredit(g, "bo", W2), coverage(g, "bo", W2)], [1, 0, 0]);
  jump(t, "2030-01-19");
  g = run(g, "bo", bo, "turn.settle", { turnId: turn.id, mealId: on(g, THU2).id });
  assert.deepEqual([turns(g)[0].status, coverage(g, "owner", W2), cookCredit(g, "bo", W2), lines(g, W2)], ["fulfilled", 1, 0, [["cy", "owner", 2500, "week"]]]);
});

test("ones saved before stay among members, survive saving and loading, and practice spaces keep them on the device, refusing new ones there too", t => {
  const g = paidWeek(reported(t), "bo", "owner");
  const stored = JSON.parse(JSON.stringify(g));
  assert.deepEqual([ledger(stored, W), paid(stored)], [ledger(g, W), paid(g)]);
  assert.deepEqual(paid(privateGroup(stored, "owner")), paid(g), "members see them");
  const listing = JSON.stringify(publicGroup(stored));
  for (const secret of ["weekPays", "toUserId", '"bo"']) assert.ok(!listing.includes(secret), secret);
  assert.throws(() => privateGroup(stored, "stranger"), /Join/);
  // Groups saved before weekly payments keep their amounts and recorded transfers exactly, and gain no list.
  const old = JSON.parse(JSON.stringify(giveUp(reported(t), "bo", bo, THU, { week: W, spots: 1, owed: 0 })));
  const sent = run(old, "bo", bo, "payment.sent", { week: W, toUserId: "owner", cents: 625, value: true });
  const later = run(sent, "owner", one, "chat.send", { text: "Hi" });
  assert.deepEqual([ledger(later, W), later.payments, "weekPays" in later], [ledger(sent, W), sent.payments, false]);

  // Practice: one saved before, and its marked line, round-trip through device storage; anyone else's is rejected.
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const mixed = "sample:peckham-potluck";
  let groups = changeDemoGroups([], "user-a", one, "group.request", { groupId: mixed });
  groups = changeDemoGroups(groups, "user-a", one, "demo.approve", { groupId: mixed });
  const host = { id: "practice-dinner", date: "2030-01-09", menu: "Practice dal", ingredients: "", allergens: "", note: "",
    cookId: "demo:host", venueId: groups[0].venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4, swapRequested: false,
    rsvps: { "user-a": { mode: "pickup", dinerIds: ["ada"] } } };
  const kept = { id: "wp-1", week: W, userId: "user-a", toUserId: "demo:host", basis: "household", diners: 1, cents: groups[0].weeklyPrice, at: 1 };
  const practice = { ...groups[0], dinners: [host], weekPays: [kept],
    payments: [{ key: `${W}|user-a|demo:host|week`, week: W, from: "user-a", to: "demo:host", cents: groups[0].weeklyPrice, sent: true, received: false, kind: "week" }] };
  saveDemoGroups(storage, "user-a", [practice]);
  assert.deepEqual(readDemoGroups(storage, "user-a"), [practice]);
  assert.deepEqual(ledger(readDemoGroups(storage, "user-a")[0], W).map(l => [l.kind, l.sent]), [["week", true]]);
  for (const bad of [{ ...kept, userId: "demo:host", toUserId: "user-a" }, { ...kept, toUserId: "user-a" }, { ...kept, basis: "everyone" }]) {
    saveDemoGroups(storage, "user-a", [{ ...practice, weekPays: [bad] }]);
    assert.deepEqual(readDemoGroups(storage, "user-a"), [], JSON.stringify(bad));
  }
  assert.throws(() => changeDemoGroups([practice], "user-a", one, "week.cover", { groupId: mixed, week: W2, spots: 0, owed: 0, weekPay: weekPay("demo:host") }), NO_WEEK);
});
