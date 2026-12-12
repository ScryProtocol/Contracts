import type { DinnerRecipe, FoodStyle, SavedRecipeSummary } from "./types";
import { dishKind, type DishKind } from "./recipe-kind.ts";
import { avoidList, holdsAvoided, readRecipe, readSearch, suitsStyle } from "./recipe-read.ts";

/**
 * The recipe book: an account's saved recipes read as a book, with a title, chapters, starred pages and an order to
 * turn them in. Plain module (no imports that run), so the rules run under node:test and on the screens alike. What
 * marks a recipe's place in the book (its star, its chapter, the cook's own note) is kept beside the recipe, never in
 * it: a dinner that uses the recipe carries none of it (see app/lib/saved-recipes.ts).
 */

/** The longest a chapter's name and a cook's note on a recipe may be. */
export const BOOK_LIMITS = { chapter: 30, note: 500 };
/** "Quick": on the table within half an hour, preparation and cooking together. */
export const QUICK_MINUTES = 30;

export type BookSort = "newest" | "name" | "quickest";
export const BOOK_SORTS: { value: BookSort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "name", label: "A to Z" },
  { value: "quickest", label: "Quickest" },
];
/**
 * Which pages of the book to show, and in what order within each chapter. `style`: only what suits that way of eating
 * ("" for any). `avoid`: allergens (of the 14, as ALLERGENS words them) and anything else, in lower case, to leave out.
 * `kind`: only that kind of dish, as each recipe's name says it (see ./recipe-kind.ts). `chapter`: only that chapter,
 * which in the chow cookbook is a cuisine. "" for any of either.
 */
export type BookView = { query: string; starred: boolean; quick: boolean; sort: BookSort; style: FoodStyle | ""; avoid: string[]; kind: DishKind | ""; chapter: string };
export const WHOLE_BOOK: BookView = { query: "", starred: false, quick: false, sort: "newest", style: "", avoid: [], kind: "", chapter: "" };
/** The food styles a book can be narrowed to, strictest last: each shows what suits it, so Vegetarian shows vegan dishes too. */
export const BOOK_STYLES: FoodStyle[] = ["pescatarian", "vegetarian", "vegan"];

export const totalMinutes = (r: Pick<SavedRecipeSummary, "prepMinutes" | "cookMinutes">) => r.prepMinutes + r.cookMinutes;

/** "Ada and Jo’s recipe book". With no name to go on, "Your recipe book". */
export function bookTitle(names: string): string {
  const who = names.trim();
  return who ? `${who}’s recipe book` : "Your recipe book";
}

/** Text as a search reads it: lower case, with accents off, so "creme" finds "Crème fraîche". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
/** A chapter's name as chapters are told apart: "Weeknights" and "weeknights " are one chapter. */
export const chapterKey = (name: string) => plain(name.trim().replace(/\s+/g, " "));
/** A chapter's name as it's kept: trimmed, single spaces. */
export const chapterName = (name: string) => name.trim().replace(/\s+/g, " ");

