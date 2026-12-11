import type { Action, Bootstrap, DinnerRecipe, Message, PlusTier, PlusView, RecipeMark, SavedRecipe, SavedRecipeSummary } from "./types";
import type { ReportKind, ReportReason } from "./words";
import { withBase } from "./base-path";
export async function loadChow(invite?: string): Promise<Bootstrap> {
  // Always asked of the server, with the ETag of the last answer: an idle poll comes back 304 and the browser serves its copy.
  const res = await fetch(withBase("/api/chow") + (invite ? "?invite=" + encodeURIComponent(invite) : ""), { cache: "no-cache" });
  const data = await res.json() as Bootstrap & { error?: string };
  if (!res.ok) throw new Error(data.error || "Chow couldn't load. Try again.");
  return data;
}
/**
 * `nudged`: how many households a cook's "meal.remind" reached. A dinner's score ("meal.rate") goes to a route of its
 * own (see app/api/ratings), which keeps scores out of the group; what the group is then shown comes with the next load.
 */
export async function mutate(action: Action, data: Record<string, unknown>): Promise<{ ok: true; groupId?: string; nudged?: number }> {
  const score = action === "meal.rate";
  const res = await fetch(withBase(score ? "/api/ratings" : "/api/chow"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(score ? data : { action, ...data }) });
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
/**
 * Tells whoever runs chow that something is wrong (see app/api/reports): a group, a household in one (`targetId`, its
 * account) or a message in its chat (`targetId`, the message's id). `invite`: the code an unlisted group's page was
 * opened with. Nobody in the group is told. A failure carries its `status`: 401 means nobody is signed in.
 */
export async function sendReport(report: { kind: ReportKind; groupId: string; targetId?: string; invite?: string; reason: ReportReason; note?: string }): Promise<void> {
  const res = await fetch(withBase("/api/reports"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report) });
  const data = await res.json().catch(() => ({})) as { error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error || "Your report didn’t go. Please try again."), { status: res.status });
}
export async function searchAreas(query: string): Promise<{ label: string; lat: number; lng: number }[]> {
  const res = await fetch(withBase("/api/areas") + "?q=" + encodeURIComponent(query));
  const data = await res.json() as { results: { label: string; lat: number; lng: number }[]; error?: string };
  if (!res.ok) throw new Error(data.error || "Area search is unavailable. You can still move the map.");
  return data.results;
}
/**
 * A recipe planned with Claude: only the brief, portions and time go up. For a dinner's form, with its group, whose food
 * needs the server adds itself. For the recipe book, with no group, so none are.
 */
export async function planRecipe(input: { groupId?: string; brief: string; portions: number; minutes: number; avoid?: string[] }): Promise<DinnerRecipe> {
  const res = await fetch(withBase("/api/recipe"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  const data = await res.json().catch(() => ({})) as { recipe?: DinnerRecipe; error?: string };
  if (!res.ok || !data.recipe) throw Object.assign(new Error(data.error || "Recipe planning isn’t available right now."), { status: res.status });
  return data.recipe;
}
/* ---------- the recipe book: the signed-in account's own collection, never tied to a dinner ---------- */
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
/** Marks a recipe's place in the book: its star, its chapter ("" for none) or the cook's note. What isn't sent stays. Answers as it's now marked. */
export const markSavedRecipe = (id: string, mark: Partial<RecipeMark>) => libraryCall<RecipeMark>(withBase("/api/recipes") + `?id=${encodeURIComponent(id)}`, {
  method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mark),
}).finally(recipesChanged);
/** Every recipe in the book in full, newest first: for printing the whole book. */
export const loadWholeBook = () => libraryCall<{ recipes: SavedRecipe[] }>(withBase("/api/recipes") + "?all=1");

/* ---------- chow+ and chow host: chow's own subscriptions, paid for and managed on Stripe's pages (see app/api/plus) ---------- */
async function plusCall<T>(action: "checkout" | "portal" | "sync", tier?: PlusTier): Promise<T> {
  const res = await fetch(withBase("/api/plus"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...(tier ? { tier } : {}) }) });
  const data = await res.json().catch(() => ({})) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error || "That didn’t work. Please try again."), { status: res.status });
  return data;
}
/**
 * Leaves for one of Stripe's own pages: Checkout to start `tier` (chow+ or chow host), or the portal to look after what
 * is there. Stripe sends the browser back to chow with `?plus=done` or `?plus=back` (see takePlusReturn). Resolves as
 * the browser sets off. `leave`: how it goes, for a test to stand in for.
 */
