import { expect, test } from "@playwright/test";
import { signUp } from "./sign-up";

// The recipe book in a real browser, end to end: a recipe written by hand lands in the book and opens on its own
// page; it's starred, filed under a chapter and given a note; scaled to other plates; cooked a step at a time with a
// timer running; found again in the contents under its chapter; and drawn for the printer with the app out of the way.
// And the chow cookbook: narrowed to a way of eating, to what someone can't eat, to a kind of dish and to a cuisine.
// And a dinner's recipe, which reads in the dinner's own sheet as a page of the book does: scaled to the plates booked,
// cooked from there with the whole screen the stove's, and kept in the book with one press.
// The group is made through the API, as the smoke test makes its own. The page's own Content-Security-Policy must
// refuse nothing along the way.

const tag = Date.now().toString(36);
const origin = () => new URL(test.info().project.use.baseURL!).origin;

const blocked: string[] = [];
test.beforeEach(({ context }) => {
  blocked.length = 0;
  context.on("console", (message) => { if (/Content Security Policy|Content-Security-Policy/i.test(message.text())) blocked.push(message.text()); });
});
test.afterEach(() => { expect(blocked, "the page's own policy refused something").toEqual([]); });

test("a recipe is written into the book, marked, scaled, cooked with a timer, found under its chapter and printed", async ({ page }) => {
  // The print dialog is the browser's own: it's stood in for, and counted.
  await page.addInitScript(() => {
    const w = window as unknown as { printed: number };
    w.printed = 0;
    window.print = () => { w.printed += 1; };
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await signUp(page, `book-${tag}@example.test`, "Ada", "A recipe book password " + tag);
  await expect(page.getByRole("heading", { name: "Find your table" })).toBeVisible();
  const made = await page.request.post("api/chow", {
    headers: { Origin: origin() },
    data: {
      action: "group.create", name: "Book supper", description: "Big pots, small kitchen.", area: "Camden", color: "matcha", eligibility: "mixed",
      contributionRule: "household", listed: false, accepting: true, maxDiners: 6, weeklyPrice: 0, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
      venue: { name: "Ada’s", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 },
    },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  await page.reload();
  await page.getByRole("navigation", { name: "Group sections" }).getByRole("button", { name: /^People/ }).click();

  // The book in People: closed, titled for its household, and empty.
  const card = page.getByRole("region", { name: "recipe book" });
  await expect(card.getByText("Nothing in it yet")).toBeVisible();
  await expect(card.getByText("Ada’s recipe book")).toBeVisible();

  // A recipe written by hand.
  await card.getByRole("button", { name: "Write a recipe" }).click();
  const sheet = page.getByRole("dialog", { name: "Ada’s recipe book" });
  await sheet.getByLabel("name").fill("Red lentil dal");
  await sheet.getByLabel("serves").fill("4");
  await sheet.getByLabel("prep (min)").fill("10");
  await sheet.getByLabel("cook (min)").fill("25");
  await sheet.getByLabel("Amount of ingredient 1").fill("200 g");
  await sheet.getByLabel("Ingredient 1", { exact: true }).fill("red lentils");
  await sheet.getByRole("button", { name: "Add ingredient" }).click();
  await sheet.getByLabel("Amount of ingredient 2").fill("1 tin");
  await sheet.getByLabel("Ingredient 2", { exact: true }).fill("coconut milk");
  await sheet.getByLabel("Step 1", { exact: true }).fill("Rinse the lentils.");
  await sheet.getByRole("button", { name: "Add step" }).click();
  await sheet.getByLabel("Step 2", { exact: true }).fill("Simmer for 20 minutes with the coconut milk.");
  await sheet.getByRole("button", { name: "Save to recipe book" }).click();
  await expect(sheet.getByText("Saved Red lentil dal to your recipe book.")).toBeVisible();

  // Its place in the book: a star, a chapter of its own, and a note.
  const star = sheet.getByRole("button", { name: "Star Red lentil dal" });
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: "Add to a chapter" }).click();
  await sheet.getByLabel("New chapter").fill("Big pots");
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Big pots" })).toBeFocused();
  await sheet.getByLabel("my note").fill("Double the ginger.");
  await sheet.getByRole("button", { name: "Save note" }).click();
  await expect(sheet.getByText("Note saved.")).toBeVisible();

  // For ten instead of four: the amounts follow, on the page only.
  await sheet.getByLabel("cook it for").fill("10");
  await expect(sheet.getByRole("checkbox", { name: "500 g red lentils" })).toBeVisible();
  await expect(sheet.getByRole("checkbox", { name: "2½ tins coconut milk" })).toBeVisible();
  await sheet.getByRole("checkbox", { name: "500 g red lentils" }).check();

  // At the stove: a step at a time, and the timer the second step asks for, counting down.
  await sheet.getByRole("button", { name: "Cook it" }).click();
  await expect(sheet.getByText("cooking for 10")).toBeVisible();
  await expect(sheet.getByText("Step 1 of 2")).toBeFocused();
  await sheet.getByRole("button", { name: "Next step" }).click();
  await expect(sheet.getByText("Simmer for 20 minutes with the coconut milk.")).toBeVisible();
  await sheet.getByRole("button", { name: "Start 20 min timer" }).click();
  const timers = sheet.getByRole("list", { name: "Timers" });
  await expect(timers.getByText(/^(20:00|19:5\d)$/)).toBeVisible();
  await expect(timers.getByText(/^19:5\d$/)).toBeVisible();
  // The whole screen is the stove's while it's open.
  const frame = await page.locator(".phone").boundingBox(), full = await page.locator(".sheet").boundingBox();
  expect(Math.round(full!.height)).toBe(Math.round(frame!.height));
  await sheet.getByRole("button", { name: "Back to recipe" }).click();
  // The page again, as it was left, with the timer still running on it.
  await expect(sheet.getByRole("button", { name: "Back to step 2" })).toBeVisible();
  await expect(sheet.getByRole("list", { name: "Timers" }).getByText(/^19:[0-5]\d$/)).toBeVisible();
  await expect(sheet.getByRole("checkbox", { name: "500 g red lentils" })).toBeChecked();

  // On paper: the recipe as it's showing, with the app out of the printer's way, and the dialog opened once.
  await sheet.getByRole("button", { name: "Print", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-root h2")).toHaveText("Red lentil dal");
  await expect(page.locator(".print-root .pb-facts")).toHaveText("Serves 10. Prep 10 min, cook 25 min.");
  await expect(page.locator(".print-root .pb-note")).toHaveText("My note: Double the ginger.");
  await expect(page.locator("#chow-root")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".print-root")).toHaveCount(0);
  await expect(page.locator("#chow-root")).toBeVisible();

  // The contents: under its chapter, starred, and found by what's in it.
  await sheet.getByRole("button", { name: "Back to the contents" }).click();
  const chapter = sheet.getByRole("region", { name: "Big pots" });
  await expect(chapter.getByRole("button", { name: /Red lentil dal.*starred/ })).toBeVisible();
  await sheet.getByLabel("Search by name or ingredient").fill("coconut");
  await expect(chapter.getByRole("button", { name: /Red lentil dal/ })).toBeVisible();
  await sheet.getByLabel("Search by name or ingredient").fill("anchovy");
  await expect(sheet.getByText("No recipes match “anchovy”.")).toBeVisible();

  // Closed again, the book in People has caught up, and survives a reload: it's the server's.
  await page.keyboard.press("Escape");
  await expect(card.getByText("1 recipe", { exact: true })).toBeVisible();
  await expect(card.getByText("1 starred, 1 chapter")).toBeVisible();
  await page.reload();
  await page.getByRole("navigation", { name: "Group sections" }).getByRole("button", { name: /^People/ }).click();
  await page.getByRole("region", { name: "recipe book" }).getByRole("button", { name: /Red lentil dal/ }).click();
  const again = page.getByRole("dialog", { name: "Ada’s recipe book" });
  await expect(again.getByRole("button", { name: "Star Red lentil dal" })).toHaveAttribute("aria-pressed", "true");
  await expect(again.getByLabel("my note")).toHaveValue("Double the ginger.");
  await expect(again.getByRole("button", { name: "Big pots" })).toBeVisible();
});

test("the chow cookbook is browsed, narrowed to what someone can eat, and a recipe from it is added to the book", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await signUp(page, `cookbook-${tag}@example.test`, "Bo", "A cookbook password " + tag);
  await expect(page.getByRole("heading", { name: "Find your table" })).toBeVisible();
  const made = await page.request.post("api/chow", {
    headers: { Origin: origin() },
    data: {
      action: "group.create", name: "Cookbook supper", description: "Big pots, small kitchen.", area: "Camden", color: "soda", eligibility: "mixed",
      contributionRule: "household", listed: false, accepting: true, maxDiners: 6, weeklyPrice: 0, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
      venue: { name: "Bo’s", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 },
    },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  await page.reload();
  await page.getByRole("navigation", { name: "Group sections" }).getByRole("button", { name: /^People/ }).click();

  // From the empty book in People, straight onto the cookbook: fetched only now, as its own part of the app.
  const card = page.getByRole("region", { name: "recipe book" });
  await card.getByRole("button", { name: "Browse the cookbook" }).click();
  const sheet = page.getByRole("dialog", { name: "Bo’s recipe book" });
  await expect(sheet.getByText("162 recipes to start from")).toBeVisible();
  await expect(sheet.getByRole("status")).toHaveText("162 recipes");
  const search = sheet.getByLabel("Search by name or ingredient");
  await search.fill("curry no nuts");
  await search.blur();
  await expect(sheet.getByRole("status")).toHaveText("18 of 162 showing");
  await expect(sheet.getByText(/From your search/)).toBeVisible();
  await expect(sheet.locator(".shelf-row").nth(1)).toBeInViewport({ ratio: 1 });
  if (process.env.CHOW_SHOTS) await page.screenshot({ path: `${process.env.CHOW_SHOTS}/book.png` });
  await sheet.getByRole("button", { name: "Clear search" }).click();
  // Each row says what it suits and what it holds, before it's opened: a cuisine's dessert among its dinners.
  await expect(sheet.getByRole("region", { name: "Indian" }).getByRole("button", { name: /Tarka dal.*Vegan/ })).toBeVisible();
  await expect(sheet.getByRole("region", { name: "Indian" }).getByRole("button", { name: /Carrot halwa.*Vegetarian.*Has dairy, tree nuts/ })).toBeVisible();

  await sheet.getByRole("button", { name: "Filters", exact: true }).click();
  // A way of eating, then what someone can't have, one press each: fewer each time, and it says what's being left out.
  await sheet.getByRole("button", { name: "Vegetarian", exact: true }).click();
  await expect(sheet.getByRole("status")).toHaveText("91 of 162 showing");
  await expect(sheet.getByRole("button", { name: /Butter chicken/ })).toHaveCount(0);
  const free = sheet.getByRole("group", { name: "Leave out recipes with" });
  await free.getByRole("button", { name: "Dairy" }).click();
  await free.getByRole("button", { name: "Gluten" }).click();
  await expect(sheet.getByText("Leaving out anything with gluten or dairy: 89 recipes hidden.")).toBeVisible();
  await expect(sheet.getByText(/check the labels before you cook/)).toBeVisible();
  await expect(sheet.getByRole("status")).toHaveText("39 of 162 showing");
  await expect(sheet.getByRole("button", { name: /Saag paneer/ })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: /Macaroni cheese/ })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: /Tarka dal/ })).toBeVisible();

  // A kind of dish, read from each recipe's name, and one cuisine: what's left of each is counted as it goes.
  const dish = sheet.getByRole("group", { name: "Kind of dish" });
  await expect(dish.getByRole("button", { name: "Pasta" })).toHaveCount(0);
  await dish.getByRole("button", { name: "Curries" }).click();
  await expect(sheet.getByRole("status")).toHaveText("6 of 162 showing");
  await expect(sheet.getByRole("button", { name: /Ethiopian spiced red lentils/ })).toBeVisible();
  await sheet.getByLabel("Cuisine").selectOption("Indian");
  await expect(sheet.getByRole("status")).toHaveText("3 of 162 showing");
  await expect(sheet.getByRole("region")).toHaveCount(1);
  await expect(sheet.getByRole("button", { name: /Aloo gobi/ })).toBeVisible();
  await sheet.getByLabel("Cuisine").selectOption("");
  await dish.getByRole("button", { name: "Curries" }).click();
  await expect(sheet.getByRole("status")).toHaveText("39 of 162 showing");
  // Desserts are a kind of dish like any other, one to a cuisine, and what's left out is left out of them too.
  await dish.getByRole("button", { name: "Desserts" }).click();
  await expect(sheet.getByRole("status")).toHaveText("5 of 162 showing");
  await expect(sheet.getByRole("region", { name: "Thai" }).getByRole("button", { name: /Mango sticky rice.*Vegan/ })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /Tiramisu/ })).toHaveCount(0);
  await dish.getByRole("button", { name: "Desserts" }).click();
  await expect(sheet.getByRole("status")).toHaveText("39 of 162 showing");

  // A search says it in words too, an allergy as it's said; and a word that names one can be turned round.
  await sheet.getByLabel("Search by name or ingredient").fill("chickpeas no sesame");
  await expect(sheet.getByRole("button", { name: /Chana masala/ })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /Baked falafel/ })).toHaveCount(0);
  await sheet.getByRole("button", { name: "Vegetarian", exact: true }).click();
  await sheet.getByLabel("Search by name or ingredient").fill("soup, nut allergy");
  await expect(sheet.getByText(/^Leaving out anything with gluten, dairy, tree nuts or peanuts: \d+ recipes hidden\.$/)).toBeVisible();
  // A soup whose name doesn't say so. (The harira is one too, and has gluten: it's among the hidden.)
  await expect(sheet.getByRole("button", { name: /borscht/ })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /harira/ })).toHaveCount(0);
  await sheet.getByLabel("Search by name or ingredient").fill("peanuts");
  await expect(sheet.getByRole("button", { name: /Groundnut stew/ })).toBeVisible();
  await sheet.getByRole("button", { name: "Leave out peanuts instead" }).click();
  await expect(sheet.getByLabel("Search by name or ingredient")).toHaveValue("");
  await expect(free.getByRole("button", { name: "Peanuts", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByRole("button", { name: /Groundnut stew/ })).toHaveCount(0);
  await free.getByRole("button", { name: "Peanuts", exact: true }).click();
  await sheet.getByRole("button", { name: "Vegetarian", exact: true }).click();

  // A page of the cookbook: cooked from as it is, or added to the book, where it's the cook's own.
  await sheet.getByRole("button", { name: /Tarka dal/ }).click();
  await expect(sheet.getByText("chow cookbook, Indian")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Cook it" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^Star / })).toHaveCount(0);
  await sheet.getByRole("button", { name: "Add to your book" }).click();
  await expect(sheet.getByText("Added Tarka dal to your recipe book.")).toBeVisible();
  await expect(sheet.getByText("In your recipe book")).toBeVisible();
  await sheet.getByRole("button", { name: "Back to the contents" }).click();
  await expect(sheet.getByRole("button", { name: /Tarka dal/ })).toBeFocused();
  await sheet.getByRole("group", { name: "Which book" }).getByRole("button", { name: "Your book" }).click();
  await sheet.getByRole("button", { name: /Tarka dal/ }).click();
  await expect(sheet.getByRole("button", { name: "Star Tarka dal" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Edit recipe" })).toBeVisible();

  // Closed, the book in People has it; and what's left out stays left out on this device after a reload.
  await page.keyboard.press("Escape");
  await expect(card.getByText("1 recipe", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("navigation", { name: "Group sections" }).getByRole("button", { name: /^People/ }).click();
  await page.getByRole("region", { name: "recipe book" }).getByRole("button", { name: "Browse the cookbook" }).click();
  const again = page.getByRole("dialog", { name: "Bo’s recipe book" });
  await expect(again.getByText(/^Leaving out anything with gluten or dairy/)).toBeVisible();
  await expect(again.getByRole("button", { name: /Tarka dal.*in your book/ })).toBeVisible();
  await again.getByRole("button", { name: "Clear saved exclusions" }).click();
  await expect(again.getByRole("status")).toHaveText("162 recipes");
  // And when choosing is the hard part: any one of them.
  await again.getByRole("button", { name: "Surprise me" }).click();
  await expect(again.getByText(/^chow cookbook, /)).toBeVisible();
  await expect(again.getByRole("button", { name: "Cook it" })).toBeVisible();
});

test("a dinner’s recipe is a page of the book in the dinner’s sheet: scaled to its plates, cooked from there, and kept", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await signUp(page, `night-${tag}@example.test`, "Ada", "A dinner recipe password " + tag);
  await expect(page.getByRole("heading", { name: "Find your table" })).toBeVisible();
  const api = async (action: string, fields: Record<string, unknown>) => {
    const res = await page.request.post("api/chow", { headers: { Origin: origin() }, data: { action, ...fields } });
    expect(res.ok(), `${action}: ${await res.text()}`).toBeTruthy();
    return res.json() as Promise<{ groupId?: string }>;
  };
  const { groupId } = await api("group.create", {
    name: "Night supper", description: "Big pots, small kitchen.", area: "Camden", color: "matcha", eligibility: "mixed",
    contributionRule: "household", listed: false, accepting: true, maxDiners: 6, weeklyPrice: 0, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
    venue: { name: "Ada’s", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 },
  });
  // Ada's night, two days off (ahead of today wherever this runs), with a recipe for four on it.
  const boot = await (await page.request.get("api/chow")).json() as { groups: { id: string; venues: { id: string }[] }[] };
  const dal = {
    name: "Red lentil dal", servings: 4, prepMinutes: 10, cookMinutes: 25,
    ingredients: [{ quantity: "200 g", item: "red lentils" }, { quantity: "1 tin", item: "coconut milk" }],
    steps: ["Rinse the lentils.", "Simmer for 20 minutes with the coconut milk."], allergens: ["mustard"],
  };
  await api("meal.save", {
    groupId, date: new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10), menu: dal.name, ingredients: "200 g red lentils\n1 tin coconut milk", allergens: "mustard", note: "",
    venueId: boot.groups.find((g) => g.id === groupId)!.venues[0]!.id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6, recipe: dal,
  });
  await page.reload();
  await page.getByRole("region", { name: "Up next" }).getByRole("button", { name: "Your night" }).click();
  const sheet = page.getByRole("dialog");
  const recipe = sheet.getByRole("region", { name: "Recipe" });

  // The page: on paper, on a board, with the recipe's name set large and nothing of a book's own to turn or mark.
  await expect(recipe.locator(".bk .bk-page.leaf .hero-title")).toHaveText("Red lentil dal");
  await expect(recipe.getByText("your recipe")).toBeVisible();
  await expect(recipe.getByText("35 min in all")).toBeVisible();
  await expect(recipe.getByRole("button", { name: "Back to the contents" })).toHaveCount(0);
  await expect(recipe.getByRole("button", { name: /^Star / })).toHaveCount(0);

  // For the one plate booked, her own: the amounts follow, and a tick stays.
  await recipe.getByRole("button", { name: "This dinner’s 1 plate" }).click();
  await expect(recipe.getByRole("checkbox", { name: "50 g red lentils" })).toBeVisible();
  await recipe.getByRole("checkbox", { name: "50 g red lentils" }).check();

  // At the stove, from the dinner: the whole screen, and nothing else of the dinner's sheet.
  await recipe.getByRole("button", { name: "Cook it" }).click();
  await expect(sheet.getByText("cooking for 1")).toBeVisible();
  await expect(sheet.getByText("1 plate booked")).toBeVisible();
  await expect(sheet.getByText("Step 1 of 2")).toBeFocused();
  await expect(sheet.getByRole("region", { name: "Who’s coming" })).toBeHidden();
  await expect(sheet.getByRole("button", { name: "Edit dinner" })).toBeHidden();
  const frame = await page.locator(".phone").boundingBox(), full = await page.locator(".sheet").boundingBox();
  expect(Math.round(full!.height)).toBe(Math.round(frame!.height));
  await sheet.getByRole("button", { name: "Next step" }).click();
  await sheet.getByRole("button", { name: "Start 20 min timer" }).click();
  await sheet.getByRole("button", { name: "Back to recipe" }).click();
  // The dinner's sheet again, with the page as it was left and the timer still running on it.
  await expect(sheet.getByRole("region", { name: "Who’s coming" })).toBeVisible();
  await expect(recipe.getByRole("button", { name: "Back to step 2" })).toBeFocused();
  await expect(recipe.locator(".hero-title")).toBeInViewport();
  await expect(recipe.getByRole("list", { name: "Timers" }).getByText(/^19:[0-5]\d$/)).toBeVisible();
  await expect(recipe.getByRole("checkbox", { name: "50 g red lentils" })).toBeChecked();

  // Kept in her book, as written, and the book in People has it.
  await recipe.getByRole("button", { name: "Save to recipe book" }).click();
  await expect(recipe.getByText("Saved Red lentil dal to your recipe book.")).toBeVisible();
  await expect(recipe.getByText("In your recipe book")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("navigation", { name: "Group sections" }).getByRole("button", { name: /^People/ }).click();
  const card = page.getByRole("region", { name: "recipe book" });
  await expect(card.getByText("1 recipe", { exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: /Red lentil dal.*Serves 4/ })).toBeVisible();
});
