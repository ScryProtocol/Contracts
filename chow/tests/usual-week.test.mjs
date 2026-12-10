import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, publicGroup, privateGroup, currentGroup, rollForward, coverage, ledger, autoPlate, joinMode, regularNight, planMealId } from "../app/lib/domain.ts";

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "No peanuts" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "Vegetarian" }, { id: "eli", name: "Eli", diet: "No dairy" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const base = (patch = {}) => createGroup("owner", one, {
  name: "Supper", description: "Dinner together", area: "Camden", color: "matcha",
  eligibility: "mixed", contributionRule: "household", listed: true, accepting: true,
  maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id = "couple", profile = two) {
  g = run(g, id, profile, "group.request", { inviteCode: g.inviteCode });
  return run(g, "owner", one, "request.approve", { userId: id }, profile);
}
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));

/** A usual night: Thursday (3) unless said, 7pm, pickup from 6:30, both ways, four seats. */
const slot = (night = 3, patch = {}) => ({ night, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4, ...patch });
const plan = (g, who, p, cook = null, join = null) => run(g, who, p, "plan.save", { cook, join });
const both = { dinerIds: ["mo", "eli"], mode: "table" };
const kitchen = (g, who, p) => run(g, who, p, "venue.add", { name: `${p.name}'s`, address: "Somewhere private", area: "Camden", lat: 51.5, lng: -0.1 });
const on = (g, date) => g.dinners.find(d => d.date === date);
const cooks = (g, who) => g.dinners.filter(d => d.cookId === who).map(d => d.date).sort();
const cook = (g, who, p, date, extra = {}) => run(g, who, p, "meal.save", { date, menu: "Rice bowls", ingredients: "", allergens: "", note: "", time: "18:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4, ...extra });
const menu = (g, who, p, date, text) => {
  const d = on(g, date);
  return run(g, who, p, "meal.save", { id: d.id, date, menu: text, ingredients: "", allergens: "", note: "", time: d.time, pickupTime: d.pickupTime, allowTable: d.allowTable, allowPickup: d.allowPickup, seats: d.seats });
};
const cover = (g, who, p, week, spots, owed) => run(g, who, p, "week.cover", { week, spots, owed });
const book = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id)) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds });
const planOf = (g, who) => g.members.find(m => m.userId === who).plan;

// The clock starts on Tuesday 1 January 2030: usual weeks reach from tomorrow to Sunday 27 January.
const thursdays = ["2030-01-03", "2030-01-10", "2030-01-17", "2030-01-24"];

test("a usual night is claimed every coming week at the cook location, with no menu, the same on every copy, and rolls forward", t => {
  at(t, "2030-01-01");
  let g = add(base());
  assert.equal(rollForward(g), null, "nobody has a usual week, so nothing is ever touched");
  g = plan(g, "owner", one, slot());
  assert.deepEqual(cooks(g, "owner"), thursdays);
  for (const d of g.dinners) {
    assert.deepEqual([d.id, d.menu, d.venueId, d.planned, d.seats, d.time, d.rsvps], [planMealId("owner", d.date), "", g.venues[0].id, true, 4, "19:00", {}]);
  }
  assert.equal(coverage(g, "owner", "2030-01-07"), 1, "a claimed night is real cooking cover");
  assert.equal(rollForward(g), null, "rolling forward again changes nothing");
  assert.deepEqual(currentGroup(g), g, "what everyone sees is what's saved");
  jump(t, "2030-01-08");
  const next = rollForward(g);
  assert.deepEqual(cooks(next, "owner"), [...thursdays, "2030-01-31"], "a new week comes into reach");
  assert.equal(rollForward(next), null);
  const viaChat = run(g, "couple", two, "chat.send", { text: "Hello" });
  assert.deepEqual(viaChat.dinners, next.dinners, "any change, by anyone, rolls forward to the very same dinners");
});

test("each week's menu is the cook's to give; nights without one take on new usual settings", t => {
  at(t, "2030-01-01");
  let g = plan(add(base()), "owner", one, slot());
  const id = on(g, "2030-01-10").id;
  g = menu(g, "owner", one, "2030-01-10", "Dal");
  assert.deepEqual([on(g, "2030-01-10").id, on(g, "2030-01-10").menu, on(g, "2030-01-10").planned], [id, "Dal", true]);
  assert.throws(() => menu(g, "couple", two, "2030-01-17", "Pizza"), /Only the cook/);
  g = plan(g, "owner", one, slot(3, { time: "18:00", seats: 6 }));
  assert.deepEqual(g.dinners.map(d => [d.date, d.menu, d.time, d.seats]).sort(), [
    ["2030-01-03", "", "18:00", 6], ["2030-01-10", "Dal", "19:00", 4], ["2030-01-17", "", "18:00", 6], ["2030-01-24", "", "18:00", 6],
  ]);
  assert.equal(rollForward(g), null);
});

