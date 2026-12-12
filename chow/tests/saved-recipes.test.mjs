import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createGroup, changeGroup } from "../app/lib/domain.ts";
import { ingredientsText } from "../app/lib/recipe.ts";
import {
  RecipeLibraryError, SAVED_RECIPE_LIMIT, canonicalRecipe, checkJson, checkSameOrigin, fingerprintOf, getRecipe, isRecipeId,
  listRecipes, markRecipe, readJsonBody, removeRecipe, saveRecipe, updateRecipe, wholeBook,
} from "../app/lib/saved-recipes.ts";
import { migrated } from "./d1-sqlite.mjs";

// The table as db/schema.ts describes it. The migration drizzle-kit generates is the real one.
const DDL = `
  CREATE TABLE saved_recipes (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    data TEXT NOT NULL,
    saved_at INTEGER NOT NULL,
    starred INTEGER NOT NULL DEFAULT 0,
    chapter TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX saved_recipe_owner_time ON saved_recipes (owner_id, saved_at);
  CREATE UNIQUE INDEX saved_recipe_owner_fingerprint ON saved_recipes (owner_id, fingerprint);
`;

/** The part of D1 the module uses (prepare, bind, first, all, run), over node:sqlite: both are SQLite, so the SQL is the same. */
function d1(sqlite) {
  return {
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      return {
        bind(...values) {
          return {
            async first() { return stmt.get(...values) ?? null; },
            async all() { return { results: stmt.all(...values) }; },
            async run() { return { meta: { changes: Number(stmt.run(...values).changes) } }; },
          };
        },
      };
    },
  };
}
const fresh = () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(DDL);
  return { sqlite, db: d1(sqlite) };
};

const recipe = (patch = {}) => ({
  name: "Red lentil dal", servings: 4, prepMinutes: 10, cookMinutes: 25,
  ingredients: [{ quantity: "200 g", item: "red lentils" }, { quantity: "", item: "salt, to taste" }],
  steps: ["Rinse the lentils.", "Simmer for 20 minutes."], allergens: ["celery"],
  nutrition: { kcal: 310, proteinG: 18, carbsG: 46, fatG: 6, fiberG: 12, sodiumMg: 420 },
  ...patch,
});
const isInvalid = (err) => err instanceof RecipeLibraryError && err.status === 422 && err.code === "invalid";

test("each account sees, reads and removes only its own recipes", async () => {
  const { db } = fresh();
  const mine = await saveRecipe(db, "ada", recipe());
  // Another account: no list entries, no read by id, no removal, and the owner's copy is untouched.
  assert.deepEqual(await listRecipes(db, "jo"), []);
  assert.equal(await getRecipe(db, "jo", mine.id), null);
  assert.equal(await removeRecipe(db, "jo", mine.id), false);
  assert.equal((await getRecipe(db, "ada", mine.id)).id, mine.id);
  assert.equal((await listRecipes(db, "ada")).length, 1);
  // The owner removes it: it's gone for them, and the id reads as unknown.
  assert.equal(await removeRecipe(db, "ada", mine.id), true);
  assert.equal(await removeRecipe(db, "ada", mine.id), false);
  assert.equal(await getRecipe(db, "ada", mine.id), null);
});

test("the list holds summaries only, newest first", async () => {
  const { db } = fresh();
  await saveRecipe(db, "ada", recipe({ name: "Soup" }), 1000);
  await saveRecipe(db, "ada", recipe({ name: "Pasta" }), 2000);
  const list = await listRecipes(db, "ada");
  assert.deepEqual(list.map(r => r.name), ["Pasta", "Soup"]);
  // What it takes at a glance, where it sits in the book, and its ingredients' names and the allergens it names, to
  // search by and to leave out by: never the method.
  assert.deepEqual(Object.keys(list[0]).sort(), ["allergens", "chapter", "cookMinutes", "id", "items", "name", "prepMinutes", "savedAt", "servings", "starred"]);
  assert.equal(list[0].savedAt, 2000);
  assert.deepEqual(list[0].items, ["red lentils", "salt, to taste"]);
  assert.deepEqual(list[0].allergens, recipe().allergens);
  // A recipe just saved has no star, no chapter and no note.
  assert.deepEqual([list[0].starred, list[0].chapter], [false, ""]);
});

