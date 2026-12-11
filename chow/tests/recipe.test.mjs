import test from "node:test";
import assert from "node:assert/strict";
import { RECENT_PLANS_LIMIT, RECIPE_JSON_SCHEMA, RECIPE_LIMITS, aiPlanned, anonymizePlanNames, breaksStyle, editedAllergens, groupNames, groupNeeds, ingredientsText, plannedPortions, planBody, planInput, planRecipe, readPlan, readRecipeDraft, recentMenus, recentSavedNames, recipeDraft, recipeMatches, recipeSchema, requestPlan, withCurrentProfiles, PLAN_URL } from "../app/lib/recipe.ts";
import { ALLERGENS } from "../app/lib/words.ts";

const recipe = (patch = {}) => ({
  name: "Red lentil dal",
  servings: 4,
  prepMinutes: 10,
  cookMinutes: 25,
  ingredients: [
    { quantity: "200 g", item: "red lentils" },
    { quantity: "", item: "salt, to taste" },
  ],
  steps: ["Rinse the lentils.", "Simmer for 20 minutes."],
  allergens: ["celery"],
  nutrition: { kcal: 310, proteinG: 18, carbsG: 46, fatG: 6, fiberG: 12, sodiumMg: 420 },
  ...patch,
});
/** The same recipe written by hand: no nutrition, since only Claude estimates it. */
const written = (patch = {}) => {
  const r = recipe(patch);
  delete r.nutrition;
  return r;
};
const reply =(value, extra = {}) => ({ stop_reason: "end_turn", content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }], ...extra });
const want = { portions: 4, minutes: 45 };

test("a valid recipe parses, and the schema is strict about unknown fields and bounds", () => {
  assert.ok(recipeSchema.safeParse(recipe()).success);
  assert.ok(!recipeSchema.safeParse(recipe({ extra: true })).success);
  assert.ok(recipeSchema.safeParse(recipe({ servings: 100 })).success);
  assert.ok(!recipeSchema.safeParse(recipe({ servings: 101 })).success);
  assert.ok(!recipeSchema.safeParse(recipe({ ingredients: Array.from({ length: 21 }, () => ({ quantity: "1", item: "egg" })) })).success);
  assert.ok(!recipeSchema.safeParse(recipe({ steps: ["x".repeat(401)] })).success);
  assert.ok(!recipeSchema.safeParse(recipe({ nutrition: { ...recipe().nutrition, proteinG: Infinity } })).success);
});

test("a recipe written by hand has no nutrition, and the schema stays strict about the rest", () => {
  assert.ok(recipeSchema.safeParse(written()).success);
  assert.ok(!recipeSchema.safeParse(written({ extra: true })).success);
  assert.ok(!recipeSchema.safeParse(written({ steps: [] })).success);
  // Nutrition, when there is some, is the whole of Claude's estimate.
  assert.ok(!recipeSchema.safeParse(recipe({ nutrition: { kcal: 310 } })).success);
});

test("a plan always carries Claude's nutrition estimate: a reply without one is malformed, and asked for again", () => {
  const r = readPlan(reply(written()), want);
  assert.deepEqual([r.ok, r.status, r.retry], [false, 502, true]);
});

test("the provider schema has no bounds keywords and closes every object", () => {
  const banned = ["minimum", "maximum", "minLength", "maxLength", "maxItems", "minItems", "exclusiveMinimum", "exclusiveMaximum"];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    for (const key of banned) assert.ok(!(key in node), `${key} is not supported by structured outputs`);
    if (node.type === "object") {
      assert.equal(node.additionalProperties, false);
      assert.deepEqual([...node.required].sort(), Object.keys(node.properties).sort());
    }
    Object.values(node).forEach(walk);
  };
  walk(RECIPE_JSON_SCHEMA);
});

test("the request is the Haiku model with no sampling parameters, and carries only the brief, portions, time and food needs", () => {
  const body = planBody({ brief: "something with lentils", portions: 4, minutes: 45, style: "vegan", needs: ["no nuts"] });
  assert.equal(body.model, "claude-haiku-5-5");
  assert.equal(body.max_tokens, 8000);
  for (const key of ["temperature", "top_p", "top_k"]) assert.ok(!(key in body));
  assert.deepEqual(body.output_config, { format: { type: "json_schema", schema: RECIPE_JSON_SCHEMA } });
  const prompt = body.messages[0].content;
  assert.match(prompt, /something with lentils/);
  assert.match(prompt, /Vegan/);
  assert.match(prompt, /- no nuts/);
  assert.ok(!prompt.includes("Reply again"));
});

