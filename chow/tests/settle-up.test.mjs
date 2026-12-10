import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, ledger, SETTLE_MAX } from "../app/lib/domain.ts";
import { moneyDue, openLines, perPerson } from "../app/lib/money.ts";
import { notices } from "../app/lib/notices.ts";
import { changeDemoGroups, readDemoGroups, saveDemoGroups } from "../app/lib/demo-groups.ts";

// Settling up with one person in one tap ("payment.settle" in app/lib/domain.ts, sent by SettleWho in Money): lines
// between two households, all one way, marked in a single change. Each is named by its week and key with the amount
// the screen showed, and their total as the button said it, so they're all marked or none is, and a total that has
// moved on is never marked as it was. tests/money.test.mjs covers what's due with whom; marking one line, the rest.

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
const dinner = { menu: "Dal", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 };
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, ...dinner, venueId: g.venues[0].id });
const at = (t, when) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") }); };
const W1 = "2030-01-07", W2 = "2030-01-14", W3 = "2030-01-21", NOW = "2030-02-01";

/** The lines due between `me` and `other`, as Money lists them in that person's block. */
const between = (g, me, other) => perPerson(openLines(g, me, NOW).due, me).find(p => p.userId === other)?.lines ?? [];
/** A line as the one button names it. */
const named = lines => lines.map(({ week, key, cents }) => ({ week, key, cents }));
const sum = lines => lines.reduce((s, l) => s + l.cents, 0);
/** What the one button sends: these lines, and their total. */
const tap = (mark, userId, lines, value = true) => ({ mark, userId, lines: named(lines), cents: sum(lines), value });
const marks = g => [W1, W2, W3].flatMap(w => ledger(g, w)).map(l => `${l.week.slice(8)} ${l.from}>${l.to} ${l.cents}${l.sent ? " sent" : ""}${l.received ? " paid" : ""}`).sort();
function refused(g, change, why = /balance has changed/) {
  const before = JSON.stringify(g);
  assert.throws(change, e => e.status === 422 && why.test(e.message), String(why));
  assert.equal(JSON.stringify(g), before, "and nothing is marked");
}
/**
 * Three weeks, all over by NOW. Cleo's paid spot owes Ada 500p for the Monday of each of the first two, and Bo 500p for
 * the second's Tuesday; Ada's paid spot owes Cleo 500p for the third's Monday.
 */
function owing(t) {
  at(t, "2030-01-01");
  let g = add(add(base(), "cleo", cleo), "bo", bo);
  g = cook(cook(cook(cook(g, "ada", ada, W1), "ada", ada, W2), "bo", bo, "2030-01-15"), "cleo", cleo, W3);
  g = run(run(g, "cleo", cleo, "week.cover", { week: W1, spots: 1, owed: 0 }), "cleo", cleo, "week.cover", { week: W2, spots: 1, owed: 0 });
  g = run(g, "ada", ada, "week.cover", { week: W3, spots: 1, owed: 0 });
  at(t, NOW);
  return g;
}

test("one tap marks every line you owe someone as sent, in one change; theirs marks them paid", t => {
  const g = owing(t);
  assert.deepEqual(marks(g), ["07 cleo>ada 500", "14 cleo>ada 500", "14 cleo>bo 500", "21 ada>cleo 500"]);
  const toAda = between(g, "cleo", "ada").filter(l => l.from === "cleo");
  assert.deepEqual(toAda.map(l => [l.week, l.cents]), [[W2, 500], [W1, 500]], "two weeks, 1000p in all");

  const sent = run(g, "cleo", cleo, "payment.settle", tap("sent", "ada", toAda));
  assert.deepEqual(marks(sent), ["07 cleo>ada 500 sent", "14 cleo>ada 500 sent", "14 cleo>bo 500", "21 ada>cleo 500"], "both weeks to Ada, and nothing else");
  assert.equal(sent.payments.length, 2);
  assert.equal(moneyDue(sent, "ada", NOW), true, "Ada has them to confirm");
  assert.deepEqual(notices(g, sent, "cleo", 1), [], "told by Money's dot, as one line marked is, never by mail");

  // Ada, from her side: everything Cleo owes her, sent or not, paid in one tap. What she owes Cleo is hers to send.
  const fromCleo = between(sent, "ada", "cleo").filter(l => l.to === "ada");
  assert.equal(sum(fromCleo), 1000);
  const paid = run(sent, "ada", ada, "payment.settle", tap("received", "cleo", fromCleo));
  assert.deepEqual(marks(paid), ["07 cleo>ada 500 sent paid", "14 cleo>ada 500 sent paid", "14 cleo>bo 500", "21 ada>cleo 500"]);
  assert.deepEqual(between(paid, "ada", "cleo").map(l => [l.from, l.to]), [["ada", "cleo"]], "only what Ada owes Cleo is left between them");
  // Unsent lines are confirmed as paid the same way: Bo never waited for Cleo to say she'd sent it.
  const bos = between(g, "bo", "cleo");
  assert.deepEqual(marks(run(g, "bo", bo, "payment.settle", tap("received", "cleo", bos))).filter(m => m.includes(">bo")), ["14 cleo>bo 500 paid"]);
});