test("a usual night never overwrites another cook or doubles a night, and two households can't share one", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = kitchen(g, "bo", bo);
  g = cook(g, "bo", bo, "2030-01-10");
  g = plan(g, "owner", one, slot());
  assert.deepEqual(cooks(g, "owner"), ["2030-01-03", "2030-01-17", "2030-01-24"]);
  assert.deepEqual(g.dinners.filter(d => d.date === "2030-01-10").map(d => d.cookId), ["bo"]);
  assert.equal(regularNight(g, "owner", "2030-01-10"), "taken");
  assert.throws(() => cook(g, "bo", bo, "2030-01-17"), /already claimed/);
  assert.throws(() => plan(g, "bo", bo, slot()), /Thursday is already Ada’s usual night/);
  g = plan(g, "bo", bo, slot(1));
  assert.deepEqual(cooks(g, "bo"), ["2030-01-08", "2030-01-10", "2030-01-15", "2030-01-22"], "today is never claimed");
  assert.throws(() => plan(g, "couple", two, slot(0)), /cook location/);
  assert.throws(() => plan(g, "couple", two, slot(5)), /dinner nights/);
  // Two plans on one night, as a tampered copy might hold, still give one cook: the earlier member.
  const dup = add(add(base()), "bo", bo);
  for (const m of dup.members) if (m.userId !== "couple") m.plan = { cook: slot(), skipWeeks: [], skipDates: [] };
  const rolled = rollForward(dup);
  assert.deepEqual([cooks(rolled, "owner"), cooks(rolled, "bo")], [thursdays, []]);
});

test("skipping a week takes that night off and keeps it off; cooking after all brings the same night back; past skips are dropped", t => {
  at(t, "2030-01-01");
  let g = plan(add(base()), "owner", one, slot());
  const id = on(g, "2030-01-10").id;
  g = run(g, "owner", one, "plan.skipWeek", { week: "2030-01-07", skip: true });
  assert.deepEqual(cooks(g, "owner"), ["2030-01-03", "2030-01-17", "2030-01-24"]);
  assert.deepEqual(planOf(g, "owner").skipWeeks, ["2030-01-07"]);
  assert.equal(regularNight(g, "owner", "2030-01-10"), "skipped");
  assert.equal(rollForward(g), null, "a skipped week stays skipped");
  assert.throws(() => run(g, "owner", one, "plan.skipWeek", { week: "2030-03-04", skip: true }), /coming weeks/);
  assert.throws(() => run(g, "couple", two, "plan.skipWeek", { week: "2030-01-07", skip: true }), /usual night first/);
  g = run(g, "owner", one, "plan.skipWeek", { week: "2030-01-07", skip: false });
  assert.equal(on(g, "2030-01-10").id, id);
  // With someone booked, skipping needs a fresh look; then Ada is off it, and their booking waits for a replacement cook.
  g = run(g, "couple", two, "day.request", { date: "2030-01-17", mode: "table", dinerIds: ["mo", "eli"] });
  assert.equal(on(g, "2030-01-17").rsvps.couple.mode, "table");
  assert.throws(() => run(g, "owner", one, "plan.skipWeek", { week: "2030-01-14", skip: true }), /Look again/);
  g = run(g, "owner", one, "plan.skipWeek", { week: "2030-01-14", skip: true, release: true });
  const left = on(g, "2030-01-17");
  assert.deepEqual([left.cookId, left.planned, left.replacing.from, left.rsvps.couple], ["", undefined, "owner", { mode: "table", dinerIds: ["mo", "eli"] }]);
  assert.deepEqual([g.dinnerRequests ?? [], g.owedTurns.map(x => [x.date, x.toUserId])], [[], [["2030-01-17", null]]], "owed to whoever takes it over");
  assert.deepEqual([regularNight(g, "owner", "2030-01-17"), rollForward(g)], ["replacing", null], "a booking doesn't pull a skipped night back to Ada");
  jump(t, "2030-01-21");
  assert.deepEqual(planOf(rollForward(g), "owner").skipWeeks, [], "skips that have passed go, so they never pile up");
});

test("giving up or handing over a usual night skips that week, so it never bounces back", t => {
  at(t, "2030-01-01");
  let g = plan(add(add(base()), "bo", bo), "owner", one, slot());
  g = run(g, "owner", one, "meal.remove", { mealId: on(g, "2030-01-10").id });
  assert.deepEqual([on(g, "2030-01-10").cookId, on(g, "2030-01-10").planned, on(g, "2030-01-10").replacing.from], ["", undefined, "owner"]);
  assert.deepEqual(planOf(g, "owner").skipWeeks, ["2030-01-07"]);
  assert.equal(rollForward(g), null);
  g = run(g, "owner", one, "meal.swap", { mealId: on(g, "2030-01-17").id, requested: true });
  g = run(g, "bo", bo, "meal.take", { mealId: on(g, "2030-01-17").id });
  assert.deepEqual([on(g, "2030-01-17").cookId, on(g, "2030-01-17").planned], ["bo", undefined]);
  assert.deepEqual(planOf(g, "owner").skipWeeks, ["2030-01-07", "2030-01-14"]);
  g = run(g, "bo", bo, "meal.remove", { mealId: on(g, "2030-01-17").id });
  assert.deepEqual([on(g, "2030-01-17").cookId, on(g, "2030-01-17").replacing.from, regularNight(g, "owner", "2030-01-17"), rollForward(g)], ["", "bo", "replacing", null],
    "Ada isn't handed back a night she gave away");
});

