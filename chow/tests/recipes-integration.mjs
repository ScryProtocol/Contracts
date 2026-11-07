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
// Written by hand in My recipes: no nutrition estimate, and it reads back as written. Removed after, for the cap below.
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
assert.equal((await api("POST", a, recipe(), undefined, { Origin: "https://other.example" })).status, 403);
console.log("Recipe library integration passed: auth, owner isolation, strict input/body validation, persistence, deduplication, changes in place, recipes written by hand, atomic 100-recipe cap, independent collections and removal.");
