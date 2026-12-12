import { expect, test, type Page } from "@playwright/test";
import { endPlus, givePlusBy } from "../plus-http.mjs";
import { signUp as signUpWith } from "./sign-up";

// The one flow everything else hangs off, in a real browser: a host signs up, sets up a household, has a group, claims
// tonight and says what's for dinner; a second person arrives by the invite link, signs up, asks to join as a cook, is
// let in, books a plate at the table, and Money says all square. The group itself is made through the API, as the
// screens would, so the flow never leans on live area search. Its spots have a price, which runs on its owner's chow host
// on the test server: the host gets that first, from the stand-in for Stripe this file plays (tests/plus-http.mjs).

const tag = Date.now().toString(36);
const password = "A smoke test password " + tag;
const origin = () => new URL(test.info().project.use.baseURL!).origin;

// The pages carry a Content-Security-Policy (app/lib/security-headers.ts): nothing the app does may fall foul of it.
const blocked: string[] = [];
test.beforeEach(({ context }) => {
  blocked.length = 0;
  context.on("console", (message) => { if (/Content Security Policy|Content-Security-Policy/i.test(message.text())) blocked.push(message.text()); });
});
test.afterEach(() => { expect(blocked, "the page's own policy refused something").toEqual([]); });
test.afterAll(() => endPlus());

const signUp = (page: Page, email: string, name: string) => signUpWith(page, email, name, password);
/** The app's API as the signed-in page, with the same cookies and the site's own origin. */
async function api(page: Page, action: string, fields: Record<string, unknown> = {}) {
  const res = await page.request.post("api/chow", { data: { action, ...fields }, headers: { Origin: origin() } });
  expect(res.ok(), `${action}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.json() as Promise<{ ok: true; groupId?: string }>;
}

/** The offer of notifications (components/push.tsx), by its question. */
const OFFER = "Want to hear when dinner needs you?";

test("sign up, a group, tonight claimed, a second account joins and books, Money all square", async ({ browser, page }) => {
  // The host.
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Cook one night. Eat all week." })).toBeVisible();
  await expect(page.getByText(OFFER)).toHaveCount(0);
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await signUp(page, `host-${tag}@example.test`, "Ada");
  await expect(page.getByRole("heading", { name: "Find your table" })).toBeVisible();
  // Never offered on arriving: only after a first answer.
  await expect(page.getByText(OFFER)).toHaveCount(0);
  // The notification worker is served as a script, never held in a cache for long (a worker of the wrong type is refused).
  const worker = await page.request.get("sw.js");
  expect(worker.status()).toBe(200);
  expect(worker.headers()["content-type"]).toMatch(/javascript/);
  expect(worker.headers()["cache-control"] ?? "").not.toMatch(/max-age=[1-9]|immutable/);
  // What's in public/ is served: the mascot is a picture with a size, and the map's own script has loaded. (The built
  // Worker once answered every such file with an empty 200, and nothing noticed.)
  expect(await page.evaluate(async () => {
    const mascot = await fetch(new URL("mascots/simmer.svg", document.baseURI)), leaflet = await fetch(new URL("vendor/leaflet.js", document.baseURI));
    return { mascot: (await mascot.text()).includes("<svg"), leaflet: (await leaflet.text()).length > 100000 };
  })).toEqual({ mascot: true, leaflet: true });
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { L?: unknown }).L)).toBe("object");
  expect((await page.goto("./"))!.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  await givePlusBy(async (data: Record<string, unknown>) => {
    const res = await page.request.post("api/plus", { data, headers: { Origin: origin() } });
    return { status: res.status(), data: await res.json() };
  });
  const { groupId } = await api(page, "group.create", {
    name: "Smoke supper", description: "Big pots, small kitchen.", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household", foodStyle: "vegetarian",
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

  // A second person, in a browser of their own, arrives by the link. Notifications are allowed in it, so the browser
  // itself has said neither yes nor no to chow (headless Chromium otherwise reports them blocked).
  const guest = await browser.newContext({
    baseURL: test.info().project.use.baseURL, permissions: ["notifications"],
    viewport: { width: 390, height: 844 }, reducedMotion: "reduce",
  });
  // Headless shell can keep Notification.permission at "denied" despite the permission grant.
  // Model an allowed device for this flow. No real notification or subscription is requested.
  await guest.addInitScript(() => {
    if (Notification.permission === "denied") Object.defineProperty(Notification, "permission", { value: "granted" });
  });
  const other = await guest.newPage();
  await other.goto(`./?invite=${encodeURIComponent(invite)}`);
  await expect(other.getByText("You’ve been invited.")).toBeVisible();
  await expect(other.getByRole("button", { name: "Continue to request" })).toBeInViewport({ ratio: 1 });
  await expect(other.getByText(/42 Private Road/)).toHaveCount(0);
  if (process.env.CHOW_SHOTS) await other.screenshot({ path: `${process.env.CHOW_SHOTS}/invite.png` });
  await other.getByRole("button", { name: "Continue to request" }).click();
  await signUp(other, `guest-${tag}@example.test`, "Bo");
  // Back on the group's sheet once the household is set up: ask to join as a cook.
  await other.getByRole("radio", { name: /Cook/ }).check();
  await expect(other.getByRole("button", { name: "Request to join as a cook" })).toBeInViewport({ ratio: 1 });
  if (process.env.CHOW_SHOTS) await other.screenshot({ path: `${process.env.CHOW_SHOTS}/request.png` });
  await other.getByRole("button", { name: "Request to join as a cook" }).click();
  await expect(other.getByText("Request pending.")).toBeVisible();

  // The host says yes (as People would), and the guest's next load brings the group.
  const guestId = ((await (await other.request.get("api/chow")).json()) as { user: { id: string } }).user.id;
  await api(page, "request.approve", { groupId, userId: guestId });
  await other.reload();
  await expect(other.getByText("Smoke supper", { exact: true }).first()).toBeVisible();
  await expect(other.getByText(OFFER)).toHaveCount(0);
  // Tonight's dinner: eat at the table.
  await other.getByRole("button", { name: "Details" }).first().click();
  await other.getByRole("region", { name: "Your plan" }).getByRole("button", { name: "Eat together" }).click();
  await expect(other.locator(".toast")).toHaveText(/See you at the table/);
  await other.keyboard.press("Escape");
  // That first answer is when notifications are offered; "Not now" puts the offer away for good.
  await expect(other.getByText(OFFER)).toBeVisible();
  await expect(other.getByRole("button", { name: "Turn on notifications" })).toBeVisible();
  await other.getByRole("button", { name: "Not now" }).click();
  await expect(other.getByText(OFFER)).toHaveCount(0);
  await other.reload();
  await expect(other.getByText("Smoke supper", { exact: true }).first()).toBeVisible();
  await expect(other.getByText(OFFER)).toHaveCount(0);
  // The switch stays in the household sheet, for this device.
  await other.getByRole("button", { name: "Your household, character, colour and light or dark" }).click();
  await expect(other.getByText("Notifications on this device")).toBeVisible();
  await expect(other.getByRole("switch", { name: /Notifications on this device/ })).not.toBeChecked();
  await other.keyboard.press("Escape");
  // Where a tapped notification lands. With the app closed it opens on the link: the group, the tab, the dinner.
  const mealId = ((await (await other.request.get("api/chow")).json()) as { groups: { id: string; dinners: { id: string }[] }[] })
    .groups.find((g) => g.id === groupId)!.dinners[0]!.id;
  const dock = other.getByRole("navigation", { name: "Group sections" });
  await other.goto(`./?g=${groupId}&meal=${mealId}#chat`);
  await expect(other.getByRole("heading", { name: /’s dinner$/ })).toBeVisible();
  await expect(dock.getByRole("button", { name: "Chat" })).toHaveAttribute("aria-current", "page");
  await other.keyboard.press("Escape");
  // With it open, the service worker tells the window where to go (public/sw.js): it goes there, and nothing reloads.
  await other.evaluate(() => { (window as unknown as { stayed?: boolean }).stayed = true; });
  await other.evaluate((url) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "chow:open", url } })), `?g=${groupId}#people`);
  await expect(dock.getByRole("button", { name: /^People/ })).toHaveAttribute("aria-current", "page");
  expect(await other.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true);
  // Money: a cook owes nothing.
  await other.getByRole("button", { name: "Money" }).click();
  await expect(other.getByRole("heading", { name: "All square" }).or(other.getByText("All square"))).toBeVisible();
  await expect(other.getByText("you owe", { exact: true })).toBeVisible();
  await expect(other.getByText("£0", { exact: true }).first()).toBeVisible();
  await guest.close();
});

