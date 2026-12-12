import test from "node:test";
import assert from "node:assert/strict";
import { AVOID_LIMITS, allergensIn, avoidList, avoidOf, avoidedIn, holdsAvoided, readRecipe, readSearch, searchedAllergens, suitsStyle } from "../app/lib/recipe-read.ts";
import { ALLERGENS } from "../app/lib/words.ts";

// What a recipe's own words say about it (app/lib/recipe-read.ts): the allergens its ingredients point to, whether
// or not anyone named them, the food style it suits, what a book leaves out for someone, and a search that says so in
// words. The reading leans towards finding too much: it's what hides a recipe from someone with an allergy.

const reads = (line, ...allergens) => assert.deepEqual(allergensIn(line), allergens, line);
const recipe = (items, allergens = []) => ({ items, allergens });
const style = (...items) => readRecipe(recipe(items)).style;

test("an ingredient's name points to the allergens it holds, in the words of the 14", () => {
  reads("unsalted butter", "Dairy");
  reads("double cream", "Dairy");
  reads("crème fraîche", "Dairy");
  reads("Greek yoghurt", "Dairy");
  reads("mature cheddar, grated", "Dairy");
  reads("halloumi", "Dairy");
  reads("ghee", "Dairy");
  reads("plain flour", "Gluten");
  reads("wholewheat spaghetti", "Gluten");
  reads("pearl barley", "Gluten");
  reads("porridge oats", "Gluten");
  reads("panko breadcrumbs", "Gluten");
  reads("eggs, beaten", "Eggs");
  reads("ground almonds", "Tree nuts");
  reads("cashew nuts", "Tree nuts");
  reads("hazel nuts", "Tree nuts");
  reads("roasted peanuts", "Peanuts");
  reads("firm tofu", "Soy");
  reads("white miso", "Soy");
  reads("salmon fillets", "Fish");
  reads("tinned anchovies", "Fish");
  reads("fish sauce", "Fish");
  reads("raw king prawns", "Crustaceans");
  reads("mussels, cleaned", "Molluscs");
  reads("squid rings", "Molluscs");
  reads("tahini", "Sesame");
  reads("toasted sesame oil", "Sesame");
  reads("celery sticks", "Celery");
  reads("wholegrain mustard", "Mustard");
  reads("black mustard seeds", "Mustard");
  reads("lupin flour", "Lupin");
  reads("dry white wine", "Sulphites");
  reads("red wine vinegar", "Sulphites");
  reads("dried apricots", "Sulphites");
  for (const plain of ["red lentils", "olive oil", "garlic", "basmati rice", "tinned chopped tomatoes", "salt, to taste", "ginger", "chickpeas", "lemon"]) reads(plain);
});

test("a jar or a packet points to what's usually in it, so it gets checked", () => {
  reads("light soy sauce", "Gluten", "Soy");
  reads("tamari", "Soy");
  reads("oyster sauce", "Gluten", "Soy", "Molluscs");
  reads("hoisin sauce", "Gluten", "Soy", "Sesame");
  reads("Worcestershire sauce", "Gluten", "Fish");
  reads("vegetable stock", "Celery");
  reads("tomato ketchup", "Celery");
  reads("yeast extract", "Gluten", "Celery");
  reads("Marmite", "Gluten", "Celery");
  // Bought crisp, they're floured. Onions fried at home are only onions.
  reads("crispy fried onions", "Gluten");
  reads("crispy shallots, to serve", "Gluten");
  reads("onions, thinly sliced and fried until crisp");
  // Kimchi is made with fish sauce and salted shrimp, unless the jar says it's vegan.
  reads("kimchi, roughly chopped", "Fish", "Crustaceans");
  reads("vegan kimchi");
  reads("1 small crusty loaf", "Gluten");
  reads("dried rice vermicelli noodles");
  reads("mayonnaise", "Eggs", "Mustard");
  reads("basil pesto", "Dairy", "Tree nuts");
  reads("Thai green curry paste", "Crustaceans");
  reads("massaman paste", "Crustaceans");
  reads("egg noodles", "Gluten", "Eggs");
  reads("naan breads", "Gluten", "Dairy");
  reads("pork sausages", "Gluten", "Sulphites");
  reads("dark chocolate", "Dairy", "Soy");
  reads("curry powder", "Mustard");
  reads("Dijon mustard", "Mustard", "Sulphites");
  reads("English mustard", "Mustard");
  reads("houmous", "Sesame");
  reads("chilli bean paste", "Gluten", "Soy");
  reads("black bean sauce", "Gluten", "Soy");
  reads("Chinkiang black rice vinegar", "Gluten");
  reads("tins black beans, drained");
  reads("rice vinegar");
});

