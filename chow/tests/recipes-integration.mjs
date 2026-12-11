// Deliberately local-only: disposable accounts exercise the real Worker and D1 database.
import assert from "node:assert/strict";
import { call, origin, appUrl } from "./local-http.mjs";

const recipe = (name = "Lentil supper") => ({
  name, servings: 4, prepMinutes: 10, cookMinutes: 25,
  ingredients: [{ quantity: "200 g", item: "red lentils" }],
  steps: ["Rinse the lentils.", "Simmer until tender."], allergens: [],
  nutrition: { kcal: 310, proteinG: 18, carbsG: 46, fatG: 6, fiberG: 12, sodiumMg: 420 },
});
const account = async () => {
  const id = crypto.randomUUID();
  const res = await call("/api/auth", { action: "signup", email: `recipes-${id}@example.test`, password: id });
  assert.equal(res.status, 200);
  return res.cookie;
};
const a = await account(), b = await account();
async function api(method, cookie = "", body, id, extra = {}) {
  const res = await fetch(appUrl("/api/recipes") + (id ? "?id=" + encodeURIComponent(id) : ""), {
    method, headers: { Connection: "close", ...(cookie ? { Cookie: cookie } : {}),
      ...(method !== "GET" ? { Origin: origin } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...extra },
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  const data = res.headers.get("Content-Type")?.includes("json") ? JSON.parse(text) : { error: text };
  return { status: res.status, data, headers: res.headers };
}
assert.equal((await api("GET")).status, 401);
assert.equal((await api("POST", "", recipe())).status, 401);
assert.deepEqual((await api("GET", a)).data.recipes, []);
const saved = await api("POST", a, recipe());
assert.equal(saved.status, 201, JSON.stringify(saved.data));
assert.equal(saved.headers.get("Cache-Control"), "private, no-store");
assert.equal((await api("POST", a, recipe())).data.id, saved.data.id);
assert.deepEqual((await api("GET", a, undefined, saved.data.id)).data.recipe, recipe());
assert.equal((await api("GET", b)).data.recipes.length, 0);
assert.equal((await api("GET", b, undefined, saved.data.id)).status, 404);
assert.equal((await api("DELETE", b, undefined, saved.data.id)).status, 404);
assert.equal((await api("GET", a, undefined, saved.data.id)).status, 200);
// Changing a saved recipe: only its owner, only into a valid recipe. Changed back after, for the checks below.
const changed = { ...recipe(), steps: ["Rinse the lentils.", "Simmer until soft, about 20 minutes."] };
assert.equal((await api("PUT", b, changed, saved.data.id)).status, 404);
assert.equal((await api("PUT", a, { ...changed, servings: 0 }, saved.data.id)).status, 422);
const put = await api("PUT", a, changed, saved.data.id);
assert.equal(put.status, 200, JSON.stringify(put.data));
assert.deepEqual((await api("GET", a, undefined, saved.data.id)).data.recipe, changed);
assert.equal((await api("PUT", a, recipe(), saved.data.id)).status, 200);
// A recipe's place in the book: its star, its chapter and its owner's note, marked by its owner alone and kept beside
// the recipe. The recipe itself, and when it was saved, don't change; the contents list the star and chapter, and the
// ingredients' names to search by; the whole book reads every recipe in full, for printing. Unmarked again after.
const patch = (cookie, body, id, extra) => api("PATCH", cookie, body, id, extra);
assert.equal((await patch("", { starred: true }, saved.data.id)).status, 401);
assert.equal((await patch(b, { starred: true }, saved.data.id)).status, 404);
assert.equal((await patch(a, { starred: true }, "invalid-id")).status, 404);
for (const bad of [{}, { starred: "yes" }, { chapter: "x".repeat(31) }, { note: "x".repeat(501) }, { starred: true, recipe: recipe() }, { name: "Renamed" }]) {
  assert.equal((await patch(a, bad, saved.data.id)).status, 422, JSON.stringify(bad));
}
assert.equal((await patch(a, "{", saved.data.id)).status, 400);
assert.equal((await api("PATCH", a, undefined, saved.data.id)).status, 415);
const savedAt = (await api("GET", a, undefined, saved.data.id)).data.savedAt;
const marked = await patch(a, { starred: true, chapter: "  Big   pots ", note: "Double the garlic." }, saved.data.id);
assert.equal(marked.status, 200, JSON.stringify(marked.data));
assert.deepEqual(marked.data, { starred: true, chapter: "Big pots", note: "Double the garlic." });
assert.equal(marked.headers.get("Cache-Control"), "private, no-store");
assert.deepEqual((await patch(a, { note: "Less salt." }, saved.data.id)).data, { starred: true, chapter: "Big pots", note: "Less salt." });
const read = (await api("GET", a, undefined, saved.data.id)).data;
assert.deepEqual([read.starred, read.chapter, read.note, read.savedAt], [true, "Big pots", "Less salt.", savedAt]);
assert.deepEqual(read.recipe, recipe());
const [listedOne] = (await api("GET", a)).data.recipes;
assert.deepEqual([listedOne.starred, listedOne.chapter, listedOne.items], [true, "Big pots", ["red lentils"]]);
assert.ok(!Object.hasOwn(listedOne, "note") && !Object.hasOwn(listedOne, "recipe"), "The contents list no note and no method");
const whole = await fetch(appUrl("/api/recipes?all=1"), { headers: { Connection: "close", Cookie: a } });
assert.equal(whole.status, 200);
assert.deepEqual((await whole.json()).recipes, [{ id: saved.data.id, savedAt, starred: true, chapter: "Big pots", note: "Less salt.", recipe: recipe() }]);
assert.equal((await fetch(appUrl("/api/recipes?all=1"), { headers: { Connection: "close" } })).status, 401);
assert.deepEqual((await (await fetch(appUrl("/api/recipes?all=1"), { headers: { Connection: "close", Cookie: b } })).json()).recipes, [], "Another account's whole book is its own");
// Changing the recipe keeps its place in the book; saving it again finds it, marks and all.
assert.equal((await api("PUT", a, changed, saved.data.id)).status, 200);
assert.deepEqual((await api("GET", a, undefined, saved.data.id)).data.chapter, "Big pots");
assert.equal((await api("PUT", a, recipe(), saved.data.id)).status, 200);
assert.equal((await api("POST", a, recipe())).data.id, saved.data.id);
assert.deepEqual((await patch(a, { starred: false, chapter: "", note: "" }, saved.data.id)).data, { starred: false, chapter: "", note: "" });
// Written by hand in the recipe book: no nutrition estimate, and it reads back as written. Removed after, for the cap below.
const handWritten = recipe("Hand-written supper");
delete handWritten.nutrition;
const written = await api("POST", a, handWritten);
assert.equal(written.status, 201, JSON.stringify(written.data));
assert.deepEqual((await api("GET", a, undefined, written.data.id)).data.recipe, handWritten);
assert.equal((await api("DELETE", a, undefined, written.data.id)).status, 200);
assert.equal((await api("POST", a, { ...recipe(), ownerId: "another-owner" })).status, 422);
assert.equal((await api("POST", a, { ...recipe(), servings: 0 })).status, 422);
assert.equal((await api("POST", a, "{")).status, 400);
assert.equal((await api("POST", a, "x".repeat(17000))).status, 413);
assert.equal((await api("POST", a)).status, 415);
assert.equal((await api("GET", a, undefined, "invalid-id")).status, 404);
for (let i = 1; i < 99; i++) assert.equal((await api("POST", a, recipe(`Saved supper ${i}`))).status, 201);
const contenders = await Promise.all(Array.from({ length: 8 }, (_, i) => api("POST", a, recipe(`Final slot ${i}`))));
assert.equal(contenders.filter(r => r.status === 201).length, 1, "Exactly one concurrent save can claim the final slot");
assert.ok(contenders.every(r => r.status === 201 || r.status === 409));
const full = await api("GET", a);
assert.equal(full.data.recipes.length, 100);
assert.ok(full.data.recipes.every(r => !Object.hasOwn(r, "recipe")), "List returns summaries");
assert.equal((await api("POST", a, recipe())).status, 200, "Duplicate succeeds even at the cap");
assert.equal((await api("POST", a, recipe("One too many"))).status, 409);
assert.equal((await api("POST", b, recipe())).status, 201, "The other account has its own independent cap");
assert.equal((await api("DELETE", a, undefined, saved.data.id)).status, 200);
assert.equal((await api("GET", a, undefined, saved.data.id)).status, 404);
assert.equal((await api("GET", a)).data.recipes.length, 99);
assert.equal((await api("GET", b)).data.recipes.length, 1);
// Foreign origin last: local Wrangler may reconnect after this deliberately rejected request.
assert.equal((await patch(a, { starred: true }, saved.data.id, { Origin: "https://other.example" })).status, 403);
assert.equal((await api("POST", a, recipe(), undefined, { Origin: "https://other.example" })).status, 403);
console.log("Recipe book integration passed: auth, owner isolation, strict input/body validation, persistence, deduplication, changes in place, stars, chapters and notes, the whole book in full, recipes written by hand, atomic 100-recipe cap, independent collections and removal.");
