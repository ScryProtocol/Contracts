import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MyRecipes, RecipeLibrary } from "../../app/components/saved-recipes";
import type { CookbookRecipe } from "../../app/lib/cookbook";
import type { DinnerRecipe, SavedRecipe } from "../../app/lib/types";
import { renderIn } from "./fixtures";

// The chow cookbook is stood in for by four recipes of its shape: what the real one holds is tests/cookbook.test.mjs's.
vi.mock("../../app/lib/cookbook", async (original) => ({ ...await original<typeof import("../../app/lib/cookbook")>(), loadCookbook: vi.fn(async () => COOKBOOK) }));

// The recipe book on screen (app/components/saved-recipes.tsx and recipe-page.tsx): its card in People, its contents
// chapter by chapter, and a recipe's own page, where the cook scales it, ticks off ingredients, stars it, files it under
// a chapter, keeps a note on it, and prints or shares it. The server is stood in for by the few routes of /api/recipes
// (app/api/recipes/route.ts), kept in memory and answering as the real ones do; what they refuse is in
// tests/saved-recipes.test.mjs. Cooking a recipe step by step is in cook-mode.test.tsx. What a recipe's words are read
// for (its food style, the allergens its ingredients point to) is tests/recipe-read.test.mjs's: here it's what the
// book does with that, in its filters, on a recipe's page, in the editor, and in the cookbook that comes with chow.

const recipe = (name: string, patch: Partial<DinnerRecipe> = {}): DinnerRecipe => ({
  name, servings: 4, prepMinutes: 10, cookMinutes: 25,
  ingredients: [{ quantity: "200 g", item: "red lentils" }], steps: ["Cook it."], allergens: [], ...patch,
});
const DAL = recipe("Red lentil dal", {
  ingredients: [
    { quantity: "200 g", item: "red lentils" }, { quantity: "1 tin", item: "coconut milk" },
    { quantity: "a thumb", item: "ginger" }, { quantity: "", item: "salt, to taste" },
  ],
  steps: ["Rinse the lentils.", "Simmer for 20 minutes, then rest 5 minutes.", "Season and serve."], allergens: ["mustard"],
  nutrition: { kcal: 310, proteinG: 18, carbsG: 46, fatG: 6, fiberG: 12, sodiumMg: 420 },
});
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
/** Five recipes, newest first: two in Big pots, one in Weeknights, two in no chapter; the dal and the noodles starred. */
const BOOK = (): SavedRecipe[] => [
  { id: id(5), savedAt: 5000, starred: true, chapter: "Big pots", note: "Double the ginger.", recipe: DAL },
  { id: id(4), savedAt: 4000, starred: false, chapter: "Big pots", note: "", recipe: recipe("Chicken pie", { servings: 8, prepMinutes: 30, cookMinutes: 60, ingredients: [{ quantity: "1.2 kg", item: "chicken thighs" }] }) },
  { id: id(3), savedAt: 3000, starred: true, chapter: "Weeknights", note: "", recipe: recipe("Sesame noodles", { servings: 2, prepMinutes: 5, cookMinutes: 5, ingredients: [{ quantity: "2 tbsp", item: "tahini" }] }) },
  { id: id(2), savedAt: 2000, starred: false, chapter: "", note: "", recipe: recipe("Bean stew", { prepMinutes: 10, cookMinutes: 20, ingredients: [{ quantity: "2 x 400 g", item: "tins butter beans" }] }) },
  { id: id(1), savedAt: 1000, starred: false, chapter: "", note: "", recipe: recipe("Lemon pasta", { prepMinutes: 5, cookMinutes: 12, ingredients: [{ quantity: "200 g", item: "crème fraîche" }] }) },
];

type Call = { method: string; path: string; body?: unknown };
/** /api/recipes in memory. `refuse` makes the next request of that method fail once, with the server's own shape of answer. */
function server(rows: SavedRecipe[] = BOOK()) {
  const calls: Call[] = [];
  let refusal: { method: string; status: number; error: string } | null = null;
  const summary = (s: SavedRecipe) => ({
    id: s.id, name: s.recipe.name, servings: s.recipe.servings, prepMinutes: s.recipe.prepMinutes, cookMinutes: s.recipe.cookMinutes, savedAt: s.savedAt,
    starred: s.starred, chapter: s.chapter, items: s.recipe.ingredients.map((i) => i.item), allergens: s.recipe.allergens,
  });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://chow.test");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ method, path: url.pathname + url.search, body });
    if (refusal?.method === method) {
      const { status, error } = refusal;
      refusal = null;
      return Response.json({ error }, { status });
    }
    const wanted = url.searchParams.get("id");
    const at = rows.findIndex((s) => s.id === wanted);
    const gone = () => Response.json({ error: "That recipe isn’t in your recipe book.", code: "not_found" }, { status: 404 });
    if (method === "GET" && !wanted) return Response.json({ recipes: url.searchParams.get("all") === "1" ? rows : rows.map(summary) });
    if (method === "POST") {
      const saved: SavedRecipe = { id: id(9), savedAt: 9000, starred: false, chapter: "", note: "", recipe: body as unknown as DinnerRecipe };
      rows.unshift(saved);
      return Response.json({ id: saved.id, savedAt: saved.savedAt, duplicate: false }, { status: 201 });
    }
    if (at < 0) return gone();
    if (method === "GET") return Response.json(rows[at]);
    if (method === "PATCH") {
      rows[at] = { ...rows[at]!, ...body };
      const { starred, chapter, note } = rows[at]!;
      return Response.json({ starred, chapter, note });
    }
    if (method === "PUT") {
      rows[at] = { ...rows[at]!, savedAt: 9500, recipe: body as unknown as DinnerRecipe };
      return Response.json({ id: wanted, savedAt: 9500 });
    }
    rows.splice(at, 1);
    return Response.json({ ok: true });
  }));
  return { rows, calls, refuse: (method: string, status: number, error: string) => { refusal = { method, status, error }; }, sent: (method: string) => calls.filter((c) => c.method === method) };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
/** The recipes showing, in the order they're listed. */
const listed = () => [...document.querySelectorAll(".shelf-row b")].map((b) => b.textContent);
const chapterOf = (name: string) => within(screen.getByRole("region", { name }));
/** The book's contents, loaded. */
async function contents(props: Partial<Parameters<typeof RecipeLibrary>[0]> = {}) {
  const view = renderIn(<RecipeLibrary owner={{ names: "Ada" }} {...props} />);
  await screen.findByRole("button", { name: /Red lentil dal/ });
  const filters = screen.queryByRole("button", { name: "Filters" });
  if (filters) fireEvent.click(filters);
  return view;
}
/** A recipe's own page, opened from the contents. */
async function page(name: RegExp, props: Partial<Parameters<typeof RecipeLibrary>[0]> = {}) {
  const view = await contents(props);
  fireEvent.click(button(name));
  await screen.findByRole("button", { name: "Back to the contents" });
  return view;
}
const amounts = () => [...document.querySelectorAll(".recipe-ingr li")].map((li) => li.querySelector("label")?.textContent ?? li.textContent);
const serves = () => screen.getByLabelText("cook it for") as HTMLInputElement;

const shelf = (cuisine: CookbookRecipe["cuisine"], style: CookbookRecipe["style"], r: DinnerRecipe): CookbookRecipe =>
  ({ id: `chow:${r.name.toLowerCase().replace(/[^a-z]+/g, "-")}`, cuisine, style, recipe: r });
const COOKBOOK: CookbookRecipe[] = [
  shelf("Indian", "vegan", recipe("Tarka dal", { prepMinutes: 5, cookMinutes: 25, ingredients: [{ quantity: "250 g", item: "red lentils" }, { quantity: "1 tsp", item: "black mustard seeds" }], allergens: ["mustard"] })),
  shelf("Indian", "meat", recipe("Butter chicken", { prepMinutes: 15, cookMinutes: 30, ingredients: [{ quantity: "600 g", item: "chicken thighs" }, { quantity: "40 g", item: "butter" }], allergens: ["dairy"] })),
  shelf("Italian", "vegetarian", recipe("Cacio e pepe", { prepMinutes: 5, cookMinutes: 12, ingredients: [{ quantity: "400 g", item: "spaghetti" }, { quantity: "150 g", item: "pecorino, finely grated" }], allergens: ["gluten", "dairy"] })),
  shelf("Thai", "pescatarian", recipe("Prawn pad thai", { prepMinutes: 15, cookMinutes: 10, ingredients: [{ quantity: "250 g", item: "rice noodles" }, { quantity: "300 g", item: "raw king prawns" }, { quantity: "50 g", item: "roasted peanuts" }], allergens: ["peanuts", "crustaceans"] })),
];

