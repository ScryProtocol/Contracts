import test from "node:test";
import assert from "node:assert/strict";
import { autoPlate, changeGroup, cookCredit, coverage, createGroup, currentGroup, giveUpGap, ledger, privateGroup, publicGroup, regularNight, rollForward, weekCooks, weekPays } from "../app/lib/domain.ts";
import { changeDemoGroups, readDemoGroups, saveDemoGroups } from "../app/lib/demo-groups.ts";

// Giving up a night you cook: you're off it at once, and it waits for a replacement cook anyone in the group can take
// over, explicitly. Its date, settings and every booking stay for whoever does; meanwhile nobody cooks it, it's
// nobody's cooking credit and there's nobody to pay or owe for it.

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "sakura", diners: [{ id: "cy", name: "Cy", diet: "" }] };
const lee = { name: "Lee", color: "matcha", diners: [{ id: "lee", name: "Lee", diet: "" }] };
const base = (patch = {}) => createGroup("owner", one, {
  name: "Supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 10, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id, p, role) {
  g = run(g, id, p, "group.request", { inviteCode: g.inviteCode, ...(role ? { joiningRole: role } : {}) });
  return run(g, "owner", one, "request.approve", { userId: id }, p);
}
const at = (t, day) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(day + "T12:00:00Z") });
const jump = (t, day) => t.mock.timers.setTime(Date.parse(day + "T12:00:00Z"));
const on = (g, date) => g.dinners.find(d => d.date === date);
const form = { menu: "Dal", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 };
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, ...form, venueId: g.venues[0].id });
const book = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id), extra = {}) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds, ...extra });
const cover = (g, who, p, week, spots, owed, extra = {}) => run(g, who, p, "week.cover", { week, spots, owed, ...extra });
const giveUp = (g, who, p, date, replace) => run(g, who, p, "meal.remove", { mealId: on(g, date).id, ...(replace === undefined ? {} : { replace }) });
/** Takes over `date`'s dinner, waiting for a replacement cook, as the cooking form sends it. */
const accept = (g, who, p, date, extra = {}) => run(g, who, p, "meal.accept", { id: on(g, date).id, date, ...form, menu: "Soup", venueId: g.venues[0].id, ...extra });
const turns = g => g.owedTurns ?? [];
const lines = (g, week = W) => ledger(g, week).map(l => [l.from, l.to, l.cents]);
/** Refused with `pattern` and status `code`, leaving the group exactly as it was. */
function refused(g, change, pattern, code = 422) {
  const before = JSON.stringify(g);
  assert.throws(change, e => e.status === code && pattern.test(e.message), String(pattern));
  assert.equal(JSON.stringify(g), before);
}

// The clock starts on Tuesday 1 January 2030. The week in question runs Monday 7 to Friday 11 January.
const W = "2030-01-07", TUE = "2030-01-08", THU = "2030-01-10", W2 = "2030-01-14", THU2 = "2030-01-17";
const pickup = p => ({ mode: "pickup", dinerIds: p.diners.map(d => d.id) });
const table = p => ({ mode: "table", dinerIds: p.diners.map(d => d.id) });

/** Bo cooks Thursday; Mo and Eli are booked at the table on two paid spots, and Cy for pickup on a night owed. */
function booked(t) {
  at(t, "2030-01-01");
  let g = add(add(add(base(), "couple", two), "bo", bo), "cy", cy);
  g = cook(g, "bo", bo, THU);
  g = cover(cover(g, "couple", two, W, 2, 0), "cy", cy, W, 0, 1);
  return book(book(g, "couple", two, THU, "table"), "cy", cy, THU);
}

