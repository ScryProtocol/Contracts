import test from "node:test";
import assert from "node:assert/strict";
import {
  BOOK_LIMITS, BOOK_STYLES, QUICK_MINUTES, WHOLE_BOOK, anyPage, bookAsk, bookPages, bookSections, bookTitle, chapterKey, chapterName, chaptersOf, clockText,
  frontOfBook, matchesSearch, orList, readAvoid, recipeText, saveAvoid, stepTimers, timerLabel, totalMinutes,
} from "../app/lib/recipe-book.ts";

// The recipe book's own rules (app/lib/recipe-book.ts): its title, its chapters, which pages a search or a filter
// shows and the order they turn in, the timers a step of a method asks for, and a recipe as plain words to send.

let n = 0;
/** A saved recipe as the book lists it. Each one is saved a second after the one before. */
const page = (name, patch = {}) => ({
  id: `id-${String(++n).padStart(3, "0")}`, name, servings: 4, prepMinutes: 10, cookMinutes: 25, savedAt: n * 1000,
  starred: false, chapter: "", items: [], ...patch,
});
const names = (list) => list.map((r) => r.name);

test("the book is titled for its household, or simply yours", () => {
  assert.equal(bookTitle("Ada"), "Ada’s recipe book");
  assert.equal(bookTitle("Ada and Jo"), "Ada and Jo’s recipe book");
  assert.equal(bookTitle("  "), "Your recipe book");
});

test("chapters are told apart by name, whatever the capitals, spaces or accents, and listed A to Z", () => {
  const list = [
    page("a", { chapter: "weeknights" }), page("b", { chapter: "Big pots" }), page("c", { chapter: " Weeknights " }),
    page("d", { chapter: "Crème  brûlées" }), page("e", { chapter: "creme brulees" }), page("f"),
  ].reverse(); // newest first, as the book is listed
  assert.equal(chapterKey(" Big   Pots "), chapterKey("big pots"));
  assert.equal(chapterName("  Big   pots "), "Big pots");
  // Each chapter once, under the name it was first given.
  assert.deepEqual(chaptersOf(list), ["Big pots", "Crème brûlées", "weeknights"]);
  assert.deepEqual(chaptersOf([page("x")]), []);
});

test("a search reads names and ingredients, every word typed, without minding accents or capitals", () => {
  const dal = page("Red lentil dal", { items: ["red lentils", "coconut milk", "crème fraîche"] });
  assert.ok(matchesSearch(dal, ""));
  assert.ok(matchesSearch(dal, "  "));
  assert.ok(matchesSearch(dal, "DAL"));
  assert.ok(matchesSearch(dal, "coconut"));
  assert.ok(matchesSearch(dal, "lentil coconut"));
  assert.ok(matchesSearch(dal, "creme"));
  assert.ok(!matchesSearch(dal, "lentil chicken"));
  assert.ok(!matchesSearch(dal, "aubergine"));
});

test("with no chapters the book is one unnamed section, newest first", () => {
  const list = [page("Soup"), page("Pasta"), page("Dal")].reverse();
  const sections = bookSections(list);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].chapter, "");
  assert.deepEqual(names(sections[0].recipes), ["Dal", "Pasta", "Soup"]);
  assert.deepEqual(bookSections([]), []);
});

test("with chapters the book reads chapter by chapter, A to Z, with recipes in none at the end", () => {
  const list = [
    page("Soup", { chapter: "Big pots" }), page("Toast"), page("Pasta", { chapter: "Weeknights" }),
    page("Stew", { chapter: "big pots" }), page("Eggs", { chapter: "Weeknights" }),
  ].reverse();
  const sections = bookSections(list);
  assert.deepEqual(sections.map((s) => s.chapter), ["Big pots", "Weeknights", ""]);
  assert.deepEqual(sections.map((s) => names(s.recipes)), [["Stew", "Soup"], ["Eggs", "Pasta"], ["Toast"]]);
  // The pages turn in the order the contents read.
  assert.deepEqual(names(bookPages(sections)), ["Stew", "Soup", "Eggs", "Pasta", "Toast"]);
});

