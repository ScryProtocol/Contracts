import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { hashPassword } from "../app/lib/auth-crypto.ts";
import { migrate } from "../scripts/worker-host.mjs";
import { d1, migrated } from "./d1-sqlite.mjs";
import { startStripeStub } from "./stripe-stub.mjs";

// chow+ and chow host through the routes themselves, run as they are against the real schema with a stand-in for Stripe
// on loopback (tests/stripe-stub.mjs): POST /api/plus (off to Checkout for one of the two, off to the portal, up from
// chow+ to chow host without paying for both, and asking Stripe on the way back), and the three places an account's
// subscription shows up or ends: the bootstrap (GET /api/chow), the account's own copy of its data and its deletion
// (/api/auth), and what /api/health says of the settings.
//
// The routes are the Worker's: node is told what `cloudflare:workers` is and where the extensionless imports are, as
// in tests/ratings-route.test.mjs, and two things more that the build does for /api/health and /api/auth: a JSON file
// is a module, and the platform's own sign-in (app/chatgpt-auth.ts, which is the hosting framework's to resolve) is
// nobody here. Nothing of chow's own is stood in for.
const env = {};
globalThis.__chowRouteEnv = env;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") return { url: "data:text/javascript,export const env = globalThis.__chowRouteEnv;", shortCircuit: true };
    if (/\/chatgpt-auth$/.test(specifier)) return { url: "data:text/javascript,export const getChatGPTUser = async () => null;", shortCircuit: true };
    if (/^\.{1,2}\//.test(specifier) && context.parentURL?.startsWith("file:")) {
      const file = fileURLToPath(new URL(specifier, context.parentURL));
      if (!existsSync(file) && existsSync(file + ".ts")) return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("file:") && url.endsWith(".json")) return { format: "json", source: readFileSync(fileURLToPath(url)), shortCircuit: true };
    return nextLoad(url, context);
  },
});
const { POST: plusRoute } = await import("../app/api/plus/route.ts");
const { GET: bootstrap } = await import("../app/api/chow/route.ts");
const account = await import("../app/api/auth/route.ts");
const { GET: health } = await import("../app/api/health/route.ts");

const ORIGIN = "http://127.0.0.1:5174";
const DAY = 86_400;
const NOW = Date.parse("2030-03-01T12:00:00Z");
const PASSWORD = "correct horse battery";
const passwordHash = await hashPassword(PASSWORD);
const ADA = "email:ada", BO = "email:bo";
const token = (userId) => createHash("sha256").update(`token:${userId}`).digest("hex");
const cookie = (userId) => `chow_session=${token(userId)}`;
const seconds = () => Math.floor(Date.now() / 1000);