test("the model is told every limit the stored recipe is checked against", () => {
  const { system } = planBody({ brief: "pasta", portions: 4, minutes: 30, needs: [] });
  for (const phrase of ["from 1 to 100", "at most 150 characters", "from 0 to 480", "from 0 to 960", "from 1 to 20 items",
    "at most 24 characters", "Never repeat the ingredient name", "at most 60 characters", "from 1 to 12 plain sentences",
    "at most 400 characters", "up to 14 names", "at most 30 characters", "0 to 3000", "0 to 10000"]) {
    assert.ok(system.includes(phrase), `missing: ${phrase}`);
  }
});

test("a diet note loses names, emails, links and phone numbers, and keeps its quantities", () => {
  const group = {
    members: [{ name: "Ada", diners: [{ id: "a", name: "Ada", diet: "Ada, mail ada@example.com or call +44 7700 900123 (07700 900 456). Recipe site: https://example.org/menu. Use 200 g nuts, 1000 ml stock, 2 eggs." }] }],
  };
  const { needs } = groupNeeds(group);
  assert.deepEqual(needs, ["someone, mail [email removed] or call [phone removed] ([phone removed]). Recipe site: [link removed]. Use 200 g nuts, 1000 ml stock, 2 eggs."]);
});

/** A household called `name`, its diners called the same unless `diners` names them, the first of them with `diet` as their note. */
const household = (name, diet = "", diners = [name]) => ({ name, diners: diners.map((d, i) => ({ id: `${name}-${i}`, name: d, diet: i ? "" : diet })) });
/** What the provider is given of Kim's note, in a group with `others` in it too. */
const sent = (diet, ...others) => groupNeeds({ members: [household("Kim", diet), ...others] }).needs[0];

test("a name with an accent goes however it was typed: composed or as a mark of its own, in capitals, or with no accent at all", () => {
  const people = [household("Zoë"), household("José"), household("Émile")];
  assert.equal(sent("Zoë can’t have nuts. José, too; Émile’s fine.", ...people), "someone can’t have nuts. someone, too; someone’s fine.");
  // The accent typed as a mark of its own (NFD) is the same name, and so is the name in capitals.
  assert.equal(sent("Zoë is coeliac; JOSÉ and ÉMILE aren’t", ...people), "someone is coeliac; someone and someone aren’t");
  // A name saved with its mark apart is found where the note has it composed.
  assert.equal(sent("Zoë is coeliac", household("Zoë")), "someone is coeliac");
  // As people often type them: with no accents.
  assert.equal(sent("Jose and Zoe eat fish, Emile doesn’t", ...people), "someone and someone eat fish, someone doesn’t");
  // Right up against punctuation, where \b never saw the end of an accented letter.
  assert.equal(sent("(José) “Zoë” Émile: all vegetarian!", ...people), "(someone) “someone” someone: all vegetarian!");
  const body = JSON.stringify(planBody({ brief: "pasta", portions: 2, minutes: 30, needs: [sent("José, Zoë and Émile hate coriander", ...people)] }));
  for (const name of ["Zoë", "José", "Émile", "Zoe", "Jose", "Emile"]) assert.ok(!body.includes(name), `${name} was sent`);
});

test("a short name goes where it stands by itself, and never out of the middle of another word", () => {
  const jo = household("Jo");
  assert.equal(sent("Jo loves Jollof rice (ask Jo), jojoba and banjo music. JO!", jo), "someone loves Jollof rice (ask someone), jojoba and banjo music. someone!");
  assert.equal(sent("Jo’s allergic to soy. Jo-Jo isn’t", jo), "someone’s allergic to soy. someone-someone isn’t");
  // A letter, a digit or a joined mark either side makes it another word; anything else doesn't.
  assert.equal(sent("jo2, 2jo, jö and Björn stay; jo_ and “jo” go", jo, household("Bj")), "jo2, 2jo, jö and Björn stay; someone_ and “someone” go");
  // Words that only begin like someone's name are left whole.
  assert.equal(sent("Olivier salad is fine, olives are not", household("Oli"), household("Olive")), "Olivier salad is fine, olives are not");
  // Characters a pattern would read as its own are just part of the name.
  assert.equal(sent("C++ (the cat) and A.J. eat anything, [Sam] too", household("C++"), household("A.J."), household("[Sam]")), "someone (the cat) and someone eat anything, someone too");
});

