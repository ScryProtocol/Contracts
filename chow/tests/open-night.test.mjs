import test from "node:test";
import assert from "node:assert/strict";
import { changeGroup, createGroup } from "../app/lib/domain.ts";
import { openNight } from "../app/lib/open-night.ts";

// A night nobody's cooking offers both ways in, side by side on its lid: I'll cook, with Ask for dinner, or Change
// once you've asked there. Beneath the lid is only what else there is to say; with nothing, the lid is the card.

const ada = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const dee = { name: "Dee", color: "soda", diners: [{ id: "dee", name: "Dee", diet: "No nuts" }] };
const base = (patch = {}) => createGroup("ada", ada, {
  name: "Supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
const add = (g, id, p) => run(run(g, id, p, "group.request", { inviteCode: g.inviteCode }), "ada", ada, "request.approve", { userId: id }, p);
const at = (t, when) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") }); };
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const askFor = (g, who, p, date) => run(g, who, p, "day.request", { date, mode: "pickup", dinerIds: p.diners.map(d => d.id), owedTo: null });
const joinAuto = (g, who, p) => run(g, who, p, "plan.save", { cook: null, join: { dinerIds: p.diners.map(d => d.id), mode: "pickup" } });

// Tuesday 1 January 2030; dinner nights are Tuesday to Friday.
const TODAY = "2030-01-01", WED = "2030-01-09", THU = "2030-01-10", LAST_WED = "2029-12-26", FAR = "2030-03-06";

test("a coming night nobody's cooking offers I'll cook with Ask for dinner, and nothing beneath its lid", t => {
  at(t, TODAY);
  const g = add(base(), "dee", dee);
  assert.deepEqual(openNight(g, "dee", WED, TODAY), { cook: true, ask: "ask", more: false });
  assert.deepEqual(openNight(g, "dee", TODAY, TODAY), { cook: true, ask: "ask", more: false }, "tonight is still to be had");
  assert.deepEqual(openNight(g, "ada", WED, TODAY), { cook: true, ask: "ask", more: false }, "the host can ask too");
});

test("once you've asked, it offers Change in Ask's place, and says beneath the lid what asking owes; withdrawing puts it back", t => {
  at(t, TODAY);
  let g = add(base(), "dee", dee);
  g = askFor(g, "dee", dee, WED);
  assert.deepEqual(openNight(g, "dee", WED, TODAY), { cook: true, ask: "change", more: true });
  assert.deepEqual(openNight(g, "ada", WED, TODAY), { cook: true, ask: "ask", more: false }, "someone else's request changes nothing for you");
  assert.deepEqual(openNight(g, "dee", THU, TODAY), { cook: true, ask: "ask", more: false }, "only the night asked for");
  g = run(g, "dee", dee, "day.withdraw", { date: WED });
  assert.deepEqual(openNight(g, "dee", WED, TODAY), { cook: true, ask: "ask", more: false });
});

test("a night that's passed, or one with a dinner on it, offers neither: its own card says what's what", t => {
  at(t, TODAY);
  let g = add(base(), "dee", dee);
  assert.deepEqual(openNight(g, "dee", LAST_WED, TODAY), { cook: false, ask: null, more: false });
  g = cook(g, "ada", ada, WED);
  assert.deepEqual(openNight(g, "dee", WED, TODAY), { cook: false, ask: null, more: false }, "booking a dinner is from the dinner");
  assert.deepEqual(openNight(g, "ada", WED, TODAY), { cook: false, ask: null, more: false });
});

test("a night the group stopped having takes no new requests and says so beneath the lid; whoever already asked can still change, and anyone can still cook it for them", t => {
  at(t, TODAY);
  let g = add(base(), "dee", dee);
  g = askFor(g, "dee", dee, WED);
  g = run(g, "ada", ada, "group.update", { nights: [1, 3, 4] });
  assert.deepEqual(openNight(g, "ada", WED, TODAY), { cook: true, ask: null, more: true });
  assert.deepEqual(openNight(g, "dee", WED, TODAY), { cook: true, ask: "change", more: true });
});

test("the usual week's note sits beneath the lid for a household booked in automatically, within the plan's reach, until it asks instead", t => {
  at(t, TODAY);
  let g = add(base(), "dee", dee);
  g = joinAuto(g, "dee", dee);
  assert.deepEqual(openNight(g, "dee", WED, TODAY), { cook: true, ask: "ask", more: true });
  assert.deepEqual(openNight(g, "dee", TODAY, TODAY), { cook: true, ask: "ask", more: false }, "tonight is past the plan's reach");
  assert.deepEqual(openNight(g, "dee", FAR, TODAY), { cook: true, ask: "ask", more: false }, "so is a night nine weeks off");
  assert.deepEqual(openNight(g, "ada", WED, TODAY), { cook: true, ask: "ask", more: false }, "no usual week, no note");
  g = askFor(g, "dee", dee, WED);
  assert.deepEqual(openNight(g, "dee", WED, TODAY), { cook: true, ask: "change", more: true });
});
