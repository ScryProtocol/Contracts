import test from "node:test";
import assert from "node:assert/strict";
import { changeGroup, createGroup } from "../app/lib/domain.ts";
import { ingredientsText } from "../app/lib/recipe.ts";

const p = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const q = { name: "Jo", color: "matcha", diners: [{ id: "jo", name: "Jo", diet: "" }] };
const venue = { name: "Kitchen", address: "Kitchen private address", area: "Camden", lat: 51.54, lng: -0.14 };
const base = () => createGroup("owner", p, {
  name: "Supper", description: "", area: "Camden", color: "yolk", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4], venue,
});
const run = (g, action, fields = {}, actor = "owner") => changeGroup(g, actor, actor === "owner" ? p : q, action, fields);
const addMember = g => changeGroup(run(g, "group.request", {}, "jo"), "owner", p, "request.approve", { userId: "jo" }, q);
const meal = (patch = {}) => ({
  date: "2030-01-07", menu: "Dinner", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30",
  allowTable: true, allowPickup: true, seats: 8, ...patch,
});
const recipe = (patch = {}) => ({
  name: "Red lentil dal", servings: 4, prepMinutes: 10, cookMinutes: 25,
  ingredients: [{ quantity: "200 g", item: "red lentils" }, { quantity: "", item: "salt" }],
  steps: ["Rinse the lentils.", "Simmer for 20 minutes."], allergens: ["celery"],
  nutrition: { kcal: 310, proteinG: 18, carbsG: 46, fatG: 6, fiberG: 12, sodiumMg: 420 },
  ...patch,
});
/** A dinner the owner cooks with `r` planned for its menu and ingredients, as the form sends it. */
const cooked = (r = recipe(), patch = {}) => meal({ menu: r.name, ingredients: ingredientsText(r), recipe: r, ...patch });

test("a dinner keeps the recipe planned for its menu and ingredients, and it's optional for older dinners", () => {
  let g = addMember(base());
  const r = recipe();
  g = run(g, "meal.save", cooked(r));
  assert.deepEqual(g.dinners[0].recipe, r);
  // Saved before recipes existed: no recipe, and the dinner still saves and loads as before.
  g = run(g, "meal.save", meal({ date: "2030-01-08", menu: "Old dinner" }));
  assert.equal(g.dinners[1].recipe, undefined);
});

test("a dinner can use a recipe written by hand, which has no nutrition estimate", () => {
  let g = addMember(base());
  const written = recipe();
  delete written.nutrition;
  g = run(g, "meal.save", cooked(written));
  assert.deepEqual(g.dinners[0].recipe, written);
});

test("a recipe that doesn't match the menu or ingredients being saved is refused", () => {
  const g = addMember(base());
  assert.throws(() => run(g, "meal.save", cooked(recipe(), { menu: "Something else" })), /doesn.t match/);
  assert.throws(() => run(g, "meal.save", cooked(recipe(), { ingredients: "200 g red lentils" })), /doesn.t match/);
});

test("the server validates a recipe's shape and bounds before saving anything", () => {
  const g = addMember(base());
  assert.throws(() => run(g, "meal.save", cooked(recipe({ servings: 101 }))));
  assert.throws(() => run(g, "meal.save", cooked(recipe({ unexpected: "field" }))));
  assert.throws(() => run(g, "meal.save", cooked(recipe({ steps: [] }))));
});

test("a stale recipe is cleared when the menu or ingredients change, and kept through other edits", () => {
  let g = addMember(base());
  g = run(g, "meal.save", cooked());
  const id = g.dinners[0].id;
  // An older screen that doesn't send a recipe, changing only the time: the recipe stays.
  g = run(g, "meal.save", meal({ id, menu: "Red lentil dal", ingredients: ingredientsText(recipe()), time: "20:00" }));
  assert.deepEqual(g.dinners[0].recipe, recipe());
  // The menu changes without a recipe: its nutrition no longer describes the dinner, so it goes.
  g = run(g, "meal.save", meal({ id, menu: "Pasta", ingredients: ingredientsText(recipe()) }));
  assert.equal(g.dinners[0].recipe, undefined);
  // Explicitly cleared with null.
  g = run(g, "meal.save", cooked(recipe(), { id }));
  g = run(g, "meal.save", meal({ id, menu: "Red lentil dal", ingredients: ingredientsText(recipe()), recipe: null }));
  assert.equal(g.dinners[0].recipe, undefined);
});