test("changing or stopping the usual night keeps any dinner someone booked or has a menu, as an ordinary dinner, and tonight's", t => {
  at(t, "2030-01-01");
  let g = plan(add(base()), "owner", one, slot());
  g = cover(g, "couple", two, "2030-01-07", 2, 0);
  g = book(g, "couple", two, "2030-01-10");
  g = menu(g, "owner", one, "2030-01-17", "Lasagne");
  g = plan(g, "owner", one, slot(2));
  assert.deepEqual(cooks(g, "owner"), ["2030-01-02", "2030-01-09", "2030-01-10", "2030-01-16", "2030-01-17", "2030-01-23"]);
  assert.deepEqual([on(g, "2030-01-10").planned, on(g, "2030-01-17").planned, on(g, "2030-01-09").planned], [undefined, undefined, true]);
  assert.deepEqual(on(g, "2030-01-10").rsvps.couple, { mode: "pickup", dinerIds: ["mo", "eli"] });
  g = plan(g, "owner", one, null, null);
  assert.equal(planOf(g, "owner"), undefined);
  assert.deepEqual(cooks(g, "owner"), ["2030-01-10", "2030-01-17"], "stopping takes off only nights nobody relies on");
  assert.equal(rollForward(g), null);
  let w = plan(add(base()), "owner", one, slot(2));
  jump(t, "2030-01-02");
  w = plan(w, "owner", one, null, null);
  assert.deepEqual(cooks(w, "owner"), ["2030-01-02"], "tonight's dinner is never cancelled by a plan change");
});

test("a usual night books whoever asked for that day as they asked, and they owe that cook; plates it can't offer leave it unclaimed", t => {
  at(t, "2030-01-01");
  let g = add(base());
  g = run(g, "couple", two, "day.request", { date: "2030-01-10", mode: "table", dinerIds: ["mo", "eli"] });
  g = plan(g, "owner", one, slot(3, { seats: 2 }));
  assert.equal(regularNight(g, "owner", "2030-01-10"), "waiting");
  assert.ok(!on(g, "2030-01-10"));
  assert.equal(g.dinnerRequests.length, 1, "they keep waiting for a cook");
  g = plan(g, "owner", one, slot(3, { allowTable: false }));
  assert.equal(regularNight(g, "owner", "2030-01-10"), "waiting", "nor a pickup-only night for a table plate");
  g = plan(g, "owner", one, slot(3, { seats: 3 }));
  assert.equal(regularNight(g, "owner", "2030-01-10"), "cooking");
  assert.deepEqual(on(g, "2030-01-10").rsvps.couple, { mode: "table", dinerIds: ["mo", "eli"] }, "booked exactly as asked, as their own answer");
  assert.deepEqual(g.dinnerRequests, []);
  assert.deepEqual(g.owedTurns.map(x => [x.userId, x.toUserId, x.date]), [["couple", "owner", "2030-01-10"]]);
  assert.deepEqual(ledger(g, "2030-01-07"), []);
});

test("weeks already paid or owed for aren't cooked on top, and a claim never changes a recorded transfer", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cover(g, "owner", one, "2030-01-07", 1, 0);
  g = cook(g, "owner", one, "2030-01-21");
  g = cover(g, "couple", two, "2030-01-21", 2, 0);
  g = run(g, "couple", two, "payment.sent", { week: "2030-01-21", toUserId: "owner", cents: 1000, value: true });
  g = plan(g, "owner", one, slot());
  assert.deepEqual(["2030-01-10", "2030-01-24"].map(d => regularNight(g, "owner", d)), ["covered", "paid"]);
  assert.deepEqual(cooks(g, "owner"), ["2030-01-03", "2030-01-17", "2030-01-21"]);
  assert.equal(g.paidSpots["2030-01-07"].owner, 1, "the paid spot stands");
  g = run(g, "bo", bo, "chat.send", { text: "Anyone free Thursday?" });
  assert.deepEqual(ledger(g, "2030-01-21").map(l => [l.from, l.to, l.cents, l.sent]), [["couple", "owner", 1000, true]], "nobody's change fails or moves the transfer");
  // Un-marking it frees the night, which is claimed on the next load rather than inside the un-marking.
  g = run(g, "couple", two, "payment.sent", { week: "2030-01-21", toUserId: "owner", cents: 1000, value: false });
  assert.ok(!on(g, "2030-01-24"));
  const next = rollForward(g);
  assert.equal(on(next, "2030-01-24").cookId, "owner");
  assert.deepEqual(ledger(next, "2030-01-21").map(l => [l.to, l.cents]), [["owner", 2000]]);
});