test("pages sort by name or by time within each chapter, and never mix chapters", () => {
  const list = [
    page("Soup", { chapter: "Big pots", cookMinutes: 60 }), page("apple crumble", { cookMinutes: 40 }),
    page("Borscht", { chapter: "Big pots", cookMinutes: 5 }), page("Zest cake", { cookMinutes: 5 }),
  ].reverse();
  assert.deepEqual(bookSections(list, { ...WHOLE_BOOK, sort: "name" }).map((s) => names(s.recipes)), [["Borscht", "Soup"], ["apple crumble", "Zest cake"]]);
  assert.deepEqual(bookSections(list, { ...WHOLE_BOOK, sort: "quickest" }).map((s) => names(s.recipes)), [["Borscht", "Soup"], ["Zest cake", "apple crumble"]]);
  assert.equal(totalMinutes(list[0]), 15);
});

test("starred, quick and a search each narrow the book, and together narrow it further", () => {
  const list = [
    page("Dal", { chapter: "Big pots", starred: true, items: ["lentils"] }),
    page("Stew", { chapter: "Big pots", cookMinutes: 120, items: ["beef"] }),
    page("Eggs", { starred: true, prepMinutes: 5, cookMinutes: 5, items: ["eggs"] }),
    page("Toast", { prepMinutes: 2, cookMinutes: 3, items: ["bread"] }),
  ].reverse();
  const shown = (view) => names(bookPages(bookSections(list, { ...WHOLE_BOOK, ...view })));
  assert.deepEqual(shown({ starred: true }), ["Dal", "Eggs"]);
  // Quick is half an hour, to the minute.
  assert.equal(QUICK_MINUTES, 30);
  assert.deepEqual(shown({ quick: true }), ["Toast", "Eggs"]);
  assert.deepEqual(names(bookPages(bookSections([page("Edge", { prepMinutes: 10, cookMinutes: 20 }), page("Over", { prepMinutes: 10, cookMinutes: 21 })], { ...WHOLE_BOOK, quick: true }))), ["Edge"]);
  assert.deepEqual(shown({}).length, 4);
  assert.deepEqual(shown({ query: "beef" }), ["Stew"]);
  assert.deepEqual(shown({ starred: true, quick: true }), ["Eggs"]);
  assert.deepEqual(shown({ starred: true, query: "lentil" }), ["Dal"]);
  assert.deepEqual(shown({ query: "nothing like it" }), []);
  // A chapter with nothing to show isn't listed at all.
  assert.deepEqual(bookSections(list, { ...WHOLE_BOOK, starred: true, quick: true }).map((s) => s.chapter), [""]);
});

test("a food style narrows the book to what suits it, and things to leave out take out whatever holds them", () => {
  const list = [
    page("Dal", { chapter: "Big pots", items: ["red lentils", "coconut milk"], allergens: ["mustard"] }),
    page("Mac and cheese", { items: ["macaroni", "cheddar", "milk"], allergens: ["gluten", "dairy"] }),
    page("Prawn noodles", { items: ["rice noodles", "raw king prawns", "soy sauce"], allergens: [] }),
    page("Chicken pie", { chapter: "Big pots", items: ["chicken thighs", "butter", "plain flour"], allergens: ["gluten", "milk"] }),
    page("Satay tofu", { items: ["tofu", "peanut butter", "tamari"], allergens: ["peanuts", "soy"] }),
  ].reverse();
  const shown = (view) => names(bookPages(bookSections(list, { ...WHOLE_BOOK, sort: "name", ...view })));
  // Each style shows what suits it: a vegan dish suits a vegetarian, and both suit someone who eats fish.
  assert.deepEqual(BOOK_STYLES, ["pescatarian", "vegetarian", "vegan"]);
  assert.deepEqual(shown({ style: "vegan" }), ["Dal", "Satay tofu"]);
  assert.deepEqual(shown({ style: "vegetarian" }), ["Dal", "Mac and cheese", "Satay tofu"]);
  assert.deepEqual(shown({ style: "pescatarian" }), ["Dal", "Mac and cheese", "Prawn noodles", "Satay tofu"]);
  assert.deepEqual(shown({ style: "meat" }).length, 5);

  // Left out by what a recipe names, by what its ingredients point to though nobody named it, and by a word typed.
  assert.deepEqual(shown({ avoid: ["Dairy"] }), ["Dal", "Prawn noodles", "Satay tofu"]);
  assert.deepEqual(shown({ avoid: ["Gluten"] }), ["Dal", "Satay tofu"]);
  assert.deepEqual(shown({ avoid: ["Crustaceans"] }), ["Chicken pie", "Dal", "Mac and cheese", "Satay tofu"]);
  assert.deepEqual(shown({ avoid: ["Peanuts", "Mustard"] }), ["Chicken pie", "Mac and cheese", "Prawn noodles"]);
  assert.deepEqual(shown({ avoid: ["lentil"] }), ["Chicken pie", "Mac and cheese", "Prawn noodles", "Satay tofu"]);
  // Together with everything else a view asks.
  assert.deepEqual(shown({ style: "vegetarian", avoid: ["Peanuts"] }), ["Dal", "Mac and cheese"]);
  assert.deepEqual(shown({ style: "vegan", avoid: ["Mustard", "Soy"] }), []);
  // A chapter with nothing left to show isn't listed.
  assert.deepEqual(bookSections(list, { ...WHOLE_BOOK, avoid: ["Gluten"] }).map((s) => s.chapter), ["Big pots", ""]);
});

