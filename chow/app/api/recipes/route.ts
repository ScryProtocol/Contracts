import { env } from "cloudflare:workers";
import { getChowUser } from "../../lib/chow-auth";
import {
  RecipeLibraryError, SAVE_BODY_LIMIT, checkJson, checkSameOrigin, getRecipe, isRecipeId, listRecipes, markRecipe, readJsonBody, removeRecipe,
  saveRecipe, updateRecipe, wholeBook,
} from "../../lib/saved-recipes";
import { reportFailure, withRef } from "../../lib/report";

const db = () => env.DB as D1Database;
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });

// Every route works on the signed-in account only. Its id comes from the session, never from the request.
async function signedIn(request: Request) {
  const user = await getChowUser(request);
  if (!user) throw new RecipeLibraryError(401, "signed_out", "Sign in to see your recipes.");
  return user;
}

const NOT_FOUND = () => new RecipeLibraryError(404, "not_found", "That recipe isn’t in your recipe book.");
function recipeId(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!isRecipeId(id)) throw NOT_FOUND();
  return id;
}

/**
 * GET: the account's recipes as summaries, one in full with `?id=`, or every one in full with `?all=1` (the whole book,
 * for printing it). Another account's id is a 404.
 */
export async function GET(request: Request) {
  try {
    const user = await signedIn(request);
    const asked = new URL(request.url).searchParams;
    if (!asked.has("id")) return json({ recipes: asked.get("all") === "1" ? await wholeBook(db(), user.userId) : await listRecipes(db(), user.userId) });
    const saved = await getRecipe(db(), user.userId, recipeId(request));
    if (!saved) throw NOT_FOUND();
    return json(saved);
  } catch (e) { return failure(e); }
}

/** POST: saves a recipe as the body (a DinnerRecipe). 201 when new, 200 when it was already saved. */
export async function POST(request: Request) {
  try {
    checkSameOrigin(request);
    checkJson(request);
    const user = await signedIn(request);
    const saved = await saveRecipe(db(), user.userId, await readJsonBody(request, SAVE_BODY_LIMIT));
    return json(saved, saved.duplicate ? 200 : 201);
  } catch (e) { return failure(e); }
}

/** PUT: saves changes over one of the account's recipes with `?id=`, the body the whole changed recipe. Dinners keep their own copy. */
export async function PUT(request: Request) {
  try {
    checkSameOrigin(request);
    checkJson(request);
    const user = await signedIn(request);
    const id = recipeId(request);
    const saved = await updateRecipe(db(), user.userId, id, await readJsonBody(request, SAVE_BODY_LIMIT));
    if (!saved) throw NOT_FOUND();
    return json(saved);
  } catch (e) { return failure(e); }
}

/**
 * PATCH: marks one of the account's recipes with `?id=`: the body any of `starred`, `chapter` and `note`, its place in
 * the book. The recipe itself doesn't change, nor when it was saved. Answers with the recipe as it's now marked.
 */
export async function PATCH(request: Request) {
  try {
    checkSameOrigin(request);
    checkJson(request);
    const user = await signedIn(request);
    const id = recipeId(request);
    const mark = await markRecipe(db(), user.userId, id, await readJsonBody(request, SAVE_BODY_LIMIT));
    if (!mark) throw NOT_FOUND();
    return json(mark);
  } catch (e) { return failure(e); }
}

/** DELETE: removes one of the account's recipes with `?id=`. Dinners that used it keep their own copy. */
export async function DELETE(request: Request) {
  try {
    checkSameOrigin(request);
    const user = await signedIn(request);
    if (!await removeRecipe(db(), user.userId, recipeId(request))) throw NOT_FOUND();
    return json({ ok: true });
  } catch (e) { return failure(e); }
}

function failure(e: unknown) {
  if (e instanceof RecipeLibraryError) return json({ error: e.message, code: e.code }, e.status);
  const ref = reportFailure("api/recipes", e);
  return json({ error: withRef("Your recipes couldn’t be loaded or saved just now. Please try again.", ref), code: "server", ref }, 500);
}