async function setUp(t) {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const stripe = await startStripeStub();
  t.after(() => stripe.close());
  const { sqlite, db } = migrated();
  for (const name of Object.keys(env)) delete env[name];
  // A deployment that plans recipes, so it has a chow+ to offer (see "where no recipes are planned" for one that doesn't).
  Object.assign(env, { DB: db, ANTHROPIC_API_KEY: "test-key", ...stripe.settings });
  for (const userId of [ADA, BO]) {
    sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES (?,?,?,?,1)").run(userId, `${userId.slice(6)}@example.test`, passwordHash, "x");
    sqlite.prepare("INSERT INTO chow_sessions (id,account_id,version,expires) VALUES (?,?,1,?)")
      .run(createHash("sha256").update(`session:${token(userId)}`).digest("hex"), userId, Date.now() + 30 * DAY * 1000);
  }
  const row = (accountId) => { const r = sqlite.prepare("SELECT * FROM chow_plus WHERE account_id=?").get(accountId); return r ? { ...r } : null; };
  const asked = (method, path) => stripe.requests.filter((r) => r.method === method && r.path === path);
  const logged = t.mock.method(console, "error", () => {});
  return { stripe, sqlite, db, row, asked, logged };
}
/** One request to POST /api/plus, as the app's own page sends it unless told otherwise. */
async function plus(userId, body, headers = {}) {
  const res = await plusRoute(new Request(`${ORIGIN}/api/plus`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...(userId ? { Cookie: cookie(userId) } : {}), ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
  return { status: res.status, data: await res.json(), headers: res.headers };
}
/** One action, as the household sheet sends it. Checkout names which of the two it is for: chow+ unless told chow host. */
const go = (userId, action, headers, tier = "plus") => plus(userId, { action, ...(action === "checkout" ? { tier } : {}) }, headers);
/** The account pays on Stripe's page, for chow+ unless told another price; nothing tells chow. */
const pays = (world, userId = ADA, more = {}) => world.stripe.pay(world.row(userId).customer_id, { periodEnd: seconds() + 30 * DAY, ...more });
/** What an account on neither is shown, where recipes are planned. */
const NEITHER = { active: false, planning: true };

test("one press and they're off to Checkout: a customer of the account's own, the monthly price of the one they chose, and the way back", async t => {
  const world = await setUp(t);
  const { stripe, row, asked } = world;
  const first = await go(ADA, "checkout");
  assert.equal(first.status, 200);
  const [session] = stripe.sessions;
  assert.deepEqual(first.data, { url: `${stripe.origin}/c/pay/${session.id}` }, "the address to go to, and nothing else");
  assert.deepEqual([first.headers.get("Cache-Control"), first.headers.get("Vary"), first.headers.get("X-Content-Type-Options")], ["private, no-store", "Cookie", "nosniff"]);

  // The account is tied to its customer before it ever leaves for Stripe: whatever Stripe says next finds it.
  const customer = row(ADA).customer_id;
  assert.deepEqual(row(ADA), { account_id: ADA, customer_id: customer, subscription_id: null, status: "none", tier: null, period_end: null, ending: 0, checked: 0 });
  assert.deepEqual([stripe.customers.get(customer).email, stripe.customers.get(customer).metadata], ["ada@example.test", { account: ADA }]);
  assert.deepEqual(session.form, {
    mode: "subscription", customer, line_items: { 0: { price: stripe.prices.plus, quantity: "1" } },
    client_reference_id: ADA, subscription_data: { metadata: { account: ADA, tier: "plus" } },
    success_url: `${ORIGIN}/?plus=done`, cancel_url: `${ORIGIN}/?plus=back`,
  });
  assert.ok(stripe.requests.every((r) => r.auth === `Bearer ${stripe.key}` && /^\d{4}-\d{2}-\d{2}\./.test(r.version)));

  // Pressed again (the first page was closed): the same customer, another page, and Stripe is asked how they stand first.
  const again = await go(ADA, "checkout");
  assert.equal(again.status, 200);
  assert.notEqual(again.data.url, first.data.url);
  assert.equal(stripe.sessions[1].customer, customer);
  assert.equal(asked("POST", "/v1/customers").length, 1);
  assert.equal(asked("GET", "/v1/subscriptions").length, 1);
  // Someone else's is their own, and for chow host it is chow host's price they are sent to pay: the other one, and only it.
  assert.equal((await go(BO, "checkout", undefined, "plusplus")).status, 200);
  assert.notEqual(row(BO).customer_id, customer);
  assert.deepEqual([stripe.sessions[2].form.client_reference_id, stripe.sessions[2].form.line_items, stripe.sessions[2].form.subscription_data],
    [BO, { 0: { price: stripe.prices.plusplus, quantity: "1" } }, { metadata: { account: BO, tier: "plusplus" } }]);
  assert.notEqual(stripe.prices.plusplus, stripe.prices.plus);
  assert.deepEqual([stripe.sessions[2].success_url, stripe.sessions[2].cancel_url], [`${ORIGIN}/?plus=done`, `${ORIGIN}/?plus=back`]);
});

test("Stripe sends them back to chow's own address: the deployment's where it names one, else where the request came in", async t => {
  const { stripe } = await setUp(t);
  env.APP_ORIGIN = "https://chow.example";
  await go(ADA, "checkout");
  assert.deepEqual([stripe.sessions[0].success_url, stripe.sessions[0].cancel_url], ["https://chow.example/?plus=done", "https://chow.example/?plus=back"]);
  await go(ADA, "portal");
  assert.equal(stripe.sessions[1].return_url, "https://chow.example/?plus=back");
  // Behind nginx with no APP_ORIGIN: the scheme the visitor used, as nginx says it.
  delete env.APP_ORIGIN;
  const behind = { Origin: "https://127.0.0.1:5174", "X-Forwarded-Proto": "https" };
  assert.equal((await go(ADA, "checkout", behind)).status, 200);
  assert.equal(stripe.sessions[2].success_url, "https://127.0.0.1:5174/?plus=done");
  // Nothing in a request's body goes into those addresses, and the price is the deployment's own for the one named.
  await plus(ADA, { action: "checkout", tier: "plus", success_url: "https://evil.example/", return_url: "https://evil.example/", origin: "https://evil.example", price: "price_free", prices: { plus: "price_free" }, customer: "cus_x" });
  assert.deepEqual([stripe.sessions[3].success_url, stripe.sessions[3].form.line_items[0].price, stripe.sessions[3].customer], [`${ORIGIN}/?plus=done`, stripe.prices.plus, stripe.sessions[0].customer]);
});

test("an account already on the one it asks for is never sent to pay again, whether or not chow had heard", async t => {
  const world = await setUp(t);
  const { stripe, row } = world;
  await go(ADA, "checkout");
  const sub = pays(world);
  assert.equal(row(ADA).status, "none", "the webhook hasn't landed");
  for (const status of ["active", "trialing", "past_due"]) {
    stripe.change(sub.id, { status });
    const refused = await go(ADA, "checkout");
    assert.deepEqual([refused.status, refused.data], [409, { error: "You’re already on chow+." }], status);
    assert.deepEqual([row(ADA).status, row(ADA).tier], [status, "plus"], "asked of Stripe first, and written down, with which of the two it is for");
  }
  assert.equal(stripe.sessions.length, 1, "no second page to pay at");
  // Once it has ended, they can start again, as the same customer.
  stripe.change(sub.id, { status: "canceled" });
  const back = await go(ADA, "checkout");
  assert.equal(back.status, 200);
  assert.equal(stripe.sessions[1].customer, row(ADA).customer_id);
  assert.equal(stripe.customers.size, 1);
});

test("on chow host there is nothing more to get: neither of the two is sold to it again", async t => {
  const world = await setUp(t);
  const { stripe, row } = world;
  await go(BO, "checkout", undefined, "plusplus");
  const sub = stripe.settle(stripe.sessions[0]);
  assert.equal(row(BO).status, "none", "the webhook hasn't landed");
  for (const status of ["active", "trialing", "past_due"]) {
    stripe.change(sub.id, { status });
    const again = await go(BO, "checkout", undefined, "plusplus");
    assert.deepEqual([again.status, again.data], [409, { error: "You’re already on chow host." }], status);
    // chow host gives everything chow+ does, so chow+ beside it would be paying twice for the same thing.
    const lesser = await go(BO, "checkout");
    assert.deepEqual([lesser.status, lesser.data], [409, { error: "You’re on chow host, which gives you everything chow+ does." }], status);
    assert.deepEqual([row(BO).status, row(BO).tier], [status, "plusplus"]);
  }
  assert.deepEqual([stripe.sessions.length, stripe.of(row(BO).customer_id).length], [1, 1], "no second page to pay at, and one subscription");
  // Once it has ended, either can be started, as the same customer.
  stripe.change(sub.id, { status: "canceled" });
  t.mock.timers.tick(120_000);
  assert.equal((await go(BO, "checkout")).status, 200);
  assert.equal((await go(BO, "checkout", undefined, "plusplus")).status, 200);
  assert.deepEqual([stripe.sessions[1].form.line_items[0].price, stripe.sessions[2].form.line_items[0].price, stripe.customers.size], [stripe.prices.plus, stripe.prices.plusplus, 1]);
});

test("on chow+ and wanting chow host: the subscription they have moves up on Stripe's own page, and nobody is billed for both", async t => {
  const world = await setUp(t);
  const { stripe, row, asked } = world;
  await go(ADA, "checkout");
  const sub = stripe.settle(stripe.sessions[0], { periodEnd: seconds() + 30 * DAY });
  const ends = sub.items.data[0].current_period_end * 1000, line = sub.items.data[0].id;
  const customer = row(ADA).customer_id;
  // chow hasn't heard they paid: asked for chow host, it asks Stripe first, finds chow+, and sends them to no Checkout.
  const up = await go(ADA, "checkout", undefined, "plusplus");
  const page = stripe.sessions.at(-1);
  assert.deepEqual([up.status, up.data], [200, { url: page.url }]);
  assert.deepEqual([page.object, page.url], ["billing_portal.session", `${stripe.origin}/p/session/${page.id}/flow`]);
  assert.equal(stripe.sessions.filter((s) => s.object === "checkout.session").length, 1, "a second Checkout would be a second subscription");
  // The portal's page for this one change: that subscription's own line, onto chow host's price, and back to chow either way.
  assert.deepEqual(page.form, {
    customer, return_url: `${ORIGIN}/?plus=back`,
    flow_data: {
      type: "subscription_update_confirm",
      subscription_update_confirm: { subscription: sub.id, items: { 0: { id: line, price: stripe.prices.plusplus, quantity: "1" } } },
      after_completion: { type: "redirect", redirect: { return_url: `${ORIGIN}/?plus=done` } },
    },
  });
  // The line is read off the subscription at Stripe, just before; no customer is made, and nothing is changed from here.
  assert.deepEqual([asked("GET", `/v1/subscriptions/${sub.id}`).length, asked("POST", "/v1/customers").length, asked("POST", "/v1/checkout/sessions").length], [1, 1, 1]);
  assert.ok(stripe.requests.every((r) => r.method === "GET" || ["/v1/customers", "/v1/checkout/sessions", "/v1/billing_portal/sessions"].includes(r.path)), "chow itself moves no subscription");
  // Until it is confirmed on Stripe's page nothing has changed: left there, they are on chow+ as they were.
  assert.deepEqual((await go(ADA, "sync")).data.plus, { active: true, tier: "plus", ends, planning: true });
  assert.equal(stripe.of(customer)[0].items.data[0].price.id, stripe.prices.plus);

  // Pressed again: another page for the same change, at the deployment's own address where it names one.
  env.APP_ORIGIN = "https://chow.example";
  const again = await go(ADA, "checkout", undefined, "plusplus");
  const second = stripe.sessions.at(-1);
  assert.deepEqual([again.status, again.data.url === up.data.url, second.return_url], [200, false, "https://chow.example/?plus=back"]);
  assert.equal(second.form.flow_data.after_completion.redirect.return_url, "https://chow.example/?plus=done");
  delete env.APP_ORIGIN;
  // Like every page of Stripe's, its address is only handed on when it is one of Stripe's.
  const real = stripe.origin;
  stripe.origin = "http://evil.example";
  const elsewhere = await go(ADA, "checkout", undefined, "plusplus");
  assert.deepEqual([elsewhere.status, "url" in elsewhere.data], [502, false]);
  stripe.origin = real;

  // Confirmed there: the same subscription, on the other price. chow asks, and they are on chow host.
  stripe.confirm(second);
  assert.deepEqual((await go(ADA, "sync")).data.plus, { active: true, tier: "plusplus", ends, planning: true });
  assert.deepEqual([row(ADA).subscription_id, row(ADA).tier, row(ADA).customer_id, stripe.of(customer).length], [sub.id, "plusplus", customer, 1]);
  assert.equal(stripe.sessions.filter((s) => s.object === "checkout.session").length, 1);
  const done = await go(ADA, "checkout", undefined, "plusplus");
  assert.deepEqual([done.status, done.data], [409, { error: "You’re already on chow host." }]);
});

test("a subscription to something else at Stripe is neither of the two: it unlocks nothing, and holds nobody back from either", async t => {
  const world = await setUp(t);
  const { stripe, row } = world;
  await go(ADA, "checkout");
  const other = pays(world, ADA, { price: "price_something_else" });
  assert.deepEqual((await go(ADA, "sync")).data.plus, NEITHER);
  assert.deepEqual([row(ADA).status, row(ADA).tier, row(ADA).subscription_id], ["active", null, other.id], "written down as Stripe has it, and for neither");
  // Asked for chow host, there is no chow+ of theirs to move up: Checkout, as for anyone.
  const start = await go(ADA, "checkout", undefined, "plusplus");
  assert.deepEqual([start.status, stripe.sessions.at(-1).object, stripe.sessions.at(-1).form.line_items[0].price], [200, "checkout.session", stripe.prices.plusplus]);
  const sub = stripe.settle(stripe.sessions.at(-1));
  const ends = sub.items.data[0].current_period_end * 1000;
  assert.deepEqual((await go(ADA, "sync")).data.plus, { active: true, tier: "plusplus", ends, planning: true });
  // Of a customer's subscriptions the one that counts is the higher of the two, however new anything else is.
  pays(world, ADA, { price: "price_something_else", created: seconds() + 3600 });
  pays(world, ADA, { price: "plus", created: seconds() + 7200 });
  assert.deepEqual((await go(ADA, "sync")).data.plus, { active: true, tier: "plusplus", ends, planning: true });
  assert.equal(row(ADA).subscription_id, sub.id);
  // With chow host ended, the chow+ beside it is what they are on.
  stripe.change(sub.id, { status: "canceled" });
  assert.equal((await go(ADA, "sync")).data.plus.tier, "plus");
});

test("a customer deleted at Stripe without chow hearing: the same press still reaches Checkout, as a new customer", async t => {
  for (const quiet of [false, true]) {
    const world = await setUp(t);
    const { stripe, row } = world;
    // However Stripe answers about a customer it deleted: "no such customer" to the list, or only once asked to charge them.
    stripe.quietAboutDeleted = quiet;
    await go(ADA, "checkout");
    const old = row(ADA).customer_id;
    pays(world);
    stripe.remove(old);
    t.mock.timers.tick(60_000);
    const again = await go(ADA, "checkout");
    assert.equal(again.status, 200, `quiet: ${quiet}`);
    const fresh = row(ADA).customer_id;
    assert.notEqual(fresh, old);
    assert.equal(stripe.customers.get(fresh).deleted, false, "not the old one handed back under the old key");
    assert.equal(stripe.sessions.at(-1).customer, fresh);
    assert.deepEqual(again.data, { url: stripe.sessions.at(-1).url });
    assert.deepEqual([row(ADA).status, row(ADA).tier, row(ADA).subscription_id, stripe.customers.size], ["none", null, null, 2]);
    t.mock.timers.reset();
  }
});

test("the portal, to change the card, move between the two or cancel: only for an account Stripe has a customer for", async t => {
  const world = await setUp(t);
  const { stripe, row, asked } = world;
  const none = await go(ADA, "portal");
  assert.deepEqual([none.status, none.data], [409, { error: "You’re not on chow+ or chow host yet." }]);
  assert.equal(stripe.requests.length, 0, "and Stripe isn't asked for one");
  await go(ADA, "checkout");
  pays(world);
  const opened = await go(ADA, "portal");
  const session = stripe.sessions.at(-1);
  assert.deepEqual([opened.status, opened.data], [200, { url: `${stripe.origin}/p/session/${session.id}` }]);
  assert.deepEqual(session.form, { customer: row(ADA).customer_id, return_url: `${ORIGIN}/?plus=back` }, "the portal as it is: no one change is asked for");
  assert.equal(asked("POST", "/v1/customers").length, 1, "the portal never makes a customer");
  // Whichever of the two they are on, and whatever a request says of one: the portal takes no tier.
  assert.equal((await plus(ADA, { action: "portal", tier: "plusplus" })).status, 200);
  assert.deepEqual(stripe.sessions.at(-1).form, { customer: row(ADA).customer_id, return_url: `${ORIGIN}/?plus=back` });
  // Theirs alone: Bo, with no customer, gets nowhere near Ada's.
  assert.equal((await plus(BO, { action: "portal", customer: row(ADA).customer_id })).status, 409);
  // Deleted at Stripe meanwhile: said plainly, and forgotten.
  stripe.remove(row(ADA).customer_id);
  const gone = await go(ADA, "portal");
  assert.deepEqual([gone.status, gone.data], [409, { error: "You’re not on chow+ or chow host any more." }]);
  assert.deepEqual([row(ADA).customer_id, row(ADA).status, row(ADA).tier], [null, "none", null]);
});

test("coming back, chow asks Stripe how the account stands: its own, from its session, and nothing a request says", async t => {
  const world = await setUp(t);
  const { stripe, row, asked } = world;
  const never = await go(ADA, "sync");
  assert.deepEqual([never.status, never.data], [200, { ok: true, plus: NEITHER }]);
  assert.equal(stripe.requests.length, 0, "never set off for Checkout: nothing to ask");
  assert.equal(row(ADA), null);

  await go(ADA, "checkout");
  await go(BO, "checkout");
  const left = await go(ADA, "sync");
  assert.deepEqual(left.data, { ok: true, plus: NEITHER }, "left Checkout without paying");
  const sub = pays(world);
  t.mock.timers.tick(2000);
  // Whose it is comes from the session: naming Bo, or Bo's customer, changes neither whose row is written nor what with.
  // And which of the two it is comes from the price at Stripe: naming chow host gets nobody chow host.
  const paid = await plus(ADA, { action: "sync", userId: BO, accountId: BO, account_id: BO, customer: row(BO).customer_id, customer_id: row(BO).customer_id, status: "canceled", active: false, tier: "plusplus", price: stripe.prices.plusplus });
  assert.deepEqual(paid.data, { ok: true, plus: { active: true, tier: "plus", ends: sub.items.data[0].current_period_end * 1000, planning: true } });
  assert.deepEqual([row(ADA).status, row(ADA).tier, row(ADA).subscription_id, row(ADA).checked], ["active", "plus", sub.id, NOW + 2000]);
  assert.deepEqual([row(BO).status, row(BO).tier, row(BO).checked], ["none", null, 0], "Bo's is as it was");
  assert.equal(asked("GET", "/v1/subscriptions").at(-1).form.customer, row(ADA).customer_id);
  // Cancelled in the portal, then back: on until the end of what's paid for.
  stripe.change(sub.id, { cancelAtPeriodEnd: true });
  assert.deepEqual((await go(ADA, "sync")).data.plus, { active: true, tier: "plus", ends: sub.items.data[0].current_period_end * 1000, ending: true, planning: true });
  stripe.change(sub.id, { status: "past_due", cancelAtPeriodEnd: false });
  assert.deepEqual((await go(ADA, "sync")).data.plus, { active: true, tier: "plus", ends: sub.items.data[0].current_period_end * 1000, due: true, planning: true });
  // Moved to the other price in the portal, and back down again: the row follows the price.
  stripe.change(sub.id, { status: "active", price: "plusplus" });
  assert.deepEqual((await go(ADA, "sync")).data.plus, { active: true, tier: "plusplus", ends: sub.items.data[0].current_period_end * 1000, planning: true });
  stripe.change(sub.id, { price: "plus" });
  assert.deepEqual([(await go(ADA, "sync")).data.plus.tier, row(ADA).tier], ["plus", "plus"]);
  stripe.change(sub.id, { status: "canceled" });
  assert.deepEqual((await go(ADA, "sync")).data.plus, NEITHER);
  assert.deepEqual([row(ADA).status, row(ADA).tier], ["canceled", "plus"], "what it was for is kept; only one that is going counts");
});

test("Stripe out of reach: said in chow's own words with a reference, nothing half-done, and none of Stripe's words anywhere", async t => {
  const world = await setUp(t);
  const { stripe, row, logged } = world;
  stripe.failing(503);
  const down = await go(ADA, "checkout");
  assert.equal(down.status, 502);
  assert.match(down.data.error, /^Chow couldn’t reach Stripe just now\. Please try again \(ref [a-f0-9]{8}\)\.$/);
  assert.equal(row(ADA), null, "no customer, so no row");
  const entry = JSON.parse(logged.mock.calls[0].arguments[0]);
  assert.deepEqual([entry.where, entry.ref, entry.action, entry.name, entry.message], ["api/plus", down.data.ref, "checkout", "StripeFailure", "Stripe customers: 503 api_error"]);
  stripe.failing(0);
  assert.equal((await go(ADA, "checkout")).status, 200);

  // Failing at each later step: how the account stands is left exactly as it was.
  pays(world);
  await go(ADA, "sync");
  const before = row(ADA);
  stripe.failing(500);
  for (const [action, tier] of [["sync"], ["portal"], ["checkout", "plus"], ["checkout", "plusplus"]]) {
    const r = await go(ADA, action, undefined, tier);
    assert.equal(r.status, 502, `${action} ${tier ?? ""}`);
    assert.deepEqual(Object.keys(r.data).sort(), ["error", "ref"], action);
    assert.deepEqual(row(ADA), before, action);
  }
  assert.equal(before.tier, "plus");
  stripe.failing(0);
  // A price id Stripe doesn't have is the deployment's mistake, not a customer gone: nobody is forgotten for it.
  stripe.change(stripe.of(before.customer_id)[0].id, { status: "canceled" });
  env.STRIPE_PLUS_PRICE_ID = "price_mistyped";
  const mispriced = await go(ADA, "checkout");
  assert.equal(mispriced.status, 502);
  assert.equal(row(ADA).customer_id, before.customer_id);
  assert.equal(stripe.customers.size, 1);
  assert.equal(JSON.parse(logged.mock.calls.at(-1).arguments[0]).message, "Stripe checkout: 400 resource_missing");
  for (const call of logged.mock.calls) {
    for (const words of ["connection to Stripe", "No such price", "ada@example.test", stripe.key, stripe.secret]) assert.ok(!call.arguments[0].includes(words), words);
  }
});

test("an address that isn't one of Stripe's pages is never handed to the browser", async t => {
  const { stripe } = await setUp(t);
  for (const elsewhere of ["http://evil.example", "javascript:alert(1)//", "//evil.example", ""]) {
    stripe.origin = elsewhere;
    for (const action of ["checkout", "portal"]) {
      const r = await go(ADA, action);
      assert.equal(r.status, 502, `${action} to ${elsewhere}`);
      assert.ok(!("url" in r.data));
    }
  }
  // Stripe's real pages are https, wherever they are (its own domains, or one the deployment has set up there).
  stripe.origin = "https://checkout.stripe.com";
  assert.deepEqual((await go(ADA, "checkout")).data, { url: `https://checkout.stripe.com/c/pay/${stripe.sessions.at(-1).id}` });
});

test("turned away before Stripe is asked anything: not JSON, another site's page, too large, signed out, not an action, or a checkout for neither of the two", async t => {
  const { stripe, row } = await setUp(t);
  const said = async (...args) => { const r = await plus(...args); return [r.status, r.data.error]; };
  assert.deepEqual(await said(ADA, { action: "checkout", tier: "plus" }, { "Content-Type": "text/plain" }), [415, "Send JSON."]);
  assert.deepEqual(await said(ADA, { action: "checkout", tier: "plus" }, { "Content-Type": "application/x-www-form-urlencoded" }), [415, "Send JSON."]);
  for (const origin of ["https://evil.example", "http://127.0.0.1:9999", "https://checkout.stripe.com", "null", ""]) {
    assert.deepEqual(await said(ADA, { action: "checkout", tier: "plus" }, { Origin: origin }), [403, "Open Chow in its own tab and try again."], origin);
  }
  assert.deepEqual(await said(ADA, JSON.stringify({ action: "checkout", tier: "plus", padding: "x".repeat(2000) })), [413, "This update is too large."]);
  assert.deepEqual(await said(ADA, "{not json"), [400, "Invalid JSON."]);
  for (const raw of ["null", "[]", '"checkout"', "7"]) assert.deepEqual(await said(ADA, raw), [400, "Invalid update."], raw);
  assert.deepEqual(await said(null, { action: "checkout", tier: "plus" }), [401, "Sign in to continue."]);
  assert.deepEqual(await said(null, { action: "sync" }, { Cookie: `chow_session=${"0".repeat(64)}` }), [401, "Sign in to continue."]);
  for (const action of [undefined, "", "pay", "CHECKOUT", "checkout ", ["checkout"], { action: "checkout" }, "webhook", "cancel"]) {
    assert.deepEqual(await said(ADA, { action }), [422, "Choose checkout, portal or sync."], JSON.stringify(action));
    assert.deepEqual(await said(ADA, { action, tier: "plus" }), [422, "Choose checkout, portal or sync."], "naming one of the two makes it no more of an action");
  }
  // Checkout never guesses which of the two to charge for: named exactly, or nobody is sent anywhere.
  for (const tier of [undefined, null, "", "pro", "PLUS", "plus ", "chow+", "chow host", "plus_plus", "plusplusplus", ["plus"], { tier: "plus" }, 2, true]) {
    assert.deepEqual(await said(ADA, { action: "checkout", tier }), [422, "Choose chow+ or chow host."], JSON.stringify(tier));
  }
  assert.deepEqual(await said(ADA, { action: "checkout", price: stripe.prices.plus, plan: "plus" }), [422, "Choose chow+ or chow host."], "a price is no way of saying which");
  assert.equal(stripe.requests.length, 0);
  assert.equal(row(ADA), null);
  // The other two are for whatever the account is on, so ask for none and mind none.
  assert.deepEqual(await said(ADA, { action: "sync", tier: "neither" }), [200, undefined]);
  assert.equal(stripe.requests.length, 0);
});

test("where chow+ and chow host aren't set up neither is offered: with any of Stripe's four settings missing, or one price given for both", async t => {
  const { stripe, row } = await setUp(t);
  const refusedAll = async (why) => {
    for (const [action, tier] of [["checkout", "plus"], ["checkout", "plusplus"], ["portal"], ["sync"]]) {
      const r = await go(ADA, action, undefined, tier);
      assert.deepEqual([r.status, r.data], [503, { error: "chow+ and chow host aren’t set up here." }], `${action} ${tier ?? ""} ${why}`);
    }
  };
  for (const missing of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PLUS_PRICE_ID", "STRIPE_PLUS_PLUS_PRICE_ID"]) {
    const kept = env[missing];
    delete env[missing];
    // With only one of the two prices there, the other isn't sold on its own: which one a subscription is can't be told.
    await refusedAll(`without ${missing}`);
    env[missing] = kept;
  }
  // One price for both would hand chow host to whoever paid for chow+.
  const plusplus = env.STRIPE_PLUS_PLUS_PRICE_ID;
  env.STRIPE_PLUS_PLUS_PRICE_ID = env.STRIPE_PLUS_PRICE_ID;
  await refusedAll("with one price for both");
  // And the one setting there was for the single chow Plus stands in for neither of the two.
  delete env.STRIPE_PLUS_PRICE_ID;
  env.STRIPE_PLUS_PLUS_PRICE_ID = plusplus;
  env.STRIPE_PRICE_ID = stripe.prices.plus;
  await refusedAll("with the old STRIPE_PRICE_ID in place of chow+'s");
  assert.equal(stripe.requests.length, 0);
  assert.equal(row(ADA), null);
});

test("where no recipes are planned there is no chow+ to get, and chow host is sold as ever", async t => {
  const world = await setUp(t);
  const { stripe, row } = world;
  delete env.ANTHROPIC_API_KEY;
  const none = await go(ADA, "checkout");
  assert.deepEqual([none.status, none.data], [503, { error: "Recipe planning isn’t turned on here, so there’s no chow+ to get." }]);
  assert.deepEqual([stripe.requests.length, row(ADA)], [0, null], "said before Stripe is asked anything, or a customer made");
  // The app is told of no planning, so it offers no chow+ in the first place.
  assert.deepEqual((await go(ADA, "sync")).data, { ok: true, plus: { active: false } });
  assert.deepEqual((await load(ADA)).data.plus, { active: false });
  // chow host is for running paid spots, which need no planner.
  const run = await go(ADA, "checkout", undefined, "plusplus");
  assert.deepEqual([run.status, stripe.sessions[0].form.line_items[0].price], [200, stripe.prices.plusplus]);
  const sub = stripe.settle(stripe.sessions[0]);
  const ends = sub.items.data[0].current_period_end * 1000;
  assert.deepEqual((await go(ADA, "sync")).data.plus, { active: true, tier: "plusplus", ends });
  // Someone who was on chow+ when the planner was taken away is still on it, and is still moved up rather than charged twice.
  env.ANTHROPIC_API_KEY = "test-key";
  await go(BO, "checkout");
  const theirs = stripe.settle(stripe.sessions.at(-1));
  delete env.ANTHROPIC_API_KEY;
  assert.deepEqual((await go(BO, "sync")).data.plus, { active: true, tier: "plus", ends: theirs.items.data[0].current_period_end * 1000 });
  const up = await go(BO, "checkout", undefined, "plusplus");
  assert.deepEqual([up.status, stripe.sessions.at(-1).flow?.type], [200, "subscription_update_confirm"]);
});

test("twelve at once, then one every ten seconds: each account its own", async t => {
  const { stripe } = await setUp(t);
  const statuses = [];
  for (let i = 0; i < 14; i++) statuses.push((await go(ADA, "sync")).status);
  assert.deepEqual(statuses, [...Array(12).fill(200), 429, 429]);
  const held = await go(ADA, "checkout");
  assert.deepEqual([held.status, held.data, held.headers.get("Retry-After")], [429, { error: "Give it a moment, then try again." }, "10"]);
  assert.equal(stripe.requests.length, 0, "held before Stripe is asked anything");
  assert.equal((await go(BO, "checkout")).status, 200, "someone else is not held up by it");
  // What is refused for not being an action, or for naming neither of the two, takes no turn.
  for (let i = 0; i < 20; i++) assert.equal((await go(BO, "nonsense")).status, 422);
  for (let i = 0; i < 20; i++) assert.equal((await plus(BO, { action: "checkout" })).status, 422);
  assert.equal((await go(BO, "checkout", undefined, "plusplus")).status, 200, "so Bo's next real one goes through");
  t.mock.timers.tick(10_000);
  assert.equal((await go(ADA, "checkout")).status, 200, "ten seconds on, one more");
  assert.equal((await go(ADA, "sync")).status, 429);
});

/** GET /api/chow as the app's page asks it. */
async function load(userId, headers = {}) {
  const res = await bootstrap(new Request(`${ORIGIN}/api/chow`, { headers: { ...(userId ? { Cookie: cookie(userId) } : {}), ...headers } }));
  return { status: res.status, data: res.status === 304 ? null : await res.json(), etag: res.headers.get("ETag") };
}

test("the bootstrap says which of the two the signed-in account is on, where they are offered, and nothing otherwise", async t => {
  const world = await setUp(t);
  const { stripe, sqlite } = world;
  assert.ok(!("plus" in (await load(null)).data), "nobody signed in");
  const first = await load(ADA);
  assert.deepEqual([first.status, first.data.plus], [200, NEITHER]);
  assert.equal(stripe.requests.length, 0, "read from chow's own row: a page load asks Stripe nothing");

  await go(ADA, "checkout");
  const waiting = await load(ADA, { "If-None-Match": first.etag });
  assert.equal(waiting.status, 304, "set off for Checkout and not paid: the same answer, so the poll costs nothing");
  const sub = pays(world);
  await go(ADA, "sync");
  const ends = sub.items.data[0].current_period_end * 1000;
  const on = await load(ADA, { "If-None-Match": first.etag });
  assert.deepEqual([on.status, on.data.plus], [200, { active: true, tier: "plus", ends, planning: true }]);
  // Times are absolute, so an idle poll a day on is still the same answer.
  t.mock.timers.tick(DAY * 1000);
  assert.equal((await load(ADA, { "If-None-Match": on.etag })).status, 304);
  assert.deepEqual((await load(BO)).data.plus, NEITHER, "and only ever their own");

  stripe.change(sub.id, { cancelAtPeriodEnd: true });
  await go(ADA, "sync");
  assert.deepEqual((await load(ADA)).data.plus, { active: true, tier: "plus", ends, ending: true, planning: true });
  sqlite.prepare("UPDATE chow_plus SET status='past_due', ending=0 WHERE account_id=?").run(ADA);
  assert.deepEqual((await load(ADA)).data.plus, { active: true, tier: "plus", ends, due: true, planning: true });
  // Read off the row as it stands: chow host, a subscription going for neither, and one for either that has stopped.
  sqlite.prepare("UPDATE chow_plus SET status='active', tier='plusplus' WHERE account_id=?").run(ADA);
  assert.deepEqual((await load(ADA)).data.plus, { active: true, tier: "plusplus", ends, planning: true });
  for (const [status, tier] of [["active", null], ["active", "gold"], ["canceled", "plusplus"], ["unpaid", "plus"], ["none", null]]) {
    sqlite.prepare("UPDATE chow_plus SET status=?, tier=? WHERE account_id=?").run(status, tier, ADA);
    assert.deepEqual((await load(ADA)).data.plus, NEITHER, `${status} ${tier}`);
  }
  // Where no recipes are planned, nothing says there is a chow+ to offer.
  sqlite.prepare("UPDATE chow_plus SET status='active', tier='plus' WHERE account_id=?").run(ADA);
  delete env.ANTHROPIC_API_KEY;
  assert.deepEqual([(await load(ADA)).data.plus, (await load(BO)).data.plus], [{ active: true, tier: "plus", ends }, { active: false }]);
  env.ANTHROPIC_API_KEY = "test-key";

  // Stripe's settings taken away (or never there): no `plus` at all, as before there was such a thing.
  delete env.STRIPE_PLUS_PLUS_PRICE_ID;
  const off = await load(ADA);
  assert.equal(off.status, 200);
  assert.ok(!("plus" in off.data));
  for (const name of Object.keys(stripe.settings)) delete env[name];
  assert.ok(!("plus" in (await load(ADA)).data));
});

/** GET /api/auth?export=1 and DELETE /api/auth, as the household sheet sends them. */
async function exported(userId) {
  const res = await account.GET(new Request(`${ORIGIN}/api/auth?export=1`, { headers: { Cookie: cookie(userId) } }));
  return { status: res.status, data: await res.json() };
}
async function remove(userId, password = PASSWORD) {
  const res = await account.DELETE(new Request(`${ORIGIN}/api/auth`, {
    method: "DELETE", headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cookie(userId) }, body: JSON.stringify({ password }),
  }));
  return { status: res.status, data: await res.json() };
}

test("an account's own copy of its data includes where its chow+ or chow host stands", async t => {
  const world = await setUp(t);
  const { row } = world;
  const before = await exported(ADA);
  assert.deepEqual([before.status, before.data.plus], [200, null], "never set off for Checkout");
  await go(ADA, "checkout");
  const sub = pays(world);
  await go(ADA, "sync");
  const mine = (await exported(ADA)).data;
  assert.deepEqual(mine.plus, { status: "active", tier: "plus", periodEnd: sub.items.data[0].current_period_end * 1000, ending: false, customer: row(ADA).customer_id, subscription: sub.id, checked: NOW });
  world.stripe.change(sub.id, { price: "plusplus" });
  await go(ADA, "sync");
  assert.equal((await exported(ADA)).data.plus.tier, "plusplus");
  world.stripe.change(sub.id, { price: "price_something_else" });
  await go(ADA, "sync");
  assert.deepEqual([(await exported(ADA)).data.plus.tier, (await exported(ADA)).data.plus.status], [null, "active"], "a subscription for neither is still theirs to see");
  assert.equal(mine.account.id, ADA);
  assert.equal((await exported(BO)).data.plus, null, "theirs alone");
  // Still theirs to have where neither is offered any more: it is what chow holds.
  for (const name of Object.keys(world.stripe.settings)) delete env[name];
  assert.equal((await exported(ADA)).data.plus.customer, row(ADA).customer_id);
});

test("deleting the account ends its subscription at Stripe first, whichever it is: customer gone, subscription cancelled, then the account and its row", async t => {
  const world = await setUp(t);
  const { stripe, sqlite, row, asked } = world;
  const there = (userId) => !!sqlite.prepare("SELECT 1 AS x FROM chow_accounts WHERE id=?").get(userId);
  await go(ADA, "checkout", undefined, "plusplus");
  await go(BO, "checkout");
  stripe.settle(stripe.sessions[0]);
  stripe.settle(stripe.sessions[1]);
  await go(ADA, "sync");
  await go(BO, "sync");
  assert.deepEqual([row(ADA).tier, row(BO).tier], ["plusplus", "plus"]);
  const customer = row(ADA).customer_id;

  // The wrong password ends nothing.
  const wrong = await remove(ADA, "not the password");
  assert.equal(wrong.status, 401);
  assert.deepEqual([there(ADA), stripe.live(customer), asked("DELETE", `/v1/customers/${customer}`).length], [true, true, 0]);

  const gone = await remove(ADA);
  assert.deepEqual([gone.status, gone.data], [200, { ok: true }]);
  assert.deepEqual([there(ADA), row(ADA)], [false, null]);
  assert.deepEqual([stripe.customers.get(customer).deleted, stripe.live(customer)], [true, false], "nobody is billed for an account that has gone");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM chow_sessions WHERE account_id=?").get(ADA).n, 0);
  // Bo is untouched, at chow and at Stripe.
  assert.deepEqual([there(BO), row(BO).status, stripe.live(row(BO).customer_id)], [true, "active", true]);
  assert.equal((await remove(BO)).status, 200);
  assert.deepEqual([there(BO), row(BO), stripe.customers.size, [...stripe.customers.values()].every((c) => c.deleted)], [false, null, 2, true]);
});

test("while Stripe can't be told, the account stays, whole; and goes at the next try", async t => {
  const world = await setUp(t);
  const { stripe, sqlite, row } = world;
  await go(ADA, "checkout");
  pays(world);
  await go(ADA, "sync");
  const before = row(ADA), customer = before.customer_id;
  stripe.failing(503);
  const held = await remove(ADA);
  assert.deepEqual([held.status, held.data], [503, { error: "Couldn’t cancel your chow subscription just now, so your account is still here." }]);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM chow_accounts WHERE id=?").get(ADA).n, 1);
  assert.deepEqual(row(ADA), before);
  assert.equal((await go(ADA, "sync")).status, 502, "still signed in (and Stripe still out of reach)");
  assert.equal(stripe.live(customer), true);
  stripe.failing(0);
  assert.equal((await remove(ADA)).status, 200);
  assert.deepEqual([row(ADA), stripe.customers.get(customer).deleted], [null, true]);
});

test("an account with nothing at Stripe to end is deleted without Stripe being asked; one whose customer already went, too", async t => {
  const world = await setUp(t);
  const { stripe, sqlite, row } = world;
  const there = (userId) => !!sqlite.prepare("SELECT 1 AS x FROM chow_accounts WHERE id=?").get(userId);
  // Bo never set off for Checkout; Stripe being down is nothing to them.
  stripe.failing(503);
  assert.equal((await remove(BO)).status, 200);
  assert.deepEqual([there(BO), stripe.requests.length], [false, 0]);
  stripe.failing(0);
  // Ada's customer was deleted from Stripe's side and chow never heard: already ended, so she can go.
  await go(ADA, "checkout");
  pays(world);
  await go(ADA, "sync");
  stripe.remove(row(ADA).customer_id);
  assert.equal(row(ADA).status, "active");
  assert.equal((await remove(ADA)).status, 200);
  assert.deepEqual([there(ADA), row(ADA)], [false, null]);
});

test("with Stripe's settings taken away, an account still paying stays, and one that isn't goes", async t => {
  const world = await setUp(t);
  const { stripe, sqlite, row } = world;
  await go(ADA, "checkout");
  await go(BO, "checkout");
  pays(world, ADA);
  await go(ADA, "sync");
  // A subscription for neither of the two unlocks nothing here, and is being billed all the same.
  stripe.change(stripe.of(row(ADA).customer_id)[0].id, { price: "price_something_else" });
  await go(ADA, "sync");
  assert.deepEqual([row(ADA).status, row(ADA).tier], ["active", null]);
  const before = stripe.requests.length;
  for (const name of Object.keys(stripe.settings)) delete env[name];
  const held = await remove(ADA);
  assert.deepEqual([held.status, held.data.error], [503, "Couldn’t cancel your chow subscription just now, so your account is still here."]);
  assert.equal(row(ADA).status, "active");
  // Bo got as far as Checkout and never paid: nothing is being billed, so nothing holds them.
  assert.equal((await remove(BO)).status, 200);
  assert.equal(row(BO), null);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM chow_accounts").get().n, 1);
  assert.equal(stripe.requests.length, before, "and Stripe was asked nothing: there is no key to ask with");
});

test("/api/health says whether chow+ and chow host are offered, by mode and never by value, and is none the worse for half the settings", async t => {
  await setUp(t);
  const sqlite = new DatabaseSync(":memory:");
  env.DB = d1(sqlite);
  await migrate(env.DB, { log: () => {} });
  const says = async () => { const res = await health(); const body = await res.json(); return [res.status, body.ok, body.settings.plus, JSON.stringify(body)]; };
  const [status, ok, mode, text] = await says();
  assert.deepEqual([status, ok, mode], [200, true, "test"]);
  for (const value of [env.STRIPE_SECRET_KEY, env.STRIPE_WEBHOOK_SECRET, env.STRIPE_PLUS_PRICE_ID, env.STRIPE_PLUS_PLUS_PRICE_ID, env.STRIPE_URL]) assert.ok(!text.includes(value), "no setting's value is ever in the answer");
  env.STRIPE_SECRET_KEY = "sk_live_abc";
  assert.deepEqual((await says()).slice(0, 3), [200, true, "live"]);
  // All four or nothing: without any one of them nobody is offered either, which is worth knowing and no reason to
  // call the deployment unhealthy.
  const FOUR = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PLUS_PRICE_ID", "STRIPE_PLUS_PLUS_PRICE_ID"];
  for (const missing of FOUR) {
    const kept = env[missing];
    delete env[missing];
    assert.deepEqual((await says()).slice(0, 3), [200, true, "incomplete"], missing);
    env[missing] = kept;
  }
  // One price given for both is as good as one missing: it would give chow host to whoever paid for chow+.
  const plusplus = env.STRIPE_PLUS_PLUS_PRICE_ID;
  env.STRIPE_PLUS_PLUS_PRICE_ID = env.STRIPE_PLUS_PRICE_ID;
  assert.deepEqual((await says()).slice(0, 3), [200, true, "incomplete"]);
  env.STRIPE_PLUS_PLUS_PRICE_ID = plusplus;
  assert.deepEqual((await says()).slice(0, 3), [200, true, "live"]);
  for (const name of FOUR) delete env[name];
  assert.deepEqual((await says()).slice(0, 3), [200, true, "off"]);
  // The price setting of the single chow Plus there was is not one of the four: alone it is nothing at all.
  env.STRIPE_PRICE_ID = "price_of_old";
  assert.deepEqual((await says()).slice(0, 3), [200, true, "off"]);
  // A database that hasn't had 0012 is behind this build, whatever is offered.
  sqlite.exec("DROP TABLE chow_plus");
  const behind = await health();
  assert.equal(behind.status, 503);
  assert.deepEqual((await behind.json()).database.missing, ["chow_plus", "chow_plus_customer"]);
});