test("joining automatically books a household only on cover it already has: never partly, never past the table or the cook's options", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = plan(g, "owner", one, slot(3, { seats: 3 }));
  g = plan(g, "couple", two, null, both);
  assert.ok(g.dinners.every(d => !d.rsvps.couple), "not covered anywhere, so booked nowhere");
  assert.equal(autoPlate(g, "couple", on(g, "2030-01-10"), "2030-01-01"), "cover");
  assert.deepEqual([g.owedTurns ?? [], g.paidSpots, ledger(g, "2030-01-07")], [[], {}, []], "no debt, spot or payment appears");
  g = cover(g, "couple", two, "2030-01-07", 2, 0);
  assert.deepEqual(on(g, "2030-01-10").rsvps.couple, { mode: "table", dinerIds: ["mo", "eli"], auto: true });
  assert.ok(!on(g, "2030-01-03").rsvps.couple && !on(g, "2030-01-17").rsvps.couple, "only the week they're covered for");
  g = cover(g, "bo", bo, "2030-01-07", 1, 0);
  g = plan(g, "bo", bo, null, { dinerIds: ["bo"], mode: "table" });
  assert.equal(on(g, "2030-01-10").rsvps.bo, undefined, "the table is full: no seat squeezed in, no pickup they didn't choose");
  assert.equal(autoPlate(g, "bo", on(g, "2030-01-10"), "2030-01-01"), "full");
  g = book(g, "couple", two, "2030-01-10", "pickup", ["mo"]);
  assert.deepEqual(on(g, "2030-01-10").rsvps.couple, { mode: "pickup", dinerIds: ["mo"] }, "their own change, no longer automatic");
  assert.deepEqual(on(g, "2030-01-10").rsvps.bo, { mode: "table", dinerIds: ["bo"], auto: true }, "the freed seat goes to the next household joining automatically");
  g = kitchen(g, "couple", two);
  g = cook(g, "couple", two, "2030-01-11", { allowTable: false });
  assert.equal(on(g, "2030-01-11").rsvps.bo, undefined);
  assert.equal(autoPlate(g, "bo", on(g, "2030-01-11"), "2030-01-01"), "mode");
  assert.equal((g.owedTurns ?? []).length, 0);
});

test("your own answers always stick: a skip or an edit after being booked automatically survives reloads, new plans and stopping", t => {
  at(t, "2030-01-01");
  let g = plan(add(base()), "owner", one, slot());
  g = cover(g, "couple", two, "2030-01-07", 2, 0);
  g = cover(g, "couple", two, "2030-01-14", 2, 0);
  g = plan(g, "couple", two, null, both);
  assert.deepEqual([on(g, "2030-01-10").rsvps.couple.auto, on(g, "2030-01-17").rsvps.couple.auto], [true, true]);
  g = book(g, "couple", two, "2030-01-10", "skip", []);
  g = book(g, "couple", two, "2030-01-17", "pickup", ["eli"]);
  const mine = s => [on(s, "2030-01-10").rsvps.couple, on(s, "2030-01-17").rsvps.couple];
  const answers = [{ mode: "skip", dinerIds: [] }, { mode: "pickup", dinerIds: ["eli"] }];
  assert.deepEqual(mine(g), answers);
  assert.equal(rollForward(g), null);
  assert.deepEqual(mine(currentGroup(JSON.parse(JSON.stringify(g)))), answers, "as saved and loaded again");
  g = plan(g, "couple", two, null, { dinerIds: ["mo"], mode: "pickup" });
  assert.deepEqual(mine(g), answers, "a new plan never overrides them");
  g = plan(g, "couple", two, null, null);
  assert.deepEqual(mine(g), answers, "nor does stopping it");
  jump(t, "2030-01-08");
  assert.deepEqual(mine(rollForward(g) ?? g), answers);
});

test("changing or stopping how you join lets go of automatic plates from tomorrow on, but keeps tonight's", t => {
  at(t, "2030-01-01");
  let g = plan(add(base()), "owner", one, slot(1));
  g = cook(g, "owner", one, "2030-01-10");
  g = cover(g, "couple", two, "2030-01-07", 2, 0);
  g = plan(g, "couple", two, null, both);
  assert.deepEqual(["2030-01-08", "2030-01-10"].map(d => on(g, d).rsvps.couple.mode), ["table", "table"]);
  jump(t, "2030-01-08");
  g = plan(g, "couple", two, null, { dinerIds: ["mo", "eli"], mode: "pickup" });
  assert.deepEqual(["2030-01-08", "2030-01-10"].map(d => on(g, d).rsvps.couple.mode), ["table", "pickup"]);
  g = plan(g, "couple", two, null, null);
  assert.deepEqual([on(g, "2030-01-08").rsvps.couple?.mode, on(g, "2030-01-10").rsvps.couple], ["table", undefined]);
});

