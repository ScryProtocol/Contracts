import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, ledger, coverage } from "../app/lib/domain.ts";

const profile = name => ({ name, color: "yolk", diners: [{ id: name, name, diet: "" }] });
const profiles = { ada: profile("Ada"), bo: profile("Bo"), jo: profile("Jo") };
const week = "2030-01-07", wed = "2030-01-09", thu = "2030-01-10";
const act = (g, who, action, fields, applicant) => changeGroup(g, who, profiles[who], action, fields, applicant);
const mealOn = (g, date) => g.dinners.find(d => d.date === date);
const weekPay = toUserId => ({ toUserId, basis: "household", diners: 1, cents: 2500 });
function dinner(g, who, date) {
  return act(g, who, "meal.save", { date, menu: "Dinner", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 8 });
}
function fixture() {
  let g = createGroup("ada", profiles.ada, { name: "Payment recipients", description: "", area: "Camden", color: "yolk", eligibility: "mixed", contributionRule: "household", listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3], venue: { name: "Kitchen", address: "Test only", area: "Camden", lat: 51.54, lng: -0.14 } });
  for (const who of ["bo", "jo"]) {
    g = act(g, who, "group.request", {});
    g = act(g, "ada", "request.approve", { userId: who }, profiles[who]);
  }
  return dinner(g, "ada", wed);
}
function takeover(g) {
  const mealId = mealOn(g, wed).id;
  return act(act(g, "ada", "meal.swap", { mealId, requested: true }), "bo", "meal.take", { mealId });
}
function rejectsWithoutChange(g, run, pattern, status = 409) {
  const before = JSON.stringify(g);
  assert.throws(run, e => e.status === status && (!pattern || pattern.test(e.message)), String(pattern));
  assert.equal(JSON.stringify(g), before);
}
const NO_WEEK = /no longer pays a cook for your whole week/;

test("paying a cook for the whole week is refused whichever cook the confirmation names, before or after a takeover", () => {
  let g = fixture();
  const fields = { mealId: mealOn(g, wed).id, mode: "table", dinerIds: ["Jo"], weekPay: weekPay("ada") };
  rejectsWithoutChange(g, () => act(g, "jo", "rsvp.set", fields), NO_WEEK);
  g = takeover(g);
  for (const to of ["ada", "bo"]) rejectsWithoutChange(g, () => act(g, "jo", "rsvp.set", { ...fields, weekPay: weekPay(to) }), NO_WEEK);
  assert.deepEqual(ledger(g, week), []);
  assert.equal(mealOn(g, wed).rsvps.jo, undefined);
  // A screen from before, paying that one dinner's cook, is refused too: it never becomes a payment on other terms.
  rejectsWithoutChange(g, () => act(g, "jo", "rsvp.set", { ...fields, weekPay: undefined, pay: { cookId: "bo", diners: 1, cents: 2500 } }), /no longer paid dinner by dinner/);
});

test("giving up cooking with a payment for the week is refused whichever cook it names; owing a night still keeps the plate", () => {
  let g = dinner(fixture(), "jo", thu);
  g = act(g, "jo", "rsvp.set", { mealId: mealOn(g, wed).id, mode: "table", dinerIds: ["Jo"] });
  const ownMeal = mealOn(g, thu).id;
  for (const to of ["ada", "bo"]) rejectsWithoutChange(g, () => act(g, "jo", "meal.remove", { mealId: ownMeal, replace: { week, weekPay: weekPay(to) } }), NO_WEEK);
  const owing = act(g, "jo", "meal.remove", { mealId: ownMeal, replace: { week, spots: 0, owed: 1, owedTo: "ada" } });
  assert.deepEqual([mealOn(owing, thu).cookId, mealOn(owing, thu).replacing.from], ["", "jo"], "Jo is off Thursday; it waits for a replacement cook");
  assert.deepEqual([mealOn(owing, wed).rsvps.jo, ledger(owing, week), owing.owedTurns.map(t => t.toUserId)], [{ mode: "table", dinerIds: ["Jo"] }, [], ["ada"]]);
});

test("paying someone to cook your night goes to whoever takes it: never to someone asked instead, or by an offer that's gone", () => {
  // Jo cooks Thursday and offers it to anyone; Ada cooks Wednesday.
  const cooking = dinner(fixture(), "jo", thu);
  const thuId = mealOn(cooking, thu).id;
  const g = act(cooking, "jo", "night.ask", { mealId: thuId, toUserId: null, cents: 2500 });
  const offerId = g.nightPays[0].id;
  // Jo cancels and asks Ada instead: Bo, still looking at the offer to anyone, can't take it, nor Ada's ask.
  const askedAda = act(act(g, "jo", "night.cancel", { payId: offerId }), "jo", "night.ask", { mealId: thuId, toUserId: "ada", cents: 2500 });
  rejectsWithoutChange(askedAda, () => act(askedAda, "bo", "night.accept", { payId: offerId, venueId: askedAda.venues[0].id }), /isn’t there any more/, 404);
  rejectsWithoutChange(askedAda, () => act(askedAda, "bo", "night.accept", { payId: askedAda.nightPays[0].id, venueId: askedAda.venues[0].id }), /Only the member it was offered to/, 403);
  // Taken by Bo while it was offered to anyone: Jo owes Bo, and it's still Jo's cooking that week, never Bo's.
  const taken = act(g, "bo", "night.accept", { payId: offerId, venueId: g.venues[0].id });
  assert.deepEqual(ledger(taken, week).map(l => [l.from, l.to, l.cents, l.kind]), [["jo", "bo", 2500, "night"]]);
  assert.deepEqual([mealOn(taken, thu).cookId, coverage(taken, "jo", week), coverage(taken, "bo", week)], ["bo", 1, 0]);
});
