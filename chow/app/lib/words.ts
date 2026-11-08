import type { Eligibility, FoodStyle } from "./types";
import { FOOD_STYLES } from "./calculations.ts";

// Words the screens and the server-rendered group page (app/g/[id]) share: days, who a group is for, what it cooks,
// and money. Plain TypeScript, so a server component can use them: components/kit.tsx and components/ui.tsx are
// client modules, and pass these through for the screens.

export const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DAY_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const nightNames = (nights: number[]) => [...nights].sort((a, b) => a - b).map((n) => DAY_SHORT[n] ?? "").filter(Boolean);
export const nightLongNames = (nights: number[]) => [...nights].sort((a, b) => a - b).map((n) => DAY_LONG[n] ?? "").filter(Boolean);

export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export function joinAnd(items: string[]): string {
  if (items.length < 2) return items.join("");
  return items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
}

/** One name for each everywhere: the Find screen, listings, the group form and the group's own screens. */
export const ELIGIBILITY_LABEL: Record<Eligibility, string> = { singles: "Singles only", couples: "Couples only", mixed: "Everyone" };
export function eligibilityText(e: Eligibility): string {
  if (e === "singles") return "Everyone joins on their own and books one plate.";
  if (e === "couples") return "Every household is two people, and one account books for both.";
  return "Solo diners and couples at the same table. Couples book for two.";
}

export const FOOD_STYLE_LABEL: Record<FoodStyle, string> = { meat: "Meat", vegetarian: "Vegetarian", vegan: "Vegan", pescatarian: "Pescatarian" };
export const FOOD_STYLE_UNSET = "Food style not set";
export const FOOD_STYLE_LIST: FoodStyle[] = [...FOOD_STYLES];
export const isFoodStyle = (v: unknown): v is FoodStyle => typeof v === "string" && (FOOD_STYLES as readonly string[]).includes(v);
/** Older groups have no style: say so plainly rather than guessing one. */
export const foodStyleLabel = (s?: string) => (isFoodStyle(s) ? FOOD_STYLE_LABEL[s] : FOOD_STYLE_UNSET);
export function foodStyleText(s?: string): string {
  if (s === "meat") return "Dinners can include meat and fish, alongside veg.";
  if (s === "vegetarian") return "No meat or fish. Eggs and dairy can be used.";
  if (s === "vegan") return "Nothing from animals: no meat, fish, eggs, dairy or honey.";
  if (s === "pescatarian") return "Fish and veg, but no meat.";
  return "The hosts haven’t said what the group cooks yet. Ask them before you join.";
}

export function money(cents: number, currency: string): string {
  const whole = Math.round(cents) % 100 === 0;
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`; // unknown currency code: never break a render
  }
}
