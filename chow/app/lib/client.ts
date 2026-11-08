import type { Action, Bootstrap, DinnerRecipe, Message, SavedRecipe, SavedRecipeSummary } from "./types";
import { withBase } from "./base-path";
export async function loadChow(invite?: string): Promise<Bootstrap> {
  // Always asked of the server, with the ETag of the last answer: an idle poll comes back 304 and the browser serves its copy.
  const res = await fetch(withBase("/api/chow") + (invite ? "?invite=" + encodeURIComponent(invite) : ""), { cache: "no-cache" });
  const data = await res.json() as Bootstrap & { error?: string };
  if (!res.ok) throw new Error(data.error || "Chow couldn't load. Try again.");
  return data;
}
/** `nudged`: how many households a cook's "meal.remind" reached. */
export async function mutate(action: Action, data: Record<string, unknown>): Promise<{ ok: true; groupId?: string; nudged?: number }> {
  const res = await fetch(withBase("/api/chow"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...data }) });
  const value = await res.json() as { ok: true; groupId?: string; nudged?: number; error?: string };
  if (!res.ok) throw new Error(value.error || "That change couldn't be saved. Please retry.");
  return value;
}
/** A group's messages before `before`, oldest first, and whether there are more before those (see app/api/messages). */
export async function olderMessages(groupId: string, before: { at: number; id: string }): Promise<{ messages: Message[]; more: boolean }> {
  const q = new URLSearchParams({ groupId, beforeAt: String(before.at), beforeId: before.id });
  const res = await fetch(withBase("/api/messages") + "?" + q, { cache: "no-store" });
  const data = await res.json().catch(() => ({})) as { messages?: Message[]; more?: boolean; error?: string };
  if (!res.ok || !data.messages) throw new Error(data.error || "Earlier messages couldn’t be loaded. Please try again.");
  return { messages: data.messages, more: !!data.more };
}
/** Records that the signed-in account has read `groupId`'s chat up to `at`, for every device (see app/api/messages). Quietly: a dot is not worth an error. */
export async function markChatSeen(groupId: string, at: number): Promise<void> {
  try {
    await fetch(withBase("/api/messages"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ groupId, at }), keepalive: true });
  } catch { /* the next load says where it stands */ }
}
export async function searchAreas(query: string): Promise<{ label: string; lat: number; lng: number }[]> {
  const res = await fetch(withBase("/api/areas") + "?q=" + encodeURIComponent(query));
  const data = await res.json() as { results: { label: string; lat: number; lng: number }[]; error?: string };
  if (!res.ok) throw new Error(data.error || "Area search is unavailable. You can still move the map.");
  return data.results;
}
/**
 * A recipe planned with Claude: only the brief, portions and time go up. For a dinner's form, with its group, whose food
 * needs the server adds itself. For My recipes, with no group, so none are.
 */
export async function planRecipe(input: { groupId?: string; brief: string; portions: number; minutes: number }): Promise<DinnerRecipe> {
  const res = await fetch(withBase("/api/recipe"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  const data = await res.json().catch(() => ({})) as { recipe?: DinnerRecipe; error?: string };
  if (!res.ok || !data.recipe) throw Object.assign(new Error(data.error || "Recipe planning isn’t available right now."), { status: res.status });
  return data.recipe;
}
/* ---------- My recipes: the signed-in account's own collection, never tied to a dinner ---------- */
// Lists of saved recipes on screen. Saving, changing or removing one anywhere tells each of them to catch up.
const recipeLists = new Set<() => void>();
export function watchSavedRecipes(reload: () => void): () => void {
  recipeLists.add(reload);
  return () => { recipeLists.delete(reload); };
}
const recipesChanged = () => recipeLists.forEach((reload) => reload());
async function libraryCall<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { cache: "no-store", ...init });
  const data = await res.json().catch(() => ({})) as T & { error?: string; code?: string };
  if (!res.ok) throw Object.assign(new Error(data.error || "Your recipes couldn’t be loaded. Please try again."), { status: res.status, code: data.code });
  return data;
}
export const listSavedRecipes = () => libraryCall<{ recipes: SavedRecipeSummary[] }>(withBase("/api/recipes"));
// One that's gone, say removed on another device, leaves every list too.
export const getSavedRecipe = (id: string) => libraryCall<SavedRecipe>(withBase("/api/recipes") + `?id=${encodeURIComponent(id)}`).catch((e: unknown) => {
  if ((e as { status?: number }).status === 404) recipesChanged();
  throw e;
});
export const saveRecipeToLibrary = (recipe: DinnerRecipe) => libraryCall<{ id: string; savedAt: number; duplicate: boolean }>(withBase("/api/recipes"), {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(recipe),
}).finally(recipesChanged);
export const updateSavedRecipe = (id: string, recipe: DinnerRecipe) => libraryCall<{ id: string; savedAt: number }>(withBase("/api/recipes") + `?id=${encodeURIComponent(id)}`, {
  method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(recipe),
}).finally(recipesChanged);
export const removeSavedRecipe = (id: string) => libraryCall<{ ok: true }>(withBase("/api/recipes") + `?id=${encodeURIComponent(id)}`, { method: "DELETE" }).finally(recipesChanged);

export function monday(date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  return localDate(d);
}
export function localDate(d: Date): string { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }
export function datePlus(day: string, n: number): string { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate()+n); return localDate(d); }
