import test from "node:test";
import assert from "node:assert/strict";
import { RECIPE_LIMITS, ingredientsText, recipeSchema } from "../app/lib/recipe.ts";
import { canServe, scaleQuantity, scaleRecipe } from "../app/lib/recipe-scale.ts";

// A recipe from the book, made for more or fewer plates than it was written for (app/lib/recipe-scale.ts): each
// amount multiplied and written the way a cook measures it, an amount in words left alone and owned up to, and
// everything that isn't an amount (the method, the times, the estimate per serving) exactly as it was.

const scaled = (quantity, factor) => scaleQuantity(quantity, factor).text;

test("weights and volumes scale to numbers a scale or a jug can show", () => {
  assert.equal(scaled("200 g", 1.5), "300 g");
  assert.equal(scaled("400g", 0.75), "300g");
  // A hundred and up goes to the nearest 5, under ten keeps one decimal, and in between is whole.
  assert.equal(scaled("75 g", 1.5), "115 g");
  assert.equal(scaled("30 g", 1.5), "45 g");
  assert.equal(scaled("9 g", 0.5), "4.5 g");
  assert.equal(scaled("400 ml", 2.5), "1000 ml");
  assert.equal(scaled("1.5 kg", 2), "3 kg");
  assert.equal(scaled("1 kg", 1.25), "1.25 kg");
  assert.equal(scaled("1 l", 0.75), "0.75 l");
});

test("spoons, cups and counts scale to the fractions a cook measures in", () => {
  assert.equal(scaled("2", 1.5), "3");
  assert.equal(scaled("1", 1.5), "1½");
  assert.equal(scaled("1 tsp", 0.25), "¼ tsp");
  assert.equal(scaled("1 tbsp", 4 / 3), "1⅓ tbsp");
  assert.equal(scaled("3 large", 2), "6 large");
  // Ten and up is a whole number, and nearly a whole one is that whole one.
  assert.equal(scaled("12", 1.4), "17");
  assert.equal(scaled("2", 0.98), "2");
  // Never scaled away to nothing: an eighth is the least there is, and only below one whole.
  assert.equal(scaled("1 tsp", 0.01), "⅛ tsp");
  assert.equal(scaled("1 tsp", 0.125), "⅛ tsp");
  assert.equal(scaled("1 bunch", 7 / 6), "1¼ bunches");
  assert.equal(scaled("1", 1.05), "1");
});

test("fractions are read however they're typed", () => {
  assert.equal(scaled("1/2 tsp", 3), "1½ tsp");
  assert.equal(scaled("1 1/2 cups", 2), "3 cups");
  assert.equal(scaled("1½ tbsp", 2), "3 tbsp");
  assert.equal(scaled("½", 2), "1");
  assert.equal(scaled("¾ cup", 2), "1½ cups");
  // A decimal comma, and a comma between thousands.
  assert.equal(scaled("1,5 kg", 2), "3 kg");
  assert.equal(scaled("1,000 g", 0.5), "500 g");
});

test("a range scales at both ends, and a count of tins scales the count, not the tin", () => {
  assert.equal(scaled("2–3", 2), "4–6");
  assert.equal(scaled("2-3 cloves", 0.5), "1-1½ cloves");
  assert.equal(scaled("2 to 3 sprigs", 2), "4 to 6 sprigs");
  assert.equal(scaled("2 x 400 g", 1.5), "3 x 400 g");
  assert.equal(scaled("1 × 400 g tin", 2), "2 × 400 g tin");
});

test("a count word agrees with its new amount, and words it doesn't know stay as written", () => {
  assert.equal(scaled("1 clove", 2), "2 cloves");
  assert.equal(scaled("2 tins", 0.5), "1 tin");
  assert.equal(scaled("1 Tin", 3), "3 Tins");
  assert.equal(scaled("1 handful", 4), "4 handfuls");
  assert.equal(scaled("2 cups", 0.25), "½ cup");
  assert.equal(scaled("1 leaf", 3), "3 leaves");
  assert.equal(scaled("1 tsp", 3), "3 tsp");
  assert.equal(scaled("1 medium", 3), "3 medium");
});

test("a word that sizes a count is stepped over: the count after it is what agrees", () => {
  assert.equal(scaled("1 small bunch", 2), "2 small bunches");
  assert.equal(scaled("2 small bunches", 0.5), "1 small bunch");
  assert.equal(scaled("1 large handful", 3), "3 large handfuls");
  assert.equal(scaled("2 thick slices", 0.5), "1 thick slice");
  // "thumb-sized" sizes the piece: it's the piece there are two of.
  assert.equal(scaled("1 thumb-sized piece", 2), "2 thumb-sized pieces");
  assert.equal(scaled("1 thumb", 2), "2 thumbs");
  // With nothing after it, the size is all there is, and stays.
  assert.equal(scaled("2 large", 2), "4 large");
  // The unit the number is written for is the one after the size: spoons in fractions, grams in grams.
  assert.equal(scaled("2 heaped tbsp", 0.75), "1½ heaped tbsp");
  assert.equal(scaled("100 g", 1.5), "150 g");
});