test("a search can say what to leave out and how to eat, as if the filters had been pressed", () => {
  const list = [
    page("Chickpea curry", { chapter: "Weeknights", items: ["chickpeas", "coconut milk"], allergens: [] }),
    page("Cashew curry", { items: ["cashew nuts", "paneer"], allergens: ["dairy", "tree nuts"] }),
    page("Chicken curry", { items: ["chicken thighs", "yoghurt"], allergens: ["dairy"] }),
  ].reverse();
  const shown = (view) => names(bookPages(bookSections(list, { ...WHOLE_BOOK, sort: "name", ...view })));
  assert.deepEqual(shown({ query: "curry" }), ["Chickpea curry", "Cashew curry", "Chicken curry"]);
  assert.deepEqual(shown({ query: "curry no nuts" }), ["Chickpea curry", "Chicken curry"]);
  assert.deepEqual(shown({ query: "dairy-free" }), ["Chickpea curry"]);
  assert.deepEqual(shown({ query: "vegetarian curry" }), ["Chickpea curry", "Cashew curry"]);
  assert.deepEqual(shown({ query: "vegan" }), ["Chickpea curry"]);
  // A chapter's name finds what's filed there.
  assert.deepEqual(shown({ query: "weeknights" }), ["Chickpea curry"]);
  assert.ok(matchesSearch({ name: "Dal", items: [], chapter: "Big pots" }, "big"));
  assert.ok(!matchesSearch({ name: "Dal", items: [] }, "big"));

  // What a view asks in all: what's typed joins what's pressed, and of two styles the stricter stands.
  assert.deepEqual(bookAsk({ ...WHOLE_BOOK, query: "curry no nuts", avoid: ["Dairy", "kiwi"], style: "vegetarian" }),
    { words: "curry", style: "vegetarian", avoid: ["Dairy", "Tree nuts", "Peanuts", "kiwi"] });
  assert.equal(bookAsk({ ...WHOLE_BOOK, query: "vegan", style: "vegetarian" }).style, "vegan");
  assert.equal(bookAsk({ ...WHOLE_BOOK, query: "vegetarian", style: "vegan" }).style, "vegan");
  const saved = Array.from({ length: 20 }, (_, i) => `ingredient${i}`);
  const combined = bookAsk({ ...WHOLE_BOOK, avoid: saved, query: "curry no nuts" });
  assert.deepEqual(combined.avoid, ["Tree nuts", "Peanuts", ...saved]);
  assert.deepEqual(bookAsk(WHOLE_BOOK), { words: "", style: "", avoid: [] });
});

test("a kind of dish and a chapter each narrow the book, with everything else a view asks", () => {
  const list = [
    page("Tarka dal", { chapter: "Indian", items: ["red lentils"], allergens: ["mustard"] }),
    page("Butter chicken", { chapter: "Indian", items: ["chicken thighs", "butter"], allergens: ["dairy"] }),
    page("Thai green curry", { chapter: "Thai", items: ["tofu", "coconut milk"], allergens: ["soy"] }),
    page("Minestrone", { chapter: "Italian", items: ["ditalini", "cannellini beans"], allergens: ["gluten"] }),
    page("Harira", { chapter: "", items: ["lentils", "chickpeas"], allergens: [] }),
    page("Pollo al ajillo", { chapter: "", items: ["chicken thighs", "garlic"], allergens: [] }),
  ].reverse();
  const shown = (view) => names(bookPages(bookSections(list, { ...WHOLE_BOOK, sort: "name", ...view })));
  // A kind goes by what each name says: a dal is a curry, and nobody had to file it as one.
  assert.deepEqual(shown({ kind: "curry" }), ["Butter chicken", "Tarka dal", "Thai green curry"]);
  assert.deepEqual(shown({ kind: "soup" }), ["Minestrone", "Harira"]);
  assert.deepEqual(shown({ kind: "salad" }), []);
  // A chapter is told apart as chapters are: by name, whatever the capitals.
  assert.deepEqual(shown({ chapter: "Indian" }), ["Butter chicken", "Tarka dal"]);
  assert.deepEqual(shown({ chapter: " indian " }), ["Butter chicken", "Tarka dal"]);
  assert.deepEqual(bookSections(list, { ...WHOLE_BOOK, chapter: "Thai" }).map((s) => s.chapter), ["Thai"]);
  assert.deepEqual(shown({ chapter: "Nordic" }), []);
  // Together, and with a style and something left out.
  assert.deepEqual(shown({ kind: "curry", chapter: "Indian", style: "vegan" }), ["Tarka dal"]);
  assert.deepEqual(shown({ kind: "curry", avoid: ["Dairy", "Mustard"] }), ["Thai green curry"]);
  assert.deepEqual(shown({ kind: "soup", query: "lentils" }), ["Harira"]);
  // Nothing asked for is the whole book.
  assert.deepEqual([WHOLE_BOOK.kind, WHOLE_BOOK.chapter], ["", ""]);
  assert.equal(shown({}).length, 6);
});

