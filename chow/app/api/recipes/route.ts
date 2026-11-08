import { env } from "cloudflare:workers";
import { getChowUser } from "../../lib/chow-auth";
import {
  RecipeLibraryError, SAVE_BODY_LIMIT, checkJson, checkSameOrigin, getRecipe, isRecipeId, listRecipes, readJsonBody, removeRecipe, saveRecipe,
  updateRecipe,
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

const NOT_FOUND = () => new RecipeLibraryError(404, "not_found", "That recipe isn’t in My recipes.");
function recipeId(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!isRecipeId(id)) throw NOT_FOUND();
  return id;
}

/** GET: the account's recipes as summaries, or one in full with `?id=`. Another account's id is a 404. */
export async function GET(request: Request) {
  try {
    const user = await signedIn(request);
    if (!new URL(request.url).searchParams.has("id")) return json({ recipes: await listRecipes(db(), user.userId) });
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
