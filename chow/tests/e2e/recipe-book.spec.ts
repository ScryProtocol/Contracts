import { expect, test } from "@playwright/test";
import { signUp } from "./sign-up";

// The recipe book in a real browser, end to end: a recipe written by hand lands in the book and opens on its own
// page; it's starred, filed under a chapter and given a note; scaled to other plates; cooked a step at a time with a
// timer running; found again in the contents under its chapter; and drawn for the printer with the app out of the way.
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
