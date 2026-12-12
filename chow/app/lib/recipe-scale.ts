import type { DinnerRecipe } from "./types";
import { PLAN_LIMITS, RECIPE_LIMITS } from "./recipe.ts";

/**
 * A recipe for more or fewer plates than it was written for: each ingredient's amount multiplied, and nothing else
 * touched. Plain module, so it runs under node:test and on the screens alike. Only the amount an ingredient leads with
 * is read ("200 g", "1½ tbsp", "2–3", "about 400 ml", "2 x 400 g"); an amount in words ("a pinch") stays as written,
 * and the caller is told which did, so the cook is. The method, the times and the per-serving nutrition are never changed.
 */

const VULGAR: Record<string, number> = {
  "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅕": 1 / 5, "⅖": 2 / 5, "⅗": 3 / 5, "⅘": 4 / 5,
  "⅙": 1 / 6, "⅚": 5 / 6, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8,
};
const VULGAR_CHARS = Object.keys(VULGAR).join("");
/** The fractions a cook measures in, smallest first: what a scaled spoon, cup or count is rounded to. */
const KITCHEN: [number, string][] = [[1 / 8, "⅛"], [1 / 4, "¼"], [1 / 3, "⅓"], [1 / 2, "½"], [2 / 3, "⅔"], [3 / 4, "¾"]];

