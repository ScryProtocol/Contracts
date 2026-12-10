import test from "node:test";
import assert from "node:assert/strict";
import { changesTransfer, SHARE_SCALE, shareOut } from "../app/lib/calculations.ts";
import { changeGroup, createGroup, ledger } from "../app/lib/domain.ts";

// A paid spot's price shared among the week's cooks to the penny (see shareOut in app/lib/calculations.ts): the shares
// add up to exactly what the spots cost, never a penny over or under, the same way on every copy, and a share already
// marked sent or received keeps the amount it was marked at.

const S = SHARE_SCALE;
const ada = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "matcha", diners: [{ id: "cy", name: "Cy", diet: "" }] };
const lee = { name: "Lee", color: "sakura", diners: [{ id: "lee", name: "Lee", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const base = (weeklyPrice, nights) => createGroup("ada", ada, {
  name: "Supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 10, weeklyPrice, currency: "GBP", nights,
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 },
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id, p) {
  g = run(g, id, p, "group.request", { inviteCode: g.inviteCode });
  return run(g, "ada", ada, "request.approve", { userId: id }, p);
}
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, menu: "Soup", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
// The week of Monday 7 January 2030; the clock is on the Tuesday before.
const W = "2030-01-07", MON = "2030-01-07", TUE = "2030-01-08", WED = "2030-01-09";
const lines = (g, from) => ledger(g, W).filter(l => l.from === from).map(l => [l.to, l.cents]);
const total = (g, from) => lines(g, from).reduce((n, [, cents]) => n + cents, 0);

test("shared out in whole pennies that add up: the penny left over to the largest share, a tie to the first", () => {
  assert.deepEqual(shareOut([1001 * S / 2, 1001 * S / 2], S), [501, 500], "1001p over two: 501p + 500p");
  assert.deepEqual(shareOut([2500 * S / 3, 2500 * S / 3, 2500 * S / 3], S), [834, 833, 833], "2500p over three: 834p + 833p + 833p");
  assert.deepEqual(shareOut([2500 * S / 3, 2 * 2500 * S / 3], S), [833, 1667], "the larger fraction takes the penny, wherever it is");
  assert.deepEqual(shareOut([1000 * S / 5, 1000 * S / 5], S), [200, 200], "exact shares stay exact");
  assert.deepEqual(shareOut([1000 * S / 3, 1000 * S / 3], S), [334, 333], "two nights of three cooked: 666.67p rounds to 667p, shared");
  assert.deepEqual(shareOut([1 * S / 3, 1 * S / 3, 1 * S / 3], S), [1, 0, 0], "a penny over three: one gets it");
  assert.deepEqual(shareOut([], S), []);
});

test("a share already marked keeps its amount, and the others share what's left", () => {
  const half = 1001 * S / 2, third = 2500 * S / 3;
  assert.deepEqual(shareOut([half, half], S, [undefined, 501]), [500, 501], "marked at 501p: the other is 500p");
  assert.deepEqual(shareOut([half, half], S, [501, 501]), [501, 501], "both marked at 501p, as shares used to round: neither changes");
  assert.deepEqual(shareOut([third, third, third], S, [833, undefined, undefined]), [833, 834, 833]);
  assert.deepEqual(shareOut([third, third, third], S, [833, 833, undefined]), [833, 833, 834]);
  assert.deepEqual(shareOut([half, half], S, [700, undefined]), [501, 500], "a mark at neither rounding isn't this share's: not kept");
});

test("a paid spot's 1001p over two nights pays 501p to the first cook and 500p to the second: 1001p, not 1002p", t => {
  at(t, "2030-01-01");
  let g = add(add(base(1001, [0, 1]), "bo", bo), "lee", lee);
  g = cook(cook(g, "bo", bo, TUE), "ada", ada, MON);
  g = run(g, "lee", lee, "week.cover", { week: W, spots: 1, owed: 0 });
  assert.deepEqual(lines(g, "lee"), [["bo", 500], ["ada", 501]], "Ada cooks first that week, so she has the penny");
  assert.equal(total(g, "lee"), 1001);
});

test("2500p over three nights pays 834p + 833p + 833p, and a couple's two spots 1667p + 1667p + 1666p", t => {
  at(t, "2030-01-01");
  let g = add(add(add(add(base(2500, [0, 1, 2]), "bo", bo), "cy", cy), "lee", lee), "couple", two);
  g = cook(cook(cook(g, "ada", ada, MON), "bo", bo, TUE), "cy", cy, WED);
  g = run(g, "lee", lee, "week.cover", { week: W, spots: 1, owed: 0 });
  g = run(g, "couple", two, "week.cover", { week: W, spots: 2, owed: 0 });
  assert.deepEqual(lines(g, "lee"), [["ada", 834], ["bo", 833], ["cy", 833]]);
  assert.deepEqual(lines(g, "couple"), [["ada", 1667], ["bo", 1667], ["cy", 1666]]);
  assert.deepEqual([total(g, "lee"), total(g, "couple")], [2500, 5000]);
  // A night nobody cooks is paid for by nobody: two of the three, 1666.67p, comes to 1667p between them.
  const short = run(g, "cy", cy, "meal.remove", { mealId: g.dinners.find(d => d.date === WED).id });
  assert.deepEqual(lines(short, "lee"), [["ada", 834], ["bo", 833]]);
});

test("transfers marked at the old rounding keep their amounts, so nothing marked changes and every change still saves", t => {
  at(t, "2030-01-01");
  let g = add(add(base(1001, [0, 1]), "bo", bo), "lee", lee);
  g = cook(cook(g, "ada", ada, MON), "bo", bo, TUE);
  g = run(g, "lee", lee, "week.cover", { week: W, spots: 1, owed: 0 });
  // Marked before shares were shared to the penny, when each rounded on its own: 500.5p came to 501p for both.
  const old = { ...g, payments: [{ key: `${W}|lee|bo`, week: W, from: "lee", to: "bo", cents: 501, sent: true, received: false }] };
  assert.deepEqual(ledger(old, W).map(l => [l.to, l.cents, l.sent]), [["ada", 500, false], ["bo", 501, true]], "Bo's stays marked at 501p; Ada's makes up the rest");
  assert.equal(changesTransfer(old, old), false);
  const chatted = run(old, "ada", ada, "chat.send", { text: "Soup?" });
  assert.deepEqual(ledger(chatted, W).map(l => [l.to, l.cents, l.sent]), [["ada", 500, false], ["bo", 501, true]], "any change saves, and changes neither");
  const both = { ...g, payments: ["ada", "bo"].map(to => ({ key: `${W}|lee|${to}`, week: W, from: "lee", to, cents: 501, sent: true, received: true })) };
  assert.deepEqual(ledger(both, W).map(l => [l.to, l.cents, l.received]), [["ada", 501, true], ["bo", 501, true]], "both settled at 501p: both stay as settled");
  assert.equal(changesTransfer(both, run(both, "ada", ada, "chat.send", { text: "Thanks!" })), false);
  // Marking it now uses the amount Money shows, and then keeps it.
  const marked = run(g, "lee", lee, "payment.sent", { week: W, toUserId: "ada", cents: 501, value: true });
  assert.deepEqual(ledger(marked, W).map(l => [l.to, l.cents, l.sent]), [["ada", 501, true], ["bo", 500, false]]);
});