test("a night you said you'd miss stays skipped whoever cooks it, until you join after all; passed ones are dropped", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cover(g, "couple", two, "2030-01-07", 2, 0);
  g = plan(g, "couple", two, null, both);
  g = run(g, "couple", two, "plan.skipDay", { date: "2030-01-09", skip: true });
  assert.deepEqual(planOf(g, "couple").skipDates, ["2030-01-09"]);
  g = cook(g, "owner", one, "2030-01-09");
  g = cook(g, "owner", one, "2030-01-10");
  assert.deepEqual(on(g, "2030-01-09").rsvps.couple, { mode: "skip", dinerIds: [], auto: true }, "the cook sees they're skipping");
  assert.equal(on(g, "2030-01-10").rsvps.couple.mode, "table");
  g = run(g, "owner", one, "meal.remove", { mealId: on(g, "2030-01-09").id });
  g = kitchen(g, "bo", bo);
  g = run(g, "bo", bo, "meal.accept", { id: on(g, "2030-01-09").id, date: "2030-01-09", menu: "Rice bowls", ingredients: "", allergens: "", note: "", venueId: g.venues[1].id, time: "18:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 });
  assert.equal(on(g, "2030-01-09").rsvps.couple.mode, "skip", "still skipped with a new cook");
  g = run(g, "couple", two, "plan.skipDay", { date: "2030-01-09", skip: false });
  assert.deepEqual(on(g, "2030-01-09").rsvps.couple, { mode: "table", dinerIds: ["mo", "eli"], auto: true });
  assert.throws(() => run(g, "couple", two, "plan.skipDay", { date: "2030-03-06", skip: true }), /coming dinner nights/);
  assert.throws(() => run(g, "bo", bo, "plan.skipDay", { date: "2030-01-09", skip: true }), /automatically first/);
  g = run(g, "couple", two, "plan.skipDay", { date: "2030-01-09", skip: true });
  assert.equal(on(g, "2030-01-09").rsvps.couple.mode, "skip");
  jump(t, "2030-01-10");
  assert.deepEqual(planOf(rollForward(g), "couple").skipDates, []);
});

test("per diner, a couple cooking once covers one of them: joining as both waits for cover, joining as one goes ahead", t => {
  at(t, "2030-01-01");
  let g = kitchen(add(base({ contributionRule: "individual" })), "couple", two);
  g = plan(g, "couple", two, slot(1), both);
  g = cook(g, "owner", one, "2030-01-10");
  assert.deepEqual(cooks(g, "couple"), ["2030-01-08", "2030-01-15", "2030-01-22"]);
  assert.equal(coverage(g, "couple", "2030-01-07"), 1);
  assert.equal(on(g, "2030-01-10").rsvps.couple, undefined, "no partial booking of a couple");
  assert.equal(autoPlate(g, "couple", on(g, "2030-01-10"), "2030-01-01"), "cover");
  g = plan(g, "couple", two, slot(1), { dinerIds: ["eli"], mode: "table" });
  assert.deepEqual(on(g, "2030-01-10").rsvps.couple, { mode: "table", dinerIds: ["eli"], auto: true });
  g = cover(g, "couple", two, "2030-01-07", 1, 0);
  g = plan(g, "couple", two, slot(1), both);
  assert.deepEqual(on(g, "2030-01-10").rsvps.couple, { mode: "table", dinerIds: ["mo", "eli"], auto: true });
});

test("letting your cover go lets your automatic plates go, but a plate you booked yourself still holds it", t => {
  at(t, "2030-01-01");
  let g = cook(cook(add(base()), "owner", one, "2030-01-09"), "owner", one, "2030-01-10");
  g = cover(g, "couple", two, "2030-01-07", 2, 0);
  g = plan(g, "couple", two, null, { dinerIds: ["mo", "eli"], mode: "pickup" });
  assert.deepEqual(["2030-01-09", "2030-01-10"].map(d => on(g, d).rsvps.couple.auto), [true, true]);
  const dropped = cover(g, "couple", two, "2030-01-07", 0, 0);
  assert.deepEqual(["2030-01-09", "2030-01-10"].map(d => on(dropped, d).rsvps.couple), [undefined, undefined]);
  assert.deepEqual(ledger(dropped, "2030-01-07"), []);
  g = book(g, "couple", two, "2030-01-10");
  assert.throws(() => cover(g, "couple", two, "2030-01-07", 0, 0), /existing booking/);
});

test("usual weeks stay among members: never in public listings, and food notes stay private", t => {
  at(t, "2030-01-01");
  let g = plan(add(base()), "owner", one, slot());
  g = cover(g, "couple", two, "2030-01-07", 2, 0);
  g = plan(g, "couple", two, null, both);
  g = run(g, "couple", two, "plan.skipDay", { date: "2030-01-09", skip: true });
  const listing = JSON.stringify(publicGroup(g));
  for (const secret of ["plan", "skip", "2030-01-09", "No dairy", "Private", planMealId("owner", "2030-01-10")]) assert.ok(!listing.includes(secret), secret);
  assert.equal(privateGroup(g, "couple").members.find(m => m.userId === "owner").plan.cook.night, 3, "members can see each other's usual nights");
  assert.throws(() => privateGroup(g, "stranger"), /Join/);
});

/* ---------- how you eat, night by night ---------- */

/** Bo joining automatically: `mode` every night, but for the nights of the week `byDay` names (0 = Monday). */
const eats = (mode, byDay) => ({ dinerIds: ["bo"], mode, ...(byDay ? { byDay } : {}) });
const auto = (mode, dinerIds = ["bo"]) => (mode === "skip" ? { mode, dinerIds: [], auto: true } : { mode, dinerIds, auto: true });
const plates = (g, who, dates) => dates.map(d => on(g, d).rsvps[who]);

test("how you eat can differ by night of the week: each dinner is booked that night's way, and a night you skip says so to its cook", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  const week = ["2030-01-07", "2030-01-09", "2030-01-10", "2030-01-11"];
  for (const day of week) g = cook(g, "owner", one, day);
  g = cover(g, "bo", bo, "2030-01-07", 1, 0);
  g = plan(g, "bo", bo, null, eats("table", { 2: "pickup", 4: "skip" }));
  assert.deepEqual(planOf(g, "bo"), { join: { dinerIds: ["bo"], mode: "table", byDay: { 2: "pickup", 4: "skip" } }, skipWeeks: [], skipDates: [] });
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(n => joinMode(planOf(g, "bo").join, n)), ["table", "table", "pickup", "table", "skip", "table", "table"]);
  assert.deepEqual(plates(g, "bo", week), [auto("table"), auto("pickup"), auto("table"), auto("skip")], "Monday and Thursday at the table, Wednesday to go, Friday skipped");
  assert.deepEqual(week.map(d => autoPlate(g, "bo", on(g, d), "2030-01-01")), ["joined", "joined", "joined", "skipped"]);
  assert.deepEqual([g.owedTurns ?? [], Object.keys(g.paidSpots)], [[], ["2030-01-07"]], "no debt or spot appears for it");
  assert.equal(rollForward(g), null, "rolling forward again changes nothing");
  assert.deepEqual(currentGroup(JSON.parse(JSON.stringify(g))), g, "as saved and loaded again");
  // A dinner that turns up later is booked the same way: its own night's.
  const later = cook(cook(g, "owner", one, "2030-01-08"), "owner", one, "2030-01-16", { allowPickup: false });
  assert.deepEqual(on(later, "2030-01-08").rsvps.bo, auto("table"));
  assert.equal(on(later, "2030-01-16").rsvps.bo, undefined, "not covered that week, so not booked");
  // What a night offers is checked against that night's way, not the usual one: Wednesday is pickup, and this one has none.
  const covered = cover(later, "bo", bo, "2030-01-14", 1, 0);
  assert.deepEqual([on(covered, "2030-01-16").rsvps.bo, autoPlate(covered, "bo", on(covered, "2030-01-16"), "2030-01-01")], [undefined, "mode"]);
  const tableOnly = cook(cover(g, "bo", bo, "2030-01-14", 1, 0), "owner", one, "2030-01-14", { allowPickup: false });
  assert.deepEqual(on(tableOnly, "2030-01-14").rsvps.bo, auto("table"), "a table-only Monday suits a Monday at the table");
});