test("all of them or none: an amount that has moved on, a line that isn't there, or one that isn't yours to mark", t => {
  const g = owing(t);
  const toAda = between(g, "cleo", "ada").filter(l => l.from === "cleo"), [second, first] = toAda;
  const toBo = between(g, "cleo", "bo"), fromAda = between(g, "cleo", "ada").filter(l => l.to === "cleo");
  const send = (lines, cents = sum(lines), who = "cleo", p = cleo, mark = "sent", userId = "ada") =>
    () => run(g, who, p, "payment.settle", { mark, userId, lines: named(lines), cents, value: true });

  refused(g, send([first, { ...second, cents: 499 }]));                    // one amount isn't what the line is now
  refused(g, send([first, { ...second, cents: 499 }], 1000));              // whatever total goes with it
  refused(g, send(toAda, 999));                                            // the total isn't the lines'
  refused(g, send([first, first]));                                        // the same line twice never stands for two
  refused(g, send([first, { ...second, key: `${W2}|cleo|dee` }]));         // no such line
  refused(g, send([first, { ...second, key: `${W2}|cleo|dee` }], 500));    // even with the total of the ones there are
  refused(g, send([first, { ...second, week: W3 }]));                      // not in the week it's said to be
  refused(g, send([first, ...toBo]));                                      // a line to someone else among them
  refused(g, send([first, ...fromAda]));                                   // nor one that runs the other way
  refused(g, send(toAda, 1000, "bo", bo));                                 // nobody sends for someone else
  refused(g, send(toAda, 1000, "ada", ada, "sent", "cleo"));               // nor marks what they're owed as sent
  refused(g, send(toAda, 1000, "bo", bo, "received", "cleo"));             // nor confirms what's owed to someone else
  refused(g, send(toAda, 1000, "cleo", cleo, "received", "ada"));          // nor confirms their own debt as paid
  assert.throws(send([]), { name: "ZodError" }, "no lines is no change");
  assert.throws(send(Array.from({ length: SETTLE_MAX + 1 }, () => first)), { name: "ZodError" }, `never more than ${SETTLE_MAX} lines at once`);
  assert.deepEqual(marks(run(g, "cleo", cleo, "payment.settle", tap("sent", "ada", toAda))).filter(m => m.includes("sent")).length, 2, "exactly as shown, it saves");
});

test("a total from before the week changed is never marked: not even when a line now comes to the same amount", t => {
  at(t, "2030-01-01");
  let g = add(base(), "cleo", cleo);
  g = cook(cook(g, "ada", ada, W1), "ada", ada, W2);
  g = run(run(g, "cleo", cleo, "week.cover", { week: W1, spots: 1, owed: 0 }), "cleo", cleo, "week.cover", { week: W2, spots: 1, owed: 0 });
  const shown = [...ledger(g, W1), ...ledger(g, W2)];
  assert.deepEqual(shown.map(l => l.cents), [500, 500], "the screen says 1000p");
  // Ada cooks a second night of the second week before anyone taps: that week's share is now 1000p by itself.
  const moved = cook(g, "ada", ada, "2030-01-16");
  assert.deepEqual(ledger(moved, W2).map(l => l.cents), [1000]);
  at(t, NOW);
  refused(moved, () => run(moved, "cleo", cleo, "payment.settle", tap("sent", "ada", shown)));
  // Just that week at the old total, as an out-of-date button could send it: 1000p, but not for the line as it was.
  refused(moved, () => run(moved, "cleo", cleo, "payment.settle", { mark: "sent", userId: "ada", lines: named([shown[1]]), cents: 1000, value: true }));
  const fresh = between(moved, "cleo", "ada");
  assert.equal(sum(fresh), 1500);
  assert.deepEqual(marks(run(moved, "cleo", cleo, "payment.settle", tap("sent", "ada", fresh))), ["07 cleo>ada 500 sent", "14 cleo>ada 1000 sent"]);
});

