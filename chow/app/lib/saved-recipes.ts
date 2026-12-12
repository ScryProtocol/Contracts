import { z } from "zod";
import { recipeSchema } from "./recipe.ts";
import { BOOK_LIMITS, chapterName } from "./recipe-book.ts";
import type { DinnerRecipe, RecipeMark, SavedRecipe, SavedRecipeSummary } from "./types";

import { requestOrigin } from "./origin.ts";
import { readBody } from "./request-body.ts";
/**
 * The recipe book: one signed-in account's saved recipes, kept in the saved_recipes table. Plain module (no Cloudflare
 * imports) so the owner-scoped queries and the cap run under node:test. Every query takes the owner from the session,
 * never from the request body. A recipe's place in the book (its star, chapter and note, see ./recipe-book.ts) is kept
 * in columns of its own beside the recipe's text.
 */

/** Most recipes one account keeps. Enforced inside the INSERT of each save, so concurrent saves can't go past it. */
export const SAVED_RECIPE_LIMIT = 100;
/** A whole recipe is at most about 9 KB (see RECIPE_LIMITS in recipe.ts), so 16 KB leaves room for the JSON around it. */
export const SAVE_BODY_LIMIT = 16 * 1024;
const FINGERPRINT_PREFIX = "chow-recipe-v1\n";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An error with the HTTP status and a short code the screens can rely on. The message is safe to show. */
export class RecipeLibraryError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * The stored form of a recipe: fixed key order, so the same recipe always gives the same text and fingerprint. One
 * written by hand has no nutrition, and its text leaves the key out, so a planned recipe's text is as it always was.
 */
export function canonicalRecipe(r: DinnerRecipe): string {
  const n = r.nutrition;
  return JSON.stringify({
    name: r.name, servings: r.servings, prepMinutes: r.prepMinutes, cookMinutes: r.cookMinutes,
    ingredients: r.ingredients.map(i => ({ quantity: i.quantity, item: i.item })),
    steps: r.steps, allergens: r.allergens,
    nutrition: n && { kcal: n.kcal, proteinG: n.proteinG, carbsG: n.carbsG, fatG: n.fatG, fiberG: n.fiberG, sodiumMg: n.sodiumMg },
  });
}

/** SHA-256 (hex) of the canonical recipe. Computed on the server only, from the validated recipe. */
export async function fingerprintOf(canonical: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(FINGERPRINT_PREFIX + canonical));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export function isRecipeId(value: string): boolean {
  return UUID.test(value);
}

type Row = { id: string; data: string; savedAt: number; starred: number; chapter: string; note: string };
const COLUMNS = "id, data, saved_at AS savedAt, starred, chapter, note";