test("words in front of an amount are kept", () => {
  assert.equal(scaled("about 400 ml", 0.5), "about 200 ml");
  assert.equal(scaled("approx. 2", 2), "approx. 4");
  assert.equal(scaled("up to 1 tsp", 2), "up to 2 tsp");
});

test("an amount in words, or none, stays as written and says it wasn't scaled", () => {
  assert.deepEqual(scaleQuantity("a pinch", 2), { text: "a pinch", scaled: false });
  assert.deepEqual(scaleQuantity("to taste", 3), { text: "to taste", scaled: false });
  assert.deepEqual(scaleQuantity("", 2), { text: "", scaled: false });
  // Nothing to multiply by, or nothing a kitchen measures: as written too.
  assert.deepEqual(scaleQuantity("200 g", 0), { text: "200 g", scaled: false });
  assert.deepEqual(scaleQuantity("200 g", NaN), { text: "200 g", scaled: false });
  assert.deepEqual(scaleQuantity("123456789012345678901 g", 100), { text: "123456789012345678901 g", scaled: false });
  // Once over, it's the amount exactly as typed.
  assert.deepEqual(scaleQuantity("1.50 kg", 1), { text: "1.50 kg", scaled: true });
});

test("a scaled amount always fits a recipe's limits, or is left as written", () => {
  const long = "1 " + "x".repeat(RECIPE_LIMITS.quantity - 2);
  assert.equal(long.length, RECIPE_LIMITS.quantity);
  // "1 xxx…" would become "1½ xxx…", one character too many.
  assert.deepEqual(scaleQuantity(long, 1.5), { text: long, scaled: false });
  for (const q of ["200 g", "1 1/2 cups", "2-3 cloves", "about 400 ml", "99999 g", "1 tablespoon"]) {
    for (const f of [0.01, 0.1, 1 / 3, 0.5, 1.5, 2, 7, 25, 100]) assert.ok(scaleQuantity(q, f).text.length <= RECIPE_LIMITS.quantity, `${q} x ${f}`);
  }
});

const dal = {
  name: "Red lentil dal", servings: 4, prepMinutes: 10, cookMinutes: 25,
  ingredients: [
    { quantity: "200 g", item: "red lentils" }, { quantity: "1 tin", item: "coconut milk" }, { quantity: "2", item: "onions" },
    { quantity: "a thumb", item: "ginger" }, { quantity: "", item: "salt, to taste" },
  ],
  steps: ["Rinse the lentils.", "Simmer for 20 minutes with 600 ml water."], allergens: ["mustard"],
  nutrition: { kcal: 310, proteinG: 18, carbsG: 46, fatG: 6, fiberG: 12, sodiumMg: 420 },
};

test("a recipe scales to the plates asked for, and only its amounts and servings change", () => {
  const { recipe, asWritten } = scaleRecipe(dal, 10);
  assert.equal(recipe.servings, 10);
  assert.deepEqual(recipe.ingredients.map((i) => i.quantity), ["500 g", "2½ tins", "5", "a thumb", ""]);
  assert.deepEqual(recipe.ingredients.map((i) => i.item), dal.ingredients.map((i) => i.item));
  // The amount in words is owned up to; "to taste" was never an amount.
  assert.deepEqual(asWritten, [3]);
  // The method, the times, the allergens and the estimate per serving are as written.
  assert.deepEqual(recipe.steps, dal.steps);
  assert.deepEqual([recipe.prepMinutes, recipe.cookMinutes], [10, 25]);
  assert.deepEqual(recipe.allergens, dal.allergens);
  assert.deepEqual(recipe.nutrition, dal.nutrition);
  // The recipe given is never changed, and what comes back is a recipe a dinner can take.
  assert.equal(dal.ingredients[0].quantity, "200 g");
  assert.ok(recipeSchema.safeParse(recipe).success);
  assert.equal(ingredientsText(recipe), "500 g red lentils\n2½ tins coconut milk\n5 onions\na thumb ginger\nsalt, to taste");
});

test("scaling down works the same way", () => {
  const { recipe, asWritten } = scaleRecipe(dal, 2);
  assert.deepEqual(recipe.ingredients.map((i) => i.quantity), ["100 g", "½ tin", "1", "a thumb", ""]);
  assert.deepEqual(asWritten, [3]);
});

test("asked for what it serves, or for a number no recipe serves, the recipe itself comes back", () => {
  assert.equal(scaleRecipe(dal, 4).recipe, dal);
  assert.deepEqual(scaleRecipe(dal, 4).asWritten, []);
  for (const n of [0, -2, 2.5, 101, NaN, Infinity]) {
    assert.equal(canServe(n), false);
    assert.equal(scaleRecipe(dal, n).recipe, dal);
  }
  assert.ok(canServe(1) && canServe(100));
});

test("every size a recipe may be made for gives a recipe that still passes the recipe's own checks", () => {
  for (let n = 1; n <= 100; n++) {
    const { recipe } = scaleRecipe(dal, n);
    assert.ok(recipeSchema.safeParse(recipe).success, `serves ${n}`);
    assert.equal(recipe.servings, n);
  }
});