test("only a valid recipe is saved: bad bounds, unknown fields and a client-sent owner are refused", async () => {
  const { db } = fresh();
  const bad = [
    recipe({ servings: 101 }),
    recipe({ steps: [] }),
    recipe({ unexpected: true }),
    recipe({ nutrition: { ...recipe().nutrition, proteinG: Infinity } }),
    recipe({ ingredients: [] }),
    { ...recipe(), ownerId: "jo" },
    "not a recipe",
    null,
  ];
  for (const input of bad) await assert.rejects(saveRecipe(db, "ada", input), isInvalid);
  assert.equal((await listRecipes(db, "ada")).length, 0);
});

test("a saved recipe reads back exactly, and key order in the input doesn't change its fingerprint", async () => {
  const { db } = fresh();
  const saved = await saveRecipe(db, "ada", recipe());
  assert.deepEqual((await getRecipe(db, "ada", saved.id)).recipe, recipe());
  const reordered = Object.fromEntries(Object.entries(recipe()).reverse());
  assert.equal(await fingerprintOf(canonicalRecipe(reordered)), await fingerprintOf(canonicalRecipe(recipe())));
  assert.notEqual(await fingerprintOf(canonicalRecipe(recipe({ servings: 5 }))), await fingerprintOf(canonicalRecipe(recipe())));
});

test("a recipe written by hand saves and reads back without nutrition, and planned ones are stored as they always were", async () => {
  const { db } = fresh();
  const written = recipe();
  delete written.nutrition;
  const saved = await saveRecipe(db, "ada", written);
  assert.deepEqual((await getRecipe(db, "ada", saved.id)).recipe, written);
  assert.ok(!canonicalRecipe(written).includes("nutrition"));
  // With Claude's estimate, it's another recipe, saved alongside.
  assert.equal((await saveRecipe(db, "ada", recipe())).duplicate, false);
  assert.equal((await listRecipes(db, "ada")).length, 2);
  // A planned recipe's text is unchanged, so recipes saved before keep their fingerprints and still catch repeats.
  assert.equal(canonicalRecipe(recipe()), '{"name":"Red lentil dal","servings":4,"prepMinutes":10,"cookMinutes":25,'
    + '"ingredients":[{"quantity":"200 g","item":"red lentils"},{"quantity":"","item":"salt, to taste"}],'
    + '"steps":["Rinse the lentils.","Simmer for 20 minutes."],"allergens":["celery"],'
    + '"nutrition":{"kcal":310,"proteinG":18,"carbsG":46,"fatG":6,"fiberG":12,"sodiumMg":420}}');
});

test("saving the same recipe again returns the saved one, with no second copy", async () => {
  const { db } = fresh();
  const first = await saveRecipe(db, "ada", recipe(), 1000);
  const again = await saveRecipe(db, "ada", recipe(), 9000);
  assert.equal(first.duplicate, false);
  assert.deepEqual(again, { id: first.id, savedAt: 1000, duplicate: true });
  assert.equal((await listRecipes(db, "ada")).length, 1);
});

test("concurrent saves of one recipe keep a single copy", async () => {
  const { db } = fresh();
  const results = await Promise.all(Array.from({ length: 10 }, () => saveRecipe(db, "ada", recipe())));
  assert.equal(new Set(results.map(r => r.id)).size, 1);
  assert.equal(results.filter(r => !r.duplicate).length, 1);
  assert.equal((await listRecipes(db, "ada")).length, 1);
});

test("two accounts saving the same recipe each keep their own copy", async () => {
  const { db } = fresh();
  const a = await saveRecipe(db, "ada", recipe());
  const j = await saveRecipe(db, "jo", recipe());
  assert.notEqual(a.id, j.id);
  assert.equal(j.duplicate, false);
  assert.equal((await listRecipes(db, "jo"))[0].id, j.id);
});

