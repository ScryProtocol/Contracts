import test from "node:test";
import assert from "node:assert/strict";
import { COOKBOOK_PREFIX, cookbookPage, cookbookSummary, isCookbookId, loadCookbook } from "../app/lib/cookbook.ts";
import { CUISINES } from "../app/lib/cookbook/entry.ts";
import { RECIPE_LIMITS } from "../app/lib/recipe.ts";
import { WHOLE_BOOK, bookPages, bookSections } from "../app/lib/recipe-book.ts";
import { DISH_KINDS, dishKind, kindsIn } from "../app/lib/recipe-kind.ts";
import { isRecipeId } from "../app/lib/saved-recipes.ts";
import { DESSERTS, PARTS, partProblems, partSize, problems } from "./cookbook-rules.mjs";

// The chow cookbook (app/lib/cookbook.ts, and the recipes themselves in ten files under app/lib/cookbook/: nine of
// dinners and one of desserts). Every recipe is one the server would save as it stands, is written for four, names its
// allergens in the words of the 14, and says the food style it suits; and none of that is taken on trust: the allergens
// and the style are read again from the ingredients' own names (app/lib/recipe-read.ts), and anything found that the
// recipe didn't say fails here. The rules themselves are in ./cookbook-rules.mjs, which scripts/check-cookbook.mjs runs
// over one file at a time.

const COOKBOOK = await loadCookbook();
const TOTAL = Object.keys(PARTS).reduce((n, part) => n + partSize(part), 0);
const FILES = Object.fromEntries(await Promise.all(Object.keys(PARTS).map(async (part) => [part, (await import(`../app/lib/cookbook/${part}.ts`)).RECIPES])));

for (const [part, recipes] of Object.entries(FILES)) {
  test(`${part}: every recipe is fit to print`, () => {
    assert.deepEqual(recipes.flatMap(problems), []);
  });

  test(`${part}: ${part === DESSERTS ? "a dessert for every cuisine" : "sixteen recipes in its own chapters"}, with something for every table`, () => {
    assert.deepEqual(partProblems(part, recipes), []);
  });
}