/** Words an amount may open with, kept as written in front of the number. */
const LEAD = /^(?:about|approx\.?|approximately|around|roughly|up to|at least|c\.|~)\s*/i;
const MIXED_VULGAR = new RegExp(`^(\\d+)?\\s?([${VULGAR_CHARS}])`);
const MIXED = /^(\d+)\s+(\d+)\s*\/\s*(\d+)/;
const FRACTION = /^(\d+)\s*\/\s*(\d+)/;
const THOUSANDS = /^\d{1,3}(?:,\d{3})+(?!\d)/;
const DECIMAL = /^\d+(?:[.,]\d+)?/;
const RANGE = /^(\s*(?:-|–|—|to)\s*)(?=[\d½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/i;
const TIMES = /^\s*[x×]\s*(?=\d)/i;

type Read = { value: number; length: number };

/** The number `text` opens with, and how much of the text it took: "1 1/2", "1½", "3/4", "1,000", "1,5", "2.5" or "12". */
function readNumber(text: string): Read | null {
  let m = MIXED_VULGAR.exec(text);
  if (m) return { value: Number(m[1] ?? 0) + VULGAR[m[2]!]!, length: m[0].length };
  m = MIXED.exec(text);
  if (m && Number(m[3]) > 0) return { value: Number(m[1]) + Number(m[2]) / Number(m[3]), length: m[0].length };
  m = FRACTION.exec(text);
  if (m && Number(m[2]) > 0) return { value: Number(m[1]) / Number(m[2]), length: m[0].length };
  m = THOUSANDS.exec(text);
  if (m) return { value: Number(m[0].replace(/,/g, "")), length: m[0].length };
  m = DECIMAL.exec(text);
  if (m) return { value: Number(m[0].replace(",", ".")), length: m[0].length };
  return null;
}

/** Units weighed or poured to the gram: whole numbers, and to the nearest 5 once there are a hundred of them. */
const FINE = /^(?:g|grams?|gm|ml|millilitres?|milliliters?|mg)$/i;
/** Units a decimal reads naturally in: "1.25 kg", "0.75 l". */
const COARSE = /^(?:kg|kilos?|kilograms?|l|litres?|liters?|cl|dl|oz|ounces?|lb|lbs|pounds?|cm|mm|inch|inches|pints?|quarts?)$/i;

const trimZeros = (n: number, places: number) => String(Number(n.toFixed(places)));
/** A count, spoon or cup: whole below ten gets the nearest kitchen fraction ("1½"), ten and up the nearest whole. */
function kitchenNumber(value: number): string {
  if (value >= 10) return String(Math.round(value));
  let whole = Math.floor(value);
  const part = value - whole;
  let best = "", gap = part;
  for (const [size, mark] of KITCHEN) {
    // An eighth is for a pinch of something: past one whole, nobody measures "1⅛ bunches".
    if (whole && size < 1 / 4) continue;
    if (Math.abs(part - size) < gap) { gap = Math.abs(part - size); best = mark; }
  }
  // Nearer the next whole than any fraction: 1.95 is 2.
  if (1 - part < gap) { whole += 1; best = ""; }
  // Never nothing at all: the smallest measure there is.
  if (!whole && !best) return "⅛";
  return `${whole || ""}${best}`;
}
function formatNumber(value: number, unit: string): string {
  if (FINE.test(unit)) {
    if (value >= 100) return String(Math.round(value / 5) * 5);
    if (value >= 10) return String(Math.round(value));
    return trimZeros(Math.max(value, 0.1), 1);
  }
  if (COARSE.test(unit)) return trimZeros(Math.max(value, 0.01), value >= 10 ? 1 : 2);
  return kitchenNumber(value);
}

/** Count words that change with the amount: "1 clove" doubled is "2 cloves", and "2 tins" halved is "1 tin". */
const PLURALS: Record<string, string> = {
  clove: "cloves", tin: "tins", can: "cans", cup: "cups", bunch: "bunches", pinch: "pinches", slice: "slices", sprig: "sprigs",
  stick: "sticks", handful: "handfuls", piece: "pieces", head: "heads", stalk: "stalks", sheet: "sheets", fillet: "fillets",
  rasher: "rashers", knob: "knobs", jar: "jars", pack: "packs", packet: "packets", bag: "bags", bottle: "bottles",
  leaf: "leaves", loaf: "loaves", dash: "dashes", drop: "drops", tablespoon: "tablespoons", teaspoon: "teaspoons",
  litre: "litres", liter: "liters", gram: "grams", kilo: "kilos", pound: "pounds", ounce: "ounces", pint: "pints",
  bulb: "bulbs", cube: "cubes", block: "blocks", strip: "strips", wedge: "wedges", ear: "ears", rib: "ribs", thumb: "thumbs",
};
const SINGULARS: Record<string, string> = Object.fromEntries(Object.entries(PLURALS).map(([one, many]) => [many, one]));
/** `word` as it reads after `value` of them, keeping how it was capitalised. Words it doesn't know stay as written. */
function agree(word: string, value: number): string {
  const key = word.toLowerCase();
  const many = value > 1;
  const next = many ? PLURALS[key] : SINGULARS[key];
  if (!next) return word;
  return word[0] === word[0]!.toUpperCase() ? next[0]!.toUpperCase() + next.slice(1) : next;
}

/**
 * Words that size a count without being it: "1 small bunch", "2 heaped tbsp", "1 thumb-sized piece". The word after
 * them is the one that agrees with the number, and the unit the number is written for.
 */
const SIZE = /^\s*(?:(?:small|medium|large|big|heaped|level|generous|scant|good|fat|thick|thin|whole|\p{L}+(?:-\p{L}+)+)\s+)+(?=[\p{L}µ])/iu;

/** Past this, a number isn't an amount of food, and wouldn't be written as a plain number any more. */
const AMOUNT_MAX = 1e6;

export type ScaledQuantity = {
  /** The amount to show. As written when nothing was scaled. */
  text: string;
  /** Whether a number was found and multiplied. False for "" (to taste) and for an amount in words. */
  scaled: boolean;
};

/**
 * One ingredient's amount, `factor` times over. A range scales at both ends ("2–3" doubled is "4–6"), and "2 x 400 g"
 * scales its count, not the tin. Whatever follows the number is kept, with a count word made to agree. An amount with
 * no number to read, or one that would no longer fit a recipe's limits, comes back as written with `scaled: false`.
 */
export function scaleQuantity(quantity: string, factor: number): ScaledQuantity {
  const asWritten = { text: quantity, scaled: false };
  if (!(factor > 0) || !Number.isFinite(factor)) return asWritten;
  const lead = LEAD.exec(quantity)?.[0] ?? "";
  let rest = quantity.slice(lead.length);
  const first = readNumber(rest);
  if (!first) return asWritten;
  if (factor === 1) return { text: quantity, scaled: true };
  rest = rest.slice(first.length);
  // An amount no kitchen measures is no amount to multiply.
  if (!(first.value * factor < AMOUNT_MAX)) return asWritten;

  // "2 x 400 g": two tins become three, and each is still 400 g.
  if (TIMES.test(rest)) {
    const out = `${lead}${kitchenNumber(first.value * factor)}${rest}`;
    return out.length <= RECIPE_LIMITS.quantity ? { text: out, scaled: true } : asWritten;
  }
  const join = RANGE.exec(rest);
  const second = join ? readNumber(rest.slice(join[0].length)) : null;
  if (join && second) rest = rest.slice(join[0].length + second.length);

  const sized = SIZE.exec(rest)?.[0].length ?? 0;
  const unit = /^\s*([\p{L}µ]+)/u.exec(rest.slice(sized))?.[1] ?? "";
  const top = (second ?? first).value * factor;
  if (!(top < AMOUNT_MAX)) return asWritten;
  let tail = rest;
  if (unit) {
    const at = rest.indexOf(unit, sized);
    tail = rest.slice(0, at) + agree(unit, top) + rest.slice(at + unit.length);
  }
  const low = formatNumber(first.value * factor, unit);
  const out = second ? `${lead}${low}${join![1]}${formatNumber(top, unit)}${tail}` : `${lead}${low}${tail}`;
  return out.length <= RECIPE_LIMITS.quantity ? { text: out, scaled: true } : asWritten;
}

export type ScaledRecipe = {
  /** The recipe for `servings`. The very recipe given, when that's what it was written for. */
  recipe: DinnerRecipe;
  /** Ingredients (by index) with an amount in words, which stayed as written. Those with no amount at all aren't here. */
  asWritten: number[];
};

/** Whether a recipe can be made for `servings`: a whole number a recipe may serve. */
export const canServe = (servings: number) => Number.isInteger(servings) && servings >= 1 && servings <= PLAN_LIMITS.portions;

/**
 * `recipe` for `servings` plates: every amount scaled from what it was written for, and `servings` set to match. The
 * method, the times, the allergens and the nutrition estimate (which is per serving) are as written. Asked for what it
 * already serves, or for a number no recipe may serve, the recipe itself comes back.
 */
export function scaleRecipe(recipe: DinnerRecipe, servings: number): ScaledRecipe {
  if (!canServe(servings) || servings === recipe.servings) return { recipe, asWritten: [] };
  const factor = servings / recipe.servings;
  const asWritten: number[] = [];
  const ingredients = recipe.ingredients.map((i, k) => {
    const q = scaleQuantity(i.quantity, factor);
    if (!q.scaled && i.quantity.trim()) asWritten.push(k);
    return { quantity: q.text, item: i.item };
  });
  return { recipe: { ...recipe, servings, ingredients }, asWritten };
}
