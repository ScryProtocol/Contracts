import { afterEach, describe, expect, test, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MealDetail } from "../../app/components/meal-detail";
import { ingredientsText } from "../../app/lib/recipe";
import type { DinnerRecipe, GroupState } from "../../app/lib/types";
import { NEXT, ada, baseGroup, bo, cook, join, renderIn, run, saving } from "./fixtures";

// A dinner's sheet, where it says what's in the dinner (app/components/meal-detail.tsx): the allergens its cook listed,
// and, whenever the dinner's recipe was planned by Claude, a plain line right by them saying so. Claude named that
// recipe's allergens, which is what filled the dinner's in, so anyone deciding whether to eat it is told to check with
// the cook. A recipe written by hand, or no recipe at all, says nothing about AI.
//
// And the dinner's recipe itself (app/components/dinner-recipe.tsx), which reads as a page of the recipe book does
// (recipe-page.tsx, whose own tests are recipe-book.test.tsx): scaled, ticked off, cooked a step at a time, and kept
// in the reader's book with one press. Its cook is offered the plates booked, and told them at the stove.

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

const recipePage = () => within(screen.getByRole("region", { name: "Recipe" }));
/** Bo books a plate at Ada's dinner, so there are two to cook: Ada's own and Bo's, who eats no nuts. */
const booked = (g: GroupState) => run(g, "bo", bo, "rsvp.set", { mealId: g.dinners[0]!.id, mode: "table", dinerIds: ["bo"] });
/** POST /api/recipes, answering each save in turn with what it's given. */
function book(...answers: { status: number; body: unknown }[]) {
  const saves: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    saves.push(JSON.parse(String(init?.body)));
    const { status, body } = answers.shift()!;
    return Response.json(body, { status });
  }));
  return saves;
}

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