test("a usual week that eats one way every night is kept exactly as before, and one saved before nights could differ works the same", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(cook(g, "owner", one, "2030-01-09"), "owner", one, "2030-01-10");
  g = cover(g, "bo", bo, "2030-01-07", 1, 0);
  const legacy = plan(g, "bo", bo, null, { dinerIds: ["bo"], mode: "pickup" });
  assert.deepEqual(planOf(legacy, "bo"), { join: { dinerIds: ["bo"], mode: "pickup" }, skipWeeks: [], skipDates: [] });
  assert.ok(!("byDay" in planOf(legacy, "bo").join));
  // Every night named and all the same, or only nights the group doesn't have: nothing more is kept than the one way.
  for (const byDay of [{}, { 0: "pickup", 1: "pickup", 2: "pickup", 3: "pickup", 4: "pickup" }, { 5: "table", 6: "skip" }]) {
    const same = plan(g, "bo", bo, null, eats("pickup", byDay));
    assert.deepEqual([planOf(same, "bo"), same.dinners], [planOf(legacy, "bo"), legacy.dinners], JSON.stringify(byDay));
    assert.equal(JSON.stringify(planOf(same, "bo").join), '{"dinerIds":["bo"],"mode":"pickup"}');
  }
  // As it was stored before: only `mode`. Loading, rolling forward and saving it again leave it and its plates alone.
  const stored = JSON.parse(JSON.stringify(legacy));
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(n => joinMode(planOf(stored, "bo").join, n)), Array(7).fill("pickup"));
  assert.equal(rollForward(stored), null);
  assert.deepEqual(currentGroup(stored), legacy);
  assert.deepEqual(plates(stored, "bo", ["2030-01-09", "2030-01-10"]), [auto("pickup"), auto("pickup")]);
  const again = plan(stored, "bo", bo, null, { dinerIds: ["bo"], mode: "pickup" });
  assert.deepEqual([planOf(again, "bo"), again.dinners], [planOf(stored, "bo"), stored.dinners], "saving it again changes nothing");
  // Changing the one way still moves every automatic plate, as it always did.
  const table = plan(stored, "bo", bo, null, { dinerIds: ["bo"], mode: "table" });
  assert.deepEqual(plates(table, "bo", ["2030-01-09", "2030-01-10"]), [auto("table"), auto("table")]);
});