/** The stored text, read back through the same strict schema as a save. Anything that doesn't pass is not shown. */
function readStored(data: string): DinnerRecipe | null {
  let value: unknown;
  try { value = JSON.parse(data); } catch { return null; }
  const parsed = recipeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * A recipe as the book's contents list it: what it takes at a glance, where it sits, and its ingredients' names and the
 * allergens it names, to search by and to leave out by (see ./recipe-read.ts).
 */
function summaryOf(row: Row, r: DinnerRecipe): SavedRecipeSummary {
  return {
    id: row.id, name: r.name, servings: r.servings, prepMinutes: r.prepMinutes, cookMinutes: r.cookMinutes, savedAt: row.savedAt,
    starred: !!row.starred, chapter: row.chapter, items: r.ingredients.map(i => i.item), allergens: r.allergens,
  };
}
const savedOf = (row: Row, recipe: DinnerRecipe): SavedRecipe =>
  ({ id: row.id, savedAt: row.savedAt, starred: !!row.starred, chapter: row.chapter, note: row.note, recipe });

const ownRows = async (db: D1Database, ownerId: string) => (await db.prepare(
  `SELECT ${COLUMNS} FROM saved_recipes WHERE owner_id=?1 ORDER BY saved_at DESC, id DESC`,
).bind(ownerId).all<Row>()).results;

/** The signed-in account's recipes, newest first, as summaries. Only this owner's rows are read. */
export async function listRecipes(db: D1Database, ownerId: string): Promise<SavedRecipeSummary[]> {
  const out: SavedRecipeSummary[] = [];
  for (const row of await ownRows(db, ownerId)) {
    const r = readStored(row.data);
    if (r) out.push(summaryOf(row, r));
  }
  return out;
}

/**
 * The whole book, every recipe in full, newest first: for printing it. At most SAVED_RECIPE_LIMIT recipes of about
 * 9 KB each. Only this owner's rows are read, and one that can't be read is left out, as the list leaves it out.
 */
export async function wholeBook(db: D1Database, ownerId: string): Promise<SavedRecipe[]> {
  const out: SavedRecipe[] = [];
  for (const row of await ownRows(db, ownerId)) {
    const r = readStored(row.data);
    if (r) out.push(savedOf(row, r));
  }
  return out;
}

/** One of this owner's recipes in full, or null. Another owner's id reads as null, the same as an unknown one. */
export async function getRecipe(db: D1Database, ownerId: string, id: string): Promise<SavedRecipe | null> {
  const row = await db.prepare(
    `SELECT ${COLUMNS} FROM saved_recipes WHERE id=?1 AND owner_id=?2`,
  ).bind(id, ownerId).first<Row>();
  if (!row) return null;
  const recipe = readStored(row.data);
  if (!recipe) throw new RecipeLibraryError(500, "unreadable", "This saved recipe can’t be read. Remove it and save it again.");
  return savedOf(row, recipe);
}

/**
 * Saves a recipe to the owner's collection. Equal recipes are saved once: a repeat returns the saved record with
 * `duplicate: true`, even when the collection is full. The cap and the insert are one statement, so no two saves can
 * both take the last place. When nothing was inserted, the existing row is read back: a duplicate (kept), or else full.
 */
export async function saveRecipe(
  db: D1Database, ownerId: string, input: unknown, now = Date.now(), id = crypto.randomUUID(),
): Promise<{ id: string; savedAt: number; duplicate: boolean }> {
  const parsed = recipeSchema.safeParse(input);
  if (!parsed.success) throw new RecipeLibraryError(422, "invalid", "That recipe isn’t in the right format. Plan it again and save it.");
  const canonical = canonicalRecipe(parsed.data);
  const fingerprint = await fingerprintOf(canonical);
  const result = await db.prepare(`INSERT INTO saved_recipes (id, owner_id, fingerprint, data, saved_at)
    SELECT ?1, ?2, ?3, ?4, ?5
    WHERE (SELECT COUNT(*) FROM saved_recipes WHERE owner_id=?2) < ?6
    ON CONFLICT (owner_id, fingerprint) DO NOTHING`)
    .bind(id, ownerId, fingerprint, canonical, now, SAVED_RECIPE_LIMIT).run();
  if (result.meta.changes === 1) return { id, savedAt: now, duplicate: false };

  const existing = await db.prepare("SELECT id, saved_at AS savedAt FROM saved_recipes WHERE owner_id=?1 AND fingerprint=?2")
    .bind(ownerId, fingerprint).first<{ id: string; savedAt: number }>();
  if (existing) return { id: existing.id, savedAt: existing.savedAt, duplicate: true };
  throw new RecipeLibraryError(409, "full", `Your recipe book is full (${SAVED_RECIPE_LIMIT} recipes). Remove one to save another.`);
}

/**
 * Saves changes over one of the owner's recipes: the same id, with the changed recipe's text, fingerprint and time. It
 * can't become a copy of another of their recipes: that check and the change are one statement. Null when there's no
 * such recipe of theirs. Dinners keep their own copy of a recipe, so they aren't touched.
 */
export async function updateRecipe(
  db: D1Database, ownerId: string, id: string, input: unknown, now = Date.now(),
): Promise<{ id: string; savedAt: number } | null> {
  const parsed = recipeSchema.safeParse(input);
  if (!parsed.success) throw new RecipeLibraryError(422, "invalid", "That recipe isn’t in the right format. Check your changes and save again.");
  const canonical = canonicalRecipe(parsed.data);
  const fingerprint = await fingerprintOf(canonical);
  const result = await db.prepare(`UPDATE saved_recipes SET fingerprint=?3, data=?4, saved_at=?5
    WHERE id=?1 AND owner_id=?2
    AND NOT EXISTS (SELECT 1 FROM saved_recipes WHERE owner_id=?2 AND fingerprint=?3 AND id<>?1)`)
    .bind(id, ownerId, fingerprint, canonical, now).run();
  if (result.meta.changes === 1) return { id, savedAt: now };

  const mine = await db.prepare("SELECT id FROM saved_recipes WHERE id=?1 AND owner_id=?2").bind(id, ownerId).first<{ id: string }>();
  if (!mine) return null;
  throw new RecipeLibraryError(409, "duplicate", "You already have a recipe just like this in your recipe book.");
}

/**
 * What marking a recipe may send: any of its star, its chapter ("" takes it out of one) and the cook's note ("" clears
 * it), and at least one of them. Strict: nothing else, and never the recipe itself, which PUT changes.
 */
export const markInput = z.object({
  starred: z.boolean().optional(),
  chapter: z.string().max(BOOK_LIMITS.chapter * 4).transform(chapterName).pipe(z.string().max(BOOK_LIMITS.chapter)).optional(),
  note: z.string().trim().max(BOOK_LIMITS.note).optional(),
}).strict().refine(m => m.starred !== undefined || m.chapter !== undefined || m.note !== undefined);

/**
 * Marks one of the owner's recipes: stars it or not, files it under a chapter, or keeps the cook's note on it. What
 * isn't sent stays as it was. The recipe itself, its fingerprint and when it was saved don't change, so it keeps its
 * place among the newest. Comes back as the recipe is now marked; null when there's no such recipe of theirs.
 */
export async function markRecipe(db: D1Database, ownerId: string, id: string, input: unknown): Promise<RecipeMark | null> {
  const parsed = markInput.safeParse(input);
  if (!parsed.success) {
    throw new RecipeLibraryError(422, "invalid", `Send a star, a chapter of up to ${BOOK_LIMITS.chapter} characters or a note of up to ${BOOK_LIMITS.note}.`);
  }
  const { starred, chapter, note } = parsed.data;
  const result = await db.prepare(`UPDATE saved_recipes SET starred=COALESCE(?3, starred), chapter=COALESCE(?4, chapter), note=COALESCE(?5, note)
    WHERE id=?1 AND owner_id=?2`)
    .bind(id, ownerId, starred === undefined ? null : Number(starred), chapter ?? null, note ?? null).run();
  if (result.meta.changes !== 1) return null;
  const row = await db.prepare("SELECT starred, chapter, note FROM saved_recipes WHERE id=?1 AND owner_id=?2")
    .bind(id, ownerId).first<Pick<Row, "starred" | "chapter" | "note">>();
  return row ? { starred: !!row.starred, chapter: row.chapter, note: row.note } : null;
}

/** Removes one of this owner's recipes, with its place in the book. Dinners keep their own copy of a recipe, so they aren't touched. */
export async function removeRecipe(db: D1Database, ownerId: string, id: string): Promise<boolean> {
  const result = await db.prepare("DELETE FROM saved_recipes WHERE id=?1 AND owner_id=?2").bind(id, ownerId).run();
  return result.meta.changes === 1;
}

/* ---------- the request, checked before anything is read or written ---------- */

/** Same-origin only: the browser sends Origin on this page's own writes, and never from another site. */
export function checkSameOrigin(request: Request) {
  if (request.headers.get("Origin") !== requestOrigin(request)) {
    throw new RecipeLibraryError(403, "origin", "Open Chow in its own tab and try again.");
  }
}

export function checkJson(request: Request) {
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) throw new RecipeLibraryError(415, "content_type", "Send JSON.");
}

/**
 * The body as JSON. It's read as a stream and cut off once it passes `max` bytes, so a large body is never held whole,
 * whether or not it declared a length.
 */
export async function readJsonBody(request: Request, max = SAVE_BODY_LIMIT): Promise<unknown> {
  const text = await readBody(request, max, () => new RecipeLibraryError(413, "too_large", "That recipe is too large to save."));
  if (text === null) throw new RecipeLibraryError(400, "empty", "Send the recipe to save.");
  try { return JSON.parse(text); } catch { throw new RecipeLibraryError(400, "invalid_json", "That isn’t valid JSON."); }
}