export async function goPlus(action: "checkout" | "portal", tier?: PlusTier, leave: (url: string) => void = (url) => window.location.assign(url)): Promise<void> {
  const { url } = await plusCall<{ url?: string }>(action, action === "checkout" ? tier : undefined);
  if (!url) throw new Error("That didn’t work. Please try again.");
  leave(url);
}
/** Has chow ask Stripe how this account's subscription stands now, and says what it found. */
export const syncPlus = () => plusCall<{ ok: true; plus?: PlusView }>("sync");
/**
 * Back from Stripe's pages: "done" after paying at Checkout, "back" after leaving it or the portal; null on any other
 * arrival. The mark is taken out of the address as it is read, so reloading the page doesn't come back a second time.
 */
export function takePlusReturn(): "done" | "back" | null {
  const url = new URL(window.location.href);
  const mark = url.searchParams.get("plus");
  if (mark !== "done" && mark !== "back") return null;
  url.searchParams.delete("plus");
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  return mark;
}
/**
 * The choice a group's owner was making when they left for Checkout because it needed chow host (see PlusGate in
 * components/plus): pricing a group's spots, as they make it or change it, letting a household in with a paid spot, or
 * taking one themselves, with the fields it was about to send. Paying finishes the tap: back from Checkout with chow host
 * on, it is sent for them (see app/chow-client.tsx). Nothing is ever kept for chow+: a recipe is planned again by hand.
 */
export type PlusThen = { action: "group.create" | "group.update" | "request.approve" | "member.joining" | "member.spot" | "week.cover"; fields: Record<string, unknown> };
const PLUS_THEN_KEY = "chow.plus.then";
const PLUS_THEN_ACTIONS: readonly string[] = ["group.create", "group.update", "request.approve", "member.joining", "member.spot", "week.cover"];
/** How long a choice waits for its payment: past that, they make it again themselves. */
const PLUS_THEN_MS = 30 * 60 * 1000;
/**
 * Keeps `then` for the way back from Checkout, in this tab only. With none, drops whatever was kept, so a choice left
 * behind is never made later.
 */
export function stashPlusThen(then?: PlusThen): void {
  try {
    if (then) sessionStorage.setItem(PLUS_THEN_KEY, JSON.stringify({ ...then, at: Date.now() }));
    else sessionStorage.removeItem(PLUS_THEN_KEY);
  } catch { /* storage unavailable: paying still works, and the choice is theirs to make again */ }
}
/**
 * The choice kept for the way back, read once: it is gone as it is read, whatever it was. Null with nothing kept, with
 * anything but one of the ways an owner's change waits on chow host, or once it is half an hour old.
 */
export function takePlusThen(now = Date.now()): PlusThen | null {
  try {
    const raw = sessionStorage.getItem(PLUS_THEN_KEY);
    sessionStorage.removeItem(PLUS_THEN_KEY);
    const kept = raw ? JSON.parse(raw) as { action?: unknown; fields?: unknown; at?: unknown } | null : null;
    if (!kept || typeof kept.action !== "string" || !PLUS_THEN_ACTIONS.includes(kept.action)) return null;
    if (!kept.fields || typeof kept.fields !== "object" || Array.isArray(kept.fields)) return null;
    if (typeof kept.at !== "number" || now - kept.at >= PLUS_THEN_MS) return null;
    return { action: kept.action as PlusThen["action"], fields: kept.fields as Record<string, unknown> };
  } catch { return null; }
}

export function monday(date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  return localDate(d);
}
export function localDate(d: Date): string { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }
export function datePlus(day: string, n: number): string { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate()+n); return localDate(d); }
