import { CUISINES } from "../app/lib/cookbook/entry.ts";
import { PLAN_LIMITS, aiPlanned, recipeSchema } from "../app/lib/recipe.ts";
import { readRecipe } from "../app/lib/recipe-read.ts";
import { QUICK_MINUTES } from "../app/lib/recipe-book.ts";
import { dishKind } from "../app/lib/recipe-kind.ts";
import { scaleRecipe } from "../app/lib/recipe-scale.ts";
import { ALLERGENS } from "../app/lib/words.ts";

// What the chow cookbook is held to, one recipe at a time and one file at a time. Used by tests/cookbook.test.mjs and by
// scripts/check-cookbook.mjs, which checks a single file while it's being written. Nothing a recipe says of itself is
// taken on trust: its allergens and its food style are read again from its ingredients' own names
// (app/lib/recipe-read.ts), and anything found that the recipe didn't say is a problem here. So a recipe whose
// ingredients point to an allergen has to name it, or name its ingredient more exactly ("tamari", "corn tortillas",
// "vegan Thai green curry paste").

/**
 * The cookbook's files (app/lib/cookbook/<name>.ts) and the chapters each holds. Every file of dinners is sixteen
 * recipes: four chapters of four, or two of eight. The file of desserts has one for every chapter there is.
 */
export const PARTS = {
  "europe": ["Italian", "French", "Spanish", "Greek"],
  "europe-seconds": ["Italian", "French", "Spanish", "Greek"],
  "asia": ["Indian", "Thai", "Chinese", "Japanese & Korean"],
  "asia-seconds": ["Indian", "Thai", "Chinese", "Japanese & Korean"],
  "world": ["Mexican", "Middle Eastern", "African & Caribbean", "British"],
  "world-seconds": ["Mexican", "Middle Eastern", "African & Caribbean", "British"],
  "north": ["Northern European", "Eastern European"],
  "americas": ["American", "Latin American"],
  "africa-asia": ["North African", "Southeast Asian"],
  "desserts": [...CUISINES],
};
export const PART_SIZE = 16;
/** The file whose recipes are desserts. Every other file's are dinners. */
export const DESSERTS = "desserts";
/** How many recipes a file holds: sixteen dinners, or a dessert for each cuisine. */
export const partSize = (part) => (part === DESSERTS ? CUISINES.length : PART_SIZE);
/** Whether an entry's own name says it's a dessert, as the contents will read it (app/lib/recipe-kind.ts). */
const readsAsDessert = (e) => dishKind({ name: e.recipe?.name ?? "", items: (e.recipe?.ingredients ?? []).map((i) => i.item) }) === "dessert";

const NAMES = ALLERGENS.map((a) => a.toLowerCase());
const STYLES = ["vegan", "vegetarian", "pescatarian", "meat"];
const readable = (r) => ({ items: r.ingredients.map((i) => i.item), allergens: r.allergens });
export const minutes = (r) => r.prepMinutes + r.cookMinutes;

/** Everything wrong with one entry, in words its author can act on. None means it's fit to print. */
export function problems(entry) {
  const out = [];
  const r = entry.recipe;
  const say = (what) => out.push(`${r?.name ?? "(no name)"}: ${what}`);
  if (!CUISINES.includes(entry.cuisine)) say(`cuisine “${entry.cuisine}” is not one of ${CUISINES.join(", ")}`);
  if (!STYLES.includes(entry.style)) say(`style “${entry.style}” is not one of ${STYLES.join(", ")}`);
  const parsed = recipeSchema.safeParse(r);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) say(`${issue.path.join(".")}: ${issue.message}`);
    return out;
  }
  // As the server would keep it: nothing trimmed away, nothing changed.
  if (JSON.stringify(parsed.data) !== JSON.stringify(r)) say("has leading or trailing spaces somewhere");
  if (r.servings !== 4) say(`serves ${r.servings}: every cookbook recipe is written for 4`);
  if (aiPlanned(r)) say("has a nutrition estimate: cookbook recipes have none");
  if (minutes(r) < 10 || minutes(r) > PLAN_LIMITS.minutesMax) say(`takes ${minutes(r)} minutes: between 10 and ${PLAN_LIMITS.minutesMax}`);
  if (r.ingredients.length < 5) say("has fewer than 5 ingredients");
  if (r.steps.length < 3) say("has fewer than 3 steps");
  if (/[—]/.test(JSON.stringify(r))) say("uses an em dash: write a comma, a colon or a full stop");
  for (const s of r.steps) if (!/[.!?]$/.test(s)) say(`a step doesn’t end as a sentence: “${s.slice(0, 40)}…”`);

  // Allergens: only the 14, in lower case, each once, in the order the 14 are listed.
  for (const a of r.allergens) if (!NAMES.includes(a)) say(`allergen “${a}” is not one of: ${NAMES.join(", ")}`);
  const ordered = NAMES.filter((a) => r.allergens.includes(a));
  if (ordered.join() !== r.allergens.join()) say(`allergens should read [${ordered.map((a) => `"${a}"`).join(", ")}], each once and in that order`);

  // What the ingredients' own names say must agree with what the recipe says.
  const read = readRecipe(readable(r));
  for (const s of read.spotted) say(`ingredients point to ${s.allergen.toLowerCase()} (${s.from.join("; ")}) and it isn’t named: name it, or name the ingredient more exactly`);
  if (read.style !== entry.style) say(`says ${entry.style} and its ingredients read as ${read.style}`);

  // Amounts a cook can scale: at most two ingredients whose amount is in words.
  const stuck = scaleRecipe(r, 8).asWritten;
  if (stuck.length > 2) say(`${stuck.length} amounts are in words and won’t scale (${stuck.map((k) => r.ingredients[k].quantity).join(", ")}): lead with a number`);
  return out;
}

