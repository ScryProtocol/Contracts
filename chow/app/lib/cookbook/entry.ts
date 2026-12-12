import type { DinnerRecipe, FoodStyle } from "../types";

/**
 * One recipe of the chow cookbook, as it's written down: the chapter it sits in (its cuisine), the food style its
 * author says it suits, and the recipe itself, for four. The style is checked against what the recipe's own words say
 * (tests/cookbook.test.mjs), so neither the author nor the reader is taken on trust. A dessert is an entry like any
 * other, in its cuisine's chapter: what marks it is its name, which says it's one (see ../recipe-kind.ts).
 */
export type CookbookEntry = { cuisine: Cuisine; style: FoodStyle; recipe: DinnerRecipe };

/** The cookbook's chapters, in no order that matters: the contents list them A to Z. */
export const CUISINES = [
  "Italian", "French", "Spanish", "Greek", "Indian", "Thai", "Chinese", "Japanese & Korean", "Mexican", "Middle Eastern", "African & Caribbean", "British",
  "Northern European", "Eastern European", "American", "Latin American", "North African", "Southeast Asian",
] as const;
export type Cuisine = typeof CUISINES[number];