test("giving up leaves that very dinner waiting for a replacement cook: nobody cooks it, it's nobody's credit or payee, and every booking stays", t => {
  const g = booked(t);
  const before = on(g, THU);
  assert.deepEqual([lines(g), turns(g).map(x => x.toUserId)], [[["couple", "bo", 1000]], ["bo"]]);
  const given = giveUp(g, "bo", bo, THU);
  const d = on(given, THU);
  assert.deepEqual([d.id, d.date, d.cookId, d.replacing.from, d.venueId, d.menu, d.time, d.pickupTime, d.seats, d.allowTable, d.allowPickup, d.planned],
    [before.id, THU, "", "bo", "", "", "19:00", "18:30", 6, true, true, undefined], "the same dinner, with its date and settings; the menu and place were Bo's");
  assert.deepEqual(d.rsvps, { couple: table(two), cy: pickup(cy) }, "every booking stays exactly as it was, and none is invented for Bo");
  assert.deepEqual([cookCredit(given, "bo", W), coverage(given, "bo", W), weekCooks(given, "cy", W)], [0, 0, []], "nobody's cooking, and no cook to choose");
  assert.deepEqual(lines(given), [], "no share for Bo, and none for a missing cook");
  assert.deepEqual([turns(given).map(x => x.toUserId), coverage(given, "couple", W), coverage(given, "cy", W)], [[null], 2, 1], "Cy's night waits for whoever takes it; everyone stays covered");
  assert.equal(giveUpGap(given, "bo", d.id), null);
  // Members see it waiting; the public listing shows nothing of it.
  assert.deepEqual(on(privateGroup(given, "cy"), THU).replacing, d.replacing);
  assert.ok(!JSON.stringify(publicGroup(given, "stranger")).includes("replacing"));
  // It's only ever taken over: never claimed as an open night, edited into anyone's cooking (hosts included), or given up twice.
  refused(given, () => cook(given, "owner", one, THU), /needs a replacement cook/, 409);
  refused(given, () => run(given, "owner", one, "meal.save", { id: d.id, date: THU, ...form, venueId: given.venues[0].id }), /needs a replacement cook/, 409);
  refused(given, () => giveUp(given, "bo", bo, THU), /already given this up/, 409);
  refused(given, () => run(given, "cy", cy, "meal.take", { mealId: d.id }), /not available/);
});

test("while it waits, whoever's booked changes or skips their own plate as ever; nobody new books, pays its cook or is booked automatically", t => {
  let g = giveUp(booked(t), "bo", bo, THU);
  g = book(g, "couple", two, THU, "pickup", ["mo"]);
  assert.deepEqual(on(g, THU).rsvps.couple, { mode: "pickup", dinerIds: ["mo"] });
  const skipped = book(g, "cy", cy, THU, "skip", []);
  assert.deepEqual(on(skipped, THU).rsvps.cy, { mode: "skip", dinerIds: [] });
  refused(skipped, () => book(skipped, "cy", cy, THU), /Nobody’s cooking this yet/);
  refused(g, () => book(g, "couple", two, THU, "table", ["mo", "eli"], { weekPay: { toUserId: "bo", basis: "household", diners: 2, cents: 2500 } }), /no longer pays a cook for your whole week/, 409);
  g = cover(g, "owner", one, W, 1, 0);
  refused(g, () => book(g, "owner", one, THU), /Nobody’s cooking this yet/);
  refused(g, () => run(g, "owner", one, "day.request", { date: THU, mode: "pickup", dinerIds: ["ada"] }), /Nobody’s cooking this yet/);
  g = run(g, "owner", one, "plan.save", { cook: null, join: { dinerIds: ["ada"], mode: "pickup" } });
  assert.deepEqual([on(g, THU).rsvps.owner, autoPlate(g, "owner", on(g, THU), "2030-01-01"), rollForward(g)], [undefined, "replacing", null]);
  // Once someone takes it over, it's an ordinary dinner again: joining automatically books Ada in.
  g = accept(g, "bo", bo, THU);
  assert.deepEqual(on(g, THU).rsvps.owner, { ...pickup(one), auto: true });
});