test("only the nights that differ are kept: never the night you cook, one the group doesn't have, or one that eats the usual way", t => {
  at(t, "2030-01-01");
  const g = kitchen(add(add(base()), "bo", bo), "bo", bo);
  const saved = plan(g, "bo", bo, slot(2), eats("pickup", { 0: "table", 1: "pickup", 2: "table", 3: "skip", 5: "table", 6: "skip" }));
  assert.deepEqual(planOf(saved, "bo").join, { dinerIds: ["bo"], mode: "pickup", byDay: { 0: "table", 3: "skip" } });
  assert.deepEqual(Object.keys(planOf(saved, "bo").join.byDay), ["0", "3"]);
  // Moving the cooking night keeps what the others said, and lets go of the new one's.
  const moved = plan(saved, "bo", bo, slot(0), planOf(saved, "bo").join);
  assert.deepEqual(planOf(moved, "bo").join, { dinerIds: ["bo"], mode: "pickup", byDay: { 3: "skip" } });
  // Stopping joining lets go of all of it.
  assert.equal(planOf(plan(saved, "bo", bo, slot(2), null), "bo").join, undefined);
});

test("a night's way of eating must be one of the three, on a night of the week; skipping every night there is to eat is turned down", t => {
  at(t, "2030-01-01");
  const g = add(add(base()), "bo", bo);
  for (const byDay of [{ 7: "table" }, { "-1": "skip" }, { mon: "table" }, { 1.5: "pickup" }, { "01": "skip" }, { 0: "maybe" }, { 0: "" }, { 0: null }, { 0: true }, { 0: ["skip"] }, ["table"], "skip", 3, null]) {
    assert.throws(() => plan(g, "bo", bo, null, { dinerIds: ["bo"], mode: "table", byDay }), undefined, JSON.stringify(byDay));
  }
  // The usual way itself is never "skip": that's joining turned off.
  assert.throws(() => plan(g, "bo", bo, null, { dinerIds: ["bo"], mode: "skip" }));
  const all = { 0: "skip", 1: "skip", 2: "skip", 3: "skip", 4: "skip" };
  assert.throws(() => plan(g, "bo", bo, null, eats("table", all)), /Pick at least one night to eat, or turn off joining automatically\./);
  assert.equal(g.members.find(m => m.userId === "bo").plan, undefined, "nothing is saved of it");
  // The night you cook isn't one you eat at someone else's: skipping all the others is still every night.
  const k = kitchen(g, "bo", bo);
  assert.throws(() => plan(k, "bo", bo, slot(2), eats("table", { 0: "skip", 1: "skip", 3: "skip", 4: "skip" })), /at least one night to eat/);
  assert.throws(() => plan(k, "bo", bo, slot(2), eats("table", { ...all, 2: "pickup" })), /at least one night to eat/, "a way to eat on your own cooking night doesn't count");
  // One night to eat is enough; the usual night can still be saved without joining.
  assert.deepEqual(planOf(plan(g, "bo", bo, null, eats("pickup", { 0: "skip", 1: "skip", 2: "skip", 3: "skip" })), "bo").join.byDay, { 0: "skip", 1: "skip", 2: "skip", 3: "skip" });
  assert.deepEqual(planOf(plan(k, "bo", bo, slot(2), null), "bo"), { cook: slot(2), skipWeeks: [], skipDates: [] });
  // A group whose only dinner night is the one you cook leaves no night to choose: joining is for whatever else turns up.
  const lone = kitchen(add(base({ nights: [3] }), "bo", bo), "bo", bo);
  assert.deepEqual(planOf(plan(lone, "bo", bo, slot(3), eats("table", { 3: "skip" })), "bo").join, { dinerIds: ["bo"], mode: "table" });
});

test("changing how you eat one night leaves the other nights' automatic plates, and their seats, alone", t => {
  at(t, "2030-01-01");
  // Cy joined before Bo, so would be offered a freed seat first.
  const cy = { name: "Cy", color: "matcha", diners: [{ id: "cy", name: "Cy", diet: "" }] };
  let g = add(add(add(base()), "cy", cy), "bo", bo);
  g = cook(cook(g, "owner", one, "2030-01-07"), "owner", one, "2030-01-10", { seats: 2 });
  g = cover(cover(g, "bo", bo, "2030-01-07", 1, 0), "cy", cy, "2030-01-07", 1, 0);
  g = plan(g, "bo", bo, null, eats("table"));
  g = plan(g, "cy", cy, null, { dinerIds: ["cy"], mode: "table" });
  const thursday = s => [on(s, "2030-01-10").rsvps.bo, on(s, "2030-01-10").rsvps.cy];
  assert.deepEqual([...thursday(g), autoPlate(g, "cy", on(g, "2030-01-10"), "2030-01-01")], [auto("table"), undefined, "full"], "Bo has the last seat on Thursday");
  // Monday becomes pickup: Monday's plate follows, and Thursday's stays Bo's rather than going round again.
  g = plan(g, "bo", bo, null, eats("table", { 0: "pickup" }));
  assert.deepEqual([on(g, "2030-01-07").rsvps.bo, ...thursday(g)], [auto("pickup"), auto("table"), undefined]);
  // Monday skipped: the cook sees that, and Thursday is still untouched.
  g = plan(g, "bo", bo, null, eats("table", { 0: "skip" }));
  assert.deepEqual([on(g, "2030-01-07").rsvps.bo, ...thursday(g)], [auto("skip"), auto("table"), undefined]);
  // An answer Bo gives himself on a night he skips sticks, whatever the usual week says after.
  g = book(g, "bo", bo, "2030-01-07", "table");
  // Thursday itself changing gives its seat up, to the next household joining automatically.
  g = plan(g, "bo", bo, null, eats("pickup", { 0: "skip" }));
  assert.deepEqual([on(g, "2030-01-07").rsvps.bo, ...thursday(g)], [{ mode: "table", dinerIds: ["bo"] }, auto("pickup"), auto("table", ["cy"])]);
  // Stopping joining lets every automatic plate go, as before, and keeps the answer he gave.
  g = plan(g, "bo", bo, null, null);
  assert.deepEqual([on(g, "2030-01-07").rsvps.bo, on(g, "2030-01-10").rsvps.bo], [{ mode: "table", dinerIds: ["bo"] }, undefined]);
});