test("a word that only looks like an allergen isn't one", () => {
  reads("tins butter beans");
  reads("butternut squash");
  reads("coconut milk");
  reads("coconut cream");
  reads("cream of tartar");
  reads("peanut butter", "Peanuts");
  reads("almond milk", "Tree nuts");
  reads("oat milk", "Gluten");
  reads("soya yoghurt", "Soy");
  reads("pine nuts");
  reads("ground nutmeg");
  reads("desiccated coconut");
  reads("water chestnuts");
  reads("chestnut mushrooms");
  reads("oyster mushrooms");
  reads("aubergine (eggplant)");
  reads("rice noodles");
  reads("glass noodles");
  reads("rice paper wrappers");
  reads("corn tortillas");
  reads("flour tortillas", "Gluten");
  reads("gram flour");
  reads("cornflour");
  reads("buckwheat flour");
  reads("rice wine vinegar");
  reads("Shaoxing rice wine", "Gluten");
  reads("ginger beer");
  reads("scalloped potatoes");
  reads("spring onions");
  reads("bean curd", "Soy");
  reads("goat’s cheese", "Dairy");
  reads("crab meat", "Crustaceans");
});

test("an ingredient that says what it's free of is believed", () => {
  reads("gluten-free pasta");
  reads("gluten free soy sauce", "Soy");
  reads("dairy-free spread");
  reads("vegan mayonnaise", "Mustard");
  reads("vegan Thai green curry paste");
  reads("vegetarian oyster sauce", "Gluten", "Soy");
  reads("egg-free noodles", "Gluten");
});

test("an allergen as a cook names it is one of the 14, and “nuts” and “shellfish” are read as both they could mean", () => {
  reads("milk", "Dairy");
  reads("wheat", "Gluten");
  reads("cereals containing gluten", "Gluten");
  reads("soya", "Soy");
  reads("sulphur dioxide", "Sulphites");
  reads("sulfites", "Sulphites");
  reads("tree nuts", "Tree nuts");
  reads("nuts", "Tree nuts", "Peanuts");
  reads("shellfish", "Crustaceans", "Molluscs");
  for (const a of ALLERGENS) assert.deepEqual(allergensIn(a), [a], a);
  for (const a of ALLERGENS) assert.deepEqual(allergensIn(a.toLowerCase()), [a], a);
});

test("a recipe holds what it names and what its ingredients point to, and says which nobody named", () => {
  const pie = readRecipe(recipe(["butter", "plain flour", "leeks", "kiwi"], ["milk", "kiwi"]));
  assert.deepEqual(pie.holds, ["Gluten", "Dairy"]);
  assert.deepEqual(pie.named, ["Dairy"]);
  assert.deepEqual(pie.spotted, [{ allergen: "Gluten", from: ["plain flour"] }]);
  // An allergen that is none of the 14 stays as its cook wrote it.
  assert.deepEqual(pie.others, ["kiwi"]);

  // Named with nothing in the ingredients to say why: taken at its word.
  const dal = readRecipe(recipe(["red lentils", "coconut milk"], ["mustard"]));
  assert.deepEqual([dal.holds, dal.named, dal.spotted], [["Mustard"], ["Mustard"], []]);

  // Every ingredient that points to one is given, so the cook knows where to look.
  const curry = readRecipe(recipe(["soy sauce", "tofu", "rice"]));
  assert.deepEqual(curry.spotted, [{ allergen: "Gluten", from: ["soy sauce"] }, { allergen: "Soy", from: ["soy sauce", "tofu"] }]);
  // And for the ones the recipe does name, the ingredients behind each are kept too: none where nothing points to it.
  assert.deepEqual(pie.sources.get("Dairy"), ["butter"]);
  assert.deepEqual(pie.sources.get("Gluten"), ["plain flour"]);
  assert.equal(dal.sources.get("Mustard"), undefined);

  // A summary from before allergens came with it reads as naming none.
  assert.deepEqual(readRecipe({ items: ["butter"] }).holds, ["Dairy"]);
  // The same recipe asked about twice is read once.
  const one = recipe(["eggs"]);
  assert.equal(readRecipe(one), readRecipe(one));
});