test("anyone in the group takes it over, explicitly: their household counted once, every booking kept, and capacity and options checked", t => {
  const g = giveUp(booked(t), "bo", bo, THU);
  // Mo and Eli at the table need two seats beside the new cook's household; the table and Cy's pickup stay offered.
  refused(g, () => accept(g, "cy", cy, THU, { seats: 2 }), /need 3 seats/);
  refused(g, () => accept(g, "cy", cy, THU, { allowTable: false }), /Someone booked uses that option/);
  refused(g, () => accept(g, "owner", one, THU, { allowPickup: false, seats: 3 }), /Someone booked uses that option/);
  refused(g, () => accept(g, "cy", cy, THU, { venueId: "" }), /Choose where you’ll cook it/);
  refused(g, () => accept(g, "cy", cy, THU, { venueId: "elsewhere" }), /Choose where you’ll cook it/);
  refused(g, () => accept(g, "cy", cy, THU, { date: "2030-01-09" }), /Keep its date/);
  refused(g, () => accept(g, "stranger", cy, THU), /accepted members/, 403);
  // Cy, booked there already, cooks it now: their own plate goes, Mo and Eli stay at the table, and cooking replaces Cy's owed night.
  const cyCooks = accept(g, "cy", cy, THU, { seats: 3, time: "18:00" });
  const d = on(cyCooks, THU);
  assert.deepEqual([d.id, d.cookId, d.replacing, d.menu, d.venueId, d.time, d.seats, d.rsvps], [on(g, THU).id, "cy", undefined, "Soup", g.venues[0].id, "18:00", 3, { couple: table(two) }]);
  assert.deepEqual([cookCredit(cyCooks, "cy", W), turns(cyCooks), lines(cyCooks)], [1, [], [["couple", "cy", 1000]]], "Mo and Eli's share goes to Cy, who cooks it");
  // Or Mo and Eli, booked at the table, take it: two seats are enough, as their plate is replaced by cooking it.
  const theyCook = accept(g, "couple", two, THU, { seats: 2 });
  assert.deepEqual([on(theyCook, THU).cookId, on(theyCook, THU).rsvps, theyCook.paidSpots[W].couple, turns(theyCook).map(x => x.toUserId), lines(theyCook)],
    ["couple", { cy: pickup(cy) }, 0, ["couple"], []], "their spots give way to cooking, and Cy now owes them the night");
});

test("two at once, or from a stale screen: exactly one cook takes it, and a refused take-over changes nothing", t => {
  const g = giveUp(booked(t), "bo", bo, THU);
  const asked = on(g, THU).replacing.at;
  const first = accept(g, "cy", cy, THU, { asked });
  refused(first, () => accept(first, "couple", two, THU, { asked }), /isn’t waiting for a replacement cook/, 409);
  refused(first, () => accept(first, "couple", two, THU), /isn’t waiting for a replacement cook/, 409);
  // Given up again since the screen looked: what it showed is stale, and only a fresh look takes it.
  t.mock.timers.tick(1000);
  const again = giveUp(first, "cy", cy, THU);
  assert.deepEqual([on(again, THU).replacing.from, on(again, THU).rsvps], ["cy", { couple: table(two) }]);
  refused(again, () => accept(again, "couple", two, THU, { asked }), /isn’t waiting for a replacement cook/, 409);
  assert.equal(on(accept(again, "couple", two, THU, { asked: on(again, THU).replacing.at, seats: 2 }), THU).cookId, "couple");
});

test("a usual night given up stays given up: reloads and unskipping never put its cook back, taking it back is explicit, and it goes once its night passes", t => {
  at(t, "2030-01-01");
  let g = add(add(base(), "couple", two), "bo", bo);
  g = run(g, "bo", bo, "venue.add", { name: "Bo's", address: "Somewhere private", area: "Camden", lat: 51.5, lng: -0.1 });
  g = run(g, "bo", bo, "plan.save", { cook: { night: 3, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 }, join: null });
  g = book(cover(g, "couple", two, W, 2, 0), "couple", two, THU);
  g = giveUp(g, "bo", bo, THU);
  const planOf = s => s.members.find(m => m.userId === "bo").plan;
  assert.deepEqual([on(g, THU).cookId, regularNight(g, "bo", THU), planOf(g).skipWeeks, rollForward(g)], ["", "replacing", [W], null]);
  assert.deepEqual(currentGroup(JSON.parse(JSON.stringify(g))), g, "every reload sees it waiting");
  const unskipped = run(g, "bo", bo, "plan.skipWeek", { week: W, skip: false });
  assert.deepEqual([on(unskipped, THU).cookId, regularNight(unskipped, "bo", THU), rollForward(unskipped)], ["", "replacing", null], "unskipping alone never makes Bo its cook");
  const back = accept(unskipped, "bo", bo, THU, { venueId: g.venues.find(v => v.by === "bo").id });
  assert.deepEqual([on(back, THU).cookId, on(back, THU).rsvps.couple, regularNight(back, "bo", THU)], ["bo", pickup(two), "cooking"], "Bo can take it back like anyone, with the booking kept");
  // Nobody took it: once its night has passed it never happened, so it goes, and the usual night carries on.
  jump(t, "2030-01-11");
  const later = rollForward(g);
  assert.deepEqual([on(later, THU), on(later, THU2).cookId, later.paidSpots[W].couple], [undefined, "bo", 2]);
  assert.equal(on(privateGroup(g, "couple"), THU), undefined, "shown that way before anyone saves");
});

