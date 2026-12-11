import { expect, type Page } from "@playwright/test";

/** Signs up a brand-new account in the open sign-in sheet and sets up a one-person household called `name`. */
export async function signUp(page: Page, email: string, name: string, password: string) {
  // Someone who came to start a group or by an invite lands on "Create account" already; anyone else picks it.
  const create = page.getByRole("group", { name: "Account" }).getByRole("button", { name: "Create account" });
  if ((await create.getAttribute("aria-pressed")) !== "true") await create.click();
  await page.getByLabel("email").fill(email);
  await page.getByLabel("password", { exact: true }).fill(password);
  await page.locator("form button[type=submit]").click();
  await page.getByRole("button", { name: "I’ve saved it, continue" }).click();
  await expect(page.getByRole("heading", { name: "Who’s eating at your table?" })).toBeVisible();
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "That’s me" }).click();
}