test("who comes changing books every night afresh, each still its own way", t => {
  at(t, "2030-01-01");
  let g = add(base());
  g = cook(cook(g, "owner", one, "2030-01-09"), "owner", one, "2030-01-10");
  g = cover(g, "couple", two, "2030-01-07", 2, 0);
  g = plan(g, "couple", two, null, { dinerIds: ["mo", "eli"], mode: "table", byDay: { 3: "pickup" } });
  assert.deepEqual(plates(g, "couple", ["2030-01-09", "2030-01-10"]), [auto("table", ["mo", "eli"]), auto("pickup", ["mo", "eli"])]);
  g = plan(g, "couple", two, null, { dinerIds: ["eli"], mode: "table", byDay: { 3: "pickup" } });
  assert.deepEqual(plates(g, "couple", ["2030-01-09", "2030-01-10"]), [auto("table", ["eli"]), auto("pickup", ["eli"])]);
  assert.throws(() => plan(g, "couple", two, null, { dinerIds: ["ada"], mode: "table", byDay: { 3: "pickup" } }), /your own diners/);
});

test("“Not this one” still skips a single night, and joining after all books it that night's way; a night of the week you skip stays skipped", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cover(g, "bo", bo, "2030-01-07", 1, 0);
  g = plan(g, "bo", bo, null, eats("table", { 2: "pickup", 3: "skip" }));
  g = run(g, "bo", bo, "plan.skipDay", { date: "2030-01-09", skip: true });
  g = cook(cook(g, "owner", one, "2030-01-09"), "owner", one, "2030-01-10");
  assert.deepEqual(plates(g, "bo", ["2030-01-09", "2030-01-10"]), [auto("skip"), auto("skip")]);
  g = run(g, "bo", bo, "plan.skipDay", { date: "2030-01-09", skip: false });
  assert.deepEqual(on(g, "2030-01-09").rsvps.bo, auto("pickup"), "Wednesday's own way, not the usual one");
  // Thursday is skipped by its night of the week, not the date: joining that one after all changes nothing.
  g = run(g, "bo", bo, "plan.skipDay", { date: "2030-01-10", skip: false });
  assert.deepEqual([on(g, "2030-01-10").rsvps.bo, planOf(g, "bo").skipDates], [auto("skip"), []]);
  // Eating Thursdays again books it, and a night skipped by date stays skipped through the change.
  g = run(g, "bo", bo, "plan.skipDay", { date: "2030-01-09", skip: true });
  g = plan(g, "bo", bo, null, eats("table", { 2: "pickup" }));
  assert.deepEqual([...plates(g, "bo", ["2030-01-09", "2030-01-10"]), planOf(g, "bo").skipDates], [auto("skip"), auto("table"), ["2030-01-09"]]);
  // Booking a skipped night yourself is always there, and sticks.
  g = book(g, "bo", bo, "2030-01-09", "table");
  assert.deepEqual([on(g, "2030-01-09").rsvps.bo, rollForward(g)], [{ mode: "table", dinerIds: ["bo"] }, null]);
});

test("a night with no way of its own eats the usual way: someone else cooking on your usual night", t => {
  at(t, "2030-01-01");
  let g = kitchen(add(add(base()), "bo", bo), "bo", bo);
  // A paid spot that week, so Bo's own Wednesday isn't claimed on top, and Ada cooks it instead.
  g = cover(g, "bo", bo, "2030-01-07", 1, 0);
  g = plan(g, "bo", bo, slot(2), eats("pickup", { 0: "table", 2: "table", 3: "table", 4: "table" }));
  assert.deepEqual(planOf(g, "bo").join, { dinerIds: ["bo"], mode: "pickup", byDay: { 0: "table", 3: "table", 4: "table" } });
  assert.equal(regularNight(g, "bo", "2030-01-09"), "covered");
  g = cook(cook(g, "owner", one, "2030-01-09"), "owner", one, "2030-01-10");
  assert.deepEqual(plates(g, "bo", ["2030-01-09", "2030-01-10"]), [auto("pickup"), auto("table")]);
});
