import test from "node:test";
import assert from "node:assert/strict";
import { changeGroup, createGroup, currentGroup, ledger, ledgerWeeks, rollForward, weekPays } from "../app/lib/domain.ts";
import { archivedPays, changesTransfer } from "../app/lib/calculations.ts";
import { changeDemoGroups, readDemoGroups, saveDemoGroups } from "../app/lib/demo-groups.ts";

// Payments of kinds no longer made (one cook paid for a whole week, one dinner's cook paid directly: see
// tests/full-pay.test.mjs and tests/household-pay.test.mjs) are put away once their week is over: one frozen line each
// of what was owed then, under the key Money marked it by. Marks hold, settling still works, and nothing in a week
// that's over needed their cover. Until the week is over they keep covering what they were agreed for, as before.

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
// £25 a week and four dinner nights, Tuesday to Friday.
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
const lines = (g, week = W) => ledger(g, week).map(l => [l.from, l.to, l.cents, l.kind ?? l.mealId, !!l.archived]);
const marks = (g, week = W) => ledger(g, week).map(l => [l.key, l.sent, l.received]);
/** As saved before paying covered your own night: `who` pays Ada £25 for the week of W, once for the household, agreed `on`. */
function paidWeek(g, who, on = "2030-01-01", week = W) {
  const s = JSON.parse(JSON.stringify(g));
  s.weekPays = [...(s.weekPays ?? []), { id: `wp-${who}-${week}`, week, userId: who, toUserId: "owner", basis: "household", diners: 1, cents: 2500, at: Date.parse(on + "T12:00:00Z") }];
  return s;
}
/** As an older version saved a payment for `date`'s dinner only: `who`'s plate there, paid once for the household. */
function paidDinner(g, who, date, dinerIds) {
  const s = JSON.parse(JSON.stringify(g));
  const d = s.dinners.find(x => x.date === date);
  d.rsvps[who] = { mode: "table", dinerIds };
  s.dinnerPays = [...(s.dinnerPays ?? []), { mealId: d.id, userId: who, diners: dinerIds.length, at: 1, basis: "household" }];
  return s;
}
/** Refused with `pattern`, leaving the group exactly as it was. */
function refused(g, change, pattern) {
  const before = JSON.stringify(g);
  assert.throws(change, e => pattern.test(e.message), String(pattern));
  assert.equal(JSON.stringify(g), before);
}

// The clock starts on Tuesday 1 January 2030. W runs Tuesday 8 to Friday 11 January; MON2 is the Monday after it.
const W = "2030-01-07", WED = "2030-01-09", THU = "2030-01-10", MON2 = "2030-01-14", W2 = "2030-01-14";

test("a cook paid for a whole week covers it as agreed until the week is over, then is one frozen line under the same key, marks and all", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(cook(g, "owner", one, WED), "bo", bo, THU);
  g = paidWeek(g, "couple");
  const key = `${W}|couple|owner|week`;
  // During the week it's a live payment: covering the couple, on Money's usual line, and marked sent by them.
  jump(t, WED);
  g = run(g, "couple", two, "rsvp.set", { mealId: on(g, WED).id, mode: "pickup", dinerIds: ["mo", "eli"] });
  g = run(g, "couple", two, "payment.sent", { week: W, toUserId: "owner", cents: 2500, value: true, weekPay: true });
  assert.deepEqual(lines(g), [["couple", "owner", 2500, "week", false]]);
  assert.deepEqual(marks(g), [[key, true, false]]);
  assert.equal(weekPays(g).length, 1);
  assert.equal(rollForward(g), null, "nothing to put away yet, and nobody has a usual week");
  // Once the week is over it's put away: the same line, under the same key, still marked sent, and no longer a WeekPay.
  jump(t, MON2);
  const after = rollForward(g);
  assert.ok(after, "put away on the next load");
  assert.deepEqual(weekPays(after), []);
  assert.deepEqual(archivedPays(after).map(a => [a.key, a.from, a.to, a.cents, a.kind]), [[key, "couple", "owner", 2500, "week"]]);
  assert.deepEqual(lines(after), [["couple", "owner", 2500, "week", true]]);
  assert.deepEqual(marks(after), [[key, true, false]]);
  assert.deepEqual(ledgerWeeks(after), [W]);
  assert.equal(changesTransfer(g, after), false, "the mark still holds");
  // The same happens on any change, and settling it still works: Ada marks it paid, and Money shows it square.
  g = run(g, "owner", one, "chat.send", { text: "Thanks all" });
  assert.deepEqual(lines(g), [["couple", "owner", 2500, "week", true]]);
  g = run(g, "owner", one, "payment.received", { week: W, fromUserId: "couple", cents: 2500, value: true, weekPay: true });
  assert.deepEqual(marks(g), [[key, true, true]]);
  assert.deepEqual(lines(currentGroup(g)), [["couple", "owner", 2500, "week", true]], "put away once, never twice");
  assert.equal(archivedPays(g).length, 1);
});