test("each word of a longer name goes by itself too, but never a joining word or one a food need turns on", () => {
  const lovelaces = household("The Lovelace family", "Ada can’t have peanuts. Ask Mrs Lovelace (ADA’s mum) about the family recipe.", ["Ada Lovelace"]);
  assert.equal(groupNeeds({ members: [lovelaces] }).needs[0], "someone can’t have peanuts. Ask Mrs someone (someone’s mum) about the family recipe.");
  // The whole name goes as one, not as a someone for each of its words.
  assert.equal(sent("Ada Lovelace is allergic to peanuts, and so is Ada", lovelaces), "someone is allergic to peanuts, and so is someone");
  assert.deepEqual(groupNames({ members: [household("Cy & Di", "", ["Cy", "Di"]), household("Mia and Jo", "", ["Mia", "Jo"]), household("J. Smith")] }),
    ["Cy & Di", "Cy", "Di", "Mia and Jo", "Mia", "Jo", "J. Smith", "Smith"]);
  // "and", "the", "or" and "no" are nobody's name here, so a need still reads as one.
  assert.equal(sent("no nuts and no sesame for the two of us, or the kids", household("Mia and Jo", "", ["Mia", "Jo"]), household("The Or household")),
    "no nuts and no sesame for the two of us, or the kids");
  // Ann Fish is in the group, and "no fish" still says no, and still says fish; so does everyone else's note.
  const fish = household("Ann Fish", "Ann eats no fish or shellfish. Not the fishcakes either!");
  assert.equal(groupNeeds({ members: [fish] }).needs[0], "someone eats no fish or shellfish. Not the fishcakes either!");
  const others = [household("Meg Lamb"), household("No Min-ji"), household("Hazel Brazil")];
  assert.equal(sent("Allergic to fish, eggs and milk", fish, ...others), "Allergic to fish, eggs and milk");
  assert.equal(sent("No lamb, no brazil nuts. Meg, Min-ji and Hazel know", ...others), "No lamb, no brazil nuts. someone, someone and someone know");
  // Only the word itself is left in: a name that merely has one in it goes like any other.
  assert.equal(sent("Lamb-Smith and Fisher both eat lamb and fish", household("Meg Lamb-Smith"), household("Al Fisher")), "someone and someone both eat lamb and fish");
  // An accent left off never turns a name into one of those words, and a number is nobody's name.
  assert.equal(sent("no eggs, the sauce apart; Nö and Thé too. 12 eggs is plenty", household("Nö Thé"), household("Flat 12")), "no eggs, the sauce apart; someone and someone too. 12 eggs is plenty");
  // A name that is such a word and nothing else still goes, as it always has.
  assert.equal(sent("Honey can’t have gluten", household("Honey")), "someone can’t have gluten");
});

test("dish names a planner says it was just shown lose the group's names, as its menus do", () => {
  const group = { members: [household("Zoë & José", "", ["Zoë", "José"]), household("Jo")] };
  assert.deepEqual(anonymizePlanNames(["Zoë’s Jollof rice", "JOSE'S dal", "Jo and José’s jojoba cake", "zoë’s jollof rice"], group),
    ["someone’s Jollof rice", "someone'S dal", "someone and someone’s jojoba cake"]);
  const prompt = planBody({ brief: "something new", portions: 4, minutes: 45, needs: [], avoid: anonymizePlanNames(["Zoë’s Jollof rice"], group) }).messages[0].content;
  assert.match(prompt, /- someone’s Jollof rice/);
  assert.ok(!prompt.includes("Zoë"));
});