/** The book's chapters, A to Z, each under the name it was first given. Recipes in no chapter give none. */
export function chaptersOf(list: Pick<SavedRecipeSummary, "chapter">[]): string[] {
  const named = new Map<string, string>();
  // The list comes newest first, so the oldest spelling of a name wins by being set last.
  for (const r of list) {
    const key = chapterKey(r.chapter);
    if (key) named.set(key, chapterName(r.chapter));
  }
  return [...named.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/**
 * A kind of dish as a search may ask for it: "soup" finds the harira, which is one and doesn't say so, and "dessert"
 * or "pudding" the tiramisu. Only the kinds a single plain word means: nobody looking for "roast" wants every pie.
 */
const KIND_SAID: Partial<Record<DishKind, string>> = {
  curry: "curry curries", pasta: "pasta", noodles: "noodles", rice: "rice", soup: "soups", stew: "stews", salad: "salads", stirfry: "stir-fry stir-fries stir fry", eggs: "eggs",
  dessert: "desserts puddings sweets afters",
};

/**
 * Whether a recipe answers a search: every word typed is in its name, in one of its ingredients, in its chapter's
 * name or in the kind of dish it is, so "lentil coconut" finds the dal with both, "weeknights" everything filed there
 * and "soup" every soup. Nothing typed finds everything.
 */
export function matchesSearch(r: Pick<SavedRecipeSummary, "name" | "items"> & { chapter?: string }, query: string): boolean {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const kind = dishKind(r);
  const text = plain([r.name, ...r.items, r.chapter ?? "", (kind && KIND_SAID[kind]) || ""].join("\n"));
  return words.every((w) => text.includes(w));
}

/**
 * What a view asks of the book once its search is read too (see readSearch): "curry no nuts" looks for curry and
 * leaves out nuts, as if Free from had been pressed, and "vegan" in a search is the Vegan filter. Of two styles asked
 * for, the stricter: only that suits both.
 */
export function bookAsk(view: BookView): { words: string; style: FoodStyle | ""; avoid: string[] } {
  const typed = readSearch(view.query);
  const style = !typed.style ? view.style : !view.style || suitsStyle(typed.style, view.style) ? typed.style : view.style;
  // The device limit is for storage. Search exclusions must never displace a saved one.
  return { words: typed.words, style, avoid: avoidList([...view.avoid, ...typed.avoid], Infinity) };
}

const BY: Record<BookSort, (a: SavedRecipeSummary, b: SavedRecipeSummary) => number> = {
  newest: (a, b) => b.savedAt - a.savedAt || (a.id < b.id ? 1 : -1),
  name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || b.savedAt - a.savedAt,
  quickest: (a, b) => totalMinutes(a) - totalMinutes(b) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
};

export type BookSection = { chapter: string; recipes: SavedRecipeSummary[] };

/**
 * The book's pages as `view` asks for them, chapter by chapter: chapters A to Z, then the recipes in none, each in the
 * order asked for. A book with no chapters at all is one section with no name. Sections with nothing to show are left out.
 * A food style and things to leave out go by what each recipe names and what its ingredients' names point to (see
 * ./recipe-read.ts): a help in choosing, never a promise, and the screens say so. A kind of dish goes by its name.
 */
export function bookSections(list: SavedRecipeSummary[], view: BookView = WHOLE_BOOK): BookSection[] {
  const ask = bookAsk(view);
  const chapter = chapterKey(view.chapter);
  const shown = list.filter((r) => matchesSearch(r, ask.words) && (!view.starred || r.starred) && (!view.quick || totalMinutes(r) <= QUICK_MINUTES)
    && (!ask.style || suitsStyle(readRecipe(r).style, ask.style)) && !holdsAvoided(r, ask.avoid).length
    && (!view.kind || dishKind(r) === view.kind) && (!chapter || chapterKey(r.chapter) === chapter));
  const sections: BookSection[] = chaptersOf(list).map((chapter) => ({ chapter, recipes: [] }));
  const loose: BookSection = { chapter: "", recipes: [] };
  const byKey = new Map(sections.map((s) => [chapterKey(s.chapter), s]));
  for (const r of shown) (byKey.get(chapterKey(r.chapter)) ?? loose).recipes.push(r);
  return [...sections, loose].filter((s) => s.recipes.length).map((s) => ({ ...s, recipes: [...s.recipes].sort(BY[view.sort]) }));
}

/** The pages in the order they turn: every section's recipes, one after another. */
export const bookPages = (sections: BookSection[]): SavedRecipeSummary[] => sections.flatMap((s) => s.recipes);

/** One of the pages, any of them, for when choosing is the hard part. `chance`: a number from 0 up to 1, as Math.random gives. */
export const anyPage = <T>(pages: readonly T[], chance: () => number = Math.random): T | undefined => pages[Math.floor(chance() * pages.length)];

/** The front of the book, for its card in People: starred recipes first, then the newest, `count` at most. */
export function frontOfBook(list: SavedRecipeSummary[], count: number): SavedRecipeSummary[] {
  return [...list].sort((a, b) => Number(b.starred) - Number(a.starred) || BY.newest(a, b)).slice(0, count);
}

/* ---------- what to leave out, kept on this device ---------- */

type DeviceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const AVOID_KEY = "chow.book.avoid";

/**
 * What this device's books leave out (see BookView.avoid), as it was last set here: an allergy doesn't change between
 * visits, so it's asked once. Only ever on the device, never sent. Anything unreadable is nothing to leave out.
 */
export function readAvoid(storage: DeviceStorage | undefined): string[] {
  try {
    const kept: unknown = JSON.parse(storage?.getItem(AVOID_KEY) || "[]");
    return Array.isArray(kept) ? avoidList(kept.filter((a): a is string => typeof a === "string")) : [];
  } catch { return []; }
}
/** Keeps what to leave out on this device; nothing to leave out forgets it. */
export function saveAvoid(storage: DeviceStorage | undefined, avoid: string[]): void {
  try {
    if (avoid.length) storage?.setItem(AVOID_KEY, JSON.stringify(avoidList(avoid)));
    else storage?.removeItem(AVOID_KEY);
  } catch { /* storage unavailable: it's asked again next time */ }
}

/** "gluten", "gluten or dairy", "gluten, dairy or kiwi": things left out, as a sentence lists them. */
export function orList(items: string[]): string {
  const words = items.map((a) => a.toLowerCase());
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
}

/* ---------- at the stove: the timers a step asks for ---------- */

export type StepTimer = { seconds: number; label: string };

// A number that starts where it seems to: never the tail of "1/2" or "1.5", which would read as another amount.
const NUM = "(?<![\\d/.,])(\\d+(?:\\.\\d+)?)([½¼¾])?";
const HOURS = "(?:hours?|hrs?)";
const MINS = "(?:minutes?|mins?)";
const SECS = "(?:seconds?|secs?)";
// "1 hour 30 minutes", "1 hour and 30 minutes"; then "20–25 minutes" (its lower end); then "1½ hours", "20 minutes",
// "a 30-minute simmer", "45 seconds". One pattern, so a time is read once, by the first way that fits it. The unit
// ends at a word's end, so "3 minced cloves" is no three minutes.
const TIME = new RegExp([
  `${NUM}\\s*${HOURS}\\s*(?:and\\s+)?(\\d+)\\s*${MINS}\\b`,
  `${NUM}\\s*(?:-|–|—|to)\\s*\\d+(?:\\.\\d+)?[\\s-]*(${HOURS}|${MINS}|${SECS})\\b`,
  `${NUM}[\\s-]*(${HOURS}|${MINS}|${SECS})\\b`,
].join("|"), "gi");
const PART: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75 };
const unitSeconds = (unit: string) => (/^h/i.test(unit) ? 3600 : /^m/i.test(unit) ? 60 : 1);
const amount = (whole?: string, part?: string) => Number(whole ?? 0) + (part ? PART[part] ?? 0 : 0);

/** "20 min", "1 hr 30 min", "45 sec": a timer's length as its button says it. */
export function timerLabel(seconds: number): string {
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  return [h ? `${h} hr` : "", m ? `${m} min` : "", s && !h ? `${s} sec` : ""].filter(Boolean).join(" ") || "0 sec";
}

/** Shortest and longest timers worth offering: ten seconds to a day. */
const TIMER_MIN = 10, TIMER_MAX = 24 * 3600;

/**
 * The timers a step of a method asks for, in the order it names them: "Simmer for 20 minutes, then rest 5 minutes"
 * gives 20 min and 5 min. A range offers its lower end, the moment to look in. Each length once, three at most.
 */
export function stepTimers(step: string): StepTimer[] {
  const found: StepTimer[] = [];
  for (const m of step.matchAll(TIME)) {
    let seconds: number;
    if (m[1] !== undefined) seconds = amount(m[1], m[2]) * 3600 + Number(m[3]) * 60;
    else if (m[4] !== undefined) seconds = amount(m[4], m[5]) * unitSeconds(m[6]!);
    else seconds = amount(m[7], m[8]) * unitSeconds(m[9]!);
    seconds = Math.round(seconds);
    if (seconds < TIMER_MIN || seconds > TIMER_MAX || found.some((t) => t.seconds === seconds)) continue;
    found.push({ seconds, label: timerLabel(seconds) });
    if (found.length === 3) break;
  }
  return found;
}

/** What's left on a timer, as a clock: "18:42", or "1:02:03" from an hour up. Never below zero. */
export function clockText(seconds: number): string {
  const left = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60), s = left % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/* ---------- a recipe as words, to send or copy ---------- */

/** A recipe as plain text, for sharing or copying: its name, what it takes, the ingredients, the method and the allergens named. */
export function recipeText(r: DinnerRecipe): string {
  const line = (i: DinnerRecipe["ingredients"][number]) => [i.quantity, i.item].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  return [
    r.name,
    `Serves ${r.servings}. Prep ${r.prepMinutes} min, cook ${r.cookMinutes} min.`,
    "",
    "Ingredients",
    ...r.ingredients.map((i) => `- ${line(i)}`),
    "",
    "Method",
    ...r.steps.map((s, k) => `${k + 1}. ${s}`),
    "",
    r.allergens.length ? `Allergens named: ${r.allergens.join(", ")}` : "No allergens named. Check the ingredients yourself.",
  ].join("\n");
}
