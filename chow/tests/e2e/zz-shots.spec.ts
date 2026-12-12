import { expect, test } from "@playwright/test";
import { signUp } from "./sign-up";

// Not a test of the app: walks the recipe book and takes pictures of it, at phone size, light and dark.
const tag = Date.now().toString(36);
const out = "/tmp/chow-shots";
const origin = () => new URL(test.info().project.use.baseURL!).origin;

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

test("shots", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("./");
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await signUp(page, `shots-${tag}@example.test`, "Ada", "A recipe book password " + tag);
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
  // A few recipes of her own, straight through the API.
  const mine = [
    { name: "Red lentil dal", servings: 4, prepMinutes: 10, cookMinutes: 25, ingredients: [{ quantity: "250 g", item: "red lentils" }, { quantity: "1 x 400 ml", item: "tin coconut milk" }, { quantity: "1 tsp", item: "black mustard seeds" }], steps: ["Rinse the lentils.", "Simmer for 20 minutes.", "Season and serve."], allergens: ["mustard"] },
    { name: "Lemon pasta", servings: 2, prepMinutes: 5, cookMinutes: 12, ingredients: [{ quantity: "200 g", item: "spaghetti" }, { quantity: "150 g", item: "crème fraîche" }, { quantity: "1", item: "lemon, zest and juice" }], steps: ["Boil the pasta for 10 minutes.", "Stir through the crème fraîche and lemon."], allergens: [] },
    { name: "Chicken pie", servings: 6, prepMinutes: 30, cookMinutes: 60, ingredients: [{ quantity: "1 kg", item: "chicken thighs" }, { quantity: "50 g", item: "butter" }, { quantity: "320 g", item: "puff pastry" }], steps: ["Make the filling.", "Top with pastry and bake for 40 minutes."], allergens: ["gluten", "dairy"] },
    { name: "Prawn noodles", servings: 2, prepMinutes: 10, cookMinutes: 8, ingredients: [{ quantity: "200 g", item: "rice noodles" }, { quantity: "200 g", item: "raw king prawns" }, { quantity: "2 tbsp", item: "soy sauce" }], steps: ["Soak the noodles.", "Fry the prawns for 3 minutes.", "Toss together."], allergens: ["crustaceans", "soy", "gluten"] },
    { name: "Sesame greens", servings: 4, prepMinutes: 5, cookMinutes: 5, ingredients: [{ quantity: "400 g", item: "spring greens" }, { quantity: "2 tbsp", item: "tahini" }], steps: ["Steam the greens for 4 minutes.", "Dress with tahini."], allergens: ["sesame"] },
  ];
  for (const r of mine) {
    const saved = await page.request.post("api/recipes", { headers: { Origin: origin() }, data: r });
    expect(saved.ok(), await saved.text()).toBeTruthy();
  }
  await page.reload();
  await page.getByRole("navigation", { name: "Group sections" }).getByRole("button", { name: /^People/ }).click();
  const card = page.getByRole("region", { name: "recipe book" });
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByText("5 recipes")).toBeVisible();
  await card.screenshot({ path: `${out}/1-card.png` });

  await card.getByRole("button", { name: "Open the book" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: /Red lentil dal/ })).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/2-contents.png`, fullPage: false });

  await sheet.getByRole("button", { name: "Filters", exact: true }).click();
  const free = sheet.getByRole("group", { name: "Leave out recipes with" });
  await free.getByRole("button", { name: "Dairy" }).click();
  await free.getByRole("button", { name: "Sesame" }).click();
  await page.waitForTimeout(300);
  await sheet.screenshot({ path: `${out}/3-freefrom.png` });

  await sheet.getByRole("group", { name: "Which book" }).getByRole("button", { name: "Cookbook" }).click();
  await expect(sheet.getByText(/recipes to start from/)).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/4-cookbook.png` });
  await sheet.evaluate((el) => { el.scrollTop = 330; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/5-cookbook-rows.png` });
  await sheet.evaluate((el) => { el.scrollTop = 0; });

  await sheet.getByRole("button", { name: "Clear saved exclusions" }).click();
  await sheet.getByRole("button", { name: "Vegan", exact: true }).click();
  await sheet.getByRole("group", { name: "Kind of dish" }).getByRole("button", { name: "Curries" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/6-vegan-curries.png` });
  await sheet.getByRole("button", { name: "Vegan", exact: true }).click();
  await sheet.getByRole("group", { name: "Kind of dish" }).getByRole("button", { name: "Curries" }).click();

  await sheet.getByLabel("Cuisine").selectOption("Southeast Asian");
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/7-cuisine.png` });
  await sheet.getByLabel("Cuisine").selectOption("");

  await sheet.getByLabel("Search by name or ingredient").fill("curry no nuts");
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/8-search.png` });
  await sheet.getByLabel("Search by name or ingredient").fill("peanuts");
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/9-hint.png` });
  await sheet.getByRole("button", { name: "Leave out peanuts instead" }).click();
  await sheet.getByLabel("Search by name or ingredient").fill("nut allergy soup");
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/10-allergy-words.png` });
  await sheet.getByLabel("Search by name or ingredient").fill("");
  await sheet.getByRole("button", { name: "Clear saved exclusions" }).click();

  await sheet.getByLabel("Search by name or ingredient").fill("butter chicken");
  await sheet.locator(".shelf-row").first().click();
  await expect(sheet.getByRole("button", { name: "Add to your book" })).toBeVisible();
  await page.waitForTimeout(500);
  await sheet.screenshot({ path: `${out}/11-cookbook-page.png` });
  await sheet.getByRole("button", { name: "Back to the contents" }).click();
  await sheet.getByLabel("Search by name or ingredient").fill("");

  // A page that holds what's being left out says which ingredients say so.
  await sheet.getByRole("group", { name: "Which book" }).getByRole("button", { name: "Your book" }).click();
  await sheet.getByRole("button", { name: /Chicken pie/ }).click();
  await page.waitForTimeout(400);
  await sheet.getByRole("button", { name: "Back to the contents" }).click();
  await sheet.getByRole("group", { name: "Leave out recipes with" }).getByRole("button", { name: "Gluten" }).click();
  await sheet.getByRole("group", { name: "Which book" }).getByRole("button", { name: "Cookbook" }).click();
  await page.waitForTimeout(400);

  // The same contents in the dark.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/12-dark.png` });

  // And wide.
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/13-wide.png` });
  console.log("console errors:", JSON.stringify(errors));
});