test("a dinner's cook paid directly is put away at the end of its week at what was owed for it then", t => {
  at(t, "2030-01-01");
  let g = add(base());
  g = cook(g, "owner", one, WED);
  g = paidDinner(g, "couple", WED, ["mo", "eli"]);
  const mealId = on(g, WED).id, key = `${W}|couple|owner|${mealId}`;
  jump(t, THU);
  g = run(g, "owner", one, "chat.send", { text: "Hello" });
  assert.deepEqual(lines(g), [["couple", "owner", 2500, mealId, false]], "live while the week runs");
  g = run(g, "couple", two, "payment.sent", { week: W, toUserId: "owner", cents: 2500, value: true, mealId });
  jump(t, MON2);
  g = run(g, "owner", one, "chat.send", { text: "Hello again" });
  assert.equal(g.dinnerPays, undefined);
  assert.deepEqual(archivedPays(g).map(a => [a.key, a.kind, a.mealId, a.date, a.cents]), [[key, "dinner", mealId, WED, 2500]]);
  assert.deepEqual(lines(g), [["couple", "owner", 2500, mealId, true]]);
  assert.deepEqual(marks(g), [[key, true, false]]);
  g = run(g, "owner", one, "payment.received", { week: W, fromUserId: "couple", cents: 2500, value: true, mealId });
  assert.deepEqual(marks(g), [[key, true, true]]);
  // A later change that would alter a marked line is still refused, as for any recorded transfer.
  refused(g, () => run(g, "owner", one, "payment.received", { week: W, fromUserId: "couple", cents: 1000, value: true, mealId }), /balance has changed/);
});

test("a direct payment a weekly one had taken over stays taken over: lines are frozen as Money showed them, before anything goes", t => {
  at(t, "2030-01-01");
  let g = add(base());
  g = cook(g, "owner", one, WED);
  // The couple paid for Wednesday's dinner directly, then paid Ada for the whole week on the Tuesday before it: the
  // weekly payment took the dinner over, so nothing was owed for the dinner on its own.
  g = paidWeek(paidDinner(g, "couple", WED, ["mo", "eli"]), "couple", "2030-01-08");
  jump(t, THU);
  assert.deepEqual(lines(currentGroup(g)), [["couple", "owner", 2500, "week", false]]);
  jump(t, MON2);
  const after = currentGroup(g);
  assert.deepEqual(lines(after), [["couple", "owner", 2500, "week", true]], "only the weekly line, never a second £25 for the dinner");
  assert.deepEqual(after.weekPays, undefined);
  assert.deepEqual(after.dinnerPays, undefined);
});

test("a payment for a coming week, or a dinner still to come, is left exactly as it is", t => {
  at(t, "2030-01-01");
  let g = add(base());
  g = cook(g, "owner", one, WED);
  g = paidWeek(paidDinner(g, "couple", WED, ["mo", "eli"]), "couple", "2030-01-01", W2);
  jump(t, "2030-01-08");
  const now = currentGroup(g);
  assert.equal(weekPays(now).length, 1, "next week's payment stays a WeekPay");
  assert.equal(now.dinnerPays.length, 1, "Wednesday's direct payment stays while its week runs");
  assert.equal(now.archivedPays, undefined);
  assert.deepEqual(lines(now), [["couple", "owner", 2500, on(g, WED).id, false]]);
  assert.deepEqual(lines(now, W2), [["couple", "owner", 2500, "week", false]]);
});

test("kept on the device in practice spaces too", t => {
  at(t, "2030-01-01");
  const store = new Map(), storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  let groups = changeDemoGroups([], "me", one, "group.request", { groupId: "sample:peckham-potluck", message: "" });
  groups = changeDemoGroups(groups, "me", one, "demo.approve", { groupId: "sample:peckham-potluck" });
  const g = groups[0];
  // As an older version would have saved: paying the practice host for the week of W.
  g.weekPays = [{ id: "wp", week: W, userId: "me", toUserId: "demo:host", basis: "household", diners: 1, cents: 2500, at: Date.now() }];
  saveDemoGroups(storage, "me", groups);
  jump(t, MON2);
  const loaded = readDemoGroups(storage, "me");
  const after = changeDemoGroups(loaded, "me", one, "chat.send", { groupId: "sample:peckham-potluck", text: "hi" })[0];
  assert.deepEqual(archivedPays(after).map(a => [a.from, a.to, a.cents, a.kind]), [["me", "demo:host", 2500, "week"]]);
  saveDemoGroups(storage, "me", [after]);
  const again = readDemoGroups(storage, "me")[0];
  assert.deepEqual(lines(again), [["me", "demo:host", 2500, "week", true]], "the line survives saving and loading");
});
