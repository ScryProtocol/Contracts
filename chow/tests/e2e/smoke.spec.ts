import { expect, test, type Page } from "@playwright/test";

// The one flow everything else hangs off, in a real browser: a host signs up, sets up a household, has a group, claims
// tonight and says what's for dinner; a second person arrives by the invite link, signs up, asks to join as a cook, is
// let in, books a plate at the table, and Money says all square. The group itself is made through the API, as the
// screens would, so the flow never leans on live area search.

const tag = Date.now().toString(36);
const password = "A smoke test password " + tag;
const origin = () => new URL(test.info().project.use.baseURL!).origin;

/** Signs up a brand-new account in the open sign-in sheet and sets up a one-person household called `name`. */
async function signUp(page: Page, email: string, name: string) {
  await page.getByRole("button", { name: "Create account", pressed: false }).click();
  await page.getByLabel("email").fill(email);
  await page.getByLabel("password", { exact: true }).fill(password);
  await page.locator("form button[type=submit]").click();
  await page.getByRole("button", { name: "I’ve saved it, continue" }).click();
  await expect(page.getByRole("heading", { name: "Who’s eating at your table?" })).toBeVisible();
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "That’s me" }).click();
}
/** The app's API as the signed-in page, with the same cookies and the site's own origin. */
async function api(page: Page, action: string, fields: Record<string, unknown> = {}) {
  const res = await page.request.post("api/chow", { data: { action, ...fields }, headers: { Origin: origin() } });
  expect(res.ok(), `${action}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.json() as Promise<{ ok: true; groupId?: string }>;
}

test("sign up, a group, tonight claimed, a second account joins and books, Money all square", async ({ browser, page }) => {
  // The host.
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Cook one night. Eat all week." })).toBeVisible();
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await signUp(page, `host-${tag}@example.test`, "Ada");
  await expect(page.getByRole("heading", { name: "Find your table" })).toBeVisible();
  const { groupId } = await api(page, "group.create", {
    name: "Smoke supper", description: "Big pots, small kitchen.", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
    listed: false, accepting: true, maxDiners: 6, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
    venue: { name: "Ada’s", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 },
  });
  await page.reload();
  await expect(page.getByText("Smoke supper", { exact: true }).first()).toBeVisible();
  // Tonight is open: I'll cook it, and say what's for dinner.
  await page.getByRole("button", { name: /^I’ll cook / }).click();
  await page.getByLabel("what’s for dinner").fill("Dal and rice");
  await page.locator("form").getByRole("button", { name: /^Claim / }).click();
  await expect(page.getByText("Dal and rice").first()).toBeVisible();

  // The invite link, as the host would copy it from People.
  const bootstrap = await (await page.request.get("api/chow")).json() as { groups: { id: string; inviteCode: string }[] };
  const invite = bootstrap.groups.find((g) => g.id === groupId)!.inviteCode;

  // A second person, in a browser of their own, arrives by the link.
  const guest = await browser.newContext({ baseURL: test.info().project.use.baseURL, ...(process.env.CHOW_CHROME ? {} : {}) });
  const other = await guest.newPage();
  await other.goto(`./?invite=${encodeURIComponent(invite)}`);
  await expect(other.getByText("You’ve been invited.")).toBeVisible();
  await other.getByRole("button", { name: "Sign in to request" }).click();
  await signUp(other, `guest-${tag}@example.test`, "Bo");
  // Back on the group's sheet once the household is set up: ask to join as a cook.
  await other.getByRole("radio", { name: /Cook/ }).check();
  await other.getByRole("button", { name: "Request to join as a cook" }).click();
  await expect(other.getByText("Request pending.")).toBeVisible();

  // The host says yes (as People would), and the guest's next load brings the group.
  const guestId = ((await (await other.request.get("api/chow")).json()) as { user: { id: string } }).user.id;
  await api(page, "request.approve", { groupId, userId: guestId });
  await other.reload();
  await expect(other.getByText("Smoke supper", { exact: true }).first()).toBeVisible();
  // Tonight's dinner: eat at the table.
  await other.getByRole("button", { name: "Details" }).first().click();
  await other.getByRole("region", { name: "Your plan" }).getByRole("button", { name: "Eat together" }).click();
  await expect(other.locator(".toast")).toHaveText(/See you at the table/);
  await other.keyboard.press("Escape");
  // Money: a cook owes nothing.
  await other.getByRole("button", { name: "Money" }).click();
  await expect(other.getByRole("heading", { name: "All square" }).or(other.getByText("All square"))).toBeVisible();
  await expect(other.getByText("you owe", { exact: true })).toBeVisible();
  await expect(other.getByText("£0", { exact: true }).first()).toBeVisible();
  await guest.close();
});