beforeEach(() => { window.print = vi.fn(); localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("the book’s card in People", () => {
  test("shows the cover with the household’s names on it, how much is in the book, and its front: starred first, then the newest", async () => {
    server();
    const onOpen = vi.fn(), onNew = vi.fn();
    renderIn(<MyRecipes owner={{ names: "Ada and Jo", color: "salmon", mascot: "radi" }} onOpen={onOpen} onNew={onNew} />);
    expect(await screen.findByText("5 recipes")).toBeTruthy();
    expect(screen.getByText("Ada and Jo’s recipe book").className).toBe("book-title");
    expect(screen.getByText("2 starred, 2 chapters")).toBeTruthy();
    expect(listed()).toEqual(["Red lentil dal", "Sesame noodles", "Chicken pie"]);
    // A starred recipe says so to a screen reader, in the row's own name.
    expect(button(/Red lentil dal/).textContent).toContain("starred");
    expect(button(/Chicken pie/).textContent).not.toContain("starred");

    // The cover and Open the book both open the contents; a recipe opens on its own page.
    fireEvent.click(button("Open your recipe book"));
    fireEvent.click(button("Open the book"));
    expect(onOpen.mock.calls).toEqual([[], []]);
    fireEvent.click(button(/Sesame noodles/));
    expect(onOpen).toHaveBeenLastCalledWith(id(3));
    fireEvent.click(button("Write a recipe"));
    fireEvent.click(button("Plan with AI"));
    expect(onNew.mock.calls).toEqual([["write"], ["plan"]]);
  });

  test("an empty book says how to fill it, and has nothing to open but the cover", async () => {
    server([]);
    renderIn(<MyRecipes owner={{ names: "" }} onOpen={() => {}} onNew={() => {}} />);
    expect(await screen.findByText("Nothing in it yet")).toBeTruthy();
    expect(screen.getByText("Your recipe book")).toBeTruthy();
    expect(screen.getByText(/write it, plan it with AI, or save it from a dinner/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open the book" })).toBeNull();
    expect(button("Write a recipe")).toBeTruthy();
  });
});

describe("the book’s contents", () => {
  test("lists every recipe chapter by chapter, A to Z, with the recipes in no chapter last", async () => {
    server();
    await contents();
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["Big pots", "Weeknights", "No chapter"]);
    expect(listed()).toEqual(["Red lentil dal", "Chicken pie", "Sesame noodles", "Bean stew", "Lemon pasta"]);
    expect(chapterOf("Big pots").getAllByRole("button")).toHaveLength(2);
    expect(screen.getByRole("status").textContent).toBe("5 of 100 recipes");
  });

  test("a book with no chapters is one plain list, with no chapter headings at all", async () => {
    server(BOOK().map((s) => ({ ...s, chapter: "" })));
    await contents();
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["Recipes"]);
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
    expect(listed()).toHaveLength(5);
  });

  test("a search reads names and ingredients, and says how many are showing", async () => {
    server();
    await contents();
    const search = screen.getByLabelText("Search by name or ingredient");
    fireEvent.change(search, { target: { value: "creme" } });
    expect(listed()).toEqual(["Lemon pasta"]);
    expect(screen.getByRole("status").textContent).toBe("1 of 5 showing");
    fireEvent.change(search, { target: { value: "lentil coconut" } });
    expect(listed()).toEqual(["Red lentil dal"]);
    fireEvent.change(search, { target: { value: "anchovy" } });
    expect(listed()).toEqual([]);
    expect(screen.getByText("No recipes match “anchovy”.")).toBeTruthy();
    fireEvent.click(button("Clear search"));
    expect(listed()).toHaveLength(5);
    expect(document.activeElement).toBe(search);
  });

  test("Starred and 30 min or less narrow it, together too, and each says what to do when nothing’s left", async () => {
    server();
    await contents();
    fireEvent.click(button("Starred"));
    expect(button("Starred").getAttribute("aria-pressed")).toBe("true");
    expect(listed()).toEqual(["Red lentil dal", "Sesame noodles"]);
    fireEvent.click(button("30 min or less"));
    expect(listed()).toEqual(["Sesame noodles"]);
    fireEvent.click(button("Starred"));
    expect(listed()).toEqual(["Sesame noodles", "Bean stew", "Lemon pasta"]);
    fireEvent.change(screen.getByLabelText("Search by name or ingredient"), { target: { value: "pie" } });
    expect(screen.getByText("No recipes match “pie” here.")).toBeTruthy();
  });

  test("the order changes within each chapter, never across them", async () => {
    server();
    await contents();
    const order = screen.getByLabelText("Order") as unknown as HTMLSelectElement;
    expect([...order.options].map((o) => o.textContent)).toEqual(["Newest", "A to Z", "Quickest"]);
    fireEvent.change(order, { target: { value: "name" } });
    expect(listed()).toEqual(["Chicken pie", "Red lentil dal", "Sesame noodles", "Bean stew", "Lemon pasta"]);
    fireEvent.change(order, { target: { value: "quickest" } });
    expect(listed()).toEqual(["Red lentil dal", "Chicken pie", "Sesame noodles", "Lemon pasta", "Bean stew"]);
  });

  test("a handful of recipes shows no filters or order, only the search", async () => {
    server(BOOK().slice(0, 3));
    await contents();
    expect(screen.getByLabelText("Search by name or ingredient")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Starred" })).toBeNull();
    expect(screen.queryByLabelText("Order")).toBeNull();
  });

  test("an empty book says so, and how to start it", async () => {
    server([]);
    renderIn(<RecipeLibrary owner={{ names: "Ada" }} />);
    expect(await screen.findByText("No recipes in your book yet")).toBeTruthy();
    expect(screen.getByText("Write one, plan one with AI, or save one from a dinner.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Print the book/ })).toBeNull();
  });
});

describe("a recipe’s page", () => {
  test("opens with focus on its name, shows where it sits, and turns to the next and the one before in the contents’ order", async () => {
    const { sent } = server();
    await page(/Chicken pie/);
    const title = screen.getByText("Chicken pie", { selector: ".hero-title" });
    // Focus follows the page onto the screen, a moment after it's drawn.
    await waitFor(() => expect(document.activeElement).toBe(title));
    const pager = within(screen.getByRole("group", { name: "Turn the page" }));
    expect(pager.getByText("2 of 5")).toBeTruthy();

    fireEvent.click(pager.getByRole("button", { name: "Next recipe" }));
    expect(await screen.findByText("Sesame noodles", { selector: ".hero-title" })).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Turn the page" })).getByText("3 of 5")).toBeTruthy();
    // It eased in from the side it was turned from, and focus is on the new page's name.
    expect(document.querySelector(".lib-view")!.className).toContain("turn-next");
    expect(document.activeElement).toBe(screen.getByText("Sesame noodles", { selector: ".hero-title" }));

    fireEvent.click(button("Previous recipe"));
    await screen.findByText("Chicken pie", { selector: ".hero-title" });
    expect(document.querySelector(".lib-view")!.className).toContain("turn-prev");
    // The arrow keys turn the page too.
    fireEvent.keyDown(screen.getByText("Chicken pie", { selector: ".hero-title" }), { key: "ArrowLeft" });
    await screen.findByText("Red lentil dal", { selector: ".hero-title" });
    // The first page has nothing before it.
    expect(button("Previous recipe").disabled).toBe(true);
    expect(sent("GET").filter((c) => c.path.includes("?id=")).map((c) => c.path.slice(-1))).toEqual(["4", "3", "4", "5"]);
  });

  test("the pages turn through what the contents were showing: only the starred, when that’s what was asked for", async () => {
    server();
    await contents();
    fireEvent.click(button("Starred"));
    fireEvent.click(button(/Red lentil dal/));
    await screen.findByRole("button", { name: "Back to the contents" });
    expect(within(screen.getByRole("group", { name: "Turn the page" })).getByText("1 of 2")).toBeTruthy();
    fireEvent.click(button("Next recipe"));
    expect(await screen.findByText("Sesame noodles", { selector: ".hero-title" })).toBeTruthy();
    expect(button("Next recipe").disabled).toBe(true);
    // Arrow keys inside something typed move through the text, never the pages.
    fireEvent.keyDown(screen.getByLabelText("my note"), { key: "ArrowLeft" });
    expect(screen.getByText("Sesame noodles", { selector: ".hero-title" })).toBeTruthy();
  });

  test("asked for other plates, every amount is scaled on the page; the saved recipe isn’t touched", async () => {
    const { sent } = server();
    await page(/Red lentil dal/);
    expect(serves().value).toBe("4");
    expect(amounts()).toEqual(["200 g red lentils", "1 tin coconut milk", "a thumb ginger", "salt, to taste"]);
    expect(screen.queryByText(/Amounts scaled/)).toBeNull();

    fireEvent.change(serves(), { target: { value: "10" } });
    expect(amounts()).toEqual(["500 g red lentils", "2½ tins coconut milk", "a thumb ginger amount as written", "salt, to taste"]);
    expect(screen.getByRole("note").textContent).toBe("Amounts scaled from 4 servings. The method stays as written. Check the one amount that’s in words.");
    // What it serves says so too; the times and the estimate per serving don't change.
    expect(within(screen.getByText("Serves").closest("div")!).getByText("10")).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Estimated nutrition per serving" })).getByText("310")).toBeTruthy();

    fireEvent.click(button("One more serving"));
    expect(serves().value).toBe("11");
    fireEvent.click(button("As written, for 4"));
    expect(amounts()[0]).toBe("200 g red lentils");
    expect(screen.queryByRole("button", { name: /As written/ })).toBeNull();
    // Nothing of this is saved anywhere.
    expect(sent("PUT")).toEqual([]);
    expect(sent("PATCH")).toEqual([]);
  });

  test("a number of plates no recipe serves leaves it as written, and says the range", async () => {
    server();
    await page(/Red lentil dal/);
    for (const typed of ["0", "101", "2.5"]) {
      fireEvent.change(serves(), { target: { value: typed } });
      expect(amounts()[0]).toBe("200 g red lentils");
      expect(screen.getByText("Servings go from 1 to 100. Showing it as written, for 4.")).toBeTruthy();
    }
    // Cleared while typing: as written, and nothing to correct yet.
    fireEvent.change(serves(), { target: { value: "" } });
    expect(amounts()[0]).toBe("200 g red lentils");
    expect(screen.queryByText(/Servings go from/)).toBeNull();
    fireEvent.change(serves(), { target: { value: "1" } });
    expect(amounts()[0]).toBe("50 g red lentils");
    expect(button("One serving fewer").disabled).toBe(true);
  });

  test("ingredients tick off as they’re gathered, and untick", async () => {
    server();
    await page(/Red lentil dal/);
    const lentils = screen.getByRole("checkbox", { name: "200 g red lentils" }) as HTMLInputElement;
    fireEvent.click(lentils);
    expect(lentils.checked).toBe(true);
    expect(lentils.closest("li")!.className).toBe("got");
    // Scaling keeps what's ticked: it's the same ingredient, whatever its amount.
    fireEvent.change(serves(), { target: { value: "8" } });
    expect((screen.getByRole("checkbox", { name: "400 g red lentils" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "400 g red lentils" }));
    expect((screen.getByRole("checkbox", { name: "400 g red lentils" }) as HTMLInputElement).checked).toBe(false);
  });

  test("a star shows at once and is saved; the contents then show it", async () => {
    const { sent } = server();
    await page(/Chicken pie/);
    const star = button("Star Chicken pie");
    expect(star.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(star);
    expect(star.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(sent("PATCH")).toEqual([{ method: "PATCH", path: `/api/recipes?id=${id(4)}`, body: { starred: true } }]));
    await waitFor(() => expect(star.disabled).toBe(false));
    fireEvent.click(button("Back to the contents"));
    expect(button(/Chicken pie/).textContent).toContain("starred");
  });

  test("a star that didn’t save goes back, and says so", async () => {
    const { refuse } = server();
    await page(/Chicken pie/);
    refuse("PATCH", 500, "Your recipes couldn’t be loaded or saved just now. Please try again.");
    fireEvent.click(button("Star Chicken pie"));
    expect((await screen.findByRole("alert")).textContent).toBe("Your recipes couldn’t be loaded or saved just now. Please try again.");
    expect(button("Star Chicken pie").getAttribute("aria-pressed")).toBe("false");
  });

  test("it’s filed under one of the book’s chapters, a new one, or none, and the contents follow", async () => {
    const { sent, rows } = server();
    await page(/Bean stew/);
    const chapter = button("Add to a chapter");
    fireEvent.click(chapter);
    const choose = within(screen.getByRole("group", { name: "Choose a chapter" }));
    expect(choose.getAllByRole("button").map((b) => b.textContent)).toEqual(["Big pots", "Weeknights", "Add"]);
    // Not in a chapter yet, so there's none to take it out of; and nothing to add until a name is typed.
    expect(choose.queryByRole("button", { name: "No chapter" })).toBeNull();
    expect((choose.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(choose.getByRole("button", { name: "Weeknights" }));
    await waitFor(() => expect(rows.find((s) => s.id === id(2))!.chapter).toBe("Weeknights"));
    const filed = await screen.findByRole("button", { name: "Weeknights", expanded: false });
    // The picker has closed, and focus is back on the chapter's button.
    expect(screen.queryByRole("group", { name: "Choose a chapter" })).toBeNull();
    expect(document.activeElement).toBe(filed);

    // A new chapter, named here; Enter adds it.
    fireEvent.click(filed);
    fireEvent.change(screen.getByLabelText("New chapter"), { target: { value: "  Sunday   best " } });
    fireEvent.keyDown(screen.getByLabelText("New chapter"), { key: "Enter" });
    await screen.findByRole("button", { name: "Sunday best", expanded: false });
    expect(sent("PATCH").map((c) => c.body)).toEqual([{ chapter: "Weeknights" }, { chapter: "Sunday best" }]);

    // And out of every chapter again.
    fireEvent.click(button("Sunday best"));
    fireEvent.click(within(screen.getByRole("group", { name: "Choose a chapter" })).getByRole("button", { name: "No chapter" }));
    await screen.findByRole("button", { name: "Add to a chapter" });
    expect(sent("PATCH").at(-1)!.body).toEqual({ chapter: "" });

    fireEvent.click(button("Back to the contents"));
    expect(chapterOf("No chapter").getByRole("button", { name: /Bean stew/ })).toBeTruthy();
  });

  test("the cook’s own note is kept when they save it, and left alone when they cancel", async () => {
    const { sent } = server();
    await page(/Red lentil dal/);
    const note = screen.getByLabelText("my note") as HTMLTextAreaElement;
    expect(note.value).toBe("Double the ginger.");
    // Nothing to save until it's changed.
    expect(screen.queryByRole("button", { name: "Save note" })).toBeNull();
    fireEvent.change(note, { target: { value: "Changed my mind." } });
    fireEvent.click(button("Cancel"));
    expect(note.value).toBe("Double the ginger.");
    expect(sent("PATCH")).toEqual([]);

    fireEvent.change(note, { target: { value: "  Double the ginger, and the garlic.  " } });
    fireEvent.click(button("Save note"));
    expect(await screen.findByText("Note saved.")).toBeTruthy();
    expect(sent("PATCH").map((c) => c.body)).toEqual([{ note: "Double the ginger, and the garlic." }]);
    expect(note.value).toBe("Double the ginger, and the garlic.");
    expect(screen.queryByRole("button", { name: "Save note" })).toBeNull();
  });

  test("removing it asks first, then goes back to the contents without it", async () => {
    const { sent } = server();
    await page(/Lemon pasta/);
    fireEvent.click(button("Remove from the book"));
    const confirm = within(screen.getByRole("group", { name: "Confirm removing this recipe" }));
    expect(confirm.getByText("Remove Lemon pasta?")).toBeTruthy();
    fireEvent.click(confirm.getByRole("button", { name: "Not now" }));
    expect(sent("DELETE")).toEqual([]);
    fireEvent.click(button("Remove from the book"));
    fireEvent.click(within(screen.getByRole("group", { name: "Confirm removing this recipe" })).getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Removed Lemon pasta.")).toBeTruthy();
    expect(listed()).toEqual(["Red lentil dal", "Chicken pie", "Sesame noodles", "Bean stew"]);
  });

  test("a removal that failed stays on the page, and says so", async () => {
    const { refuse } = server();
    await page(/Lemon pasta/);
    refuse("DELETE", 500, "Your recipes couldn’t be loaded or saved just now. Please try again.");
    fireEvent.click(button("Remove from the book"));
    fireEvent.click(within(screen.getByRole("group", { name: "Confirm removing this recipe" })).getByRole("button", { name: "Remove" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Your recipes couldn’t be loaded or saved just now. Please try again.");
    expect(screen.getByText("Lemon pasta", { selector: ".hero-title" })).toBeTruthy();
  });

  test("changing the recipe itself keeps its star, chapter and note", async () => {
    const { rows } = server();
    await page(/Red lentil dal/);
    fireEvent.click(button("Edit recipe"));
    fireEvent.change(screen.getByLabelText("name"), { target: { value: "Coconut dal" } });
    fireEvent.click(button("Save changes"));
    expect(await screen.findByText("Saved your changes to Coconut dal.")).toBeTruthy();
    expect(button("Star Coconut dal").getAttribute("aria-pressed")).toBe("true");
    expect(button("Big pots")).toBeTruthy();
    expect((screen.getByLabelText("my note") as HTMLTextAreaElement).value).toBe("Double the ginger.");
    expect(rows.find((s) => s.id === id(5))!.recipe.name).toBe("Coconut dal");
    fireEvent.click(button("Back to the contents"));
    expect(chapterOf("Big pots").getByRole("button", { name: /Coconut dal/ }).textContent).toContain("starred");
  });

  test("a recipe written here is saved and opens on its own page, unmarked", async () => {
    const { sent } = server();
    await contents();
    fireEvent.click(button("Write a recipe"));
    fireEvent.change(screen.getByLabelText("name"), { target: { value: "Toast" } });
    fireEvent.change(screen.getByLabelText("serves"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("prep (min)"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("cook (min)"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Ingredient 1"), { target: { value: "bread" } });
    fireEvent.change(screen.getByLabelText("Step 1"), { target: { value: "Toast it." } });
    fireEvent.click(button("Save to recipe book"));
    expect(await screen.findByText("Saved Toast to your recipe book.")).toBeTruthy();
    expect(sent("POST")).toHaveLength(1);
    expect(button("Star Toast").getAttribute("aria-pressed")).toBe("false");
    expect(button("Add to a chapter")).toBeTruthy();
    fireEvent.click(button("Back to the contents"));
    expect(listed()).toContain("Toast");
  });
});

describe("sharing and printing", () => {
  test("Share hands the recipe, as it’s showing, to the device’s own share sheet", async () => {
    server();
    const share = vi.fn(async () => {});
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    try {
      await page(/Red lentil dal/);
      fireEvent.change(serves(), { target: { value: "8" } });
      fireEvent.click(button("Share"));
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      const sent = (share.mock.calls as unknown as [{ title: string; text: string }][])[0]![0];
      expect(sent.title).toBe("Red lentil dal");
      expect(sent.text).toContain("Serves 8. Prep 10 min, cook 25 min.");
      expect(sent.text).toContain("- 400 g red lentils");
      expect(sent.text).toContain("2. Simmer for 20 minutes, then rest 5 minutes.");
      expect(sent.text).toContain("Allergens named: mustard");
      // The cook's own note is theirs: it isn't shared.
      expect(sent.text).not.toContain("Double the ginger");
    } finally {
      delete (navigator as { share?: unknown }).share;
    }
  });

  test("where there’s no share sheet, Copy puts it on the clipboard and says so", async () => {
    server();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const said: string[] = [];
    const { ToastProvider } = await import("../../app/components/ui");
    const { render } = await import("@testing-library/react");
    render(<ToastProvider value={(m) => said.push(m)}><RecipeLibrary owner={{ names: "Ada" }} /></ToastProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /Red lentil dal/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Copy" }));
    await waitFor(() => expect(said).toEqual(["Recipe copied."]));
    expect((writeText.mock.calls as unknown as [string][])[0]![0]).toContain("- 200 g red lentils");
  });

  test("Print draws the one recipe outside the app, as it’s showing, and opens the print dialog once", async () => {
    server();
    await page(/Red lentil dal/);
    fireEvent.change(serves(), { target: { value: "2" } });
    fireEvent.click(button("Print"));
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
    const paper = document.querySelector("body > .print-root")!;
    expect(paper.querySelector("h2")!.textContent).toBe("Red lentil dal");
    expect(paper.querySelector(".pb-chapter")!.textContent).toBe("Big pots");
    expect(paper.querySelector(".pb-facts")!.textContent).toBe("Serves 2. Prep 10 min, cook 25 min.");
    expect([...paper.querySelectorAll(".pb-cols ul li")].map((li) => li.textContent)).toEqual(["100 g red lentils", "½ tin coconut milk", "a thumb ginger", "salt, to taste"]);
    expect(paper.querySelector(".pb-note")!.textContent).toBe("My note: Double the ginger.");
    expect(paper.textContent).toContain("Estimated by Claude, not a verified nutrition lookup.");
    // One recipe has no cover and no contents page.
    expect(paper.querySelector(".pb-cover")).toBeNull();
    // Drawing the page again, as any tap does, never opens the dialog a second time.
    fireEvent.click(screen.getByRole("checkbox", { name: "100 g red lentils" }));
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    expect(window.print).toHaveBeenCalledTimes(1);
    // The dialog closed: the paper is put away.
    act(() => { window.dispatchEvent(new Event("afterprint")); });
    expect(document.querySelector(".print-root")).toBeNull();
  });

  test("Print the book fetches every recipe in full and draws a cover, the contents by chapter, and a page each", async () => {
    const { sent } = server();
    await contents({ owner: { names: "Ada and Jo", color: "matcha", mascot: "brew" } });
    fireEvent.click(button("Print the book"));
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
    expect(sent("GET").some((c) => c.path === "/api/recipes?all=1")).toBe(true);
    const paper = document.querySelector("body > .print-root")!;
    expect(paper.querySelector(".pb-cover h1")!.textContent).toBe("Ada and Jo’s recipe book");
    expect(paper.querySelector(".pb-cover")!.textContent).toContain("5 recipes, printed ");
    expect((paper.querySelector(".pb-cover img") as HTMLImageElement).src).toContain("/mascots/brew.svg");
    expect([...paper.querySelectorAll(".pb-contents h3")].map((h) => h.textContent)).toEqual(["Big pots", "Weeknights", "More recipes"]);
    // A to Z within each chapter, in the contents and in the pages after them.
    const order = ["Chicken pie", "Red lentil dal", "Sesame noodles", "Bean stew", "Lemon pasta"];
    expect([...paper.querySelectorAll(".pb-contents li span:first-child")].map((s) => s.textContent)).toEqual(order);
    expect([...paper.querySelectorAll(".pb-recipe h2")].map((h) => h.textContent)).toEqual(order);
    expect(paper.querySelectorAll(".pb-note")).toHaveLength(1);
  });

  test("a book that couldn’t be fetched says so, and nothing is printed", async () => {
    const { refuse } = server();
    await contents();
    refuse("GET", 500, "Your recipes couldn’t be loaded or saved just now. Please try again.");
    fireEvent.click(button("Print the book"));
    expect((await screen.findByRole("alert")).textContent).toBe("Your recipes couldn’t be loaded or saved just now. Please try again.");
    expect(window.print).not.toHaveBeenCalled();
    expect(document.querySelector(".print-root")).toBeNull();
  });
});

describe("the book in a dinner’s form", () => {
  test("a recipe is used as written, or scaled to the plates this dinner is for; the page is for choosing, nothing else", async () => {
    server();
    const onUse = vi.fn(), onClose = vi.fn();
    await page(/Red lentil dal/, { owner: undefined, onUse, onClose, portions: 9 });
    // No cooking, sharing, printing, chapter or note here: the dinner's form is underneath, waiting.
    for (const name of ["Cook it", "Share", "Copy", "Print"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByLabelText("my note")).toBeNull();

    fireEvent.click(button("Use this recipe"));
    expect(onUse).toHaveBeenLastCalledWith(DAL);

    fireEvent.click(button("This dinner’s 9 plates"));
    expect(serves().value).toBe("9");
    expect(screen.queryByRole("button", { name: /This dinner’s/ })).toBeNull();
    fireEvent.click(button("Use this recipe"));
    const used = onUse.mock.calls.at(-1)![0] as DinnerRecipe;
    expect(used.servings).toBe(9);
    expect(used.ingredients.map((i) => i.quantity)).toEqual(["450 g", "2¼ tins", "a thumb", ""]);
    expect(used.steps).toEqual(DAL.steps);
    expect(used.nutrition).toEqual(DAL.nutrition);
    fireEvent.click(button("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("its contents have no way to make a recipe or print the book, and an empty book points to where one is made", async () => {
    server();
    const first = await contents({ owner: undefined, onUse: () => {}, onClose: () => {} });
    expect(screen.getByText("your recipe book")).toBeTruthy();
    for (const name of ["Write a recipe", "Plan with AI", "Print the book"]) expect(screen.queryByRole("button", { name })).toBeNull();
    first.unmount();
    server([]);
    renderIn(<RecipeLibrary onUse={() => {}} onClose={() => {}} />);
    expect(await screen.findByText("Save one from a dinner, or write one from People.")).toBeTruthy();
  });
});

describe("a food style and things to leave out", () => {
  test("every recipe says the style its words suit, and a style narrows the contents to what suits it", async () => {
    server();
    await contents();
    // The dal, the noodles and the stew have nothing from an animal; the pasta has crème fraîche; the pie has chicken, and says nothing.
    expect(button(/Red lentil dal/).textContent).toContain("Vegan");
    expect(button(/Lemon pasta/).textContent).toContain("Vegetarian");
    expect(button(/Chicken pie/).querySelector(".style-tag")).toBeNull();

    fireEvent.click(button("Vegan"));
    expect(button("Vegan").getAttribute("aria-pressed")).toBe("true");
    expect(listed()).toEqual(["Red lentil dal", "Sesame noodles", "Bean stew"]);
    // A vegan dish suits a vegetarian too. One style at a time: choosing another lets go of the first.
    fireEvent.click(button("Vegetarian"));
    expect(button("Vegan").getAttribute("aria-pressed")).toBe("false");
    expect(listed()).toEqual(["Red lentil dal", "Sesame noodles", "Bean stew", "Lemon pasta"]);
    expect(screen.getByRole("status").textContent).toBe("4 of 5 showing");
    fireEvent.click(button("Vegetarian"));
    expect(listed()).toHaveLength(5);

    fireEvent.click(button("Vegan"));
    fireEvent.click(button("Starred"));
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "name" } });
    expect(listed()).toEqual(["Red lentil dal", "Sesame noodles"]);
  });

  test("Free from leaves out what a recipe names and what its ingredients point to, says how many, and is kept on the device", async () => {
    server();
    const first = await contents();
    // In Filters: the 14, one press each, and a way to say anything else.
    const rail = within(screen.getByRole("group", { name: "Leave out recipes with" }));
    expect(rail.getAllByRole("button").map((b) => b.textContent!.trim())).toEqual(
      ["Gluten", "Dairy", "Eggs", "Tree nuts", "Peanuts", "Soy", "Fish", "Crustaceans", "Molluscs", "Sesame", "Celery", "Mustard", "Lupin", "Sulphites", "Something else"]);
    // What it goes by is said once something is left out, and not before.
    expect(screen.queryByText(/check the labels/)).toBeNull();

    // Sesame: nobody named it on the noodles, and tahini is sesame all the same. Mustard: the dal names it.
    fireEvent.click(rail.getByRole("button", { name: "Sesame" }));
    expect(listed()).toEqual(["Red lentil dal", "Chicken pie", "Bean stew", "Lemon pasta"]);
    expect(screen.getByText("Leaving out anything with sesame: 1 recipe hidden.")).toBeTruthy();
    expect(screen.getByText(/check the labels/)).toBeTruthy();
    fireEvent.click(rail.getByRole("button", { name: "Mustard" }));
    expect(listed()).toEqual(["Chicken pie", "Bean stew", "Lemon pasta"]);
    expect(screen.getByText("Leaving out anything with sesame or mustard: 2 recipes hidden.")).toBeTruthy();
    expect(rail.getAllByRole("button", { pressed: true }).map((b) => b.textContent)).toEqual(["Sesame", "Mustard"]);
    expect(JSON.parse(localStorage.getItem("chow.book.avoid")!)).toEqual(["Sesame", "Mustard"]);

    // The book opened again on this device still leaves them out, and says so before anything is pressed.
    first.unmount();
    renderIn(<RecipeLibrary owner={{ names: "Ada" }} />);
    await screen.findByRole("button", { name: /Chicken pie/ });
    expect(listed()).toEqual(["Chicken pie", "Bean stew", "Lemon pasta"]);
    expect(screen.getByText(/Leaving out anything with sesame or mustard/)).toBeTruthy();
    fireEvent.click(button("Clear saved exclusions"));
    expect(listed()).toHaveLength(5);
    expect(localStorage.getItem("chow.book.avoid")).toBeNull();
  });

  test("anything else can be left out by typing it, and a word that names one of the 14 is that one", async () => {
    server();
    await contents();
    const panel = within(screen.getByRole("group", { name: "Leave out recipes with" }));
    expect(screen.queryByLabelText("Anything else to leave out")).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "Something else" }));
    const more = screen.getByLabelText("Anything else to leave out") as HTMLInputElement;
    expect(button("Leave out").disabled).toBe(true);

    fireEvent.change(more, { target: { value: "Lentil" } });
    fireEvent.keyDown(more, { key: "Enter" });
    expect(more.value).toBe("");
    expect(listed()).toEqual(["Chicken pie", "Sesame noodles", "Bean stew", "Lemon pasta"]);
    fireEvent.change(more, { target: { value: "milk" } });
    fireEvent.click(button("Leave out"));
    // "milk" is Dairy, and the pasta's crème fraîche is dairy though the recipe names none.
    expect(panel.getByRole("button", { name: "Dairy" }).getAttribute("aria-pressed")).toBe("true");
    expect(listed()).toEqual(["Chicken pie", "Sesame noodles", "Bean stew"]);
    expect(screen.getByText("Leaving out anything with dairy or lentil: 2 recipes hidden.")).toBeTruthy();
    // A typed word is taken off by its own chip.
    fireEvent.click(panel.getByRole("button", { name: "lentil" }));
    expect(listed()).toEqual(["Red lentil dal", "Chicken pie", "Sesame noodles", "Bean stew"]);
  });

  test("a search can say it in words: “no dairy”, “sesame-free”, “vegan”", async () => {
    server();
    await contents();
    const search = screen.getByLabelText("Search by name or ingredient");
    fireEvent.change(search, { target: { value: "no dairy" } });
    expect(listed()).toEqual(["Red lentil dal", "Chicken pie", "Sesame noodles", "Bean stew"]);
    expect(screen.getByText("Leaving out anything with dairy: 1 recipe hidden.")).toBeTruthy();
    // Nothing was pressed, so there's nothing to take back but the words.
    expect(screen.queryByRole("button", { name: "Clear saved exclusions" })).toBeNull();
    fireEvent.change(search, { target: { value: "sesame-free vegan" } });
    expect(listed()).toEqual(["Red lentil dal", "Bean stew"]);
    fireEvent.change(search, { target: { value: "vegan pie" } });
    expect(screen.getByText("No recipes match “vegan pie”.")).toBeTruthy();
  });

  test("with nothing left, it says what was asked for", async () => {
    server();
    await contents();
    fireEvent.click(button("Vegan"));
    for (const a of ["Sesame", "Mustard"]) fireEvent.click(within(screen.getByRole("group", { name: "Leave out recipes with" })).getByRole("button", { name: a }));
    fireEvent.click(button("30 min or less"));
    expect(listed()).toEqual(["Bean stew"]);
    fireEvent.click(button("Starred"));
    expect(screen.getByText("Nothing starred here is vegan and free from sesame or mustard and takes 30 minutes or less.")).toBeTruthy();
  });

  test("a recipe’s page says its style, what its ingredients point to that it doesn’t name, and warns of what’s being left out", async () => {
    server();
    localStorage.setItem("chow.book.avoid", JSON.stringify(["Dairy", "Sesame"]));
    // Opened from People, where nothing is left out: the page says so itself.
    renderIn(<RecipeLibrary owner={{ names: "Ada" }} start={id(1)} />);
    expect(await screen.findByText("Lemon pasta", { selector: ".hero-title" })).toBeTruthy();
    expect(document.querySelector(".recipe-head .style-tag")!.textContent).toBe("Vegetarian");
    expect(screen.getByText("17 min in all")).toBeTruthy();
    // With the ingredient that says so, so it's plain what to swap or check.
    expect(screen.getByText(/which you’re leaving out/).textContent).toBe("This has dairy (crème fraîche), which you’re leaving out.");
    const spotted = document.querySelector(".spotted")!;
    expect(spotted.textContent).toBe("Its ingredients also point to dairy (crème fraîche). Check the labels before you cook.");
  });

  test("what’s left out is said with what says so: the ingredients, or nothing for an allergen the recipe only names", async () => {
    server();
    localStorage.setItem("chow.book.avoid", JSON.stringify(["Mustard", "lentil"]));
    renderIn(<RecipeLibrary owner={{ names: "Ada" }} start={id(5)} />);
    expect(await screen.findByText("Red lentil dal", { selector: ".hero-title" })).toBeTruthy();
    expect(screen.getByText(/which you’re leaving out/).textContent).toBe("This has mustard and lentil (red lentils), which you’re leaving out.");
  });

  test("each recipe’s row names the allergens it holds, named or pointed to, before it’s opened", async () => {
    server();
    const book = await contents();
    expect(button(/Red lentil dal/).textContent).toContain("Has mustard");
    // Nobody named dairy on the pasta or sesame on the noodles: the crème fraîche and the tahini did.
    expect(button(/Lemon pasta/).textContent).toContain("Has dairy");
    expect(button(/Sesame noodles/).textContent).toContain("Has sesame");
    expect(button(/Bean stew/).textContent).not.toContain("Has");
    book.unmount();
    // The card in People is the front of the book, and leaves that to the contents.
    renderIn(<MyRecipes owner={{ names: "Ada" }} onOpen={() => {}} onNew={() => {}} />);
    expect((await screen.findByRole("button", { name: /Red lentil dal/ })).textContent).not.toContain("Has");
  });

  test("a search can say an allergy the way it’s said: “lactose intolerant”, “sesame allergy”, “no mustard or dairy”", async () => {
    server();
    await contents();
    const search = screen.getByLabelText("Search by name or ingredient");
    fireEvent.change(search, { target: { value: "lactose intolerant" } });
    expect(listed()).toEqual(["Red lentil dal", "Chicken pie", "Sesame noodles", "Bean stew"]);
    fireEvent.change(search, { target: { value: "sesame allergy" } });
    expect(screen.getByText("Leaving out anything with sesame: 1 recipe hidden.")).toBeTruthy();
    fireEvent.change(search, { target: { value: "stew no mustard or dairy" } });
    expect(listed()).toEqual(["Bean stew"]);
    expect(screen.getByText("Leaving out anything with dairy or mustard: 2 recipes hidden.")).toBeTruthy();
  });

  test("a word searched for that names an allergen can be taken the other way, and left out instead", async () => {
    server();
    await contents();
    const search = screen.getByLabelText("Search by name or ingredient") as HTMLInputElement;
    expect(screen.queryByRole("group", { name: "Or leave it out" })).toBeNull();
    // Looking for sesame finds what has it, which may be the opposite of what was meant.
    fireEvent.change(search, { target: { value: "noodles Sesame" } });
    expect(listed()).toEqual(["Sesame noodles"]);
    fireEvent.click(within(screen.getByRole("group", { name: "Or leave it out" })).getByRole("button", { name: "Leave out sesame instead" }));
    expect(search.value).toBe("noodles");
    expect(screen.getByText("No recipes match “noodles” here.")).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Leave out recipes with" })).getByRole("button", { name: "Sesame" }).getAttribute("aria-pressed")).toBe("true");
    expect(JSON.parse(localStorage.getItem("chow.book.avoid")!)).toEqual(["Sesame"]);
    expect(screen.queryByRole("group", { name: "Or leave it out" })).toBeNull();
    // "Nuts" is both kinds, as it is everywhere here.
    fireEvent.change(search, { target: { value: "nuts" } });
    expect(button("Leave out tree nuts or peanuts instead")).toBeTruthy();
  });

  test("a recipe that names all its ingredients point to has nothing more to say", async () => {
    server();
    await page(/Red lentil dal/);
    expect(document.querySelector(".spotted")).toBeNull();
    expect(screen.queryByText(/which you’re leaving out/)).toBeNull();
    expect(document.querySelector(".recipe-head .style-tag")!.textContent).toBe("Vegan");
  });

  test("the editor names the 14 as chips, and offers to name what the ingredients point to", async () => {
    const { sent } = server();
    await page(/Lemon pasta/);
    fireEvent.click(button("Edit recipe"));
    const field = screen.getByLabelText("allergens") as HTMLInputElement;
    expect(field.value).toBe("");
    expect(screen.getByText("Your ingredients point to dairy (crème fraîche).")).toBeTruthy();
    fireEvent.click(button("Name it"));
    expect(field.value).toBe("dairy");
    expect(screen.queryByText(/Your ingredients point to/)).toBeNull();
    const chips = within(screen.getByRole("group", { name: "The 14 allergens" }));
    expect(chips.getByRole("button", { name: "Dairy" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chips.getByRole("button", { name: "Gluten" }));
    expect(field.value).toBe("dairy, gluten");
    fireEvent.click(chips.getByRole("button", { name: "Dairy" }));
    expect(field.value).toBe("gluten");
    // Typing a new ingredient is read as it's typed.
    fireEvent.change(screen.getByLabelText("Ingredient 1", { exact: true }), { target: { value: "soy sauce" } });
    expect(screen.getByText("Your ingredients point to soy (soy sauce).")).toBeTruthy();
    fireEvent.click(button("Name it"));
    fireEvent.click(button("Save changes"));
    await screen.findByText("Saved your changes to Lemon pasta.");
    expect((sent("PUT")[0]!.body as DinnerRecipe).allergens).toEqual(["gluten", "soy"]);
  });
});

describe("a kind of dish and a chapter", () => {
  const kindRail = () => within(screen.getByRole("group", { name: "Kind of dish" }));
  const kindsOffered = () => kindRail().getAllByRole("button").map((b) => b.textContent!.trim());

  test("the contents offer the kinds of dish the book has, read from each name, with how many of each", async () => {
    server();
    await contents();
    // A dal is a curry, and nobody had to say so. Each number is how many pressing it would show.
    expect(kindsOffered()).toEqual(["Curries1", "Pasta1", "Noodles1", "Stews1", "Bakes & roasts1"]);
    // The number is for the eye: the button is named for its kind alone.
    fireEvent.click(kindRail().getByRole("button", { name: "Curries" }));
    expect(listed()).toEqual(["Red lentil dal"]);
    expect(kindRail().getByRole("button", { name: "Curries" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("1 of 5 showing");
    // One kind at a time, and pressed again it's let go of.
    fireEvent.click(kindRail().getByRole("button", { name: "Stews" }));
    expect(listed()).toEqual(["Bean stew"]);
    fireEvent.click(kindRail().getByRole("button", { name: "Stews" }));
    expect(listed()).toHaveLength(5);
  });

  test("the cook’s own desserts are a kind of their own, last in the rail, and a search for dessert finds them", async () => {
    const crumble = recipe("Apple crumble", { prepMinutes: 15, cookMinutes: 40, ingredients: [{ quantity: "800 g", item: "Bramley apples" }, { quantity: "100 g", item: "butter" }, { quantity: "150 g", item: "plain flour" }], allergens: ["gluten", "dairy"] });
    server([{ id: id(6), savedAt: 6000, starred: false, chapter: "", note: "", recipe: crumble }, ...BOOK()]);
    await contents();
    // The chicken pie is still a bake: a crumble named for its apples is a dessert, and nobody had to file it as one.
    expect(kindsOffered()).toEqual(["Curries1", "Pasta1", "Noodles1", "Stews1", "Bakes & roasts1", "Desserts1"]);
    fireEvent.click(kindRail().getByRole("button", { name: "Desserts" }));
    expect(listed()).toEqual(["Apple crumble"]);
    expect(screen.getByRole("status").textContent).toBe("1 of 6 showing");
    fireEvent.click(kindRail().getByRole("button", { name: "Desserts" }));
    fireEvent.change(screen.getByLabelText("Search by name or ingredient"), { target: { value: "dessert" } });
    expect(listed()).toEqual(["Apple crumble"]);
    // What's left out is left out of dessert too.
    fireEvent.change(screen.getByLabelText("Search by name or ingredient"), { target: { value: "dessert no dairy" } });
    expect(listed()).toEqual([]);
  });

  test("what’s offered goes by everything else asked for, and a kind with nothing left stays to be let go of", async () => {
    server();
    await contents();
    fireEvent.click(button("Vegan"));
    expect(kindsOffered()).toEqual(["Curries1", "Noodles1", "Stews1"]);
    fireEvent.click(button("Vegan"));
    fireEvent.click(kindRail().getByRole("button", { name: "Bakes & roasts" }));
    expect(listed()).toEqual(["Chicken pie"]);
    fireEvent.click(button("Vegan"));
    expect(screen.getByText("No bakes & roasts are vegan.")).toBeTruthy();
    expect(kindRail().getByRole("button", { name: "Bakes & roasts" }).getAttribute("aria-pressed")).toBe("true");
    // One way back from everything pressed. What's left out on this device isn't one of them.
    fireEvent.click(within(screen.getByRole("group", { name: "Leave out recipes with" })).getByRole("button", { name: "Lupin" }));
    fireEvent.click(button("Clear the filters"));
    expect(listed()).toHaveLength(5);
    expect(button("Vegan").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText(/Leaving out anything with lupin/)).toBeTruthy();
  });

  test("a search finds a kind of dish by its plain name, whatever the recipe is called", async () => {
    server();
    await contents();
    const search = screen.getByLabelText("Search by name or ingredient");
    fireEvent.change(search, { target: { value: "curry" } });
    expect(listed()).toEqual(["Red lentil dal"]);
    fireEvent.change(search, { target: { value: "curry coconut" } });
    expect(listed()).toEqual(["Red lentil dal"]);
    fireEvent.change(search, { target: { value: "curry chicken" } });
    expect(screen.getByText("No recipes match “curry chicken”.")).toBeTruthy();
  });

  test("the contents narrow to one chapter, each with how many it would show", async () => {
    server();
    await contents();
    const chapter = screen.getByLabelText("Chapter") as unknown as HTMLSelectElement;
    expect([...chapter.options].map((o) => o.textContent)).toEqual(["All chapters", "Big pots (2)", "Weeknights (1)"]);
    fireEvent.change(chapter, { target: { value: "Big pots" } });
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["Big pots"]);
    expect(listed()).toEqual(["Red lentil dal", "Chicken pie"]);
    // The numbers go by what else is asked for, and a chapter with nothing to show can't be chosen.
    fireEvent.click(button("Starred"));
    expect([...chapter.options].map((o) => [o.textContent, o.disabled])).toEqual([["All chapters", false], ["Big pots (1)", false], ["Weeknights (1)", false]]);
    fireEvent.click(button("30 min or less"));
    expect(screen.getByText("No starred recipes in Big pots take 30 minutes or less.")).toBeTruthy();
    expect([...chapter.options].map((o) => [o.textContent, o.disabled])).toEqual([["All chapters", false], ["Big pots (0)", false], ["Weeknights (1)", false]]);
    fireEvent.change(chapter, { target: { value: "" } });
    expect(listed()).toEqual(["Sesame noodles"]);
    expect([...chapter.options].find((o) => o.value === "Big pots")!.disabled).toBe(true);
  });

  test("a book with no chapters has none to choose", async () => {
    server(BOOK().map((r) => ({ ...r, chapter: "" })));
    await contents();
    expect(screen.queryByLabelText("Chapter")).toBeNull();
    expect(screen.getByLabelText("Order")).toBeTruthy();
  });
});

describe("the chow cookbook", () => {
  /** The cookbook's contents, opened from the book's own. */
  async function cookbook(props: Partial<Parameters<typeof RecipeLibrary>[0]> = {}) {
    const view = await contents(props);
    fireEvent.click(within(screen.getByRole("group", { name: "Which book" })).getByRole("button", { name: "Cookbook" }));
    await screen.findByRole("button", { name: /Tarka dal/ });
    return view;
  }

  test("sits beside the cook’s own book: its recipes by cuisine, A to Z, with what each suits and no star to give", async () => {
    server();
    await cookbook();
    expect(screen.getByText("the chow cookbook")).toBeTruthy();
    expect(screen.getByText("4 recipes to start from")).toBeTruthy();
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["Indian", "Italian", "Thai"]);
    expect(listed()).toEqual(["Butter chicken", "Tarka dal", "Cacio e pepe", "Prawn pad thai"]);
    expect(screen.getByRole("status").textContent).toBe("4 recipes");
    expect(button(/Tarka dal/).textContent).toContain("Vegan");
    expect(button(/Prawn pad thai/).textContent).toContain("Pescatarian");
    // Nothing of a book's own here: no star to narrow by, nothing newest, no recipe to write and no book to print.
    expect(screen.queryByRole("button", { name: "Starred" })).toBeNull();
    expect([...(screen.getByLabelText("Order") as unknown as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["A to Z", "Quickest"]);
    for (const name of ["Write a recipe", "Plan with AI", "Print the book"]) expect(screen.queryByRole("button", { name })).toBeNull();

    // And back to the cook's own.
    fireEvent.click(within(screen.getByRole("group", { name: "Which book" })).getByRole("button", { name: "Your book" }));
    expect(listed()).toEqual(["Red lentil dal", "Chicken pie", "Sesame noodles", "Bean stew", "Lemon pasta"]);
    expect(button("Write a recipe")).toBeTruthy();
  });

  test("is searched and narrowed as a book is, by cuisine too, and what’s left out here is left out there", async () => {
    server();
    await cookbook();
    const search = screen.getByLabelText("Search by name or ingredient");
    fireEvent.change(search, { target: { value: "indian" } });
    expect(listed()).toEqual(["Butter chicken", "Tarka dal"]);
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(button("Vegetarian"));
    expect(listed()).toEqual(["Tarka dal", "Cacio e pepe"]);
    fireEvent.click(button("Vegetarian"));
    fireEvent.click(within(screen.getByRole("group", { name: "Leave out recipes with" })).getByRole("button", { name: "Dairy" }));
    expect(listed()).toEqual(["Tarka dal", "Prawn pad thai"]);
    expect(screen.getByRole("status").textContent).toBe("2 of 4 showing");
    fireEvent.click(button("30 min or less"));
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "quickest" } });
    expect(listed()).toEqual(["Tarka dal", "Prawn pad thai"]);
    // The cook's own book leaves dairy out too: the pasta's crème fraîche, and nothing else there.
    fireEvent.click(within(screen.getByRole("group", { name: "Which book" })).getByRole("button", { name: "Your book" }));
    expect(listed()).toEqual(["Sesame noodles", "Bean stew"]);
  });

  test("narrows to one cuisine or one kind of dish, and what’s chosen there is let be in the cook’s own book", async () => {
    server();
    await cookbook();
    const cuisine = screen.getByLabelText("Cuisine") as unknown as HTMLSelectElement;
    expect([...cuisine.options].map((o) => o.textContent)).toEqual(["All cuisines", "Indian (2)", "Italian (1)", "Thai (1)"]);
    const kinds = within(screen.getByRole("group", { name: "Kind of dish" }));
    // Cacio e pepe says nothing of what it is: its spaghetti does.
    expect(kinds.getAllByRole("button").map((b) => b.textContent!.trim())).toEqual(["Curries2", "Pasta1", "Noodles1"]);
    fireEvent.change(cuisine, { target: { value: "Indian" } });
    expect(listed()).toEqual(["Butter chicken", "Tarka dal"]);
    expect(screen.getByRole("status").textContent).toBe("2 of 4 showing");
    fireEvent.click(button("Vegan"));
    expect(listed()).toEqual(["Tarka dal"]);
    expect([...cuisine.options].map((o) => [o.textContent, o.disabled])).toEqual([["All cuisines", false], ["Indian (1)", false], ["Italian (0)", true], ["Thai (0)", true]]);
    // The cook's own book has no Indian chapter: every vegan recipe of theirs shows.
    fireEvent.click(within(screen.getByRole("group", { name: "Which book" })).getByRole("button", { name: "Your book" }));
    expect(listed()).toEqual(["Red lentil dal", "Sesame noodles", "Bean stew"]);
    expect((screen.getByLabelText("Chapter") as unknown as HTMLSelectElement).value).toBe("");
    // And back in the cookbook it's Indian still.
    fireEvent.click(within(screen.getByRole("group", { name: "Which book" })).getByRole("button", { name: "Cookbook" }));
    expect(listed()).toEqual(["Tarka dal"]);
  });

  test("Surprise me opens any one of the recipes showing", async () => {
    server();
    await cookbook();
    const chance = vi.spyOn(Math, "random").mockReturnValue(0.99);
    fireEvent.click(button("Surprise me"));
    expect(await screen.findByText("Prawn pad thai", { selector: ".hero-title" })).toBeTruthy();
    fireEvent.click(button("Back to the contents"));
    // Only ever from what's showing: with the vegetarian dishes alone, the first of the two.
    fireEvent.click(button("Vegetarian"));
    chance.mockReturnValue(0);
    fireEvent.click(button("Surprise me"));
    expect(await screen.findByText("Tarka dal", { selector: ".hero-title" })).toBeTruthy();
    fireEvent.click(button("Back to the contents"));
    fireEvent.change(screen.getByLabelText("Search by name or ingredient"), { target: { value: "no such dish" } });
    expect(button("Surprise me").disabled).toBe(true);
    chance.mockRestore();
  });

  test("a recipe’s page is for cooking from and for adding to the cook’s book: nothing to star, file, change or remove", async () => {
    const { sent, rows } = server();
    await cookbook();
    fireEvent.click(button(/Tarka dal/));
    expect(await screen.findByText("Tarka dal", { selector: ".hero-title" })).toBeTruthy();
    expect(screen.getByText("chow cookbook, Indian")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText("Tarka dal", { selector: ".hero-title" })));
    expect(sent("GET").filter((c) => c.path.includes("id="))).toHaveLength(0);
    for (const name of [/^Star /, "Edit recipe", "Remove from the book"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByLabelText("my note")).toBeNull();
    expect(screen.queryByRole("region", { name: "Its place in your book" })).toBeNull();
    for (const name of ["Cook it", "Print"]) expect(button(name)).toBeTruthy();
    // It scales as any page does.
    fireEvent.click(button("One more serving"));
    expect(amounts()[0]).toBe("315 g red lentils");

    // Added as written, for four, whatever the page is showing: a copy that's the cook's own.
    fireEvent.click(button("Add to your book"));
    expect(await screen.findByText("Added Tarka dal to your recipe book.")).toBeTruthy();
    expect(sent("POST")).toHaveLength(1);
    expect(sent("POST")[0]!.body).toEqual(COOKBOOK[0]!.recipe);
    expect(rows[0]!.recipe.name).toBe("Tarka dal");
    expect(screen.queryByRole("button", { name: "Add to your book" })).toBeNull();
    expect(screen.getByText("In your recipe book")).toBeTruthy();

    // The pages turn through the cookbook, in its contents' order; back in the contents, the one added is ticked.
    const pager = within(screen.getByRole("group", { name: "Turn the page" }));
    expect(pager.getByText("2 of 4")).toBeTruthy();
    fireEvent.click(pager.getByRole("button", { name: "Next recipe" }));
    expect(await screen.findByText("Cacio e pepe", { selector: ".hero-title" })).toBeTruthy();
    expect(button("Add to your book")).toBeTruthy();
    fireEvent.click(button("Back to the contents"));
    expect(button(/Tarka dal/).textContent).toContain("in your book");
    expect(button(/Cacio e pepe/).textContent).not.toContain("in your book");
    // And it's in the cook's own book, newest.
    fireEvent.click(within(screen.getByRole("group", { name: "Which book" })).getByRole("button", { name: "Your book" }));
    expect(listed()).toContain("Tarka dal");
    expect(screen.getByRole("status").textContent).toBe("6 of 100 recipes");
  });

  test("adding one that couldn’t be saved says why, and can be tried again", async () => {
    const { refuse, sent } = server();
    await cookbook();
    fireEvent.click(button(/Butter chicken/));
    await screen.findByText("Butter chicken", { selector: ".hero-title" });
    refuse("POST", 409, "Your recipe book is full (100 recipes). Remove one to save another.");
    fireEvent.click(button("Add to your book"));
    expect((await screen.findByRole("alert")).textContent).toBe("Your recipe book is full (100 recipes). Remove one to save another.");
    fireEvent.click(button("Add to your book"));
    expect(await screen.findByText("Added Butter chicken to your recipe book.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sent("POST")).toHaveLength(2);
  });

  test("a full book can’t take another, and the page says so in place of the button", async () => {
    const full = Array.from({ length: 100 }, (_, k): SavedRecipe => ({
      id: `00000000-0000-4000-8000-${String(k).padStart(12, "0")}`, savedAt: k, starred: false, chapter: "", note: "", recipe: recipe(`Soup ${k}`),
    }));
    server(full);
    renderIn(<RecipeLibrary owner={{ names: "Ada" }} make="pick" />);
    fireEvent.click(await screen.findByRole("button", { name: /Tarka dal/ }));
    await screen.findByText("Tarka dal", { selector: ".hero-title" });
    await waitFor(() => expect(screen.getByText("Your recipe book is full. Remove a recipe to add this one.")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Add to your book" })).toBeNull();
  });

  test("an empty book points to it, and People’s card opens straight onto it", async () => {
    server([]);
    const first = renderIn(<RecipeLibrary owner={{ names: "Ada" }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Browse the chow cookbook" }));
    expect(await screen.findByRole("button", { name: /Tarka dal/ })).toBeTruthy();
    first.unmount();

    const onNew = vi.fn();
    const card = renderIn(<MyRecipes owner={{ names: "Ada" }} onOpen={() => {}} onNew={onNew} />);
    fireEvent.click(await screen.findByRole("button", { name: "Browse the cookbook" }));
    expect(onNew).toHaveBeenLastCalledWith("pick");
    card.unmount();
    renderIn(<RecipeLibrary owner={{ names: "Ada" }} make="pick" />);
    expect(await screen.findByRole("button", { name: /Tarka dal/ })).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Which book" })).getByRole("button", { name: "Cookbook" }).getAttribute("aria-pressed")).toBe("true");
  });

  test("from a dinner’s form a cookbook recipe is used for the plates asked for, or added to the book as well", async () => {
    const { sent } = server();
    const onUse = vi.fn();
    await cookbook({ owner: undefined, onUse, onClose: () => {}, portions: 8 });
    expect(screen.getByText(/Use one for this dinner/)).toBeTruthy();
    fireEvent.click(button(/Cacio e pepe/));
    await screen.findByText("Cacio e pepe", { selector: ".hero-title" });
    expect(screen.queryByRole("button", { name: "Cook it" })).toBeNull();
    fireEvent.click(button("This dinner’s 8 plates"));
    fireEvent.click(button("Use this recipe"));
    const used = onUse.mock.calls.at(-1)![0] as DinnerRecipe;
    expect([used.name, used.servings]).toEqual(["Cacio e pepe", 8]);
    expect(used.ingredients.map((i) => i.quantity)).toEqual(["800 g", "300 g"]);
    // No nutrition estimate: a dinner that uses it never reads as planned with AI.
    expect(used.nutrition).toBeUndefined();
    fireEvent.click(button("Add to your book"));
    expect(await screen.findByText("Added Cacio e pepe to your recipe book.")).toBeTruthy();
    expect((sent("POST")[0]!.body as DinnerRecipe).servings).toBe(4);
  });
});
