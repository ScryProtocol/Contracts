"use client";

import type { FoodStyle } from "../lib/types";
import { dishKind, type DishKind, type Named } from "../lib/recipe-kind";
import { avoidWord, type Avoided, type RecipeRead } from "../lib/recipe-read";
import { Icon, type IconName } from "./icons";
import { FOOD_STYLE_LABEL, joinAnd } from "./kit";

// What a recipe's own words say about it (see ../lib/recipe-read and ../lib/recipe-kind), as the book shows it: the
// kind of dish it is, on its tile; the food style it suits, on a small tag; and the allergens its ingredients point to
// that nobody named.

/** A food style's own mark: a leaf where nothing is meat or fish, a fish, or the bowl. */
export const STYLE_ICON: Record<FoodStyle, IconName> = { vegan: "leaf", vegetarian: "leaf", pescatarian: "fish", meat: "bowl" };
/** Each kind of dish, as a recipe's tile and the contents' filters draw it. */
export const KIND_ICON: Record<DishKind, IconName> = {
  curry: "bowl", pasta: "pasta", noodles: "noodles", rice: "rice", soup: "spoon", stew: "pot", salad: "salad", bake: "oven", bread: "burger",
  stirfry: "pan", grill: "flame", eggs: "egg", dessert: "cake",
};
/** What a recipe's tile shows: the kind of dish its name says it is, and a plate where it doesn't say. */
export function dishIcon(r: Named): IconName {
  const kind = dishKind(r);
  return kind ? KIND_ICON[kind] : "plate";
}

/** "Vegan", "Vegetarian", "Pescatarian" or "Meat", in the colour of each. Read from the recipe's words, so never a promise. */
export function StyleTag({ style }: { style: FoodStyle }) {
  return (
    <span className={`style-tag ${style}`}>
      <Icon name={STYLE_ICON[style]} size={12} stroke={2.5} />{FOOD_STYLE_LABEL[style]}
    </span>
  );
}

/**
 * Allergens a recipe's ingredients point to and its own list doesn't name, each with the ingredients that say so:
 * "dairy (butter), gluten (plain flour)". Nothing when there are none.
 */
export function SpottedAllergens({ spotted }: { spotted: RecipeRead["spotted"] }) {
  if (!spotted.length) return null;
  return (
    <p className="spotted tiny" role="note">
      <Icon name="info" size={14} stroke={2.4} />
      <span>
        Its ingredients also point to {spotted.map((s, k) => (
          <span key={s.allergen}>{k > 0 && (k === spotted.length - 1 ? " and " : ", ")}<b>{s.allergen.toLowerCase()}</b> ({s.from.join(", ")})</span>
        ))}. Check the labels before you cook.
      </span>
    </p>
  );
}

/** An ingredient as a sentence can hold it: its name, without how it's cut ("onion, finely chopped" is "onion"). */
const briefly = (item: string) => item.split(",")[0]!.trim();

/**
 * A recipe that holds something this device's books leave out says so at the top of its page, with the ingredients
 * that say so, three at most for each: "This has dairy (butter, double cream) and sesame (tahini), which you’re
 * leaving out."
 */
export function AvoidWarning({ holds }: { holds: Avoided[] }) {
  if (!holds.length) return null;
  const said = holds.map((h) => avoidWord(h.avoid) + (h.from.length ? ` (${[...new Set(h.from.map(briefly))].slice(0, 3).join(", ")})` : ""));
  return (
    <div className="banner wait" role="note">
      <Icon name="without" size={22} />
      <span><b>This has {joinAnd(said)}</b>, which you’re leaving out.</span>
    </div>
  );
}