test("a search finds a kind of dish by its plain name, whatever the recipe is called", () => {
  const dal = { name: "Tarka dal", items: ["red lentils"] };
  assert.ok(matchesSearch(dal, "curry"));
  assert.ok(matchesSearch(dal, "curries lentil"));
  assert.ok(matchesSearch({ name: "Harira", items: [] }, "soup"));
  assert.ok(matchesSearch({ name: "Bibimbap", items: [] }, "rice"));
  assert.ok(matchesSearch({ name: "Kung pao chicken", items: [] }, "stir fry"));
  assert.ok(!matchesSearch(dal, "soup"));
  // A dessert by any of the words for one, and with whatever else was typed.
  const tiramisu = { name: "Tiramisu", items: ["mascarpone", "sponge fingers (savoiardi)"] };
  for (const word of ["dessert", "desserts", "pudding", "sweets", "afters", "dessert mascarpone"]) assert.ok(matchesSearch(tiramisu, word), word);
  assert.ok(matchesSearch({ name: "Mango sticky rice", items: [] }, "dessert"));
  assert.ok(!matchesSearch(dal, "dessert"));
  assert.ok(!matchesSearch({ name: "Thai fishcakes with cucumber relish", items: [] }, "dessert"));
  // Only the kinds one plain word means: nobody looking for a roast wants every pie.
  assert.ok(!matchesSearch({ name: "Cottage pie", items: [] }, "roast"));
  assert.ok(!matchesSearch({ name: "Fish tacos", items: [] }, "sandwich"));
});

test("any one page is one of the pages, wherever chance lands, and none of no pages", () => {
  const pages = ["a", "b", "c"];
  assert.equal(anyPage(pages, () => 0), "a");
  assert.equal(anyPage(pages, () => 0.5), "b");
  assert.equal(anyPage(pages, () => 0.999), "c");
  assert.ok(pages.includes(anyPage(pages)));
  assert.equal(anyPage([], () => 0.3), undefined);
});

test("what to leave out is kept on the device, and anything unreadable there is nothing", () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); }, removeItem: (k) => { kept.delete(k); } };
  assert.deepEqual(readAvoid(storage), []);
  saveAvoid(storage, ["kiwi", "Dairy"]);
  assert.deepEqual(readAvoid(storage), ["Dairy", "kiwi"]);
  // Nothing to leave out forgets it.
  saveAvoid(storage, []);
  assert.equal(kept.size, 0);
  for (const junk of ["not json", "{}", "[1, null, {}]", "\"Dairy\""]) {
    kept.set("chow.book.avoid", junk);
    assert.deepEqual(readAvoid(storage), [], junk);
  }
  // Words kept by an older version are read as they'd be typed now.
  kept.set("chow.book.avoid", JSON.stringify(["milk", "Kiwi", 7]));
  assert.deepEqual(readAvoid(storage), ["Dairy", "kiwi"]);
  // No storage to use, or one that throws: nothing kept, and nothing breaks.
  assert.deepEqual(readAvoid(undefined), []);
  saveAvoid(undefined, ["Dairy"]);
  const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
  assert.deepEqual(readAvoid(broken), []);
  saveAvoid(broken, ["Dairy"]);
});

