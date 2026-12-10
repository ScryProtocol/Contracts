import test from "node:test";
import assert from "node:assert/strict";
import { changeGroup, createGroup, currentGroup, ledger, planMealId, privateGroup, rollForward } from "../app/lib/domain.ts";
import { feedEvents } from "../app/lib/calendar.ts";

// A usual night shown to anyone stays: on its night, and in history after, whether or not anyone saved the group in
// between (see bringUp in app/lib/domain.ts). Reads used to roll usual weeks forward in the view only, and only to
// nights after today, so a night shown as coming dropped off on its own morning once the saved weeks ran out.

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const base = (patch = {}) => createGroup("owner", one, {
  name: "Supper", description: "", area: "Camden", color: "matcha",
  eligibility: "mixed", contributionRule: "household", listed: true, accepting: true,
  maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id, profile, joiningRole = "cook", extra = {}) {
  g = run(g, id, profile, "group.request", { inviteCode: g.inviteCode, joiningRole, ...extra });
  return run(g, "owner", one, "request.approve", { userId: id }, profile);
}
/** A usual night: Monday (0) unless said, 7pm, pickup from 6:30, both ways, four seats. */
const slot = (night = 0) => ({ night, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 });
const plan = (g, who, p, cook = null, join = null) => run(g, who, p, "plan.save", { cook, join });
const on = (g, date) => g.dinners.find(d => d.date === date);
const cooks = (g, who) => g.dinners.filter(d => d.cookId === who).map(d => d.date).sort();
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, menu: "Soup", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
/** What the database holds: the group as saved, read back. */
const saved = g => JSON.parse(JSON.stringify(g));
const LINK = "https://chow.example/";

// Tuesday 1 January 2030. Ada's usual night is Monday: 7, 14 and 21 January are in reach the day it's saved.
const SAVED_ON = ["2030-01-07", "2030-01-14", "2030-01-21"];

test("plan saved Jan 1, read Jan 22, read Feb 11: the Monday shown on the 22nd is still there on its night, and after", t => {
  at(t, "2030-01-01");
  let g = plan(add(base(), "bo", bo), "owner", one, slot());
  g = plan(g, "bo", bo, null, { dinerIds: ["bo"], mode: "table" });
  assert.deepEqual(cooks(g, "owner"), SAVED_ON, "saved on the 1st: the Mondays then in reach");
  assert.equal(g.rolledOn, "2030-01-01");
  const db = saved(g); // nobody saves the group again

  jump(t, "2030-01-22");
  const jan22 = privateGroup(db, "bo");
  assert.deepEqual(cooks(jan22, "owner"), [...SAVED_ON, "2030-01-28", "2030-02-04", "2030-02-11"], "the read on the 22nd shows Feb 11 coming");
  assert.deepEqual(on(jan22, "2030-02-11").rsvps.bo, { mode: "table", dinerIds: ["bo"], auto: true });

  jump(t, "2030-02-11");
  const feb11 = privateGroup(db, "bo");
  const tonight = on(feb11, "2030-02-11");
  assert.ok(tonight, "on Feb 11 itself, Feb 11's dinner is still there");
  assert.deepEqual([tonight.id, tonight.cookId, tonight.planned, tonight.rsvps.bo], [planMealId("owner", "2030-02-11"), "owner", true, { mode: "table", dinerIds: ["bo"], auto: true }],
    "the very dinner shown before: same id, same cook, Bo still booked");
  assert.deepEqual(cooks(feb11, "owner").filter(d => d > "2030-01-21" && d <= "2030-02-11"), ["2030-01-28", "2030-02-04", "2030-02-11"], "nor did the nights between drop out");
  // The calendar feed reads the same: tonight's dinner is on Bo's and Ada's calendars.
  for (const who of ["bo", "owner"]) assert.ok(feedEvents([currentGroup(db)], who, "2030-02-11", LINK).some(e => e.date === "2030-02-11"), who);

  jump(t, "2030-02-12");
  assert.deepEqual(cooks(currentGroup(db), "owner").filter(d => d <= "2030-02-11"), [...SAVED_ON, "2030-01-28", "2030-02-04", "2030-02-11"], "and in history the day after");
  assert.ok(feedEvents([currentGroup(db)], "bo", "2030-02-12", LINK).some(e => e.date === "2030-02-11"));
});

test("saved as a read finds it on Jan 22, the group holds Feb 11 itself, and rolls on from there", t => {
  at(t, "2030-01-01");
  const g = saved(plan(base(), "owner", one, slot()));
  jump(t, "2030-01-22");
  const rolled = rollForward(g);
  assert.ok(rolled, "a week has come into reach, so there's something to save");
  assert.deepEqual([rolled.rolledOn, cooks(rolled, "owner").at(-1)], ["2030-01-22", "2030-02-11"]);
  assert.equal(rollForward(rolled), null, "saved, rolling forward again the same day changes nothing");
  jump(t, "2030-02-11");
  const db = saved(rolled);
  assert.ok(on(db, "2030-02-11"), "Feb 11 is in the saved group before anyone reads it that day");
  assert.deepEqual(currentGroup(db).dinners.filter(d => d.date <= "2030-02-11").length, 6);
});

test("a usual night first saved today never claims tonight, then or on any read after", t => {
  at(t, "2030-02-11"); // a Monday
  const g = saved(plan(base(), "owner", one, slot()));
  assert.equal(on(g, "2030-02-11"), undefined);
  assert.equal(on(currentGroup(g), "2030-02-11"), undefined, "a read the same day");
  jump(t, "2030-02-12");
  assert.equal(on(currentGroup(g), "2030-02-11"), undefined, "nor the day after: it was never shown");
  assert.deepEqual(cooks(currentGroup(g), "owner"), ["2030-02-18", "2030-02-25", "2030-03-04"]);
});

test("skipped weeks, handovers and nights given up hold through the days nobody saved", t => {
  at(t, "2030-01-01");
  let g = plan(add(base(), "bo", bo), "owner", one, slot());
  g = run(g, "owner", one, "meal.swap", { mealId: on(g, "2030-01-07").id, requested: true });
  g = run(g, "bo", bo, "meal.take", { mealId: on(g, "2030-01-07").id });
  g = run(g, "owner", one, "plan.skipWeek", { week: "2030-01-14", skip: true });
  g = run(g, "owner", one, "meal.remove", { mealId: on(g, "2030-01-21").id });
  assert.equal(on(g, "2030-01-21").replacing.from, "owner");
  const db = saved(g);
  jump(t, "2030-02-12");
  const now = currentGroup(db);
  assert.deepEqual(now.dinners.filter(d => d.date <= "2030-02-11").map(d => [d.date, d.cookId]).sort(), [
    ["2030-01-07", "bo"], ["2030-01-28", "owner"], ["2030-02-04", "owner"], ["2030-02-11", "owner"],
  ], "Bo keeps the night handed over, the skipped week stays skipped, and the night nobody took over never happened");
  assert.deepEqual(now.members.find(m => m.userId === "owner").plan.skipWeeks, [], "skips that have passed still go");
});

test("a group saved before the day it was rolled to was kept still shows tonight's dinner on its night", t => {
  at(t, "2030-01-01");
  const g = saved(plan(base(), "owner", one, slot()));
  delete g.rolledOn;
  jump(t, "2030-01-28");
  assert.equal(on(currentGroup(g), "2030-01-28")?.cookId, "owner", "shown yesterday as tomorrow's: still there tonight");
  jump(t, "2030-02-11");
  assert.deepEqual(cooks(currentGroup(g), "owner").filter(d => d <= "2030-02-11"), [...SAVED_ON, "2030-02-11"],
    "with no day kept, only yesterday is rolled again: weeks nobody can say were shown aren't made up after the fact");
});

test("a claim a change had to leave for the next load is still there on its night, even with no load in between", t => {
  at(t, "2030-01-01");
  let g = add(base(), "bo", bo, "paid", { spot: { diners: 1, cents: 2500, currency: "GBP" } });
  g = run(g, "bo", bo, "week.cover", { week: "2029-12-31", spots: 1, owed: 0 });
  g = cook(g, "owner", one, "2030-01-01");
  g = run(g, "bo", bo, "payment.sent", { week: "2029-12-31", toUserId: "owner", cents: 500, value: true });
  // Claiming Wednesday 2 January would change the transfer Bo marked, so Ada's usual Wednesday leaves it.
  g = plan(g, "owner", one, slot(2));
  assert.equal(on(g, "2030-01-02"), undefined);
  // Bo takes the mark back: now it could be claimed, but not inside the change that took the mark back.
  g = run(g, "bo", bo, "payment.sent", { week: "2029-12-31", toUserId: "owner", cents: 500, value: false });
  assert.equal(on(g, "2030-01-02"), undefined);
  assert.equal(g.rolledOn, "2029-12-31", "so the group counts as rolled to yesterday, not today");
  assert.equal(on(rollForward(g), "2030-01-02")?.cookId, "owner", "the next load claims it");
  const db = saved(g);
  jump(t, "2030-01-02");
  assert.equal(on(currentGroup(db), "2030-01-02")?.cookId, "owner", "and with no load in between, it's there on Wednesday all the same");
});

test("an ongoing spot goes on paying for the usual nights cooked while nobody saved", t => {
  at(t, "2030-01-01");
  let g = plan(base(), "owner", one, slot());
  g = add(g, "bo", bo, "paid", { spot: { diners: 1, cents: 2500, currency: "GBP" } });
  const db = saved(g);
  jump(t, "2030-02-12");
  const now = currentGroup(db);
  assert.equal(now.paidSpots["2030-02-11"]?.bo, 1, "the week of Feb 11 has Bo's spot");
  assert.deepEqual(ledger(now, "2030-02-11").map(l => [l.from, l.to, l.cents]), [["bo", "owner", 500]], "and Bo owes Ada for Monday's dinner");
});

test("rolling forward catches up only so far: a group nobody has seen in months gets its last five weeks, no more", t => {
  at(t, "2030-01-01");
  const g = saved(plan(base(), "owner", one, slot()));
  jump(t, "2030-07-01"); // a Monday, 26 weeks on
  const now = currentGroup(g);
  assert.deepEqual(cooks(now, "owner").filter(d => d > "2030-01-21" && d <= "2030-07-01"), ["2030-06-03", "2030-06-10", "2030-06-17", "2030-06-24", "2030-07-01"]);
  assert.equal(now.rolledOn, "2030-07-01");
});
