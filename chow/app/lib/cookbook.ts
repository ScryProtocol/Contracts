import type { DinnerRecipe, FoodStyle, SavedRecipe, SavedRecipeSummary } from "./types";
import type { CookbookEntry, Cuisine } from "./cookbook/entry.ts";

/**
 * The chow cookbook: recipes that come with chow, for anyone to cook from, put on a dinner or add to their own recipe
 * book. Nothing of it is on the server: adding one saves a copy like any other recipe (POST /api/recipes), which is
 * then the cook's own to change. Each is written for four, names its allergens in the words of the 14, and has no
 * nutrition estimate, so a dinner that uses one never reads as planned with AI. Every cuisine has eight dinners and a
 * dessert, which the contents find by the kind of dish its name says it is. The recipes themselves are under
 * ./cookbook/, in a part of the app fetched only when the cookbook is opened: this module is the little that's needed
 * before then.
 */
export type CookbookRecipe = { id: string; cuisine: Cuisine; style: FoodStyle; recipe: DinnerRecipe };

/** Ids no saved recipe can have (those are UUIDs): "chow:red-lentil-dal". */
export const COOKBOOK_PREFIX = "chow:";
export const isCookbookId = (id: string) => id.startsWith(COOKBOOK_PREFIX);

const slug = (name: string) => name.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** The cookbook's recipes, each with an id made from its name. */
export const cookbookOf = (entries: CookbookEntry[]): CookbookRecipe[] => entries.map((e) => ({ id: COOKBOOK_PREFIX + slug(e.recipe.name), ...e }));

let loading: Promise<CookbookRecipe[]> | undefined;
/** The whole cookbook, fetched the first time it's asked for and kept. A fetch that fails is tried again the next time. */
export function loadCookbook(): Promise<CookbookRecipe[]> {
  loading ??= import("./cookbook/all.ts").then((m) => cookbookOf(m.ENTRIES)).catch((e: unknown) => { loading = undefined; throw e; });
  return loading;
}

/** A cookbook recipe as a book's contents list one: its cuisine is its chapter. Never starred, and saved at no time. */
export const cookbookSummary = (c: CookbookRecipe): SavedRecipeSummary => ({
  id: c.id, name: c.recipe.name, servings: c.recipe.servings, prepMinutes: c.recipe.prepMinutes, cookMinutes: c.recipe.cookMinutes, savedAt: 0,
  starred: false, chapter: c.cuisine, items: c.recipe.ingredients.map((i) => i.item), allergens: c.recipe.allergens,
});
/** A cookbook recipe as a page of a book holds one. */
export const cookbookPage = (c: CookbookRecipe): SavedRecipe => ({ id: c.id, savedAt: 0, starred: false, chapter: c.cuisine, note: "", recipe: c.recipe });