test("a full collection refuses a new recipe, but a repeat of one already saved still succeeds", async () => {
  const { db } = fresh();
  for (let i = 0; i < SAVED_RECIPE_LIMIT; i++) await saveRecipe(db, "ada", recipe({ name: `Dish ${i}` }));
  await assert.rejects(saveRecipe(db, "ada", recipe({ name: "One more" })),
    err => err.status === 409 && err.code === "full" && /Remove one/.test(err.message));
  const repeat = await saveRecipe(db, "ada", recipe({ name: "Dish 7" }));
  assert.equal(repeat.duplicate, true);
  assert.equal((await listRecipes(db, "ada")).length, SAVED_RECIPE_LIMIT);
  // Another account isn't affected by Ada's full collection.
  assert.equal((await saveRecipe(db, "jo", recipe({ name: "One more" }))).duplicate, false);
});

test("concurrent saves can't take an account past its limit", async () => {
  const { db } = fresh();
  const results = await Promise.allSettled(
    Array.from({ length: SAVED_RECIPE_LIMIT + 30 }, (_, i) => saveRecipe(db, "ada", recipe({ name: `Dish ${i}` }))),
  );
  const saved = results.filter(r => r.status === "fulfilled").length;
  const full = results.filter(r => r.status === "rejected" && r.reason.code === "full").length;
  assert.equal(saved, SAVED_RECIPE_LIMIT);
  assert.equal(full, 30);
  assert.equal((await listRecipes(db, "ada")).length, SAVED_RECIPE_LIMIT);
});

test("an owner changes a saved recipe in place: the same id, the changed recipe, and now the newest", async () => {
  const { db } = fresh();
  const soup = await saveRecipe(db, "ada", recipe({ name: "Soup" }), 1000);
  await saveRecipe(db, "ada", recipe({ name: "Pasta" }), 2000);
  const changed = recipe({ name: "Lentil soup", servings: 6, steps: ["Rinse the lentils.", "Simmer for 25 minutes."] });
  assert.deepEqual(await updateRecipe(db, "ada", soup.id, changed, 3000), { id: soup.id, savedAt: 3000 });
  assert.deepEqual((await getRecipe(db, "ada", soup.id)).recipe, changed);
  const list = await listRecipes(db, "ada");
  assert.deepEqual(list.map(r => [r.name, r.servings, r.savedAt]), [["Lentil soup", 6, 3000], ["Pasta", 4, 2000]]);
  assert.equal(list[0].id, soup.id);
  // Saving the changed recipe again finds it: no second copy. The version before the change saves as a new one.
  assert.deepEqual(await saveRecipe(db, "ada", changed, 4000), { id: soup.id, savedAt: 3000, duplicate: true });
  assert.equal((await saveRecipe(db, "ada", recipe({ name: "Soup" }), 5000)).duplicate, false);
});

test("only the owner changes a recipe, only into a valid one, and never into a copy of another", async () => {
  const { db } = fresh();
  const soup = await saveRecipe(db, "ada", recipe({ name: "Soup" }), 1000);
  await saveRecipe(db, "ada", recipe({ name: "Pasta" }), 2000);
  // Another account's change reads the same as an unknown recipe's.
  assert.equal(await updateRecipe(db, "jo", soup.id, recipe({ name: "Jo’s soup" })), null);
  assert.equal(await updateRecipe(db, "ada", crypto.randomUUID(), recipe({ name: "Nothing" })), null);
  for (const input of [recipe({ servings: 0 }), recipe({ unexpected: true }), { ...recipe(), ownerId: "jo" }, null]) {
    await assert.rejects(updateRecipe(db, "ada", soup.id, input), isInvalid);
  }
  await assert.rejects(updateRecipe(db, "ada", soup.id, recipe({ name: "Pasta" })),
    err => err instanceof RecipeLibraryError && err.status === 409 && err.code === "duplicate");
  assert.deepEqual(await getRecipe(db, "ada", soup.id), { id: soup.id, savedAt: 1000, starred: false, chapter: "", note: "", recipe: recipe({ name: "Soup" }) });
  // Saved with no change, it just reads as saved again.
  assert.deepEqual(await updateRecipe(db, "ada", soup.id, recipe({ name: "Soup" }), 3000), { id: soup.id, savedAt: 3000 });
});