test("the marks are the ones made a line at a time: taken back together, made again, and mixed with single ones", t => {
  const g = owing(t);
  const toAda = between(g, "cleo", "ada").filter(l => l.from === "cleo");
  const together = run(g, "cleo", cleo, "payment.settle", tap("sent", "ada", toAda));
  const singly = toAda.reduce((x, l) => run(x, "cleo", cleo, "payment.sent", { week: l.week, toUserId: "ada", cents: l.cents, value: true }), g);
  assert.deepEqual(marks(together), marks(singly));
  assert.deepEqual(marks(run(together, "cleo", cleo, "payment.settle", tap("sent", "ada", toAda))), marks(together), "tapped twice, it's still just sent");
  // Not sent after all: every one back in a tap, with what's due between them as it was.
  const back = run(together, "cleo", cleo, "payment.settle", tap("sent", "ada", between(together, "cleo", "ada").filter(l => l.sent), false));
  assert.deepEqual(marks(back), marks(g));
  assert.equal(moneyDue(back, "cleo", NOW), true);
  // One week sent by itself first: the button then covers what's left, and the first mark stays as it is.
  const one = run(g, "cleo", cleo, "payment.sent", { week: W1, toUserId: "ada", cents: 500, value: true });
  const rest = between(one, "cleo", "ada").filter(l => l.from === "cleo" && !l.sent);
  assert.deepEqual(rest.map(l => l.week), [W2]);
  assert.deepEqual(marks(run(one, "cleo", cleo, "payment.settle", tap("sent", "ada", rest))), marks(together));
});

test("a line of any kind is named by its key: paying someone to cook your night, beside a paid-spot share", t => {
  at(t, "2030-01-01");
  let g = add(base(), "cleo", cleo);
  g = cook(cook(g, "ada", ada, W1), "cleo", cleo, "2030-01-17");
  g = run(g, "cleo", cleo, "week.cover", { week: W1, spots: 1, owed: 0 });
  // Thursday the 17th is Cleo's night: she pays Ada the group's price to cook it in her place.
  g = run(g, "cleo", cleo, "night.ask", { mealId: g.dinners.find(d => d.date === "2030-01-17").id, toUserId: "ada", cents: 2500 });
  g = run(g, "ada", ada, "night.accept", { payId: g.nightPays[0].id, venueId: g.venues[0].id });
  at(t, NOW);
  const toAda = between(g, "cleo", "ada");
  assert.deepEqual(toAda.map(l => [l.week, l.kind, l.cents]), [[W2, "night", 2500], [W1, undefined, 500]]);
  const sent = run(g, "cleo", cleo, "payment.settle", tap("sent", "ada", toAda));
  assert.deepEqual(marks(sent), ["07 cleo>ada 500 sent", "14 cleo>ada 2500 sent"]);
  assert.deepEqual(sent.payments.map(p => p.kind).sort(), ["night", undefined]);
});

test("a practice space settles up the same way, on the device", t => {
  at(t, "2030-01-01");
  const values = new Map(), storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const groupId = "sample:peckham-potluck";
  let groups = changeDemoGroups([], "me", cleo, "group.request", { groupId });
  groups = changeDemoGroups(groups, "me", cleo, "demo.approve", { groupId });
  // Nobody else is there to cook, so nothing is owed in a space as it's used. One holding two weeks of the practice
  // host's dinners (Tuesdays, a dinner night there), with a paid spot in each, has lines like any group's.
  const hosted = (id, date) => ({ id, date, ...dinner, cookId: "demo:host", venueId: groups[0].venues[0].id, swapRequested: false, rsvps: {} });
  const practice = { ...groups[0], dinners: [hosted("d1", "2030-01-08"), hosted("d2", "2030-01-15")], paidSpots: { [W1]: { me: 1 }, [W2]: { me: 1 } } };
  saveDemoGroups(storage, "me", [practice]);
  at(t, NOW);
  const loaded = readDemoGroups(storage, "me");
  const due = between(loaded[0], "me", "demo:host");
  assert.deepEqual(due.map(l => [l.week, l.from, l.sent]), [[W2, "me", false], [W1, "me", false]]);
  assert.throws(() => changeDemoGroups(loaded, "me", cleo, "payment.settle", { groupId, ...tap("sent", "demo:host", due), cents: sum(due) + 1 }), /balance has changed/);
  const sent = changeDemoGroups(loaded, "me", cleo, "payment.settle", { groupId, ...tap("sent", "demo:host", due) });
  saveDemoGroups(storage, "me", sent);
  const kept = readDemoGroups(storage, "me")[0];
  assert.deepEqual([W1, W2].flatMap(w => ledger(kept, w)).map(l => [l.cents, l.sent, l.received]), due.map(l => [l.cents, true, false]), "both marked, and kept through a reload");
  const back = changeDemoGroups([kept], "me", cleo, "payment.settle", { groupId, ...tap("sent", "demo:host", between(kept, "me", "demo:host"), false) });
  assert.deepEqual([W1, W2].flatMap(w => ledger(back[0], w)).map(l => l.sent), [false, false]);
});