test("planned portions are the plates booked, with the cook's household counted once, or the group's diners for a new dinner", () => {
  const group = {
    members: [
      { userId: "cook", diners: [{ id: "c1" }, { id: "c2" }] },
      { userId: "jo", diners: [{ id: "j1" }] },
      { userId: "kim", diners: [{ id: "k1" }, { id: "k2" }, { id: "k3" }] },
    ],
  };
  assert.equal(plannedPortions(group, undefined, "cook"), 6);
  const dinner = { rsvps: {
    cook: { mode: "table", dinerIds: ["c1"] },
    jo: { mode: "table", dinerIds: ["j1"] },
    kim: { mode: "pickup", dinerIds: ["k1", "k2"] },
    sam: { mode: "skip", dinerIds: [] },
  } };
  assert.equal(plannedPortions(group, dinner, "cook"), 2 + 1 + 2);
  // A replacement cook counts their own household and not their own plate on the dinner they take over.
  const takeover = { rsvps: { jo: { mode: "table", dinerIds: ["j1"] } } };
  assert.equal(plannedPortions(group, takeover, "jo"), 1 + 0);
});

test("a malformed reply gets one repair request, and the bad reply is never sent back", async () => {
  const bodies = [];
  const replies = [reply("not json"), reply(recipe())];
  const fetcher = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify(replies.shift()), { status: 200 });
  };
  const result = await planRecipe("test-key", { brief: "lentil soup", portions: 4, minutes: 45, needs: [] }, fetcher);
  assert.equal(result.ok, true);
  assert.equal(bodies.length, 2);
  assert.match(bodies[1].messages[0].content, /Reply again/);
  assert.ok(!JSON.stringify(bodies[1]).includes("not json"));
});

test("a second malformed reply stops after exactly two requests with a friendly line", async () => {
  let calls = 0;
  const fetcher = async () => {
    calls++;
    return new Response(JSON.stringify(reply({ name: "Only a name" })), { status: 200 });
  };
  const result = await planRecipe("test-key", { brief: "lentil soup", portions: 4, minutes: 45, needs: [] }, fetcher);
  assert.deepEqual([result.ok, result.status, calls], [false, 502, 2]);
  assert.ok(!/SyntaxError|Unexpected|token/i.test(result.error));
});

test("refusals, length limits and provider failures are never retried, and provider text stays private", async () => {
  const input = { brief: "lentil soup", portions: 4, minutes: 45, needs: [] };
  let calls = 0;
  const refuse = async () => {
    calls++;
    return new Response(JSON.stringify({ stop_reason: "refusal", content: [] }), { status: 200 });
  };
  assert.equal((await planRecipe("test-key", input, refuse)).status, 422);
  assert.equal(calls, 1);

  calls = 0;
  const down = await planRecipe("test-key", input, async () => {
    calls++;
    return new Response("secret upstream detail", { status: 500 });
  });
  assert.deepEqual([down.ok, down.status, down.providerStatus, calls], [false, 502, 500, 1]);
  assert.ok(!JSON.stringify(down).includes("secret"));
});

test("member names never reach the provider: only the style and anonymous food needs", () => {
  const group = {
    foodStyle: "vegetarian",
    members: [
      { name: "Ada Lovelace", diners: [{ id: "a", name: "Ada Lovelace", diet: "Ada Lovelace is allergic to peanuts" }] },
      { name: "Jo", diners: [{ id: "j", name: "Jo", diet: "" }, { id: "k", name: "Kim", diet: "no shellfish, Jo says" }] },
    ],
  };
  const { style, needs } = groupNeeds(group);
  assert.equal(style, "vegetarian");
  assert.deepEqual(needs, ["someone is allergic to peanuts", "no shellfish, someone says"]);
  const body = JSON.stringify(planBody({ brief: "pasta", portions: 2, minutes: 30, style, needs }));
  for (const name of ["Ada", "Lovelace", "Jo", "Kim"]) assert.ok(!body.includes(name), `${name} was sent`);
});

test("every distinct food note reaches the plan whole, including an allergen after character 200", () => {
  const filler = "Happy with any simple weeknight dinner, with plenty of vegetables and herbs on the side and leftovers for lunch. ";
  const notes = Array.from({ length: 15 }, (_, i) => `${filler}Likes dish ${i}.`);
  notes.push(`${filler}${filler}Severe allergy to sesame seeds, so never add them.`);
  const group = { members: notes.map((diet, i) => ({ userId: `u${i}`, name: `Member ${i}`, diners: [{ id: `d${i}`, name: `Member ${i}`, diet }] })) };
  const { needs } = groupNeeds(group);
  assert.equal(needs.length, notes.length);
  for (const note of notes) assert.ok(needs.includes(note.trim()), `a note was cut: ${note.slice(-40)}`);
  assert.ok(notes[notes.length - 1].indexOf("sesame") > 200);
});

