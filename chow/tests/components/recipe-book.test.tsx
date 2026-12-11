import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MyRecipes, RecipeLibrary } from "../../app/components/saved-recipes";
import type { DinnerRecipe, SavedRecipe } from "../../app/lib/types";
import { renderIn } from "./fixtures";

// The recipe book on screen (app/components/saved-recipes.tsx and recipe-page.tsx): its card in People, its contents
// chapter by chapter, and a recipe's own page, where the cook scales it, ticks off ingredients, stars it, files it under
// a chapter, keeps a note on it, and prints or shares it. The server is stood in for by the few routes of /api/recipes
// (app/api/recipes/route.ts), kept in memory and answering as the real ones do; what they refuse is in
// tests/saved-recipes.test.mjs. Cooking a recipe step by step is in cook-mode.test.tsx.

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
    starred: s.starred, chapter: s.chapter, items: s.recipe.ingredients.map((i) => i.item),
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

beforeEach(() => { window.print = vi.fn(); });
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
    expect(document.activeElement).toBe(title);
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