describe("a dinner’s recipe, in its sheet", () => {
  test("reads as a page of the recipe book: whose it is, its name, what its words say of it, and what a page does", () => {
    const g = dinner(written, "dairy, mustard");
    const asBo = show(g, "bo");
    const page = recipePage();
    expect(page.getByText("Ada’s recipe")).toBeTruthy();
    expect(page.getByText("Red lentil dal").className).toContain("hero-title");
    expect(page.getByText("35 min in all")).toBeTruthy();
    expect(page.getByText("Vegetarian")).toBeTruthy();
    expect(page.getByRole("button", { name: /Cook it/ })).toBeTruthy();
    expect(page.getByRole("button", { name: "Print" })).toBeTruthy();
    expect(page.getByRole("button", { name: "Save to recipe book" })).toBeTruthy();
    // Ingredients tick off as they're gathered.
    const lentils = page.getByRole("checkbox", { name: /red lentils/ }) as HTMLInputElement;
    fireEvent.click(lentils);
    expect(lentils.checked).toBe(true);
    // Amounts scale on the page, and it says so.
    fireEvent.click(page.getByRole("button", { name: "One more serving" }));
    expect(page.getByRole("checkbox", { name: "250 g red lentils" })).toBeTruthy();
    expect(page.getByText(/Amounts scaled from 4 servings/)).toBeTruthy();
    // It isn't in a book: nothing to star, file, change or turn from.
    for (const name of [/^Star /, "Edit recipe", "Remove from the book", "Back to the contents", /chapter/i]) expect(page.queryByRole("button", { name })).toBeNull();
    asBo.unmount();
    show(g, "ada");
    expect(recipePage().getByText("your recipe")).toBeTruthy();
  });

  test("whoever cooks it is offered the plates booked to scale to; someone eating it isn’t", () => {
    const g = booked(dinner(written, "dairy, mustard"));
    const asBo = show(g, "bo");
    expect(recipePage().queryByRole("button", { name: /This dinner’s/ })).toBeNull();
    asBo.unmount();
    show(g, "ada");
    fireEvent.click(recipePage().getByRole("button", { name: "This dinner’s 2 plates" }));
    expect(recipePage().getByRole("checkbox", { name: "100 g red lentils" })).toBeTruthy();
    expect((recipePage().getByRole("spinbutton") as HTMLInputElement).value).toBe("2");
  });

  test("Cook it opens it a step at a time, and tells its cook the plates booked and the food notes of who’s eating", () => {
    const g = booked(dinner(written, "dairy, mustard"));
    const asAda = show(g, "ada");
    fireEvent.click(recipePage().getByRole("button", { name: "This dinner’s 2 plates" }));
    fireEvent.click(recipePage().getByRole("button", { name: /Cook it/ }));
    const stove = within(screen.getByRole("region", { name: "Cooking Red lentil dal" }));
    expect(stove.getByText("cooking for 2")).toBeTruthy();
    expect(stove.getByText("Step 1 of 2")).toBeTruthy();
    expect(stove.getByText("Rinse the lentils.")).toBeTruthy();
    expect(stove.getByText("2 plates booked").closest("[role=note]")!.textContent).toBe("2 plates bookedFood notes: Bo: No nuts");
    // The page is as it was left, and says where the cook had got to.
    fireEvent.click(stove.getByRole("button", { name: /Next step/ }));
    fireEvent.click(stove.getByRole("button", { name: "Back to recipe" }));
    expect(recipePage().getByRole("button", { name: "Back to step 2" })).toBeTruthy();
    expect(recipePage().getByRole("checkbox", { name: "100 g red lentils" })).toBeTruthy();
    asAda.unmount();
    // Anyone else cooks from it too, for their own table: no dinner's plates, and nobody's food notes.
    show(g, "bo");
    fireEvent.click(recipePage().getByRole("button", { name: /Cook it/ }));
    const theirs = within(screen.getByRole("region", { name: "Cooking Red lentil dal" }));
    expect(theirs.getByText("cooking for 4")).toBeTruthy();
    expect(theirs.queryByText(/plates booked/)).toBeNull();
    expect(theirs.queryByText(/No nuts/)).toBeNull();
  });

  test("Save to recipe book keeps it as written, once, and says so in the button’s place", async () => {
    const saves = book({ status: 201, body: { id: "r1", savedAt: 1, duplicate: false } });
    show(dinner(written, "dairy, mustard"), "bo");
    // Scaled on the page, it's still kept as its cook wrote it.
    fireEvent.click(recipePage().getByRole("button", { name: "One more serving" }));
    fireEvent.click(recipePage().getByRole("button", { name: "Save to recipe book" }));
    await waitFor(() => expect(recipePage().getByText("In your recipe book")).toBeTruthy());
    expect(recipePage().getByText("Saved Red lentil dal to your recipe book.")).toBeTruthy();
    expect(recipePage().queryByRole("button", { name: "Save to recipe book" })).toBeNull();
    expect(saves).toEqual([written]);
  });

  test("one already in the book says so, and a save that’s refused says why and can be tried again", async () => {
    book({ status: 409, body: { error: "Your recipe book is full (100 recipes). Remove one to save another.", code: "full" } },
      { status: 200, body: { id: "r1", savedAt: 1, duplicate: true } });
    show(dinner(written, "dairy, mustard"), "bo");
    fireEvent.click(recipePage().getByRole("button", { name: "Save to recipe book" }));
    await waitFor(() => expect(recipePage().getByRole("alert").textContent).toBe("Your recipe book is full (100 recipes). Remove one to save another."));
    fireEvent.click(recipePage().getByRole("button", { name: "Save to recipe book" }));
    await waitFor(() => expect(recipePage().getByText("Red lentil dal was already in your recipe book.")).toBeTruthy());
    expect(recipePage().queryByRole("alert")).toBeNull();
    expect(recipePage().getByText("In your recipe book")).toBeTruthy();
  });

  test("it says at its top when it holds something this device’s books leave out", () => {
    localStorage.setItem("chow.book.avoid", JSON.stringify(["Dairy"]));
    show(dinner(written, "dairy, mustard"), "bo");
    expect(recipePage().getByText(/This has dairy/)).toBeTruthy();
  });

  test("a dinner with no recipe has no page", () => {
    show(dinner(null, "soy"), "bo");
    expect(screen.queryByRole("region", { name: "Recipe" })).toBeNull();
  });
});