test("a Cook keeps manual and automatic bookings when giving up a night; replacement acceptance creates no payment or debt", t => {
  at(t, "2030-01-01");
  let g = add(add(base(), "lee", lee, "cook"), "couple", two);
  g = cook(cook(g, "owner", one, TUE), "lee", lee, THU);
  g = book(g, "lee", lee, TUE);
  const given = giveUp(g, "lee", lee, THU);
  assert.deepEqual([on(given, THU).cookId, on(given, THU).replacing.from, on(given, TUE).rsvps.lee, turns(given), weekPays(given)], ["", "lee", pickup(lee), [], []]);
  refused(g, () => giveUp(g, "lee", lee, THU, { week: W, spots: 1, owed: 0 }), /take part as a cook/);
  // Paying one cook for the week, as older screens sent it, is refused: paying now covers your own night, kept yours.
  refused(g, () => giveUp(g, "lee", lee, THU, { week: W, weekPay: { toUserId: "owner", basis: "household", diners: 1, cents: 2500 } }), /no longer pays a cook for your whole week/, 409);
  refused(g, () => run(g, "owner", one, "meal.remove", { mealId: on(g, THU).id, replace: { week: W, spots: 0, owed: 1, owedTo: "owner" } }), /Only the cook can choose/, 403);
  refused(g, () => giveUp(g, "lee", lee, THU, { week: W, spots: 0, owed: 1, owedTo: "owner" }), /week changed since you looked/, 409);
  // Mo and Eli take Thursday over; Lee remains booked on Tuesday and owes nobody for it.
  const taken = accept(given, "couple", two, THU);
  assert.deepEqual([on(taken, THU).cookId, on(taken, TUE).rsvps.lee, turns(taken), lines(taken)], ["couple", pickup(lee), [], lines(given)]);
  // Automatic bookings stay too: Cook-role participation needs no cooking credit.
  let auto = cook(cook(add(base(), "lee", lee, "cook"), "owner", one, TUE), "lee", lee, THU);
  auto = run(auto, "lee", lee, "plan.save", { cook: null, join: { dinerIds: ["lee"], mode: "pickup" } });
  assert.deepEqual(on(auto, TUE).rsvps.lee, { ...pickup(lee), auto: true });
  const plain = giveUp(auto, "lee", lee, THU);
  assert.deepEqual([on(plain, TUE).rsvps.lee, on(plain, THU).rsvps, turns(plain), plain.paidSpots, weekPays(plain)], [{ ...pickup(lee), auto: true }, {}, [], {}, []]);
});