test("generation uses each member's current diet notes by stable IDs, not the older snapshot, with no nonmember data", () => {
  const group = {
    foodStyle: "meat",
    members: [
      { userId: "ada", name: "Ada", diners: [{ id: "a1", name: "Ada", diet: "no peanuts" }, { id: "a2", name: "Ben", diet: "" }] },
      { userId: "jo", name: "Jo", diners: [{ id: "j1", name: "Jo", diet: "vegetarian" }] },
    ],
  };
  // Ada changed her note and her name after the snapshot was taken; Jo has no profile, so keeps the snapshot.
  const profiles = new Map([
    ["ada", { name: "Ada Lovelace", diners: [{ id: "a1", name: "Ada Lovelace", diet: "now allergic to sesame" }, { id: "a2", name: "Ben", diet: "no shellfish" }] }],
    ["outsider", { name: "Eve", diners: [{ id: "e1", name: "Eve", diet: "no eggs" }] }],
  ]);
  const current = withCurrentProfiles(group, profiles);
  assert.deepEqual(current.members.map(m => [m.userId, m.name, m.diners.map(d => d.id)]), [["ada", "Ada Lovelace", ["a1", "a2"]], ["jo", "Jo", ["j1"]]]);
  assert.equal(group.members[0].diners[0].diet, "no peanuts");
  const { style, needs } = groupNeeds(current);
  assert.deepEqual([style, needs], ["meat", ["now allergic to sesame", "no shellfish", "vegetarian"]]);
  const plan = planBody({ brief: "stir fry", portions: 3, minutes: 30, style, needs }), body = JSON.stringify(plan);
  // What the cook's request says of the group (the system prompt names every allergen, whoever is in it).
  const prompt = plan.messages[0].content;
  assert.match(prompt, /- now allergic to sesame/);
  assert.ok(!prompt.includes("peanuts"));
  assert.ok(!body.includes("no eggs"));
  for (const name of ["Ada", "Lovelace", "Ben", "Eve"]) assert.doesNotMatch(body, new RegExp(`\\b${name}\\b`), `${name} was sent`);
});

test("planner input is strict and bounded", () => {
  const ok = { groupId: "2b1c3a6e-8f0a-4a57-9a53-0c1d2e3f4a5b", brief: "soup", portions: 4, minutes: 30 };
  assert.ok(planInput.safeParse(ok).success);
  assert.ok(planInput.safeParse({ ...ok, portions: 100 }).success);
  assert.ok(!planInput.safeParse({ ...ok, portions: 101 }).success);
  assert.ok(!planInput.safeParse({ ...ok, minutes: 5 }).success);
  assert.ok(!planInput.safeParse({ ...ok, brief: "x".repeat(501) }).success);
  assert.ok(!planInput.safeParse({ ...ok, userId: "someone-else" }).success);
  assert.ok(!planInput.safeParse({ ...ok, groupId: "not-a-group" }).success);
  // The recipe book plans with no group at all.
  assert.ok(planInput.safeParse({ brief: "soup", portions: 4, minutes: 30 }).success);
});

test("readPlan shows a valid plan and turns refusals, truncation and bad output into friendly reasons", () => {
  const good = readPlan(reply(recipe()), want);
  assert.equal(good.ok, true);
  assert.equal(good.recipe.name, "Red lentil dal");
  const refused = readPlan({ stop_reason: "refusal", content: [] }, want);
  assert.deepEqual([refused.ok, refused.status], [false, 422]);
  const cut = readPlan({ stop_reason: "max_tokens", content: [{ type: "text", text: "{\"name\":" }] }, want);
  assert.deepEqual([cut.ok, cut.status], [false, 422]);
  for (const bad of [reply("not json"), reply({ name: "Only a name" }), { content: [] }, null]) {
    const r = readPlan(bad, want);
    assert.deepEqual([r.ok, r.status], [false, 502]);
    assert.ok(!/SyntaxError|Unexpected|token/i.test(r.error));
  }
});