/* ---------- a recipe's place in the book: its star, its chapter and the cook's own note ---------- */

const isBadMark = (err) => err instanceof RecipeLibraryError && err.status === 422 && err.code === "invalid";

test("an owner stars a recipe, files it under a chapter and keeps a note on it, each without touching the others", async () => {
  const { db } = fresh();
  const soup = await saveRecipe(db, "ada", recipe({ name: "Soup" }), 1000);
  assert.deepEqual(await markRecipe(db, "ada", soup.id, { starred: true }), { starred: true, chapter: "", note: "" });
  assert.deepEqual(await markRecipe(db, "ada", soup.id, { chapter: "Big pots" }), { starred: true, chapter: "Big pots", note: "" });
  assert.deepEqual(await markRecipe(db, "ada", soup.id, { note: "Double the garlic." }), { starred: true, chapter: "Big pots", note: "Double the garlic." });
  // All three at once, and each taken off again: the star, the chapter with "", the note with "".
  assert.deepEqual(await markRecipe(db, "ada", soup.id, { starred: false, chapter: "", note: "" }), { starred: false, chapter: "", note: "" });
  assert.deepEqual(await markRecipe(db, "ada", soup.id, { starred: true, chapter: "Weeknights", note: "Good cold." }), { starred: true, chapter: "Weeknights", note: "Good cold." });
  // The book reads it back as marked, in the list and in full.
  assert.deepEqual((await listRecipes(db, "ada")).map(r => [r.name, r.starred, r.chapter]), [["Soup", true, "Weeknights"]]);
  const read = await getRecipe(db, "ada", soup.id);
  assert.deepEqual([read.starred, read.chapter, read.note], [true, "Weeknights", "Good cold."]);
  assert.ok(!Object.hasOwn((await listRecipes(db, "ada"))[0], "note"), "the note is read with the recipe, never listed");
});

test("marking a recipe changes neither the recipe nor when it was saved, so it keeps its place and still catches repeats", async () => {
  const { db } = fresh();
  const soup = await saveRecipe(db, "ada", recipe({ name: "Soup" }), 1000);
  await saveRecipe(db, "ada", recipe({ name: "Pasta" }), 2000);
  await markRecipe(db, "ada", soup.id, { starred: true, chapter: "Big pots", note: "A note." });
  const read = await getRecipe(db, "ada", soup.id);
  assert.deepEqual(read.recipe, recipe({ name: "Soup" }));
  assert.equal(read.savedAt, 1000);
  assert.deepEqual((await listRecipes(db, "ada")).map(r => r.name), ["Pasta", "Soup"]);
  assert.deepEqual(await saveRecipe(db, "ada", recipe({ name: "Soup" }), 9000), { id: soup.id, savedAt: 1000, duplicate: true });
  // Nothing of its place in the book is in the recipe's own text.
  assert.ok(!/Big pots|A note|starred/.test(canonicalRecipe(read.recipe)));
});

test("a recipe keeps its star, chapter and note when the recipe itself is changed", async () => {
  const { db } = fresh();
  const soup = await saveRecipe(db, "ada", recipe({ name: "Soup" }), 1000);
  await markRecipe(db, "ada", soup.id, { starred: true, chapter: "Big pots", note: "More stock." });
  await updateRecipe(db, "ada", soup.id, recipe({ name: "Leek soup" }), 2000);
  const read = await getRecipe(db, "ada", soup.id);
  assert.deepEqual([read.recipe.name, read.starred, read.chapter, read.note], ["Leek soup", true, "Big pots", "More stock."]);
});

test("only the owner marks a recipe: another account's mark reads as an unknown recipe's, and changes nothing", async () => {
  const { db } = fresh();
  const soup = await saveRecipe(db, "ada", recipe({ name: "Soup" }));
  assert.equal(await markRecipe(db, "jo", soup.id, { starred: true, note: "Mine now." }), null);
  assert.equal(await markRecipe(db, "ada", crypto.randomUUID(), { starred: true }), null);
  const read = await getRecipe(db, "ada", soup.id);
  assert.deepEqual([read.starred, read.chapter, read.note], [false, "", ""]);
});