test("recorded transfers and agreed payments hold: marked shares refuse it, weekly payments stay with the cook agreed, and nothing is cleared or moved", t => {
  at(t, "2030-01-01");
  let g = add(add(add(base(), "couple", two), "bo", bo), "cy", cy);
  g = cook(cook(g, "owner", one, TUE), "bo", bo, THU);
  g = book(cover(g, "couple", two, W, 2, 0), "couple", two, THU);
  // Cy books Thursday on a payment to Bo for the whole week, as saved before paying covered your own night instead.
  g = JSON.parse(JSON.stringify(g));
  on(g, THU).rsvps.cy = pickup(cy);
  g.weekPays = [{ id: "wp-cy", week: W, userId: "cy", toUserId: "bo", basis: "household", diners: 1, cents: 2500, at: Date.parse("2029-12-31T12:00:00Z") }];
  assert.deepEqual(lines(g), [["couple", "owner", 1000], ["couple", "bo", 1000], ["cy", "bo", 2500]]);
  // Mo and Eli's Thursday share to Bo is marked sent: giving it up would change it, so it stays Bo's to cook.
  const sentBo = run(g, "couple", two, "payment.sent", { week: W, toUserId: "bo", cents: 1000, value: true });
  refused(sentBo, () => giveUp(sentBo, "bo", bo, THU), /recorded transfer/);
  // Their share to Ada is marked instead: Thursday can go, and the weekly payment to Bo stays as agreed, nobody's mark cleared.
  const sentAda = run(g, "couple", two, "payment.sent", { week: W, toUserId: "owner", cents: 1000, value: true });
  const given = giveUp(sentAda, "bo", bo, THU);
  assert.deepEqual([lines(given), given.payments, weekPays(given)], [[["couple", "owner", 1000], ["cy", "bo", 2500]], sentAda.payments, weekPays(g)]);
  // Ada taking it over would change her marked share; Cy can, and the weekly payment to Bo still isn't moved to them.
  refused(given, () => accept(given, "owner", one, THU), /already marked sent or paid.*Undo that mark/);
  const cyCooks = accept(given, "cy", cy, THU);
  assert.deepEqual([lines(cyCooks), cyCooks.payments, weekPays(cyCooks)], [[["couple", "owner", 1000], ["couple", "cy", 1000], ["cy", "bo", 2500]], sentAda.payments, weekPays(g)]);

  // A payment for that one dinner, saved before paying the cook covered the week, was to Bo for cooking it: it can't stay
  // once nobody does. Unmarked, only Mo and Eli can change their booking; marked, it holds as recorded.
  let legacy = JSON.parse(JSON.stringify(cook(add(add(base(), "couple", two), "bo", bo), "bo", bo, THU)));
  on(legacy, THU).rsvps.couple = pickup(two);
  legacy.dinnerPays = [{ mealId: on(legacy, THU).id, userId: "couple", diners: 2, basis: "household", at: Date.parse("2029-12-31T12:00:00Z") }];
  assert.deepEqual(lines(legacy), [["couple", "bo", 2500]]);
  refused(legacy, () => giveUp(legacy, "bo", bo, THU), /leave Mo & Eli’s booking here without cover.*Only they can change/);
  const marked = run(legacy, "couple", two, "payment.sent", { week: W, toUserId: "bo", cents: 2500, mealId: on(legacy, THU).id, value: true });
  refused(marked, () => giveUp(marked, "bo", bo, THU), /recorded transfer: a payment for this dinner is marked/);
  assert.equal(giveUpGap(marked, "bo", on(marked, THU).id), null, "the screens' preview finds nothing to keep, and doesn't fail");
});

test("a night someone agreed to cover for a night they owe, and a dinner that has passed, can't be given up", t => {
  at(t, "2030-01-01");
  let g = add(base(), "bo", bo);
  g = run(g, "bo", bo, "venue.add", { name: "Bo's", address: "Somewhere private", area: "Camden", lat: 51.5, lng: -0.1 });
  g = cook(g, "owner", one, TUE);
  g = book(cover(g, "bo", bo, W, 0, 1), "bo", bo, TUE);
  g = cook(g, "owner", one, THU2);
  jump(t, "2030-01-09");
  g = run(g, "owner", one, "call.ask", { turnId: turns(g)[0].id, mealId: on(g, THU2).id });
  g = run(g, "bo", bo, "call.accept", { callId: g.callIns[0].id, venueId: g.venues.find(v => v.by === "bo").id });
  refused(g, () => giveUp(g, "bo", bo, THU2), /stays yours to cook/);
  refused(g, () => giveUp(g, "owner", one, THU2), /agreed to cover/);
  refused(g, () => giveUp(g, "owner", one, TUE), /Past dinners/);
  assert.deepEqual([on(g, THU2).cookId, on(g, THU2).replacing, g.callIns[0].status, coverage(g, "owner", W2)], ["bo", undefined, "accepted", 1]);
});

test("practice spaces keep a night waiting for a replacement cook through saving and loading", t => {
  at(t, "2030-01-01");
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const groupId = "sample:peckham-potluck";
  const go = (groups, action, fields = {}) => changeDemoGroups(groups, "user-a", one, action, { groupId, ...fields });
  let groups = go(go([], "group.request"), "demo.approve");
  const date = ["2030-01-07", "2030-01-08", "2030-01-09", "2030-01-10", "2030-01-11", "2030-01-12", "2030-01-13"].find(d => groups[0].nights.includes((new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7));
  groups = go(groups, "meal.save", { date, ...form, venueId: groups[0].venues[0].id });
  groups = go(groups, "meal.remove", { mealId: on(groups[0], date).id });
  assert.deepEqual([on(groups[0], date).cookId, on(groups[0], date).replacing.from], ["", "user-a"]);
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(readDemoGroups(storage, "user-a"), groups);
});