test("the food style is the strictest the words allow: vegan only with nothing from an animal", () => {
  assert.equal(style("red lentils", "coconut milk", "spinach"), "vegan");
  assert.equal(style("tofu", "tamari", "rice noodles"), "vegan");
  assert.equal(style("butter", "leeks"), "vegetarian");
  assert.equal(style("eggs", "potatoes"), "vegetarian");
  assert.equal(style("honey", "carrots"), "vegetarian");
  assert.equal(style("goat’s cheese", "beetroot"), "vegetarian");
  assert.equal(style("salmon fillets", "new potatoes"), "pescatarian");
  assert.equal(style("raw king prawns", "garlic"), "pescatarian");
  assert.equal(style("fish sauce", "rice noodles", "tofu"), "pescatarian");
  assert.equal(style("Worcestershire sauce", "mushrooms"), "pescatarian");
  assert.equal(style("tuna steaks"), "pescatarian");
  assert.equal(style("chicken thighs", "butter"), "meat");
  assert.equal(style("smoked bacon lardons", "eggs"), "meat");
  assert.equal(style("chicken stock", "leeks"), "meat");
  assert.equal(style("beef mince"), "meat");
  assert.equal(style("sausagemeat"), "meat");
  assert.equal(style("gelatine", "double cream"), "meat");

  // Not what the second word says.
  assert.equal(style("kidney beans", "beef tomatoes", "lamb’s lettuce"), "vegan");
  assert.equal(style("cauliflower steaks", "celery ribs"), "vegan");
  assert.equal(style("vegan sausages"), "vegan");
  assert.equal(style("plant-based mince"), "vegan");
  // Sold as vegetarian, not as vegan: often bound with egg.
  assert.equal(style("vegetarian sausages"), "vegetarian");
  assert.equal(style("Quorn mince"), "vegetarian");
  // A Thai curry paste is read as holding shrimp unless it says otherwise.
  assert.equal(style("Thai red curry paste", "tofu"), "pescatarian");
  assert.equal(style("vegan Thai red curry paste", "tofu"), "vegan");

  // What a recipe names counts as much as what its ingredients say.
  assert.equal(readRecipe(recipe(["potatoes"], ["dairy"])).style, "vegetarian");
  assert.equal(readRecipe(recipe(["potatoes"], ["fish"])).style, "pescatarian");
});

test("a dish suits whoever eats its style or anything less strict", () => {
  assert.ok(suitsStyle("vegan", "vegan") && suitsStyle("vegan", "vegetarian") && suitsStyle("vegan", "pescatarian") && suitsStyle("vegan", "meat"));
  assert.ok(suitsStyle("vegetarian", "vegetarian") && suitsStyle("vegetarian", "pescatarian"));
  assert.ok(!suitsStyle("vegetarian", "vegan"));
  assert.ok(suitsStyle("pescatarian", "pescatarian") && !suitsStyle("pescatarian", "vegetarian"));
  assert.ok(suitsStyle("meat", "meat") && !suitsStyle("meat", "pescatarian"));
});

test("something to leave out is one of the 14 where it names one, else the word typed", () => {
  assert.deepEqual(avoidOf("Dairy"), ["Dairy"]);
  assert.deepEqual(avoidOf("  tree nuts "), ["Tree nuts"]);
  assert.deepEqual(avoidOf("milk"), ["Dairy"]);
  assert.deepEqual(avoidOf("nuts"), ["Tree nuts", "Peanuts"]);
  assert.deepEqual(avoidOf("shellfish"), ["Crustaceans", "Molluscs"]);
  assert.deepEqual(avoidOf("Kiwi"), ["kiwi"]);
  // A food that holds an allergen is that food, not the whole allergen.
  assert.deepEqual(avoidOf("oat milk"), ["oat milk"]);
  assert.deepEqual(avoidOf("Parmesan"), ["parmesan"]);
  assert.deepEqual(avoidOf("   "), []);
  assert.equal(avoidOf("x".repeat(80))[0].length, AVOID_LIMITS.word);

  // Each once: the 14 in their own order, then the words as typed.
  assert.deepEqual(avoidList(["kiwi", "Sesame", "nuts", "Kiwi", "Gluten", "coriander"]), ["Gluten", "Tree nuts", "Peanuts", "Sesame", "kiwi", "coriander"]);
  assert.equal(avoidList(Array.from({ length: 40 }, (_, k) => `thing${k}`)).length, AVOID_LIMITS.count);
});