test("a mark is a star, a chapter or a note within their limits, and nothing else", async () => {
  const { db } = fresh();
  const soup = await saveRecipe(db, "ada", recipe({ name: "Soup" }));
  const bad = [
    {}, null, "starred", [], { starred: "yes" }, { starred: 1 }, { chapter: 7 }, { note: null },
    { chapter: "x".repeat(31) }, { note: "x".repeat(501) },
    // Never the recipe, its owner or when it was saved.
    { starred: true, recipe: recipe() }, { starred: true, ownerId: "jo" }, { note: "ok", savedAt: 1 }, { name: "Renamed" },
  ];
  for (const input of bad) await assert.rejects(markRecipe(db, "ada", soup.id, input), isBadMark, JSON.stringify(input));
  const read = await getRecipe(db, "ada", soup.id);
  assert.deepEqual([read.starred, read.chapter, read.note], [false, "", ""]);
  // At their limits they're kept, and a chapter's name is kept tidy: trimmed, with single spaces.
  assert.deepEqual(await markRecipe(db, "ada", soup.id, { chapter: "x".repeat(30), note: "y".repeat(500) }), { starred: false, chapter: "x".repeat(30), note: "y".repeat(500) });
  assert.equal((await markRecipe(db, "ada", soup.id, { chapter: "  Big    pots  " })).chapter, "Big pots");
  assert.equal((await markRecipe(db, "ada", soup.id, { note: "  Less salt.  " })).note, "Less salt.");
});

test("the whole book reads every recipe in full with its place in the book, newest first, and only its owner's", async () => {
  const { sqlite, db } = fresh();
  const soup = await saveRecipe(db, "ada", recipe({ name: "Soup" }), 1000);
  const pasta = await saveRecipe(db, "ada", recipe({ name: "Pasta" }), 2000);
  await saveRecipe(db, "jo", recipe({ name: "Jo’s stew" }), 3000);
  await markRecipe(db, "ada", soup.id, { starred: true, chapter: "Big pots", note: "More stock." });
  sqlite.prepare("INSERT INTO saved_recipes (id, owner_id, fingerprint, data, saved_at) VALUES (?, ?, ?, ?, ?)")
    .run("00000000-0000-4000-8000-000000000002", "ada", "unused", "not json", 5000);
  assert.deepEqual(await wholeBook(db, "ada"), [
    { id: pasta.id, savedAt: 2000, starred: false, chapter: "", note: "", recipe: recipe({ name: "Pasta" }) },
    { id: soup.id, savedAt: 1000, starred: true, chapter: "Big pots", note: "More stock.", recipe: recipe({ name: "Soup" }) },
  ]);
  assert.deepEqual(await wholeBook(db, "nobody"), []);
});

test("the real migrations give the table the book reads, and a row saved the old way reads as unmarked", async () => {
  const { sqlite, db } = migrated();
  const columns = Object.fromEntries(sqlite.prepare("PRAGMA table_info(saved_recipes)").all().map(c => [c.name, c]));
  for (const [name, fallback] of [["starred", "0"], ["chapter", "''"], ["note", "''"]]) {
    assert.equal(columns[name]?.notnull, 1, name);
    assert.equal(columns[name]?.dflt_value, fallback, name);
  }
  // As a build from before 0017 saves one: the five columns it knows, on a database already migrated past it.
  sqlite.exec("PRAGMA foreign_keys=OFF");
  const id = "00000000-0000-4000-8000-000000000003";
  sqlite.prepare("INSERT INTO saved_recipes (id, owner_id, fingerprint, data, saved_at) VALUES (?, ?, ?, ?, ?)")
    .run(id, "ada", await fingerprintOf(canonicalRecipe(recipe())), canonicalRecipe(recipe()), 1000);
  assert.deepEqual(await getRecipe(db, "ada", id), { id, savedAt: 1000, starred: false, chapter: "", note: "", recipe: recipe() });
  assert.deepEqual(await markRecipe(db, "ada", id, { starred: true }), { starred: true, chapter: "", note: "" });
  // And this build's own save, on the migrated table.
  assert.equal((await saveRecipe(db, "ada", recipe({ name: "Another" }), 2000)).duplicate, false);
  assert.deepEqual((await listRecipes(db, "ada")).map(r => [r.name, r.starred]), [["Another", false], ["Red lentil dal", true]]);
});

