import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, ledger, ledgerWeeks, leaveBlockers, ownDebtOnRemoval } from "../app/lib/domain.ts";
import { changesTransfer } from "../app/lib/calculations.ts";

// A household with a paid spot goes mid-week, by leaving or by a host's "remove anyway". The week that has started
// keeps their spot, so what they owed stays in Money, marked as it was; and the group goes on working afterwards.
// (It once didn't: the spot went, the marks stayed, and every later change was refused for contradicting them.)

const ada = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "soda", diners: [{ id: "cy", name: "Cy", diet: "" }] };
const base = () => createGroup("ada", ada, {
  name: "Supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 10, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 },
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
const join = (g, id, p, role) => {
  g = run(g, id, p, "group.request", { inviteCode: g.inviteCode, joiningRole: role, ...(role === "paid" ? { spot: { diners: p.diners.length, cents: 2500, currency: "GBP" } } : {}) });
  return run(g, "ada", ada, "request.approve", { userId: id }, p);
};
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, menu: "Soup", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const at = (t, when) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") }); };
const lines = (g, week) => ledger(g, week).map((l) => `${l.from}->${l.to} ${l.cents}`).sort();
// Monday 7 Jan 2030 starts the week W1.
const W1 = "2030-01-07", W2 = "2030-01-14";
/** Bo with a paid spot from W1 and Cy cooking; on Thursday of W1, with Wednesday's dinner eaten and Thursday's to come. */
function midWeek(t) {
  at(t, "2030-01-01");
  let g = join(join(base(), "bo", bo, "paid"), "cy", cy, "cook");
  at(t, "2030-01-08");
  g = cook(g, "ada", ada, "2030-01-09");
  g = cook(g, "cy", cy, "2030-01-10");
  at(t, "2030-01-10");
  return g;
}

test("“remove anyway” writes off what a paid household owed for the week under way, and the group still works", t => {
  const g = midWeek(t);
  assert.deepEqual(lines(g, W1), ["bo->ada 500", "bo->cy 500"]);
  assert.throws(() => run(g, "ada", ada, "member.remove", { userId: "bo" }), /not marked paid/);
  const removed = run(g, "ada", ada, "member.remove", { userId: "bo", writeOff: true });
  assert.deepEqual(removed.members.map((m) => m.userId), ["ada", "cy"]);
  // The week that has started keeps the spot and its lines, each marked paid as written off by the host.
  assert.deepEqual(removed.paidSpots[W1], { bo: 1 });
  assert.deepEqual(lines(removed, W1), ["bo->ada 500", "bo->cy 500"]);
  assert.deepEqual(removed.payments.map((p) => [p.key, p.cents, p.sent, p.received, p.writtenOff?.by]).sort(), [[`${W1}|bo|ada`, 500, true, true, "ada"], [`${W1}|bo|cy`, 500, true, true, "ada"]]);
  // Weeks still to come hold nothing of theirs.
  for (const week of Object.keys(removed.paidSpots).filter((w) => w > W1)) assert.equal(removed.paidSpots[week].bo, undefined, week);
  assert.ok(!changesTransfer(removed, removed), "the group agrees with its own marks");
  assert.equal(ledgerWeeks(removed).flatMap((w) => ledger(removed, w)).filter((l) => !l.received).length, 0, "nothing is left open with them on it");

  // Everything after goes on as usual: settings, a dinner next week, and once that's eaten, closing. (Another dinner
  // in the week written off would change what was written off, and is refused like any change to a marked transfer.)
  let after = run(removed, "ada", ada, "group.update", { description: "Still here" });
  assert.equal(after.description, "Still here");
  assert.throws(() => cook(after, "ada", ada, "2030-01-11"), /recorded transfer/);
  after = cook(after, "ada", ada, "2030-01-15");
  at(t, "2030-01-22");
  after = run(after, "ada", ada, "group.update", { description: "Two weeks on" });
  const closed = run(after, "ada", ada, "group.close");
  assert.ok(closed.closed);
});

test("a paid household whose week under way is all settled can leave, or be removed, without waiting for Monday", t => {
  let g = midWeek(t);
  for (const l of ledger(g, W1)) {
    g = run(g, "bo", bo, "payment.sent", { week: W1, toUserId: l.to, value: true, cents: l.cents });
    g = run(g, l.to, l.to === "ada" ? ada : cy, "payment.received", { week: W1, fromUserId: "bo", value: true, cents: l.cents });
  }
  assert.equal(leaveBlockers(g, "bo").transfers.length, 0);
  for (const gone of [run(g, "bo", bo, "group.leave"), run(g, "ada", ada, "member.remove", { userId: "bo" }), run(g, "ada", ada, "member.remove", { userId: "bo", writeOff: true })]) {
    assert.deepEqual(gone.members.map((m) => m.userId), ["ada", "cy"]);
    assert.deepEqual(lines(gone, W1), ["bo->ada 500", "bo->cy 500"], "what they paid stays on the record");
    assert.equal(gone.paidSpots[W2]?.bo, undefined);
    assert.ok(!changesTransfer(gone, gone));
    assert.ok(run(gone, "ada", ada, "group.update", { description: "On we go" }));
  }
});

// A co-host never writes off their own debt: removing a household they owe "anyway" would mark it paid by themselves.
/** Bo with a paid spot from W1 and made a host, Cy cooking; on Friday of W1, Ada's Wednesday and Cy's Thursday eaten. */
function owingHost(t) {
  at(t, "2030-01-01");
  let g = join(join(base(), "bo", bo, "paid"), "cy", cy, "cook");
  g = run(g, "ada", ada, "member.role", { userId: "bo", role: "host" });
  at(t, "2030-01-08");
  g = cook(g, "ada", ada, "2030-01-09");
  g = cook(g, "cy", cy, "2030-01-10");
  at(t, "2030-01-11");
  return g;
}
const pay = (g, from, p, to, top, week = W1) => {
  const l = ledger(g, week).find((x) => x.from === from && x.to === to);
  g = run(g, from, p, "payment.sent", { week, toUserId: to, value: true, cents: l.cents });
  return run(g, to, top, "payment.received", { week, fromUserId: from, value: true, cents: l.cents });
};

test("a co-host can't “remove anyway” a household they owe: they settle it first, or another host removes them", t => {
  const g = owingHost(t);
  assert.deepEqual(lines(g, W1), ["bo->ada 500", "bo->cy 500"]);
  assert.equal(leaveBlockers(g, "cy").cooking.length, 0);
  assert.throws(() => run(g, "bo", bo, "member.remove", { userId: "cy" }), /not marked paid/);
  assert.throws(() => run(g, "bo", bo, "member.remove", { userId: "cy", writeOff: true }), /You owe Cy on 1 payment not marked paid\..*another host/);
  assert.deepEqual(ownDebtOnRemoval(g, "bo", "cy").map((l) => [l.key, l.cents]), [[`${W1}|bo|cy`, 500]], "the screens see the same");
  assert.deepEqual(ownDebtOnRemoval(g, "ada", "cy"), [], "the owner owes Cy nothing");
  // Marked sent by Bo alone, it's still Bo's word: not paid until Cy marks it received.
  const sent = run(g, "bo", bo, "payment.sent", { week: W1, toUserId: "cy", value: true, cents: 500 });
  assert.throws(() => run(sent, "bo", bo, "member.remove", { userId: "cy", writeOff: true }), /You owe Cy/);

  // The owner, who owes Cy nothing, can: Bo's line to Cy is written off, by the owner.
  const byOwner = run(g, "ada", ada, "member.remove", { userId: "cy", writeOff: true });
  assert.deepEqual(byOwner.members.map((m) => m.userId), ["ada", "bo"]);
  assert.deepEqual(byOwner.payments.map((p) => [p.key, p.received, p.writtenOff?.by]), [[`${W1}|bo|cy`, true, "ada"]]);

  // Once Bo has paid and Cy has it, Bo can remove Cy: nothing is left to write off, and the payment stays as made.
  const paid = pay(g, "bo", bo, "cy", cy);
  assert.deepEqual(ownDebtOnRemoval(paid, "bo", "cy"), []);
  for (const gone of [run(paid, "bo", bo, "member.remove", { userId: "cy" }), run(paid, "bo", bo, "member.remove", { userId: "cy", writeOff: true })]) {
    assert.deepEqual(gone.members.map((m) => m.userId), ["ada", "bo"]);
    const line = gone.payments.find((p) => p.key === `${W1}|bo|cy`);
    assert.deepEqual([line.sent, line.received, line.writtenOff], [true, true, undefined]);
  }
});

test("a co-host may still write off what the household they remove owes them, or owes others", t => {
  let g = owingHost(t);
  // Cy hosts now too; Bo (who owes Cy and Ada) is removed by Cy: what Bo owed is written off, by Cy.
  g = run(g, "ada", ada, "member.role", { userId: "bo", role: "member" });
  g = run(g, "ada", ada, "member.role", { userId: "cy", role: "host" });
  const removed = run(g, "cy", cy, "member.remove", { userId: "bo", writeOff: true });
  assert.deepEqual(removed.members.map((m) => m.userId), ["ada", "cy"]);
  assert.deepEqual(removed.payments.map((p) => [p.key, p.received, p.writtenOff?.by]).sort(), [[`${W1}|bo|ada`, true, "cy"], [`${W1}|bo|cy`, true, "cy"]]);
  assert.ok(!changesTransfer(removed, removed));
});

test("a paid household leaving before its first week starts takes its spots with it, and owes nothing", t => {
  at(t, "2030-01-01");
  const g = join(join(base(), "bo", bo, "paid"), "cy", cy, "cook");
  const gone = run(g, "bo", bo, "group.leave");
  assert.ok(Object.values(gone.paidSpots).every((week) => week.bo === undefined));
  assert.deepEqual(gone.payments, []);
  assert.ok(run(gone, "ada", ada, "group.update", { description: "Never mind" }));
});
