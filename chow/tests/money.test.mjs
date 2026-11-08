import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, ledger } from "../app/lib/domain.ts";
import { moneyDue, moneyTotals, openLines, perPerson, weekOver } from "../app/lib/money.ts";

// Money as the tab says it: a week that's over is due, a week still running is coming, and the dot shows only for
// something to do now.

const ada = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const cleo = { name: "Cleo", color: "ube", diners: [{ id: "cleo", name: "Cleo", diet: "" }] };
const bo = { name: "Bo", color: "matcha", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const base = () => createGroup("ada", ada, {
  name: "Supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 },
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
const add = (g, id, p) => run(run(g, id, p, "group.request", { inviteCode: g.inviteCode }), "ada", ada, "request.approve", { userId: id }, p);
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const at = (t, when) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") }); };
const W = "2030-01-07", W2 = "2030-01-14";

test("a running week is coming, a week that's over is due, and the dot shows only for something to do now", t => {
  at(t, "2030-01-01");
  let g = add(add(base(), "cleo", cleo), "bo", bo);
  g = cook(g, "ada", ada, W);                                   // Ada cooks Monday the 7th
  g = cook(g, "bo", bo, "2030-01-15");                          // Bo cooks Tuesday the 15th
  g = run(g, "cleo", cleo, "week.cover", { week: W, spots: 1, owed: 0 });   // Cleo's paid spot that week owes Ada
  g = run(g, "cleo", cleo, "week.cover", { week: W2, spots: 1, owed: 0 });  // and the week after owes Bo
  const toAda = ledger(g, W).find(l => l.from === "cleo" && l.to === "ada");
  const toBo = ledger(g, W2).find(l => l.from === "cleo" && l.to === "bo");
  assert.ok(toAda.cents > 0 && toBo.cents > 0);

  assert.ok(!weekOver(W, "2030-01-13") && weekOver(W, "2030-01-14"), "a week is over once its Sunday has passed");
  // Wednesday the 9th: the first week is running, the second ahead. Nothing is due, and nobody's dot shows.
  let open = openLines(g, "cleo", "2030-01-09");
  assert.deepEqual(open.due, []);
  assert.deepEqual(open.coming.map(l => l.to), ["ada", "bo"], "coming up, soonest first");
  assert.equal(moneyDue(g, "cleo", "2030-01-09"), false, "nothing to pay yet: the week can still change");
  assert.equal(moneyDue(g, "ada", "2030-01-09"), false);
  assert.deepEqual(moneyTotals(open, "cleo"), { owedToYou: 0, youOwe: 0, sentByYou: 0, comingToYou: 0, comingFromYou: toAda.cents + toBo.cents });

  // Monday the 14th: the first week is over and due; the second is running.
  open = openLines(g, "cleo", W2);
  assert.deepEqual(open.due.map(l => l.to), ["ada"]);
  assert.deepEqual(open.coming.map(l => l.to), ["bo"]);
  assert.equal(moneyDue(g, "cleo", W2), true, "Cleo has something to pay");
  assert.equal(moneyDue(g, "ada", W2), false, "Ada can only wait");
  assert.equal(moneyDue(g, "bo", W2), false);
  assert.deepEqual(moneyTotals(open, "cleo"), { owedToYou: 0, youOwe: toAda.cents, sentByYou: 0, comingToYou: 0, comingFromYou: toBo.cents });
  assert.deepEqual(moneyTotals(openLines(g, "ada", W2), "ada"), { owedToYou: toAda.cents, youOwe: 0, sentByYou: 0, comingToYou: 0, comingFromYou: 0 });
  assert.deepEqual(perPerson(open.due, "cleo"), [{ userId: "ada", owe: toAda.cents, sent: 0, owed: 0, lines: [toAda] }]);

  // Cleo marks it sent: her dot clears and Ada's shows, until Ada confirms; then both are clear.
  at(t, W2);
  g = run(g, "cleo", cleo, "payment.sent", { week: W, toUserId: "ada", cents: toAda.cents, value: true });
  assert.equal(moneyDue(g, "cleo", W2), false, "sent: nothing more for Cleo to do");
  assert.equal(moneyDue(g, "ada", W2), true, "Ada has a payment to confirm");
  open = openLines(g, "cleo", W2);
  assert.deepEqual(moneyTotals(open, "cleo"), { owedToYou: 0, youOwe: 0, sentByYou: toAda.cents, comingToYou: 0, comingFromYou: toBo.cents });
  assert.equal(perPerson(open.due, "cleo")[0].sent, toAda.cents);
  g = run(g, "ada", ada, "payment.received", { week: W, fromUserId: "cleo", cents: toAda.cents, value: true });
  assert.equal(moneyDue(g, "ada", W2), false);
  assert.equal(moneyDue(g, "cleo", W2), false);
  assert.deepEqual(openLines(g, "cleo", W2).due, [], "paid: no longer open");
});

test("per person: one total each way, most money first, with every line underneath", () => {
  const line = (from, to, cents, week, sent = false) => ({ key: `${week}|${from}|${to}`, week, from, to, cents, sent, received: false });
  const lines = [line("me", "dee", 900, "2030-01-07"), line("me", "dee", 1200, "2030-01-14"), line("sam", "me", 500, "2030-01-07"), line("me", "sam", 300, "2030-01-14", true)];
  const people = perPerson(lines, "me");
  assert.deepEqual(people.map(p => [p.userId, p.owe, p.sent, p.owed, p.lines.length]), [["dee", 2100, 0, 0, 2], ["sam", 0, 300, 500, 2]]);
});
