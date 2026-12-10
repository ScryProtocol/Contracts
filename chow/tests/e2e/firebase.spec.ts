import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// Sign-in where Firebase keeps the passwords, in a real browser: Firebase's own SDK in the page, talking to the
// stand-in for Firebase (tests/firebase/stub.mjs), and chow's Worker checking the tokens it hands back. Run by
// scripts/firebase-tests.mjs after tests/firebase/sign-in.mjs, on the same database.

const stub = process.env.CHOW_FB_STUB!;
const tag = Date.now().toString(36);
const mailTo = async (request: APIRequestContext, email: string) =>
  ((await (await request.get(`${stub}/__test/mail?email=${encodeURIComponent(email)}`)).json()) as { mail: { type: string }[] }).mail.map((m) => m.type);

// The pages carry a Content-Security-Policy (app/lib/security-headers.ts): nothing the app does may fall foul of it.
const blocked: string[] = [];
test.beforeEach(({ context }) => {
  blocked.length = 0;
  context.on("console", (message) => { if (/Content Security Policy|Content-Security-Policy/i.test(message.text())) blocked.push(message.text()); });
});
test.afterEach(() => { expect(blocked, "the page's own policy refused something").toEqual([]); });

async function fill(page: Page, email: string, password: string) {
  await page.getByLabel("email").fill(email);
  await page.getByLabel("password", { exact: true }).fill(password);
  await page.locator("form button[type=submit]").click();
}
const seeded = () => (JSON.parse(readFileSync(process.env.CHOW_FB_SEED!, "utf8")) as { accounts: Record<string, { email: string; password: string }> }).accounts;
/**
 * How many sign-ins Firebase's SDK is keeping on this device (it keeps them in IndexedDB). chow's own cookie is the
 * one thing that should say who is signed in, so once a sign-in has been swapped for it this is none.
 */
const keptByFirebase = (page: Page) => page.evaluate(() => new Promise<number>((resolve) => {
  const open = indexedDB.open("firebaseLocalStorageDb");
  // No such database yet: don't make one by looking.
  open.onupgradeneeded = () => open.transaction?.abort();
  open.onerror = () => resolve(0);
  open.onsuccess = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains("firebaseLocalStorage")) { db.close(); resolve(0); return; }
    const keys = db.transaction("firebaseLocalStorage").objectStore("firebaseLocalStorage").getAllKeys();
    keys.onerror = () => { db.close(); resolve(-1); };
    keys.onsuccess = () => { db.close(); resolve(keys.result.filter((key) => String(key).startsWith("firebase:authUser:")).length); };
  };
}));

test("sign up and straight in with nothing to confirm, sign out, a wrong password, back in, and a reset link", async ({ page, request }) => {
  const email = `browser-${tag}@example.test`, password = "A browser password " + tag;
  await page.goto("./");
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await page.getByRole("group", { name: "Account" }).getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Make yourself at home" })).toBeVisible();
  await fill(page, email, password);

  // No recovery code to save and no email to confirm: straight to the household, with nothing sent and nothing waiting.
  await expect(page.getByRole("heading", { name: "Who’s eating at your table?" })).toBeVisible();
  await expect(page.getByText(/confirm your email/i)).toHaveCount(0);
  expect(await mailTo(request, email)).toEqual([]);
  expect(await keptByFirebase(page), "Firebase's own sign-in is let go once chow's cookie is set").toBe(0);

  await page.getByLabel("Your name").fill("Fay");
  await page.getByRole("button", { name: "That’s me" }).click();
  await expect(page.getByRole("heading", { name: "Find your table" })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Cook one night. Eat all week." })).toBeVisible();
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await fill(page, email, "not the password");
  await expect(page.getByRole("alert")).toHaveText("Email or password isn’t right.");
  await fill(page, email, password);
  await expect(page.getByRole("heading", { name: "Find your table" })).toBeVisible();
  await expect(page.getByText(/confirm your email/i)).toHaveCount(0);
  expect(await keptByFirebase(page)).toBe(0);

  // Forgot: Firebase is asked to send the link, and the sheet says where to go from there.
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await page.getByRole("button", { name: "Forgot your password?" }).click();
  await page.getByLabel("email").fill(email);
  await page.getByRole("button", { name: "Email me a reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  expect(await mailTo(request, email)).toEqual(["reset"]);
});

test("an account from before Firebase signs in with its old password, and is Firebase's from then on", async ({ page, request }) => {
  const { email, password } = seeded().browser!;
  await page.goto("./");
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await fill(page, email, password);
  // Its household, as it left it, and nothing to confirm.
  await expect(page.getByRole("heading", { name: "Find your table" })).toBeVisible();
  await expect(page.getByText("Signed in as browser household.")).toBeVisible();
  await expect(page.getByText(/confirm your email/i)).toHaveCount(0);
  // Firebase has the sign-in now: the same email and password work there.
  const res = await request.post(`${stub}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=test-api-key`, { data: { email, password, returnSecureToken: true } });
  expect(res.status()).toBe(200);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await fill(page, email, password);
  await expect(page.getByText("Signed in as browser household.")).toBeVisible();
});

test("signing up with the email of an account from before is turned away, with no link to confirm, and its own password still gets in", async ({ page, request }) => {
  const { email, password } = seeded().taken!;
  await page.goto("./");
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  await page.getByRole("group", { name: "Account" }).getByRole("button", { name: "Create account" }).click();
  await fill(page, email, "Somebody else's password " + tag);

  // Having typed an address is no proof it's yours: the account stays its owner's, and the sheet says how to get in.
  const refusal = page.getByRole("alert");
  await expect(refusal).toContainText("already has a chow account");
  await expect(refusal).toContainText("Forgot your password?");
  await expect(page.getByRole("heading", { name: "Check your email" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create account", exact: true }).last()).toBeEnabled();
  expect(await mailTo(request, email)).toEqual([]);
  expect(await keptByFirebase(page), "nothing of the refused sign-in is kept on the device").toBe(0);

  // The owner's own password, which chow still keeps, signs in as it always did.
  await page.getByRole("group", { name: "Account" }).getByRole("button", { name: "Sign in" }).click();
  await fill(page, email, password);
  await expect(page.getByText("Signed in as taken household.")).toBeVisible();
  await expect(page.getByText(/confirm your email/i)).toHaveCount(0);
});
