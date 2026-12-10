import type { Eligibility, FoodStyle } from "./types";
import { FOOD_STYLES } from "./calculations.ts";
import { HK_REPORT_REASON } from "./home-kitchen.ts";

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

/**
 * The 14 allergens UK food law names (the Food Information Regulations 2014), in the words the dinner form's chips use:
 * gluten for the cereals that contain it, dairy for milk, soy for soya, sulphites for sulphur dioxide too. The planner
 * is told to name the same ones (see SYSTEM in ./recipe.ts). A dinner's allergens are free text, so one saved under
 * another name, "shellfish" say, stays as its cook wrote it.
 */
export const ALLERGENS = ["Gluten", "Dairy", "Eggs", "Tree nuts", "Peanuts", "Soy", "Fish", "Crustaceans", "Molluscs", "Sesame", "Celery", "Mustard", "Lupin", "Sulphites"];

/**
 * What can be reported to whoever runs chow (see ./moderation.ts): a group, a household in one, or a message in its
 * chat. And what can be wrong with it, as the report form's chips say it: a few plain words to choose from, the last
 * one for anything else. The server takes these ids and no others. "Food safety or hygiene" is offered, and taken,
 * only for a paid group cooking in California (see FOOD_SAFETY, and ./home-kitchen.ts), where the law asks for a way
 * to say exactly that; everywhere else the form is the other four.
 */
export const REPORT_KINDS = ["group", "member", "message"] as const;
export type ReportKind = typeof REPORT_KINDS[number];
export const REPORT_REASONS = [
  { id: "spam", label: "Spam or a scam" },
  { id: "abuse", label: "Harassment or hate" },
  { id: "unsafe", label: "Unsafe or illegal" },
  { id: "food_safety", label: HK_REPORT_REASON },
  { id: "other", label: "Something else" },
] as const;
export type ReportReason = typeof REPORT_REASONS[number]["id"];
/** The reason only a California home kitchen's reports can give. */
export const FOOD_SAFETY: ReportReason = "food_safety";
/** The reasons the form offers: all of them where `foodSafety` (a California home kitchen), else all but that one. */
export const reportReasons = (foodSafety = false) => REPORT_REASONS.filter(r => foodSafety || r.id !== FOOD_SAFETY);
/** How much a reporter can add in their own words. */
export const REPORT_NOTE_MAX = 500;

export function money(cents: number, currency: string): string {
  const whole = Math.round(cents) % 100 === 0;
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`; // unknown currency code: never break a render
  }
}