test("things left out are listed as a sentence lists them", () => {
  assert.equal(orList([]), "");
  assert.equal(orList(["Gluten"]), "gluten");
  assert.equal(orList(["Gluten", "Dairy"]), "gluten or dairy");
  assert.equal(orList(["Gluten", "Tree nuts", "kiwi"]), "gluten, tree nuts or kiwi");
});

test("the front of the book is the starred recipes, then the newest", () => {
  const list = [page("Old star", { starred: true }), page("Older"), page("Newer"), page("New star", { starred: true }), page("Newest")].reverse();
  assert.deepEqual(names(frontOfBook(list, 3)), ["New star", "Old star", "Newest"]);
  assert.deepEqual(names(frontOfBook(list, 10)), ["New star", "Old star", "Newest", "Newer", "Older"]);
  // The list given keeps its order.
  assert.equal(list[0].name, "Newest");
});

test("a step's timers are read from its own words, in the order it names them", () => {
  const timers = (step) => stepTimers(step).map((t) => [t.seconds, t.label]);
  assert.deepEqual(timers("Simmer for 20 minutes, then rest 5 minutes."), [[1200, "20 min"], [300, "5 min"]]);
  assert.deepEqual(timers("Bake for 1 hour 30 minutes."), [[5400, "1 hr 30 min"]]);
  assert.deepEqual(timers("Braise for 1 hr and 15 mins."), [[4500, "1 hr 15 min"]]);
  assert.deepEqual(timers("Roast for 1½ hours."), [[5400, "1 hr 30 min"]]);
  assert.deepEqual(timers("Fry the spices for 30 seconds."), [[30, "30 sec"]]);
  assert.deepEqual(timers("After a 30-minute simmer, stir."), [[1800, "30 min"]]);
  // A range offers its lower end: the moment to look in.
  assert.deepEqual(timers("Cook 20–25 minutes until soft."), [[1200, "20 min"]]);
  assert.deepEqual(timers("Cook for 2 to 3 mins."), [[120, "2 min"]]);
});

test("a step with no time in it offers no timer, and amounts are never taken for times", () => {
  assert.deepEqual(stepTimers("Rinse the lentils."), []);
  assert.deepEqual(stepTimers("Stir in 200 g lentils and 3 minced cloves."), []);
  assert.deepEqual(stepTimers("Add the 2 second helpings of stock."), [], "ten seconds is the shortest timer offered");
  // Half of an hour written as a fraction isn't read as two hours.
  assert.deepEqual(stepTimers("Rest for 1/2 hour."), []);
  // Each length once, and three at most.
  assert.deepEqual(stepTimers("5 minutes, 5 minutes, 6 minutes, 7 minutes, 8 minutes").map((t) => t.seconds), [300, 360, 420]);
});

test("a timer's length and what's left on it read like a kitchen timer", () => {
  assert.equal(timerLabel(90), "1 min 30 sec");
  assert.equal(timerLabel(3600), "1 hr");
  assert.equal(timerLabel(45), "45 sec");
  assert.equal(clockText(1122), "18:42");
  assert.equal(clockText(3723), "1:02:03");
  assert.equal(clockText(59.2), "1:00");
  assert.equal(clockText(-4), "0:00");
});

test("a recipe as words has everything needed to cook it, and nothing else", () => {
  const text = recipeText({
    name: "Red lentil dal", servings: 4, prepMinutes: 10, cookMinutes: 25,
    ingredients: [{ quantity: "200 g", item: "red lentils" }, { quantity: "", item: "salt, to taste" }],
    steps: ["Rinse the lentils.", "Simmer for 20 minutes."], allergens: ["celery", "mustard"],
    nutrition: { kcal: 310, proteinG: 18, carbsG: 46, fatG: 6, fiberG: 12, sodiumMg: 420 },
  });
  assert.equal(text, [
    "Red lentil dal", "Serves 4. Prep 10 min, cook 25 min.", "",
    "Ingredients", "- 200 g red lentils", "- salt, to taste", "",
    "Method", "1. Rinse the lentils.", "2. Simmer for 20 minutes.", "",
    "Allergens named: celery, mustard",
  ].join("\n"));
  assert.match(recipeText({ name: "Toast", servings: 1, prepMinutes: 1, cookMinutes: 2, ingredients: [{ quantity: "1 slice", item: "bread" }], steps: ["Toast it."], allergens: [] }),
    /No allergens named\. Check the ingredients yourself\.$/);
});

test("a chapter's name and a note have room, and a limit", () => {
  assert.deepEqual(BOOK_LIMITS, { chapter: 30, note: 500 });
});
