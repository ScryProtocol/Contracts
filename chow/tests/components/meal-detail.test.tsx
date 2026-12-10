import { describe, expect, test } from "vitest";
import { screen, within } from "@testing-library/react";
import { MealDetail } from "../../app/components/meal-detail";
import { ingredientsText } from "../../app/lib/recipe";
import type { DinnerRecipe, GroupState } from "../../app/lib/types";
import { NEXT, ada, baseGroup, bo, cook, join, renderIn, saving } from "./fixtures";

// A dinner's sheet, where it says what's in the dinner (app/components/meal-detail.tsx): the allergens its cook listed,
// and, whenever the dinner's recipe was planned by Claude, a plain line right by them saying so. Claude named that
// recipe's allergens, which is what filled the dinner's in, so anyone deciding whether to eat it is told to check with
// the cook. A recipe written by hand, or no recipe at all, says nothing about AI.

const planned: DinnerRecipe = {
  name: "Red lentil dal", servings: 4, prepMinutes: 10, cookMinutes: 25,
  ingredients: [{ quantity: "200 g", item: "red lentils" }, { quantity: "1 tbsp", item: "ghee" }], steps: ["Rinse the lentils.", "Simmer for 20 minutes."],
  allergens: ["dairy", "mustard"], nutrition: { kcal: 310, proteinG: 18, carbsG: 46, fatG: 6, fiberG: 12, sodiumMg: 420 },
};
const written: DinnerRecipe = { name: planned.name, servings: 4, prepMinutes: 10, cookMinutes: 25, ingredients: planned.ingredients, steps: planned.steps, allergens: planned.allergens };
const AI = "Recipe planned with AI. If you have an allergy, check with the cook.";
/** Ada's dinner next week with Bo in the group, saved through the rules with `recipe` on it and `allergens` as its cook left them. */
function dinner(recipe: DinnerRecipe | null, allergens: string): GroupState {
  return cook(join(baseGroup(), "bo", bo), "ada", ada, NEXT, recipe ? { menu: recipe.name, ingredients: ingredientsText(recipe), allergens, recipe } : { allergens });
}
const show = (g: GroupState, userId: string) => renderIn(<MealDetail group={g} meal={g.dinners[0]!} userId={userId} act={saving()} onEdit={() => {}} onClose={() => {}} />);
const inIt = () => within(screen.getByRole("region", { name: "What’s in it" }));

describe("what’s in a dinner, in its sheet", () => {
  test("a dinner whose recipe Claude planned says so right by its allergens, to whoever eats it and to its cook", () => {
    const g = dinner(planned, "dairy, mustard");
    for (const who of ["bo", "ada"]) {
      const { unmount } = show(g, who);
      const chip = inIt().getByText("Contains dairy and mustard");
      const mark = inIt().getByText(AI);
      expect(chip.className).toContain("allergen");
      // The line comes straight after the allergens, in the same panel, before anything else is said.
      expect(chip.closest(".tags")!.nextElementSibling).toBe(mark);
      expect(inIt().queryByText(/No allergens listed/)).toBeNull();
      unmount();
    }
  });

  test("with no allergens listed it still says so, and says to check with the cook once", () => {
    show(dinner({ ...planned, allergens: [] }, ""), "bo");
    expect(inIt().getByText("No allergens listed.")).toBeTruthy();
    expect(inIt().getByText(AI)).toBeTruthy();
    expect(inIt().queryAllByText(/check with the cook/)).toHaveLength(1);
  });

  test("the cook's own changes to the allergens don't take the line away: the recipe is still Claude's", () => {
    show(dinner(planned, "dairy, mustard, celery"), "bo");
    expect(inIt().getByText("Contains dairy, mustard and celery")).toBeTruthy();
    expect(inIt().getByText(AI)).toBeTruthy();
  });

  test("a recipe written by hand, or no recipe, says nothing of AI", () => {
    const byHand = show(dinner(written, "dairy, mustard"), "bo");
    expect(inIt().getByText("Contains dairy and mustard")).toBeTruthy();
    expect(screen.queryByText(AI)).toBeNull();
    expect(screen.getByText("Allergens named")).toBeTruthy(); // the recipe is there, with no nutrition estimate on it
    expect(screen.queryByRole("group", { name: "Estimated nutrition per serving" })).toBeNull();
    byHand.unmount();
    const none = show(dinner(null, "soy"), "bo");
    expect(inIt().getByText("Contains soy")).toBeTruthy();
    expect(screen.queryByText(AI)).toBeNull();
    none.unmount();
    show(dinner(null, ""), "bo");
    expect(inIt().getByText("No allergens listed. If you have an allergy, check with the cook.")).toBeTruthy();
    expect(screen.queryByText(/planned with AI/)).toBeNull();
  });
});