test("readPlan rejects a plan that ignores the portions, the time limit or the food style", () => {
  assert.equal(readPlan(reply(recipe({ servings: 2 })), want).ok, false);
  assert.equal(readPlan(reply(recipe({ prepMinutes: 40, cookMinutes: 30 })), want).ok, false);
  // Ten minutes over is allowed for an honest estimate.
  assert.equal(readPlan(reply(recipe({ prepMinutes: 30, cookMinutes: 25 })), want).ok, true);
  const chicken = recipe({ ingredients: [{ quantity: "1", item: "chicken thighs" }] });
  assert.equal(readPlan(reply(chicken), { ...want, style: "vegetarian" }).ok, false);
  assert.equal(readPlan(reply(chicken), { ...want, style: "meat" }).ok, true);
});

test("food style checks read ingredient names, allowing plant milks and butters", () => {
  assert.equal(breaksStyle("vegan", "coconut milk"), false);
  assert.equal(breaksStyle("vegan", "oat cream"), false);
  assert.equal(breaksStyle("vegan", "eggplant"), false);
  assert.equal(breaksStyle("vegan", "butter"), true);
  assert.equal(breaksStyle("vegan", "honey"), true);
  assert.equal(breaksStyle("vegetarian", "eggs"), false);
  assert.equal(breaksStyle("pescatarian", "salmon"), false);
  assert.equal(breaksStyle("pescatarian", "bacon"), true);
  assert.equal(breaksStyle("vegetarian", "anchovies"), true);
  assert.equal(breaksStyle(undefined, "chicken"), false);
});

test("the provider call sends the key in the header, with the pinned version, and never returns raw failures", async () => {
  let seen;
  const ok = await requestPlan("test-key", { a: 1 }, async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ content: [] }), { status: 200 });
  });
  assert.equal(ok.ok, true);
  assert.equal(seen.url, PLAN_URL);
  assert.equal(seen.init.headers["x-api-key"], "test-key");
  assert.equal(seen.init.headers["anthropic-version"], "2023-06-01");
  assert.ok(seen.init.signal);

  const failed = await requestPlan("test-key", {}, async () => new Response("secret upstream detail", { status: 500 }));
  assert.deepEqual(failed, { ok: false, status: 500 });
  const down = await requestPlan("test-key", {}, async () => { throw new TypeError("socket hang up test-key"); });
  assert.deepEqual(down, { ok: false, status: 0 });
  const garbled = await requestPlan("test-key", {}, async () => new Response("<html>", { status: 200 }));
  assert.equal(garbled.ok, false);
});

test("a recipe belongs to its menu and ingredients text", () => {
  const r = recipe();
  assert.equal(ingredientsText(r), "200 g red lentils\nsalt, to taste");
  assert.equal(recipeMatches(r, "Red lentil dal", "200 g red lentils\nsalt, to taste"), true);
  assert.equal(recipeMatches(r, "Red lentil dal", "200 g red lentils"), false);
  assert.equal(recipeMatches(r, "Dal", "200 g red lentils\nsalt, to taste"), false);
});

test("a recipe changed by hand reads back from its draft, without blank rows and with the planned nutrition", () => {
  const r = recipe();
  assert.deepEqual(readRecipeDraft(recipeDraft(r), r.nutrition), { ok: true, recipe: r });
  const read = readRecipeDraft({
    ...recipeDraft(r), name: "  Red lentil soup ", servings: "6", cookMinutes: "30",
    ingredients: [{ quantity: "300 g", item: " red lentils" }, { quantity: " ", item: "" }, { quantity: "", item: "salt, to taste" }],
    steps: ["Rinse the lentils.", "  ", "Simmer for 25 minutes."], allergens: "celery; Mustard, CELERY",
  }, r.nutrition);
  assert.deepEqual(read, { ok: true, recipe: {
    ...r, name: "Red lentil soup", servings: 6, cookMinutes: 30,
    ingredients: [{ quantity: "300 g", item: "red lentils" }, { quantity: "", item: "salt, to taste" }],
    steps: ["Rinse the lentils.", "Simmer for 25 minutes."], allergens: ["celery", "Mustard"],
  } });
  assert.ok(recipeSchema.safeParse(read.recipe).success);
});