test("a recipe that holds something left out says which: named, pointed to, or a word of an ingredient", () => {
  const noodles = recipe(["soy sauce", "kiwis", "spring onions", "coconut"], ["sesame"]);
  assert.deepEqual(holdsAvoided(noodles, []), []);
  assert.deepEqual(holdsAvoided(noodles, ["Dairy", "Eggs"]), []);
  assert.deepEqual(holdsAvoided(noodles, ["Gluten", "Dairy", "Sesame"]), ["Gluten", "Sesame"]);
  // A word typed finds the start of a word: "kiwi" finds "kiwis", "onion" finds "onions", and "nut" leaves "coconut" alone.
  assert.deepEqual(holdsAvoided(noodles, ["kiwi", "onion", "nut", "garlic"]), ["kiwi", "onion"]);
  // An allergen outside the 14 that the recipe names is found too.
  assert.deepEqual(holdsAvoided(recipe(["fruit salad"], ["Kiwi"]), ["kiwi"]), ["kiwi"]);
});

test("each thing left out that a recipe holds comes with the ingredients that say so", () => {
  const noodles = recipe(["soy sauce", "egg noodles", "kiwis", "spring onions", "butter"], ["sesame", "dairy"]);
  assert.deepEqual(avoidedIn(noodles, []), []);
  assert.deepEqual(avoidedIn(noodles, ["Gluten", "Dairy", "Sesame", "Fish", "onion", "garlic"]), [
    { avoid: "Gluten", from: ["soy sauce", "egg noodles"] },
    // Named, and the butter says why.
    { avoid: "Dairy", from: ["butter"] },
    // Named with nothing in the ingredients to say why: held all the same.
    { avoid: "Sesame", from: [] },
    { avoid: "onion", from: ["spring onions"] },
  ]);
  // A word that only an allergen the recipe names answers to has no ingredient behind it.
  assert.deepEqual(avoidedIn(recipe(["fruit salad"], ["Kiwi"]), ["kiwi"]), [{ avoid: "kiwi", from: [] }]);
  // What it holds is the same list, without the reasons.
  assert.deepEqual(holdsAvoided(noodles, ["Gluten", "Fish", "onion"]), avoidedIn(noodles, ["Gluten", "Fish", "onion"]).map((a) => a.avoid));
});

test("a search says what to leave out and how to eat, and the rest is looked for", () => {
  assert.deepEqual(readSearch("lentil coconut"), { words: "lentil coconut", avoid: [], style: "" });
  assert.deepEqual(readSearch("curry no nuts"), { words: "curry", avoid: ["Tree nuts", "Peanuts"], style: "" });
  assert.deepEqual(readSearch("Gluten-free"), { words: "", avoid: ["Gluten"], style: "" });
  assert.deepEqual(readSearch("dairy free pasta"), { words: "pasta", avoid: ["Dairy"], style: "" });
  assert.deepEqual(readSearch("tree nut free soup"), { words: "soup", avoid: ["Tree nuts"], style: "" });
  assert.deepEqual(readSearch("without kiwi"), { words: "", avoid: ["kiwi"], style: "" });
  assert.deepEqual(readSearch("no shellfish no sesame"), { words: "", avoid: ["Crustaceans", "Molluscs", "Sesame"], style: "" });
  assert.deepEqual(readSearch("vegan curry"), { words: "curry", avoid: [], style: "vegan" });
  assert.deepEqual(readSearch("Veggie traybake"), { words: "traybake", avoid: [], style: "vegetarian" });
  // Two styles asked for: the stricter, whichever came first.
  assert.equal(readSearch("vegetarian vegan").style, "vegan");
  assert.equal(readSearch("vegan pescatarian").style, "vegan");
  // Only one of the 14 is taken from an "x-free": free-range eggs are still eggs to look for.
  assert.deepEqual(readSearch("free-range eggs"), { words: "free-range eggs", avoid: [], style: "" });
  assert.deepEqual(readSearch("fat free yoghurt"), { words: "fat free yoghurt", avoid: [], style: "" });
  assert.deepEqual(readSearch("not too spicy"), { words: "not too spicy", avoid: [], style: "" });
});