test("a cook can save a recipe changed by hand, with the menu and ingredients following it", () => {
  let g = addMember(base());
  g = run(g, "meal.save", cooked());
  const id = g.dinners[0].id;
  const changed = recipe({ name: "Red lentil soup", servings: 6, ingredients: [{ quantity: "300 g", item: "red lentils" }], steps: ["Simmer for 25 minutes."] });
  g = run(g, "meal.save", cooked(changed, { id, allergens: "celery, mustard" }));
  assert.deepEqual(g.dinners[0].recipe, changed);
  assert.deepEqual([g.dinners[0].menu, g.dinners[0].ingredients, g.dinners[0].allergens], ["Red lentil soup", "300 g red lentils", "celery, mustard"]);
  // Sent with the ingredients from before the change, the screen is out of date: refused.
  assert.throws(() => run(g, "meal.save", cooked(recipe({ ...changed, servings: 8 }), { id, ingredients: ingredientsText(recipe()) })), /doesn.t match/);
});

test("only the cook, or a host, can change a dinner's recipe", () => {
  let g = addMember(base());
  g = run(g, "meal.save", cooked());
  const id = g.dinners[0].id;
  assert.throws(() => run(g, "meal.save", cooked(recipe({ name: "Lentil soup" }), { id, menu: "Lentil soup" }), "jo"), /Only the cook or a host/);
  assert.throws(() => run(g, "meal.save", cooked(recipe(), { id }), "outsider"), err => err.status === 403 && /Only accepted members/.test(err.message));
});

test("giving up a dinner takes its recipe with the cook's cooking", () => {
  let g = addMember(base());
  g = run(g, "meal.save", cooked());
  g = run(g, "meal.remove", { mealId: g.dinners[0].id });
  assert.ok(g.dinners[0].replacing);
  assert.equal(g.dinners[0].recipe, undefined);
});

test("a replacement cook never inherits the previous cook's recipe", () => {
  let g = addMember(base());
  g = run(g, "meal.save", cooked());
  const d = g.dinners[0];
  g = run(g, "meal.remove", { mealId: d.id });
  const takeover = meal({ id: d.id, venueId: g.venues[0].id, menu: "Jo’s pasta", ingredients: "", recipe: null });
  g = run(g, "meal.accept", takeover, "jo");
  assert.equal(g.dinners[0].cookId, "jo");
  assert.equal(g.dinners[0].recipe, undefined);
});

test("a replacement cook can save a recipe of their own for the dinner they take over", () => {
  let g = addMember(base());
  g = run(g, "meal.save", cooked());
  const d = g.dinners[0];
  g = run(g, "meal.remove", { mealId: d.id });
  const own = recipe({ name: "Jo’s pasta", ingredients: [{ quantity: "200 g", item: "pasta" }] });
  g = run(g, "meal.accept", meal({ id: d.id, venueId: g.venues[0].id, menu: own.name, ingredients: ingredientsText(own), recipe: own }), "jo");
  assert.deepEqual(g.dinners[0].recipe, own);
});

test("taking over a swap-requested dinner clears the previous cook's recipe", () => {
  let g = addMember(base());
  g = run(g, "meal.save", cooked());
  const id = g.dinners[0].id;
  g = run(g, "meal.swap", { mealId: id, requested: true });
  g = run(g, "meal.take", { mealId: id }, "jo");
  assert.equal(g.dinners[0].cookId, "jo");
  assert.equal(g.dinners[0].recipe, undefined);
});