test("start a private group on a phone, keep the draft, and reach the invite without checkout", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/areas?*", (route) => route.fulfill({
    json: { results: [{ label: "Camden, London", lat: 51.54, lng: -0.14 }] },
  }));
  await page.goto("./");
  await page.getByRole("button", { name: "Start a group" }).click();
  await signUp(page, `group-${tag}@example.test`, "Tess");
  const form = page.getByRole("dialog", { name: "Start a group" });
  await form.getByLabel("group name").fill("Canal suppers");
  const discard = page.waitForEvent("dialog");
  const escape = page.keyboard.press("Escape");
  const prompt = await discard;
  expect(prompt.type()).toBe("confirm");
  await prompt.dismiss();
  await escape;
  await expect(form.getByLabel("group name")).toHaveValue("Canal suppers");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.goBack();
  await expect(form.getByLabel("group name")).toHaveValue("Canal suppers");
  await form.getByRole("radio", { name: "Vegetarian" }).check();
  if (process.env.CHOW_SHOTS) await page.screenshot({ path: `${process.env.CHOW_SHOTS}/group.png` });
  await form.getByRole("button", { name: "Next · Your kitchen" }).click();
  await form.getByLabel("full address (private)").fill("42 Private Road");
  await form.getByLabel("neighbourhood for the map").fill("Camden");
  await form.getByRole("button", { name: "Search", exact: true }).click();
  await form.getByRole("button", { name: "Camden, London" }).click();
  await form.getByRole("button", { name: "Next · How it works" }).click();
  await expect(form.getByRole("checkbox", { name: /Offer spots/ })).not.toBeChecked();
  await form.getByRole("button", { name: "Back", exact: true }).click();
  await expect(form.getByLabel("full address (private)")).toHaveValue("42 Private Road");
  await form.getByRole("button", { name: "Next · How it works" }).click();
  await form.getByRole("button", { name: "Create group", exact: true }).click();
  await page.getByRole("button", { name: "Keep it invite only" }).click();
  const data = await (await page.request.get("api/chow")).json();
  expect(data.groups[0]).toMatchObject({ name: "Canal suppers", joiningRoles: ["cook"], weeklyPrice: 0, listed: false });
  await page.getByRole("button", { name: "Invite people", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy invite" })).toBeInViewport({ ratio: 1 });
  const settings = page.getByRole("button", { name: "Group settings" });
  await expect(settings).toBeInViewport({ ratio: 1 });
  if (process.env.CHOW_SHOTS) await page.screenshot({ path: `${process.env.CHOW_SHOTS}/people.png` });
  await settings.click();
  await expect(page.getByRole("dialog", { name: "Group settings" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(settings).toBeFocused();
});