test("a search says an allergy as it's said: an allergy, an intolerance, a diagnosis, or what a packet prints", () => {
  const avoids = (query, ...avoid) => assert.deepEqual(readSearch(query).avoid, avoid, query);
  avoids("nut allergy", "Tree nuts", "Peanuts");
  avoids("peanut allergy", "Peanuts");
  avoids("allergic to sesame", "Sesame");
  avoids("egg allergies", "Eggs");
  avoids("lactose intolerant", "Dairy");
  avoids("dairy intolerance", "Dairy");
  avoids("shellfish allergy", "Crustaceans", "Molluscs");
  avoids("coeliac", "Gluten");
  avoids("Celiac", "Gluten");
  avoids("gf df", "Gluten", "Dairy");
  avoids("can’t eat gluten", "Gluten");
  avoids("cannot have soy", "Soy");
  avoids("avoiding dairy", "Dairy");
  avoids("free of sulphites", "Sulphites");
  // What's left is still looked for.
  assert.deepEqual(readSearch("lactose intolerant soup"), { words: "soup", avoid: ["Dairy"], style: "" });
  assert.deepEqual(readSearch("thai curry nut-free"), { words: "thai curry", avoid: ["Tree nuts", "Peanuts"], style: "" });
  // An allergy to something that's none of the 14 isn't guessed at: the words are looked for.
  assert.deepEqual(readSearch("pollen allergy"), { words: "pollen allergy", avoid: [], style: "" });
});

test("a search can name several things to leave out at once", () => {
  assert.deepEqual(readSearch("no eggs or dairy"), { words: "", avoid: ["Dairy", "Eggs"], style: "" });
  assert.deepEqual(readSearch("no eggs and no dairy"), { words: "", avoid: ["Dairy", "Eggs"], style: "" });
  assert.deepEqual(readSearch("curry without nuts, soy or sesame"), { words: "curry", avoid: ["Tree nuts", "Peanuts", "Soy", "Sesame"], style: "" });
  assert.deepEqual(readSearch("egg and dairy free pasta"), { words: "pasta", avoid: ["Dairy", "Eggs"], style: "" });
  assert.deepEqual(readSearch("gluten & dairy free"), { words: "", avoid: ["Gluten", "Dairy"], style: "" });
  assert.deepEqual(readSearch("no kiwi or coriander"), { words: "", avoid: ["kiwi", "coriander"], style: "" });
  // The words that joined them aren't looked for once something was understood, and are when nothing was.
  assert.deepEqual(readSearch("vegetarian and gluten free"), { words: "", avoid: ["Gluten"], style: "vegetarian" });
  assert.deepEqual(readSearch("curry without nuts and vegan"), { words: "curry", avoid: ["Tree nuts", "Peanuts"], style: "vegan" });
  assert.deepEqual(readSearch("salt and pepper squid"), { words: "salt and pepper squid", avoid: [], style: "" });
});

test("a search says a way of eating in other words too, and no meat is no fish either", () => {
  assert.equal(readSearch("plant-based").style, "vegan");
  assert.equal(readSearch("plant based dinner").words, "dinner");
  for (const said of ["meat-free", "meat free", "meatless", "no meat", "without meat", "no meat or fish", "no fish or meat"]) {
    assert.deepEqual(readSearch(`${said} curry`), { words: "curry", avoid: [], style: "vegetarian" }, said);
  }
  // Fish alone is the allergen: a dish with prawns is still one for someone who only can't eat fish.
  assert.deepEqual(readSearch("no fish"), { words: "", avoid: ["Fish"], style: "" });
  assert.deepEqual(readSearch("no dairy vegan"), { words: "", avoid: ["Dairy"], style: "vegan" });
});

test("a word being searched for that names one of the 14 is offered the other way round", () => {
  assert.deepEqual(searchedAllergens("nuts"), [{ word: "nuts", avoid: ["Tree nuts", "Peanuts"] }]);
  assert.deepEqual(searchedAllergens("curry peanuts sesame"), [{ word: "peanuts", avoid: ["Peanuts"] }, { word: "sesame", avoid: ["Sesame"] }]);
  assert.deepEqual(searchedAllergens("Tree nuts"), [{ word: "tree nuts", avoid: ["Tree nuts"] }]);
  assert.deepEqual(searchedAllergens("milk milk"), [{ word: "milk", avoid: ["Dairy"] }]);
  // A food that holds one isn't the allergen's own name: looking for butter is looking for butter.
  assert.deepEqual(searchedAllergens("butter chicken tahini prawns"), []);
  assert.deepEqual(searchedAllergens(""), []);
  // Only what's still being looked for: "no nuts" was understood already.
  assert.deepEqual(searchedAllergens(readSearch("curry no nuts").words), []);
});