test("a stored row that no longer reads as a recipe is never shown, and can't be read by id", async () => {
  const { sqlite, db } = fresh();
  const good = await saveRecipe(db, "ada", recipe());
  const bad = "00000000-0000-4000-8000-000000000001";
  sqlite.prepare("INSERT INTO saved_recipes (id, owner_id, fingerprint, data, saved_at) VALUES (?, ?, ?, ?, ?)")
    .run(bad, "ada", "unused", '{"name":1}', 5);
  assert.deepEqual((await listRecipes(db, "ada")).map(r => r.id), [good.id]);
  await assert.rejects(getRecipe(db, "ada", bad), err => err.status === 500 && err.code === "unreadable");
});

test("a dinner keeps its own recipe when its library copy is removed, and saving to the library changes no dinner", async () => {
  const { db } = fresh();
  const p = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
  const venue = { name: "Kitchen", address: "Kitchen private address", area: "Camden", lat: 51.54, lng: -0.14 };
  let g = createGroup("owner", p, {
    name: "Supper", description: "", area: "Camden", color: "yolk", eligibility: "mixed", contributionRule: "household",
    listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4], venue,
  });
  const r = recipe();
  g = changeGroup(g, "owner", p, "meal.save", {
    date: "2030-01-07", menu: r.name, ingredients: ingredientsText(r), allergens: "", note: "", time: "19:00", pickupTime: "18:30",
    allowTable: true, allowPickup: true, seats: 8, recipe: r,
  });
  const before = structuredClone(g);
  const saved = await saveRecipe(db, "owner", g.dinners[0].recipe);
  assert.equal(saved.duplicate, false);
  assert.deepEqual(g, before);
  assert.equal(await removeRecipe(db, "owner", saved.id), true);
  assert.deepEqual(g.dinners[0].recipe, r);
  assert.equal(g.dinners[0].menu, r.name);
});

test("ids are checked before they're used in a query", () => {
  assert.ok(isRecipeId(crypto.randomUUID()));
  assert.ok(!isRecipeId(""));
  assert.ok(!isRecipeId("../../recipes"));
  assert.ok(!isRecipeId("00000000-0000-4000-8000-00000000000g"));
});

/** A body streamed without a declared length, so the size cap is what stops it. */
function streamed(text) {
  const bytes = new TextEncoder().encode(text);
  return new Request("https://chow.test/api/recipes", {
    method: "POST", duplex: "half",
    body: new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } }),
  });
}

test("the body is read as JSON, and a body over the cap is refused before it's all read", async () => {
  const ok = new Request("https://chow.test/api/recipes", { method: "POST", body: JSON.stringify(recipe()) });
  assert.deepEqual(await readJsonBody(ok), recipe());
  await assert.rejects(readJsonBody(streamed(JSON.stringify({ ...recipe(), steps: ["x".repeat(20000)] }))),
    err => err.status === 413 && err.code === "too_large");
  await assert.rejects(readJsonBody(streamed("{not json")), err => err.status === 400 && err.code === "invalid_json");
});

test("writes must come from this site, as JSON", () => {
  const url = "https://chow.test/api/recipes";
  assert.throws(() => checkSameOrigin(new Request(url, { method: "POST" })), err => err.status === 403);
  assert.throws(() => checkSameOrigin(new Request(url, { method: "POST", headers: { Origin: "https://evil.test" } })), err => err.status === 403);
  checkSameOrigin(new Request(url, { method: "POST", headers: { Origin: "https://chow.test" } }));
  assert.throws(() => checkJson(new Request(url, { method: "POST", headers: { "Content-Type": "text/plain" } })), err => err.status === 415);
  checkJson(new Request(url, { method: "POST", headers: { "Content-Type": "application/json" } }));
});