/**
 * Everything wrong with one file of the cookbook as a whole: its size, its chapters, and the spread it has to offer,
 * so that every table finds something in every part of the book. Dinners and desserts are held apart by what each
 * recipe's name says it is: the contents find the desserts that way, so one that doesn't say so would be lost among
 * the dinners, and a dinner that seemed to would be offered for afters.
 */
export function partProblems(part, recipes) {
  const out = [];
  const chapters = PARTS[part];
  if (!chapters) return [`${part}: not one of the cookbook's files (${Object.keys(PARTS).join(", ")})`];
  const sweet = part === DESSERTS;
  const size = partSize(part);
  if (recipes.length !== size) out.push(sweet ? `${part}: has ${recipes.length} recipes, and there is one dessert for each of the ${size} cuisines` : `${part}: has ${recipes.length} recipes, and every file is ${PART_SIZE}`);
  const each = size / chapters.length;
  for (const e of recipes) {
    if (!chapters.includes(e.cuisine)) out.push(`${part}: ${e.recipe?.name} is ${e.cuisine}, and this file's chapters are ${chapters.join(", ")}`);
    if (sweet && !readsAsDessert(e)) out.push(`${part}: ${e.recipe?.name} doesn’t say it’s a dessert in its name, so the contents won’t find it with the others`);
    if (!sweet && readsAsDessert(e)) out.push(`${part}: ${e.recipe?.name} reads as a dessert, and desserts are in ${DESSERTS}`);
    if (sweet && e.style !== "vegan" && e.style !== "vegetarian") out.push(`${part}: ${e.recipe?.name} has meat or fish, and no dessert does`);
  }
  for (const cuisine of chapters) {
    const list = recipes.filter((e) => e.cuisine === cuisine);
    if (list.length !== each) out.push(`${part}: ${cuisine} has ${list.length} recipes here, and should have ${each}`);
    if (sweet) continue;
    if (!list.some((e) => e.style === "vegan" || e.style === "vegetarian")) out.push(`${part}: ${cuisine} has nothing without meat or fish`);
    if (list.filter((e) => e.style === "meat").length > each / 2) out.push(`${part}: ${cuisine} has more than ${each / 2} recipes with meat`);
  }
  const count = (is) => recipes.filter(is).length;
  const free = (...allergens) => count((e) => !allergens.some((a) => e.recipe.allergens.includes(a)));
  const least = (n, min, what) => { if (n < min) out.push(`${part}: ${n} ${what}, and at least ${min} are wanted`); };
  least(count((e) => e.style === "vegan"), 5, "vegan");
  if (sweet) {
    // Afters for every table too: flour, butter and eggs are most of a pudding, so the ones without are counted.
    least(count((e) => minutes(e.recipe) <= QUICK_MINUTES), 3, `on the table in ${QUICK_MINUTES} minutes (prep and cook together)`);
    least(free("gluten"), 8, "without gluten");
    least(free("dairy"), 6, "without dairy");
    least(free("eggs"), 9, "without eggs");
    least(free("tree nuts", "peanuts"), 9, "without nuts or peanuts");
    return out;
  }
  least(count((e) => e.style === "vegetarian"), 3, "vegetarian (with dairy or eggs, not vegan)");
  least(count((e) => e.style === "pescatarian"), 3, "with fish or shellfish");
  least(count((e) => e.style === "meat"), 3, "with meat");
  least(count((e) => minutes(e.recipe) <= QUICK_MINUTES), 5, `on the table in ${QUICK_MINUTES} minutes (prep and cook together)`);
  least(free("gluten"), 5, "without gluten");
  least(free("dairy"), 6, "without dairy");
  return out;
}