test("a recipe written from a blank draft has no nutrition, and keeps none when it's changed", () => {
  const blank = recipeDraft();
  assert.deepEqual(blank, { name: "", servings: "", prepMinutes: "", cookMinutes: "", ingredients: [{ quantity: "", item: "" }], steps: [""], allergens: "" });
  assert.deepEqual(readRecipeDraft(blank), { ok: false, error: "Give the recipe a name." });
  const read = readRecipeDraft({
    ...blank, name: "Red lentil dal", servings: "4", prepMinutes: "10", cookMinutes: "25",
    ingredients: [{ quantity: "200 g", item: "red lentils" }, { quantity: "", item: "salt, to taste" }, { quantity: "", item: "" }],
    steps: ["Rinse the lentils.", "Simmer for 20 minutes."], allergens: "celery",
  });
  assert.deepEqual(read, { ok: true, recipe: written() });
  assert.deepEqual(readRecipeDraft({ ...recipeDraft(written()), servings: "6" }), { ok: true, recipe: written({ servings: 6 }) });
});

test("a draft that breaks a bound says what to fix", () => {
  const r = recipe();
  const error = (patch) => {
    const read = readRecipeDraft({ ...recipeDraft(r), ...patch }, r.nutrition);
    assert.equal(read.ok, false);
    return read.error;
  };
  assert.match(error({ name: "  " }), /name/);
  for (const servings of ["0", "101", "4.5", ""]) assert.match(error({ servings }), /whole number from 1 to 100/);
  assert.match(error({ prepMinutes: "-5" }), /Prep time/);
  assert.match(error({ cookMinutes: "961" }), /Cook time/);
  assert.match(error({ ingredients: [{ quantity: "200 g", item: " " }] }), /next to “200 g”/);
  assert.match(error({ ingredients: [{ quantity: "", item: "" }] }), /at least one ingredient/);
  assert.match(error({ ingredients: Array.from({ length: 21 }, (_, k) => ({ quantity: "1", item: `thing ${k}` })) }), /20 ingredients/);
  assert.match(error({ steps: [" "] }), /at least one step/);
  assert.match(error({ steps: Array.from({ length: 13 }, () => "Stir.") }), /12 steps/);
  assert.match(error({ steps: ["x".repeat(401)] }), /400 characters/);
  assert.match(error({ allergens: Array.from({ length: 15 }, (_, k) => `allergen ${k}`).join(", ") }), /14 allergens/);
  assert.match(error({ allergens: "x".repeat(31) }), /30 characters/);
});

test("a recipe names up to 14 allergens, one for each of the UK's 14, and the planner is told which words to use", () => {
  const fourteen = ALLERGENS.map(a => a.toLowerCase());
  assert.deepEqual(fourteen, ["gluten", "dairy", "eggs", "tree nuts", "peanuts", "soy", "fish", "crustaceans", "molluscs", "sesame", "celery", "mustard", "lupin", "sulphites"]);
  assert.equal(RECIPE_LIMITS.allergens, fourteen.length);
  assert.ok(fourteen.every(a => a.length <= RECIPE_LIMITS.allergen));
  assert.ok(recipeSchema.safeParse(recipe({ allergens: fourteen })).success);
  assert.ok(!recipeSchema.safeParse(recipe({ allergens: [...fourteen, "kiwi"] })).success);
  // A plan that names all of them is read, and its editor takes them back as one line.
  assert.equal(readPlan(reply(recipe({ allergens: fourteen })), want).ok, true);
  assert.deepEqual(readRecipeDraft({ ...recipeDraft(recipe()), allergens: fourteen.join(", ") }, recipe().nutrition).recipe.allergens, fourteen);
  const { system } = planBody({ brief: "pasta", portions: 4, minutes: 30, needs: [] });
  assert.ok(system.includes(`in these words: ${fourteen.join(", ")}.`), "the planner names allergens as the dinner form's chips do");
});

test("a recipe is AI-planned exactly when it carries Claude's nutrition estimate, changed by hand since or not", () => {
  assert.equal(aiPlanned(recipe()), true);
  assert.equal(aiPlanned(written()), false);
  assert.equal(aiPlanned(undefined), false);
  assert.equal(aiPlanned(null), false);
  assert.equal(aiPlanned(readPlan(reply(recipe()), want).recipe), true, "every plan Claude sends is");
  const changed = readRecipeDraft({ ...recipeDraft(recipe()), name: "Dal, my way", allergens: "celery, mustard" }, recipe().nutrition);
  assert.equal(aiPlanned(changed.recipe), true, "its editor keeps the estimate, so it still says where it came from");
  assert.equal(aiPlanned(readRecipeDraft(recipeDraft(written())).recipe), false, "one written by hand never is");
});

