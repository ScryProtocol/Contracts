import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, publicGroup, privateGroup, currentGroup, rollForward, coverage, ledger, autoPlate, regularNight, planMealId } from "../app/lib/domain.ts";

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