test("the rules say what's wrong with a recipe, in words its author can act on", () => {
  const good = FILES.europe[0];
  assert.deepEqual(problems(good), []);
  const with_ = (patch) => problems({ ...good, recipe: { ...good.recipe, ...patch } });
  assert.match(with_({ servings: 6 })[0], /serves 6: every cookbook recipe is written for 4/);
  assert.match(with_({ allergens: ["milk"] }).join("\n"), /allergen “milk” is not one of/);
  assert.match(with_({ ingredients: [...good.recipe.ingredients, { quantity: "25 g", item: "butter" }] }).join("\n"), /ingredients point to dairy \(butter\) and it isn’t named/);
  assert.match(problems({ ...good, style: "meat" }).join("\n"), /says meat and its ingredients read as/);
  assert.match(problems({ ...good, cuisine: "Martian" })[0], /cuisine “Martian” is not one of/);
  // And with a file: its size, whose chapters it holds, and its spread.
  assert.match(partProblems("europe", FILES.europe.slice(1)).join("\n"), /has 15 recipes, and every file is 16/);
  assert.match(partProblems("europe", FILES.asia).join("\n"), /is Indian, and this file's chapters are Italian, French, Spanish, Greek/);
  assert.deepEqual(partProblems("nowhere", []), [`nowhere: not one of the cookbook's files (${Object.keys(PARTS).join(", ")})`]);
});

test("dinners and desserts are held apart by what each recipe's name says it is, and no dessert has meat or fish", () => {
  const sweets = FILES[DESSERTS];
  const tiramisu = sweets.find((e) => e.recipe.name === "Tiramisu") ?? assert.fail("no Tiramisu");
  const named = (entry, name) => ({ ...entry, recipe: { ...entry.recipe, name } });
  // A dessert whose name doesn't say so would be lost among its cuisine's dinners.
  const lost = partProblems(DESSERTS, sweets.map((e) => (e === tiramisu ? named(e, "Coffee and mascarpone layers") : e)));
  assert.deepEqual(lost, ["desserts: Coffee and mascarpone layers doesn’t say it’s a dessert in its name, so the contents won’t find it with the others"]);
  // And a dinner that read as one would be offered for afters.
  assert.match(partProblems("europe", [named(FILES.europe[0], "Lemon tart"), ...FILES.europe.slice(1)]).join("\n"), /europe: Lemon tart reads as a dessert, and desserts are in desserts/);
  assert.match(partProblems(DESSERTS, sweets.map((e) => (e === tiramisu ? { ...e, style: "meat" } : e))).join("\n"), /Tiramisu has meat or fish, and no dessert does/);
  // One for each cuisine: a second for one leaves another without.
  const doubled = partProblems(DESSERTS, sweets.map((e) => (e === tiramisu ? { ...e, cuisine: "French" } : e))).join("\n");
  assert.match(doubled, /desserts: Italian has 0 recipes here, and should have 1/);
  assert.match(doubled, /desserts: French has 2 recipes here, and should have 1/);
  assert.match(partProblems(DESSERTS, sweets.slice(1)).join("\n"), /has 17 recipes, and there is one dessert for each of the 18 cuisines/);
});

test("the cookbook is every file together: 162 recipes, each with a name and an id of its own, eight dinners and a dessert to a cuisine", () => {
  assert.equal(TOTAL, 162);
  assert.equal(COOKBOOK.length, TOTAL);
  assert.equal(new Set(COOKBOOK.map((c) => c.recipe.name.toLowerCase())).size, TOTAL);
  assert.equal(new Set(COOKBOOK.map((c) => c.id)).size, TOTAL);
  assert.deepEqual([...new Set(COOKBOOK.map((c) => c.cuisine))].sort(), [...CUISINES].sort());
  // Every cuisine is a chapter of some file, and no file holds a chapter the cookbook doesn't have.
  assert.deepEqual([...new Set(Object.values(PARTS).flat())].sort(), [...CUISINES].sort());
  const sweet = new Set(FILES[DESSERTS].map((e) => e.recipe));
  for (const cuisine of CUISINES) {
    const chapter = COOKBOOK.filter((c) => c.cuisine === cuisine);
    assert.equal(chapter.filter((c) => !sweet.has(c.recipe)).length, 8, `${cuisine} has eight dinners`);
    assert.equal(chapter.filter((c) => sweet.has(c.recipe)).length, 1, `${cuisine} has one dessert`);
  }
  for (const c of COOKBOOK) {
    assert.match(c.id, /^chow:[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(isCookbookId(c.id) && c.id.startsWith(COOKBOOK_PREFIX));
    // Never mistaken for a saved recipe's id, which the server would look up.
    assert.equal(isRecipeId(c.id), false);
  }
});

test("a cookbook recipe lists and opens as a book's own do, under its cuisine as its chapter", () => {
  const c = COOKBOOK[0];
  const summary = cookbookSummary(c);
  assert.equal(summary.chapter, c.cuisine);
  assert.equal(summary.starred, false);
  assert.deepEqual(summary.items, c.recipe.ingredients.map((i) => i.item));
  assert.deepEqual(summary.allergens, c.recipe.allergens);
  const page = cookbookPage(c);
  assert.equal(page.recipe, c.recipe);
  assert.deepEqual([page.id, page.chapter, page.note, page.starred], [c.id, c.cuisine, "", false]);
});

test("the cookbook has every allergen's absence to offer: each of the big ones leaves plenty to cook", () => {
  for (const allergen of ["gluten", "dairy", "eggs", "tree nuts", "peanuts", "soy", "fish", "sesame"]) {
    const left = COOKBOOK.filter((c) => !c.recipe.allergens.includes(allergen)).length;
    assert.ok(left >= TOTAL * 0.4, `${left} recipes without ${allergen}`);
  }
  // And together, as someone with more than one to avoid would ask: still dinners in most cuisines.
  const shelf = COOKBOOK.map(cookbookSummary);
  for (const avoid of [["Gluten", "Dairy"], ["Tree nuts", "Peanuts", "Sesame"], ["Gluten", "Dairy", "Eggs", "Soy"], ["Fish", "Crustaceans", "Molluscs"]]) {
    const sections = bookSections(shelf, { ...WHOLE_BOOK, avoid });
    assert.ok(bookPages(sections).length >= 30, `${bookPages(sections).length} recipes without ${avoid.join(", ")}`);
    assert.ok(sections.length >= 15, `${sections.length} cuisines have something without ${avoid.join(", ")}`);
  }
  assert.ok(Object.keys(RECIPE_LIMITS).length > 0);
});

test("the cookbook's names say what kind of dish nearly every one is, and it has plenty of each kind", () => {
  const shelf = COOKBOOK.map(cookbookSummary);
  const unread = shelf.filter((r) => !dishKind(r)).map((r) => r.name);
  assert.ok(unread.length <= TOTAL / 10, `${unread.length} recipes have no kind: ${unread.join("; ")}`);
  const kinds = kindsIn(shelf);
  assert.deepEqual(kinds.map((k) => k.kind), [...DISH_KINDS]);
  for (const { kind, count } of kinds) assert.ok(count >= 3, `${count} of kind ${kind}`);
  // A few the reader has to get right for the contents to make sense.
  const kindOf = (name) => dishKind(shelf.find((r) => r.name === name) ?? assert.fail(`no ${name}`));
  for (const [name, kind] of [
    ["Tarka dal", "curry"], ["Macaroni cheese", "pasta"], ["Prawn pad Thai", "noodles"], ["Bibimbap", "rice"], ["French onion soup", "soup"],
    ["Coq au vin", "stew"], ["Salade niçoise", "salad"], ["Cottage pie", "bake"], ["Fish tacos", "bread"], ["Kung pao chicken", "stirfry"],
    ["Salmon teriyaki", "grill"], ["Shakshuka", "eggs"], ["Tiramisu", "dessert"], ["Mango sticky rice", "dessert"], ["Jamaican banana fritters", "dessert"],
  ]) assert.equal(kindOf(name), kind, name);
});

test("the desserts are found as a cook would look for them: as a kind of dish, by the word, and for a table that leaves things out", () => {
  const shelf = COOKBOOK.map(cookbookSummary);
  const names = (view) => bookPages(bookSections(shelf, { ...WHOLE_BOOK, ...view })).map((r) => r.name).sort();
  const sweets = FILES[DESSERTS].map((e) => e.recipe.name).sort();
  // The kind is exactly the file: every dessert, and no dinner that happens to sound like one.
  assert.deepEqual(names({ kind: "dessert" }), sweets);
  assert.deepEqual(names({ query: "dessert" }), sweets);
  assert.deepEqual(names({ query: "puddings" }), sweets);
  // Each sits in its cuisine's chapter with that cuisine's dinners.
  assert.deepEqual(names({ kind: "dessert", chapter: "Italian" }), ["Tiramisu"]);
  assert.deepEqual(names({ query: "dessert", chapter: "Thai" }), ["Mango sticky rice"]);
  // Afters for every table.
  assert.ok(names({ kind: "dessert", style: "vegan" }).length >= 5);
  assert.deepEqual(names({ kind: "dessert", avoid: ["Gluten", "Dairy"] }),
    ["Baked apples with walnuts and honey", "Mango sticky rice", "Moroccan orange and date fruit salad", "Spanish almond cake (tarta de Santiago)", "Vietnamese banana and coconut pudding (chè chuối)"]);
  assert.ok(names({ kind: "dessert", avoid: ["Eggs", "Tree nuts", "Peanuts"] }).length >= 6);
  assert.ok(names({ kind: "dessert", quick: true }).includes("Jamaican banana fritters"));
});