test("a dinner's allergens follow its recipe's change, and keep what the cook changed by hand", () => {
  // The recipe's allergens didn't change: the dinner's text stays exactly as it was.
  assert.equal(editedAllergens("celery and Mustard", ["celery"], ["Celery"]), "celery and Mustard");
  // Taken out of the recipe, off the dinner. Added to it, onto the dinner. Listed by hand, kept.
  assert.equal(editedAllergens("celery, mustard", ["celery"], ["sesame"]), "mustard, sesame");
  // One the cook took off the dinner stays off, though the recipe still names it.
  assert.equal(editedAllergens("", ["celery"], ["celery", "milk"]), "milk");
  // Already listed in any case: not added twice.
  assert.equal(editedAllergens("Milk", [], ["milk"]), "Milk");
});

test("recentMenus returns up to 10 newest unique dinner names, anonymized and skipping un-cooked or blank nights", () => {
  const members = [{ name: "Ada", diners: [{ id: "a", name: "Ada", diet: "" }] }];
  const dinners = [
    { date: "2026-12-01", menu: "Ada's Lasagne" },
    { date: "2026-12-02", menu: "  " },
    { date: "2026-12-03", menu: "Abandoned stew", replacing: "ada" },
    { date: "2026-12-04", menu: "Curry", recipe: { name: "Chickpea Curry" } },
    { date: "2026-12-05", menu: "chickpea curry" },
    ...Array.from({ length: 12 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, menu: `Dish ${i + 1}` })),
  ];
  const got = recentMenus({ members, dinners });
  assert.equal(got.length, RECENT_PLANS_LIMIT);
  assert.deepEqual(got.slice(0, 3), ["chickpea curry", "someone's Lasagne", "Dish 12"]);
  assert.ok(!got.some(n => /Abandoned/i.test(n)));
  assert.ok(!got.some(n => /\bAda\b/i.test(n)));
  // Duplicate case-insensitive "Chickpea Curry" collapsed to the newest entry only.
  assert.equal(got.filter(n => n.toLowerCase() === "chickpea curry").length, 1);
});

test("recentSavedNames extracts up to 10 unique names and ignores unreadable rows", () => {
  const rows = [
    { data: "not json" },
    { data: JSON.stringify({ name: "Miso Salmon" }) },
    { data: JSON.stringify({ name: "miso salmon" }) },
    ...Array.from({ length: 12 }, (_, i) => ({ data: JSON.stringify({ name: `Saved ${i + 1}` }) })),
  ];
  const got = recentSavedNames(rows);
  assert.equal(got.length, RECENT_PLANS_LIMIT);
  assert.equal(got[0], "Miso Salmon");
  assert.equal(got[1], "Saved 1");
});

test("planBody shows recent plans and session avoids to Claude so it doesn't repeat them unless asked", () => {
  const body = planBody({
    brief: "something cosy",
    portions: 4,
    minutes: 45,
    needs: [],
    recent: ["Red lentil dal", "Miso salmon"],
    avoid: ["miso salmon", "Mushroom risotto"],
  });
  const prompt = body.messages[0].content;
  assert.match(prompt, /Recent plans \(most recent first\)\. Plan something different from these unless the cook's brief specifically asks for one of them:/);
  assert.match(prompt, /- Red lentil dal/);
  assert.match(prompt, /- Miso salmon/);
  assert.match(prompt, /- Mushroom risotto/);
  assert.equal((prompt.match(/miso salmon/gi) ?? []).length, 1);

  const plain = planBody({ brief: "something cosy", portions: 4, minutes: 45, needs: [] });
  assert.ok(!plain.messages[0].content.includes("Recent plans"));

  assert.ok(planInput.safeParse({ brief: "pasta", portions: 4, minutes: 30, avoid: ["Pesto pasta"] }).success);
  assert.ok(!planInput.safeParse({ brief: "pasta", portions: 4, minutes: 30, avoid: Array.from({ length: 11 }, (_, i) => `Dish ${i}`) }).success);
});
