import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  PLUS_GRACE_MS, StripeFailure, endPlus, ensureCustomer, forgetCustomer, forgetPlus, freshPlus, getPlus, hasTier, isPaying, ownPlus, plusMode, plusSettings, plusView,
  rowCovers, subscriptionTier, syncCustomer, tierOf, withoutTier,
} from "../app/lib/plus.ts";
import { TIERS, TIER_NAME, covers, isTier } from "../app/lib/plus-tiers.ts";
import { STRIPE_API } from "../app/lib/stripe.ts";
import { schemaServes } from "../app/lib/schema-version.ts";
import { migrate } from "../scripts/worker-host.mjs";
import { d1, migrated } from "./d1-sqlite.mjs";
import { stripeStandIn } from "./stripe-stub.mjs";

// chow+ and chow host (app/lib/plus.ts) against the real schema and a stand-in for Stripe that is asked with no network
// at all (tests/stripe-stub.mjs): which settings switch them on, how an account gets its one customer, how Stripe's
// word becomes the account's row, which of the two a subscription is for by the price it is on, how it ends, and how
// what each unlocks asks whether an account has it.

const DAY = 86_400_000;
const NOW = Date.parse("2030-03-01T12:00:00Z");
const ada = { userId: "email:ada", email: "ada@example.test" }, bo = { userId: "email:bo", email: "bo@example.test" };

function setUp(t, when = NOW) {
  t.mock.timers.enable({ apis: ["Date"], now: when });
  const { sqlite, db } = migrated();
  const stripe = stripeStandIn();
  const access = { key: stripe.key, base: STRIPE_API };
  // What asking Stripe how a customer stands takes: how to reach it, and which price is which.
  const plus = { stripe: access, prices: stripe.prices };
  const row = (accountId) => { const r = sqlite.prepare("SELECT * FROM chow_plus WHERE account_id=?").get(accountId); return r ? { ...r } : null; };
  const asked = (method, path) => stripe.requests.filter((r) => r.method === method && r.path === path);
  return { sqlite, db, stripe, access, plus, fetcher: stripe.fetcher, row, asked };
}
/** An account with a customer, as it is once it has set off for Checkout. */
async function withCustomer(world, user = ada) {
  const customer = await ensureCustomer(world.db, world.access, user, world.fetcher);
  return customer;
}
const seconds = (ms) => Math.floor(ms / 1000);

test("chow+ and chow host are offered with all four of Stripe's settings, and health says how it stands without a value", () => {
  const all = { STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc", STRIPE_PLUS_PRICE_ID: "price_plus", STRIPE_PLUS_PLUS_PRICE_ID: "price_plusplus" };
  assert.equal(plusMode({}), "off");
  assert.equal(plusSettings({}), null);
  assert.equal(plusMode(all), "test");
  assert.equal(plusMode({ ...all, STRIPE_SECRET_KEY: "rk_test_abc" }), "test", "a restricted test key is a test key");
  assert.equal(plusMode({ ...all, STRIPE_SECRET_KEY: "sk_live_abc" }), "live");
  assert.equal(plusMode({ ...all, STRIPE_SECRET_KEY: "rk_live_abc" }), "live");
  for (const missing of Object.keys(all)) {
    for (const gone of [undefined, ""]) {
      const some = { ...all, [missing]: gone };
      assert.equal(plusMode(some), "incomplete", missing);
      assert.equal(plusSettings(some), null, `${missing}: nobody is offered either with a setting missing`);
    }
  }
  assert.equal(plusMode({ STRIPE_URL: "http://127.0.0.1:5176" }), "off", "the stand-in's address alone is nothing");
  assert.deepEqual(plusSettings(all), { stripe: { key: "sk_test_abc", base: STRIPE_API }, webhookSecret: "whsec_abc", prices: { plus: "price_plus", plusplus: "price_plusplus" } });
  // The stand-in's address, for a test key on this machine and for nothing else.
  assert.equal(plusSettings({ ...all, STRIPE_URL: "http://127.0.0.1:5176" }).stripe.base, "http://127.0.0.1:5176");
  assert.equal(plusSettings({ ...all, STRIPE_SECRET_KEY: "sk_live_abc", STRIPE_URL: "http://127.0.0.1:5176" }).stripe.base, STRIPE_API);
  assert.equal(plusSettings({ ...all, STRIPE_URL: "https://stripe.evil.example" }).stripe.base, STRIPE_API);
});

test("one price given for both is no settings at all: it would give chow host to whoever paid for chow+", () => {
  const all = { STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc", STRIPE_PLUS_PRICE_ID: "price_plus", STRIPE_PLUS_PLUS_PRICE_ID: "price_plusplus" };
  for (const key of ["sk_test_abc", "sk_live_abc"]) {
    const same = { ...all, STRIPE_SECRET_KEY: key, STRIPE_PLUS_PLUS_PRICE_ID: "price_plus" };
    assert.deepEqual([plusMode(same), plusSettings(same)], ["incomplete", null], key);
  }
  assert.equal(plusMode({ ...all, STRIPE_PLUS_PRICE_ID: "price_plusplus" }), "incomplete", "whichever of the two was copied");
  // The one price of the chow Plus there was before is no longer read: a deployment that has only that offers neither.
  const before = { STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc", STRIPE_PRICE_ID: "price_abc" };
  assert.deepEqual([plusMode(before), plusSettings(before)], ["incomplete", null]);
  assert.deepEqual([plusMode({ STRIPE_PRICE_ID: "price_abc" }), plusSettings({ STRIPE_PRICE_ID: "price_abc" })], ["off", null], "and by itself it is no setting of Stripe's");
  assert.equal(plusSettings({ ...all, STRIPE_PRICE_ID: "price_abc" }).prices.plus, "price_plus", "beside the four it changes nothing");
});

test("the two, as they are named and as one gives the other: chow host has everything chow+ does, and never the other way", () => {
  assert.deepEqual([...TIERS], ["plus", "plusplus"]);
  assert.deepEqual(TIER_NAME, { plus: "chow+", plusplus: "chow host" });
  assert.deepEqual([covers("plus", "plus"), covers("plusplus", "plusplus"), covers("plusplus", "plus"), covers("plus", "plusplus")], [true, true, true, false]);
  for (const none of [null, undefined]) assert.deepEqual([covers(none, "plus"), covers(none, "plusplus")], [false, false], String(none));
  assert.deepEqual(["plus", "plusplus", "", "PLUS", "plus ", "pro", null, undefined, 1, true, {}].map(isTier), [true, true, false, false, false, false, false, false, false, false, false]);
});

test("a subscription counts while it is active, on trial, or behind on a payment Stripe is still trying; which of the two it is for is its row's tier", () => {
  const settings = plusSettings({ STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc", STRIPE_PLUS_PRICE_ID: "price_plus", STRIPE_PLUS_PLUS_PRICE_ID: "price_plusplus" });
  const row = (more) => ({ account_id: "email:ada", customer_id: "cus_1", subscription_id: "sub_1", status: "active", tier: "plus", period_end: NOW + 30 * DAY, ending: 0, checked: NOW, ...more });
  const on = { active: true, trialing: true, past_due: true, none: false, incomplete: false, incomplete_expired: false, canceled: false, unpaid: false, paused: false, "": false, ACTIVE: false };
  for (const [status, live] of Object.entries(on)) {
    assert.equal(isPaying(row({ status })), live, status);
    for (const tier of TIERS) {
      assert.equal(tierOf(row({ status, tier })), live ? tier : null, `${status} ${tier}`);
      assert.equal(rowCovers(row({ status, tier }), tier), live, `${status} ${tier}`);
    }
    // chow host gives what chow+ unlocks too; chow+ never gives what chow host does.
    assert.equal(rowCovers(row({ status, tier: "plusplus" }), "plus"), live, status);
    assert.equal(rowCovers(row({ status, tier: "plus" }), "plusplus"), false, status);
  }
  for (const nobody of [null, undefined]) assert.deepEqual([isPaying(nobody), tierOf(nobody), rowCovers(nobody, "plus"), rowCovers(nobody, "plusplus")], [false, null, false, false]);
  // A going subscription for neither (a price that is not one of the two): being billed, and on nothing here.
  for (const tier of [null, "", "PLUS", "pro", "plus "]) {
    assert.deepEqual([isPaying(row({ tier })), tierOf(row({ tier })), rowCovers(row({ tier }), "plus"), rowCovers(row({ tier }), "plusplus")], [true, null, false, false], JSON.stringify(tier));
  }

  assert.deepEqual(plusView(settings, null), { active: false }, "offered, and never started");
  assert.deepEqual(plusView(settings, row({ customer_id: "cus_1", subscription_id: null, status: "none", tier: null, period_end: null })), { active: false });
  assert.deepEqual(plusView(settings, row()), { active: true, tier: "plus", ends: NOW + 30 * DAY });
  assert.deepEqual(plusView(settings, row({ tier: "plusplus" })), { active: true, tier: "plusplus", ends: NOW + 30 * DAY });
  assert.deepEqual(plusView(settings, row({ status: "trialing" })), { active: true, tier: "plus", ends: NOW + 30 * DAY });
  assert.deepEqual(plusView(settings, row({ ending: 1 })), { active: true, tier: "plus", ends: NOW + 30 * DAY, ending: true }, "set to stop at the end of what's paid for");
  assert.deepEqual(plusView(settings, row({ status: "past_due", tier: "plusplus" })), { active: true, tier: "plusplus", ends: NOW + 30 * DAY, due: true });
  assert.deepEqual(plusView(settings, row({ status: "past_due", ending: 1, period_end: null })), { active: true, tier: "plus", ending: true, due: true });
  // Once it has ended, nothing of what it was is shown: only that it's off.
  for (const status of ["canceled", "unpaid", "incomplete_expired", "paused"]) {
    for (const tier of TIERS) assert.deepEqual(plusView(settings, row({ status, tier, ending: 1 })), { active: false }, `${status} ${tier}`);
  }
  // Nor is a going subscription for neither shown as either.
  assert.deepEqual(plusView(settings, row({ tier: null })), { active: false });
  assert.deepEqual(plusView(settings, row({ tier: "pro", status: "past_due", ending: 1 })), { active: false });
  // Where recipes can be planned there is a chow+ to offer, and everyone is told so, on it or not.
  assert.deepEqual(plusView(settings, null, true), { active: false, planning: true });
  assert.deepEqual(plusView(settings, row({ status: "canceled" }), true), { active: false, planning: true });
  assert.deepEqual(plusView(settings, row(), true), { active: true, tier: "plus", ends: NOW + 30 * DAY, planning: true });
  assert.deepEqual(plusView(settings, row({ tier: "plusplus", ending: 1 }), true), { active: true, tier: "plusplus", ends: NOW + 30 * DAY, ending: true, planning: true });
  assert.deepEqual(plusView(settings, row(), false), { active: true, tier: "plus", ends: NOW + 30 * DAY }, "and nothing is said of planning where there is none");
  // Where neither is offered, nobody is shown anything of them, whatever their row says.
  assert.equal(plusView(null, row()), undefined);
  assert.equal(plusView(null, row({ tier: "plusplus" }), true), undefined);
  assert.equal(plusView(null, null), undefined);
});

test("an account gets one Stripe customer, made with its email and id, the first time it needs one", async t => {
  const world = setUp(t);
  const { db, stripe, access, fetcher, row, asked } = world;
  assert.equal(await getPlus(db, ada.userId), null);
  const customer = await ensureCustomer(db, access, ada, fetcher);
  assert.match(customer, /^cus_test_/);
  assert.deepEqual(row(ada.userId), { account_id: ada.userId, customer_id: customer, subscription_id: null, status: "none", tier: null, period_end: null, ending: 0, checked: 0 });
  assert.deepEqual(await getPlus(db, ada.userId), row(ada.userId));
  const [made] = asked("POST", "/v1/customers");
  assert.deepEqual(made.form, { email: "ada@example.test", metadata: { account: "email:ada" } });
  assert.equal(made.auth, `Bearer ${stripe.key}`);
  assert.match(made.idempotencyKey, /^[a-f0-9]{64}$/, "a key of the account's own, which says nothing of it");
  assert.ok(!made.idempotencyKey.includes("ada"));

  // From then on it is that one: Stripe isn't asked again.
  assert.equal(await ensureCustomer(db, access, ada, fetcher), customer);
  assert.equal(asked("POST", "/v1/customers").length, 1);
  // Another account, another customer.
  const other = await ensureCustomer(db, access, bo, fetcher);
  assert.notEqual(other, customer);
  assert.equal(row(bo.userId).customer_id, other);
  assert.equal(stripe.customers.size, 2);
});

test("asked twice at once, or again after an answer that never came, there is still one customer", async t => {
  const { db, stripe, access, fetcher, row, asked } = setUp(t);
  const [one, two] = await Promise.all([ensureCustomer(db, access, ada, fetcher), ensureCustomer(db, access, ada, fetcher)]);
  assert.equal(one, two);
  assert.equal(asked("POST", "/v1/customers").length, 2, "both asked Stripe");
  assert.equal(stripe.customers.size, 1, "which made one, the second key being the first again");
  assert.equal(row(ada.userId).customer_id, one);

  // Stripe made the customer and its answer was lost on the way back: nothing is kept, and the next try gets that same one.
  const lost = async (...args) => { await fetcher(...args); throw new TypeError("fetch failed"); };
  await assert.rejects(ensureCustomer(db, access, bo, lost), (e) => e instanceof StripeFailure && e.status === 0);
  assert.equal(row(bo.userId), null);
  assert.equal(stripe.customers.size, 2);
  const kept = await ensureCustomer(db, access, bo, fetcher);
  assert.equal(stripe.customers.size, 2, "no second customer for the same account");
  assert.equal(row(bo.userId).customer_id, kept);
});

test("Stripe refusing, or answering nonsense, makes no row; and its words go nowhere", async t => {
  const { db, stripe, access, fetcher, row } = setUp(t);
  stripe.failing(500);
  await assert.rejects(ensureCustomer(db, access, ada, fetcher), (e) => {
    assert.ok(e instanceof StripeFailure);
    assert.deepEqual([e.status, e.code, e.message], [500, "api_error", "Stripe customers: 500 api_error"]);
    return true;
  });
  assert.equal(row(ada.userId), null);
  stripe.failing(0);
  await assert.rejects(ensureCustomer(db, { ...access, key: "sk_test_wrong" }, ada, fetcher), (e) => e instanceof StripeFailure && e.status === 401 && e.message === "Stripe customers: 401");
  await assert.rejects(ensureCustomer(db, access, ada, async () => Response.json({ object: "customer" })), (e) => e instanceof StripeFailure && e.status === 502, "a customer with no id is no customer");
  assert.equal(row(ada.userId), null);
});

test("Stripe's word becomes the account's row: the subscription, which of the two it is for, how it stands, when it's paid to, whether it's ending", async t => {
  const world = setUp(t);
  const { db, stripe, plus, fetcher, row, asked } = world;
  const customer = await withCustomer(world);
  // Nothing paid yet: asked, and still nothing.
  assert.deepEqual(await syncCustomer(db, plus, customer, NOW, fetcher), { account_id: ada.userId, customer_id: customer, subscription_id: null, status: "none", tier: null, period_end: null, ending: 0, checked: NOW });
  assert.deepEqual(asked("GET", "/v1/subscriptions").at(-1).form, { customer, status: "all", limit: "10" });

  const sub = stripe.pay(customer, { periodEnd: seconds(NOW + 30 * DAY) });
  t.mock.timers.tick(1000);
  const paid = await syncCustomer(db, plus, customer, undefined, fetcher);
  assert.deepEqual(paid, { account_id: ada.userId, customer_id: customer, subscription_id: sub.id, status: "active", tier: "plus", period_end: NOW + 30 * DAY, ending: 0, checked: NOW + 1000 });
  assert.deepEqual(row(ada.userId), paid);
  assert.deepEqual([isPaying(paid), tierOf(paid)], [true, "plus"]);

  // Cancelled in the portal: paid to the end, and ending then.
  stripe.change(sub.id, { cancelAtPeriodEnd: true });
  assert.deepEqual(await syncCustomer(db, plus, customer, NOW + 2000, fetcher), { ...paid, ending: 1, checked: NOW + 2000 });
  // Thought better of it; then the card fails at the renewal.
  stripe.change(sub.id, { cancelAtPeriodEnd: false, status: "past_due", periodEnd: seconds(NOW + 60 * DAY) });
  const due = await syncCustomer(db, plus, customer, NOW + 3000, fetcher);
  assert.deepEqual([due.status, due.tier, due.period_end, due.ending, isPaying(due), tierOf(due)], ["past_due", "plus", NOW + 60 * DAY, 0, true, "plus"]);
  // Stripe gives up on the card.
  stripe.change(sub.id, { status: "canceled" });
  const ended = await syncCustomer(db, plus, customer, NOW + 4000, fetcher);
  assert.deepEqual([ended.subscription_id, ended.status, ended.tier, isPaying(ended), tierOf(ended)], [sub.id, "canceled", "plus", false, null], "what it was is kept; it gives nothing now");
  // Asked again with nothing changed, nothing changes but when.
  assert.deepEqual(await syncCustomer(db, plus, customer, NOW + 5000, fetcher), { ...ended, checked: NOW + 5000 });
});

test("which of the two a subscription is for is read off its price, each time Stripe is asked: moved to the other price, the row moves with it", async t => {
  const world = setUp(t);
  const { db, stripe, plus, fetcher, row } = world;
  const customer = await withCustomer(world);
  const prices = { plus: "price_plus", plusplus: "price_plusplus" };
  const on = (...ids) => ({ items: ids.map((price, i) => ({ id: `si_${i}`, price })) });
  assert.equal(subscriptionTier(on("price_plus"), prices), "plus");
  assert.equal(subscriptionTier(on("price_plusplus"), prices), "plusplus");
  assert.equal(subscriptionTier(on("price_plus", "price_plusplus"), prices), "plusplus", "with both among its lines it is the higher");
  assert.equal(subscriptionTier(on("price_other", "price_plusplus", "price_plus"), prices), "plusplus", "in whatever order");
  assert.equal(subscriptionTier(on("price_other", "price_plus"), prices), "plus");
  for (const neither of [on(), on("price_other"), on("PRICE_PLUS"), on("price_plus "), on("")]) assert.equal(subscriptionTier(neither, prices), null, JSON.stringify(neither));
  assert.deepEqual([subscriptionTier(on("price_plus"), { plus: "price_a", plusplus: "price_plus" })], ["plusplus"], "the ids are the deployment's: nothing about a price's name says what it is");

  // Paid for chow host at Checkout.
  const sub = stripe.pay(customer, { price: "plusplus", periodEnd: seconds(NOW + 30 * DAY) });
  const paid = await syncCustomer(db, plus, customer, NOW, fetcher);
  assert.deepEqual([paid.subscription_id, paid.status, paid.tier, tierOf(paid), rowCovers(paid, "plus"), rowCovers(paid, "plusplus")], [sub.id, "active", "plusplus", "plusplus", true, true]);
  // Moved down to chow+ in the portal: the same subscription, on the other price.
  stripe.change(sub.id, { price: "plus" });
  const down = await syncCustomer(db, plus, customer, NOW + 1000, fetcher);
  assert.deepEqual(down, { ...paid, tier: "plus", checked: NOW + 1000 }, "nothing else about it changed");
  assert.deepEqual([rowCovers(down, "plus"), rowCovers(down, "plusplus")], [true, false]);
  // And back up.
  stripe.change(sub.id, { price: "plusplus" });
  assert.equal((await syncCustomer(db, plus, customer, NOW + 2000, fetcher)).tier, "plusplus");
  // Moved onto a price that is neither of chow's: still going, still billed, and it unlocks nothing here.
  stripe.change(sub.id, { price: "price_something_else" });
  const neither = await syncCustomer(db, plus, customer, NOW + 3000, fetcher);
  assert.deepEqual([neither.subscription_id, neither.status, neither.tier, isPaying(neither), tierOf(neither), rowCovers(neither, "plus"), rowCovers(neither, "plusplus")], [sub.id, "active", null, true, null, false, false]);
  assert.deepEqual(row(ada.userId), neither);

  // The price as Stripe gives it where it isn't expanded: only its id. And a line with no price at all says nothing.
  const listing = (items) => async () => Response.json({ object: "list", data: [{ id: "sub_bare", status: "active", created: 5, items: { data: items } }] });
  const bare = await syncCustomer(db, plus, customer, NOW + 4000, listing([{ id: "si_1", price: stripe.prices.plusplus, current_period_end: seconds(NOW + DAY) }]));
  assert.deepEqual([bare.subscription_id, bare.tier, bare.period_end], ["sub_bare", "plusplus", NOW + DAY]);
  assert.equal((await syncCustomer(db, plus, customer, NOW + 5000, listing([{ id: "si_1", current_period_end: seconds(NOW + DAY) }]))).tier, null);
  assert.equal((await syncCustomer(db, plus, customer, NOW + 6000, listing([{ id: "si_1", price: { id: stripe.prices.plus } }, { id: "si_2", price: { object: "price" } }]))).tier, "plus");
  // Which price is which is the deployment's to say: told the other way round, the same subscription is the other one.
  const swapped = { stripe: plus.stripe, prices: { plus: stripe.prices.plusplus, plusplus: stripe.prices.plus } };
  stripe.change(sub.id, { price: "plus" });
  assert.equal((await syncCustomer(db, swapped, customer, NOW + 7000, fetcher)).tier, "plusplus");
});

test("of several subscriptions the live one counts, else the newest there has been", async t => {
  const world = setUp(t);
  const { db, stripe, plus, fetcher } = world;
  const customer = await withCustomer(world);
  const first = stripe.pay(customer, { status: "canceled", created: seconds(NOW - 90 * DAY), periodEnd: seconds(NOW - 60 * DAY) });
  const second = stripe.pay(customer, { status: "canceled", created: seconds(NOW - 30 * DAY), periodEnd: seconds(NOW - 1 * DAY) });
  assert.equal((await syncCustomer(db, plus, customer, NOW, fetcher)).subscription_id, second.id, "none live: the newest");
  // A live one counts over anything newer that isn't: a checkout begun and abandoned leaves an incomplete one behind.
  stripe.change(first.id, { status: "active", periodEnd: seconds(NOW + 30 * DAY) });
  stripe.pay(customer, { status: "incomplete_expired", created: seconds(NOW) });
  const row = await syncCustomer(db, plus, customer, NOW + 1, fetcher);
  assert.deepEqual([row.subscription_id, row.status, row.tier, row.period_end], [first.id, "active", "plus", NOW + 30 * DAY]);
  // Two live at once for the same one of the two (Stripe is set to allow one, but still): the newer.
  const third = stripe.pay(customer, { status: "trialing", created: seconds(NOW + DAY), periodEnd: seconds(NOW + 14 * DAY) });
  assert.equal((await syncCustomer(db, plus, customer, NOW + 2, fetcher)).subscription_id, third.id);
  // What Stripe lists that isn't a subscription is passed over.
  const odd = async () => Response.json({ object: "list", data: [null, "sub", { id: "sub_x" }, { id: "sub_ok", status: "active", created: 5, items: { data: [{ current_period_end: seconds(NOW + DAY) }] } }] });
  const read = await syncCustomer(db, plus, customer, NOW + 3, odd);
  assert.deepEqual([read.subscription_id, read.tier], ["sub_ok", null], "and one whose lines name no price is for neither");
  const nothing = await syncCustomer(db, plus, customer, NOW + 4, async () => Response.json({ object: "list" }));
  assert.deepEqual([nothing.status, nothing.subscription_id, nothing.tier], ["none", null, null], "a list with nothing in it");
});

test("of two going at once the higher counts: chow host before chow+ before one for neither, however old; and one that has ended never beats one going", async t => {
  const world = setUp(t);
  const { db, stripe, plus, fetcher } = world;
  const customer = await withCustomer(world);
  let at = NOW;
  const stands = async () => { const r = await syncCustomer(db, plus, customer, at += 1, fetcher); return [r.subscription_id, r.status, r.tier, isPaying(r), tierOf(r)]; };
  // Going, on a price that is neither of chow's (made in Stripe's own dashboard, say): paying, and on nothing.
  const other = stripe.pay(customer, { price: "price_something_else", created: seconds(NOW - 10 * DAY) });
  assert.deepEqual(await stands(), [other.id, "active", null, true, null]);
  // A going chow+ counts before it, older though it is.
  const one = stripe.pay(customer, { price: "plus", created: seconds(NOW - 20 * DAY) });
  assert.deepEqual(await stands(), [one.id, "active", "plus", true, "plus"]);
  // And a going chow host before both, the oldest of the three: an account somehow on two is on the higher.
  const two = stripe.pay(customer, { price: "plusplus", status: "past_due", created: seconds(NOW - 30 * DAY) });
  assert.deepEqual(await stands(), [two.id, "past_due", "plusplus", true, "plusplus"]);
  // chow host ends: the going chow+ is what they are on. A chow host that has ended beats nothing going, the newest of all though it be.
  stripe.change(two.id, { status: "canceled" });
  assert.deepEqual(await stands(), [one.id, "active", "plus", true, "plus"]);
  const dead = stripe.pay(customer, { price: "plusplus", status: "canceled", created: seconds(NOW + DAY) });
  assert.deepEqual(await stands(), [one.id, "active", "plus", true, "plus"]);
  for (const status of ["unpaid", "incomplete", "incomplete_expired", "paused"]) {
    stripe.change(dead.id, { status });
    assert.deepEqual(await stands(), [one.id, "active", "plus", true, "plus"], status);
  }
  // chow+ ends too: the one for neither is all that is going. Still billed, so still the one that counts, and for nothing.
  stripe.change(one.id, { status: "canceled" });
  assert.deepEqual(await stands(), [other.id, "active", null, true, null]);
  // Nothing going at all: the newest there has been, kept as what it was, and giving nothing.
  stripe.change(other.id, { status: "canceled" });
  stripe.change(dead.id, { status: "canceled" });
  assert.deepEqual(await stands(), [dead.id, "canceled", "plusplus", false, null]);
  // Two going for the same one: the newer, as ever.
  const again = stripe.pay(customer, { price: "plusplus", created: seconds(NOW + 2 * DAY) });
  const newer = stripe.pay(customer, { price: "plusplus", status: "trialing", created: seconds(NOW + 3 * DAY) });
  assert.deepEqual(await stands(), [newer.id, "trialing", "plusplus", true, "plusplus"]);
  stripe.change(newer.id, { status: "canceled" });
  assert.deepEqual(await stands(), [again.id, "active", "plusplus", true, "plusplus"]);
});

test("a customer no account here has is nobody's: nothing is asked of Stripe, and nothing written", async t => {
  const world = setUp(t);
  const { db, stripe, plus, fetcher, row } = world;
  const customer = await withCustomer(world);
  const before = stripe.requests.length;
  for (const stranger of ["cus_somebody_elses", "", "cus_test_9999", "' OR 1=1 --"]) assert.equal(await syncCustomer(db, plus, stranger, NOW, fetcher), null, stranger);
  assert.equal(stripe.requests.length, before);
  assert.equal(row(ada.userId).customer_id, customer);
});

test("an answer that was slow to come back never replaces a newer one", async t => {
  const world = setUp(t);
  const { db, stripe, plus, fetcher, row } = world;
  const customer = await withCustomer(world);
  const sub = stripe.pay(customer, { price: "plusplus", periodEnd: seconds(NOW + 30 * DAY) });
  // The first asks at NOW and Stripe answers "active", on chow host; the answer is held up on its way back.
  let release;
  const held = new Promise((r) => { release = r; });
  const slow = async (...args) => { const res = await fetcher(...args); await held; return res; };
  const early = syncCustomer(db, plus, customer, NOW, slow);
  // Meanwhile the subscription is moved down to chow+ and cancelled, and a second one asks later and lands first.
  stripe.change(sub.id, { status: "canceled", price: "plus" });
  const late = await syncCustomer(db, plus, customer, NOW + 500, fetcher);
  assert.deepEqual([late.status, late.tier, late.checked], ["canceled", "plus", NOW + 500]);
  release();
  const after = await early;
  assert.deepEqual([after.status, after.tier, after.checked], ["canceled", "plus", NOW + 500], "the early one is told how the row stands, not what it brought");
  assert.deepEqual([row(ada.userId).status, row(ada.userId).tier, row(ada.userId).checked], ["canceled", "plus", NOW + 500]);
  // The same moment is no later: an answer checked at the very same ms still lands.
  stripe.change(sub.id, { status: "active" });
  assert.equal((await syncCustomer(db, plus, customer, NOW + 500, fetcher)).status, "active");
  // And an older stamp, however it comes, changes nothing: not how it stands, nor which of the two it is for.
  stripe.change(sub.id, { status: "canceled", price: "plusplus" });
  const kept = await syncCustomer(db, plus, customer, NOW + 499, fetcher);
  assert.deepEqual([kept.status, kept.tier], ["active", "plus"]);
});

test("Stripe being out of reach changes nothing, and says so", async t => {
  const world = setUp(t);
  const { db, stripe, plus, fetcher, row } = world;
  const customer = await withCustomer(world);
  stripe.pay(customer, { periodEnd: seconds(NOW + 30 * DAY) });
  const paid = await syncCustomer(db, plus, customer, NOW, fetcher);
  for (const [status, code] of [[500, "api_error"], [429, "rate_limit"], [401, "api_key_expired"]]) {
    stripe.failing(status, code);
    await assert.rejects(syncCustomer(db, plus, customer, NOW + 1000, fetcher), (e) => e instanceof StripeFailure && e.status === status && e.code === code, String(status));
  }
  stripe.failing(0);
  await assert.rejects(syncCustomer(db, plus, customer, NOW + 1000, async () => { throw new TypeError("fetch failed"); }), (e) => e instanceof StripeFailure && e.status === 0);
  assert.deepEqual(row(ada.userId), paid, "the row stays as it was last known");
});

test("a customer Stripe no longer has is forgotten: no subscription of either kind, and the account's next customer is a new one", async t => {
  const world = setUp(t);
  const { db, stripe, access, plus, fetcher, row, asked } = world;
  const customer = await withCustomer(world);
  stripe.pay(customer, { price: "plusplus" });
  const paid = await syncCustomer(db, plus, customer, NOW, fetcher);
  assert.deepEqual([paid.status, paid.tier], ["active", "plusplus"]);
  stripe.remove(customer);
  const gone = await syncCustomer(db, plus, customer, NOW + 1000, fetcher);
  assert.deepEqual(gone, { account_id: ada.userId, customer_id: null, subscription_id: null, status: "none", tier: null, period_end: null, ending: 0, checked: NOW + 1000 });
  assert.deepEqual(row(ada.userId), gone);
  assert.equal(await syncCustomer(db, plus, customer, NOW + 2000, fetcher), null, "it is nobody's now");

  // Within the day Stripe would answer the first customer's key with that first customer, deleted as it is. The key
  // has moved on with the row, so this one is new, and alive.
  const next = await ensureCustomer(db, access, ada, fetcher);
  assert.notEqual(next, customer);
  assert.equal(stripe.customers.get(next).deleted, false);
  const keys = asked("POST", "/v1/customers").map((r) => r.idempotencyKey);
  assert.equal(new Set(keys).size, 2);
  assert.deepEqual([row(ada.userId).customer_id, row(ada.userId).status, row(ada.userId).tier], [next, "none", null]);

  // forgetCustomer always moves `checked` on, even told a time that is no later: the next key is never an old one.
  // And whatever the row said the subscription was for goes with the customer.
  stripe.pay(next, { price: "plus" });
  assert.equal((await syncCustomer(db, plus, next, NOW + 1000, fetcher)).tier, "plus");
  await forgetCustomer(db, next, NOW);
  assert.deepEqual([row(ada.userId).customer_id, row(ada.userId).status, row(ada.userId).tier, row(ada.userId).checked], [null, "none", null, NOW + 1001]);
  const third = await ensureCustomer(db, access, ada, fetcher);
  assert.equal(new Set([customer, next, third]).size, 3);
  // And it touches nobody else's.
  const theirs = await ensureCustomer(db, access, bo, fetcher);
  stripe.pay(theirs, { price: "plusplus" });
  await syncCustomer(db, plus, theirs, NOW + 4000, fetcher);
  await forgetCustomer(db, "cus_nobody", NOW + 5000);
  await forgetCustomer(db, third, NOW + 5000);
  assert.deepEqual([row(bo.userId).customer_id, row(bo.userId).tier], [theirs, "plusplus"]);
});

test("a new email means a new key, so Stripe never refuses the account its customer over a changed address", async t => {
  const { db, stripe, access, fetcher, asked } = setUp(t);
  const lost = async (...args) => { await fetcher(...args); throw new TypeError("fetch failed"); };
  await assert.rejects(ensureCustomer(db, access, ada, lost));
  // The same key with a different email would be an idempotency error at Stripe, for a day.
  const customer = await ensureCustomer(db, access, { ...ada, email: "ada@new.example.test" }, fetcher);
  assert.equal(stripe.customers.get(customer).email, "ada@new.example.test");
  const [first, second] = asked("POST", "/v1/customers").map((r) => r.idempotencyKey);
  assert.notEqual(first, second);
});

test("a row that says a subscription is going long past what was paid for is asked about again; any other is believed as it is", async t => {
  const world = setUp(t);
  const { db, stripe, plus, fetcher, sqlite, row, asked } = world;
  const customer = await withCustomer(world);
  const sub = stripe.pay(customer, { periodEnd: seconds(NOW + 30 * DAY) });
  const paid = await syncCustomer(db, plus, customer, NOW, fetcher);
  const lists = () => asked("GET", "/v1/subscriptions").length;
  const before = lists();
  assert.equal(await freshPlus(db, plus, null, NOW, fetcher), null);
  assert.deepEqual(await freshPlus(db, plus, paid, NOW + 29 * DAY, fetcher), paid, "paid up");
  assert.deepEqual(await freshPlus(db, plus, paid, NOW + 30 * DAY + PLUS_GRACE_MS, fetcher), paid, "two days over, to the ms: a renewal's webhook may still be on its way");
  assert.equal(lists(), before, "none of which asked Stripe anything");

  // The subscription ended at Stripe and chow was never told.
  stripe.change(sub.id, { status: "canceled" });
  const found = await freshPlus(db, plus, paid, NOW + 30 * DAY + PLUS_GRACE_MS + 1, fetcher);
  assert.deepEqual([found.status, isPaying(found), tierOf(found), lists()], ["canceled", false, null, before + 1]);
  assert.deepEqual(row(ada.userId), found);
  // Off already: there is nothing to check, however old.
  assert.deepEqual(await freshPlus(db, plus, found, NOW + 365 * DAY, fetcher), found);
  assert.equal(lists(), before + 1);

  // Or it renewed and only the webhook was lost: asked, and it's on to the new date. Moved up to chow host meanwhile,
  // and that is what the row says now too.
  stripe.change(sub.id, { status: "active", periodEnd: seconds(NOW + 60 * DAY), price: "plusplus" });
  sqlite.prepare("UPDATE chow_plus SET status='active', period_end=? WHERE account_id=?").run(NOW + 30 * DAY, ada.userId);
  const renewed = await freshPlus(db, plus, row(ada.userId), NOW + 40 * DAY, fetcher);
  assert.deepEqual([renewed.status, renewed.tier, renewed.period_end], ["active", "plusplus", NOW + 60 * DAY]);
  // A going subscription for neither is still one that may have ended unheard: stale, it is asked about like any other.
  const asks = lists();
  const other = await freshPlus(db, plus, { ...renewed, tier: null }, NOW + 60 * DAY + PLUS_GRACE_MS + 1, fetcher);
  assert.deepEqual([lists(), other.tier], [asks + 1, "plusplus"]);
  // A live row with no date or no customer has nothing to measure from.
  assert.deepEqual(await freshPlus(db, plus, { ...renewed, period_end: null }, NOW + 365 * DAY, fetcher), { ...renewed, period_end: null });
  assert.deepEqual(await freshPlus(db, plus, { ...renewed, customer_id: null }, NOW + 365 * DAY, fetcher), { ...renewed, customer_id: null });
  // Stripe out of reach: the caller hears, rather than being handed a row it can't vouch for.
  stripe.failing(503);
  await assert.rejects(freshPlus(db, plus, renewed, NOW + 365 * DAY, fetcher), StripeFailure);
});

test("what each unlocks asks whether an account has it: by its row, chow host giving chow+'s too, with Stripe asked only about one gone stale", async t => {
  const world = setUp(t);
  const { db, stripe, plus, fetcher, sqlite, row, asked } = world;
  const lists = () => asked("GET", "/v1/subscriptions").length;
  const has = async (who, when) => [await hasTier(db, plus, who, "plus", when, fetcher), await hasTier(db, plus, who, "plusplus", when, fetcher)];
  // Never set off for Checkout: no row, neither of them, and nothing to ask anyone.
  assert.deepEqual(await has(ada.userId, NOW), [false, false]);
  const customer = await withCustomer(world);
  assert.deepEqual(await has(ada.userId, NOW), [false, false], "a customer, and nothing paid");
  assert.equal(stripe.requests.length, 1, "only the customer was ever made");

  const sub = stripe.pay(customer, { periodEnd: seconds(NOW + 30 * DAY) });
  await syncCustomer(db, plus, customer, NOW, fetcher);
  const before = lists();
  // However the row stands, it is believed as it is while it's in date. On chow+: what chow+ unlocks, and never what chow host does.
  const on = { active: true, trialing: true, past_due: true, none: false, incomplete: false, incomplete_expired: false, canceled: false, unpaid: false, paused: false };
  for (const [status, live] of Object.entries(on)) {
    sqlite.prepare("UPDATE chow_plus SET status=?, tier='plus' WHERE account_id=?").run(status, ada.userId);
    assert.deepEqual(await has(ada.userId, NOW + DAY), [live, false], `chow+ ${status}`);
    // On chow host: both.
    sqlite.prepare("UPDATE chow_plus SET tier='plusplus' WHERE account_id=?").run(ada.userId);
    assert.deepEqual(await has(ada.userId, NOW + DAY), [live, live], `chow host ${status}`);
    // Going, for neither: nothing.
    sqlite.prepare("UPDATE chow_plus SET tier=NULL WHERE account_id=?").run(ada.userId);
    assert.deepEqual(await has(ada.userId, NOW + DAY), [false, false], `neither ${status}`);
  }
  // Set to end, it still has it until then.
  sqlite.prepare("UPDATE chow_plus SET status='active', tier='plus', ending=1 WHERE account_id=?").run(ada.userId);
  assert.deepEqual(await has(ada.userId, NOW + 29 * DAY), [true, false]);
  assert.equal(lists(), before, "none of which asked Stripe anything");
  assert.deepEqual(await has(bo.userId, NOW), [false, false], "and one account's subscription is nobody else's");

  // Long past what was paid for, the row is asked about first: the subscription ended and chow never heard.
  stripe.change(sub.id, { status: "canceled" });
  assert.equal(await hasTier(db, plus, ada.userId, "plus", NOW + 30 * DAY + PLUS_GRACE_MS + 1, fetcher), false);
  assert.deepEqual([lists(), row(ada.userId).status], [before + 1, "canceled"], "asked once, and written down");
  assert.deepEqual(await has(ada.userId, NOW + 60 * DAY), [false, false]);
  assert.equal(lists(), before + 1, "off now: nothing left to check");
  // Or it renewed and only the webhook was lost: asked, and it has it.
  stripe.change(sub.id, { status: "active", periodEnd: seconds(NOW + 90 * DAY) });
  sqlite.prepare("UPDATE chow_plus SET status='active', period_end=? WHERE account_id=?").run(NOW + 30 * DAY, ada.userId);
  assert.equal(await hasTier(db, plus, ada.userId, "plus", NOW + 40 * DAY, fetcher), true);
  assert.equal(row(ada.userId).period_end, NOW + 90 * DAY);
  // With no time given it is now.
  assert.equal(await hasTier(db, plus, ada.userId, "plus", undefined, fetcher), true);
  assert.equal(await hasTier(db, plus, ada.userId, "plusplus", undefined, fetcher), false);

  // A stale row that says chow host, of a subscription moved down to chow+ since with nobody told: asked first, so it
  // doesn't go on running paid spots, and what it does have is what it is found to have.
  sqlite.prepare("UPDATE chow_plus SET tier='plusplus', period_end=? WHERE account_id=?").run(NOW + 30 * DAY, ada.userId);
  const asks = lists();
  assert.equal(await hasTier(db, plus, ada.userId, "plusplus", NOW + 40 * DAY, fetcher), false);
  assert.deepEqual([lists(), row(ada.userId).tier, row(ada.userId).period_end], [asks + 1, "plus", NOW + 90 * DAY]);
  assert.deepEqual(await has(ada.userId, NOW + 40 * DAY), [true, false]);
  assert.equal(lists(), asks + 1, "in date again: believed as it is");
  // And the other way: moved up to chow host at Stripe, heard of only once the row had gone stale.
  stripe.change(sub.id, { price: "plusplus", periodEnd: seconds(NOW + 150 * DAY) });
  assert.deepEqual(await has(ada.userId, NOW + 89 * DAY), [true, false], "in date, the row is all that is read");
  assert.deepEqual(await has(ada.userId, NOW + 90 * DAY + PLUS_GRACE_MS + 1), [true, true]);
  assert.equal(row(ada.userId).tier, "plusplus");
});

test("with Stripe out of reach a stale row is believed as it is, and the failure logged: an outage never blocks dinner", async t => {
  const world = setUp(t);
  const { db, stripe, plus, fetcher, row } = world;
  const customer = await withCustomer(world);
  stripe.pay(customer, { periodEnd: seconds(NOW + 30 * DAY) });
  const paid = await syncCustomer(db, plus, customer, NOW, fetcher);
  const logged = t.mock.method(console, "error", () => {});
  const stale = NOW + 30 * DAY + PLUS_GRACE_MS + 1;
  for (const [status, code] of [[500, "api_error"], [429, "rate_limit"], [401, "api_key_expired"]]) {
    stripe.failing(status, code);
    assert.equal(await hasTier(db, plus, ada.userId, "plus", stale, fetcher), true, String(status));
  }
  stripe.failing(0);
  assert.equal(await hasTier(db, plus, ada.userId, "plus", stale, async () => { throw new TypeError("fetch failed"); }), true, "no answer at all");
  assert.deepEqual(row(ada.userId), paid, "and nothing is written down that Stripe didn't say");
  const lines = logged.mock.calls.map(c => JSON.parse(c.arguments[0]));
  assert.deepEqual(lines.map(l => [l.level, l.where, l.asking, l.name, l.message]), [
    ["error", "plus", "fresh", "StripeFailure", "Stripe subscriptions: 500 api_error"], ["error", "plus", "fresh", "StripeFailure", "Stripe subscriptions: 429 rate_limit"],
    ["error", "plus", "fresh", "StripeFailure", "Stripe subscriptions: 401 api_key_expired"], ["error", "plus", "fresh", "StripeFailure", "Stripe subscriptions: 0"],
  ]);
  assert.ok(lines.every(l => !JSON.stringify(l).includes(ada.userId) && !JSON.stringify(l).includes(ada.email) && !JSON.stringify(l).includes(customer)), "the log names no account");
  // Believed as it is, and no further: a row that says chow+ is not taken for chow host because Stripe couldn't be asked.
  stripe.failing(500);
  assert.equal(await hasTier(db, plus, ada.userId, "plusplus", stale, fetcher), false);
  assert.equal(logged.mock.callCount(), 5);
  // And one that says chow host still runs its groups' paid spots, and gives what chow+ does.
  await db.prepare("UPDATE chow_plus SET tier='plusplus' WHERE account_id=?").bind(ada.userId).run();
  assert.deepEqual([await hasTier(db, plus, ada.userId, "plusplus", stale, fetcher), await hasTier(db, plus, ada.userId, "plus", stale, fetcher)], [true, true]);
  assert.equal(logged.mock.callCount(), 7);
  // A row that says it's off is believed too, and never asked about.
  await db.prepare("UPDATE chow_plus SET status='canceled' WHERE account_id=?").bind(ada.userId).run();
  assert.deepEqual([await hasTier(db, plus, ada.userId, "plus", stale, fetcher), await hasTier(db, plus, ada.userId, "plusplus", stale, fetcher)], [false, false]);
  assert.equal(logged.mock.callCount(), 7);
  // Anything but Stripe failing is not swallowed: a database that can't be read is the caller's to hear of.
  const broken = { prepare: () => { throw new Error("no such table: chow_plus"); } };
  await assert.rejects(hasTier(broken, plus, ada.userId, "plus", NOW, fetcher), /no such table/);
});

test("who hasn't what one of the two unlocks, of many accounts at once: read off their rows in bounded batches, with nothing asked of Stripe", async t => {
  const { db, sqlite, stripe } = setUp(t);
  const put = (account, status, more = {}) => sqlite.prepare("INSERT INTO chow_plus (account_id,customer_id,status,tier,period_end,ending) VALUES (?,?,?,?,?,?)")
    .run(account, more.customer === null ? null : `cus_${account}`, status, more.tier === undefined ? "plus" : more.tier, more.periodEnd ?? NOW + 30 * DAY, more.ending ?? 0);
  put("a:active", "active");
  put("a:trialing", "trialing");
  put("a:due", "past_due");
  put("a:ending", "active", { ending: 1 });
  // In date or not: the roll reads rows only, and a stale one is asked about the next time what it unlocks is used.
  put("a:stale", "active", { periodEnd: NOW - 90 * DAY });
  put("a:canceled", "canceled");
  put("a:unpaid", "unpaid");
  put("a:none", "none", { tier: null });
  put("a:forgotten", "none", { customer: null, tier: null });
  // The group owners' own: chow host, going, behind on a payment, ending, stale, and ended.
  put("o:active", "active", { tier: "plusplus" });
  put("o:due", "past_due", { tier: "plusplus" });
  put("o:ending", "trialing", { tier: "plusplus", ending: 1 });
  put("o:stale", "active", { tier: "plusplus", periodEnd: NOW - 90 * DAY });
  put("o:canceled", "canceled", { tier: "plusplus" });
  // Going, and for neither of the two.
  put("x:other", "active", { tier: null });
  put("x:odd", "active", { tier: "pro" });
  const all = ["a:active", "a:trialing", "a:due", "a:ending", "a:stale", "a:canceled", "a:unpaid", "a:none", "a:forgotten", "a:never",
    "o:active", "o:due", "o:ending", "o:stale", "o:canceled", "x:other", "x:odd"];
  // What chow+ unlocks: everyone going on either of the two has it.
  assert.deepEqual([...await withoutTier(db, all, "plus")].sort(), ["a:canceled", "a:forgotten", "a:never", "a:none", "a:unpaid", "o:canceled", "x:odd", "x:other"]);
  // What chow host unlocks: only those going on chow host itself.
  assert.deepEqual([...await withoutTier(db, all, "plusplus")].sort(), all.filter((id) => !["o:active", "o:due", "o:ending", "o:stale"].includes(id)).sort());
  for (const tier of ["plus", "plusplus"]) {
    assert.deepEqual([...await withoutTier(db, [], tier)], [], tier);
    assert.deepEqual([...await withoutTier(db, ["a:never", "a:never", "x' OR '1'='1"], tier)].sort(), ["a:never", "x' OR '1'='1"], "an account with no row has neither, once");
    assert.deepEqual([...await withoutTier(db, ["o:active"], tier)], [], tier);
  }
  assert.deepEqual([[...await withoutTier(db, ["a:active"], "plus")], [...await withoutTier(db, ["a:active"], "plusplus")]], [[], ["a:active"]]);
  // More accounts than one statement takes: every one is still asked about, 80 a read.
  const many = Array.from({ length: 205 }, (_, i) => `m:${i}`);
  for (const [i, id] of many.entries()) if (i % 2 === 0) put(id, "active", { tier: i % 4 === 0 ? "plusplus" : "plus" });
  const reads = [];
  const counting = { prepare: (sql) => { const s = db.prepare(sql); return { bind: (...values) => { reads.push(values.length); return s.bind(...values); } }; } };
  const without = await withoutTier(counting, [...many, ...many], "plus");
  assert.deepEqual([...without].sort(), many.filter((_, i) => i % 2 === 1).sort());
  assert.deepEqual(reads, [80, 80, 45]);
  reads.length = 0;
  assert.deepEqual([...await withoutTier(counting, many, "plusplus")].sort(), many.filter((_, i) => i % 4 !== 0).sort());
  assert.deepEqual(reads, [80, 80, 45]);
  assert.equal(stripe.requests.length, 0);
});

test("deleting the account ends its subscription at Stripe: the customer goes, its subscription with it, or the account stays", async t => {
  const world = setUp(t);
  const { db, stripe, access, plus, fetcher, row, asked } = world;
  // Never set off for Checkout: nothing at Stripe to end, and it isn't asked.
  assert.equal(await endPlus(access, null, fetcher), true);
  assert.equal(await endPlus(access, { account_id: "x", customer_id: null, subscription_id: null, status: "none", tier: null, period_end: null, ending: 0, checked: 5 }, fetcher), true);
  assert.equal(stripe.requests.length, 0);

  const customer = await withCustomer(world);
  stripe.pay(customer, { price: "plusplus" });
  const paid = await syncCustomer(db, plus, customer, NOW, fetcher);
  // Stripe out of reach, or refusing: not ended, so the account must stay.
  stripe.failing(500);
  assert.equal(await endPlus(access, paid, fetcher), false);
  stripe.failing(0);
  assert.equal(await endPlus(access, paid, async () => { throw new TypeError("fetch failed"); }), false);
  assert.equal(await endPlus({ ...access, key: "sk_test_wrong" }, paid, fetcher), false);
  assert.equal(stripe.live(customer), true, "still paying, and still there");

  assert.equal(await endPlus(access, paid, fetcher), true);
  assert.deepEqual([stripe.customers.get(customer).deleted, stripe.live(customer)], [true, false], "the customer is gone and the subscription cancelled with it");
  assert.deepEqual(asked("DELETE", `/v1/customers/${customer}`).at(-1).form, {});
  // Already gone (deleted from Stripe's side, or a second try after the first got through): that is ended too.
  assert.equal(await endPlus(access, paid, fetcher), true);
  assert.equal(await endPlus(access, { ...paid, customer_id: "cus_never_was" }, fetcher), true);
  assert.equal(await endPlus(access, paid, async () => Response.json({ error: { code: "resource_missing" } }, { status: 400 })), true);

  // The row itself goes in the account's own batch (see DELETE /api/auth), and only that account's.
  const theirs = await ensureCustomer(db, access, bo, fetcher);
  await db.batch([forgetPlus(db, ada.userId)]);
  assert.equal(row(ada.userId), null);
  assert.equal(row(bo.userId).customer_id, theirs);
});

test("with Stripe's settings taken away, only an account that isn't paying can go: whichever of the two it pays for, or neither", async () => {
  const row = (status, tier) => ({ account_id: "email:ada", customer_id: "cus_1", subscription_id: "sub_1", status, tier, period_end: NOW, ending: 0, checked: NOW });
  const never = async () => { throw new Error("nothing is asked with no settings"); };
  for (const tier of ["plus", "plusplus", null]) {
    for (const status of ["active", "trialing", "past_due"]) assert.equal(await endPlus(null, row(status, tier), never), false, `${status} ${tier}`);
    for (const status of ["none", "canceled", "incomplete_expired", "unpaid"]) assert.equal(await endPlus(null, row(status, tier), never), true, `${status} ${tier}`);
  }
  assert.equal(await endPlus(null, null, never), true);
});

test("an account's own copy of its data says where its subscription stands and which it is, and nothing when it never started", () => {
  assert.equal(ownPlus(null), null);
  const row = { account_id: "email:ada", customer_id: "cus_1", subscription_id: "sub_1", status: "active", tier: "plus", period_end: NOW + DAY, ending: 1, checked: NOW };
  assert.deepEqual(ownPlus(row), { status: "active", tier: "plus", periodEnd: NOW + DAY, ending: true, customer: "cus_1", subscription: "sub_1", checked: NOW });
  assert.equal(ownPlus({ ...row, tier: "plusplus" }).tier, "plusplus");
  assert.deepEqual(ownPlus({ ...row, status: "canceled" }), { status: "canceled", tier: "plus", periodEnd: NOW + DAY, ending: true, customer: "cus_1", subscription: "sub_1", checked: NOW }, "what it was for is theirs to read once it has ended, too");
  for (const neither of [null, "", "pro"]) assert.equal(ownPlus({ ...row, tier: neither }).tier, null, JSON.stringify(neither));
  assert.deepEqual(ownPlus({ account_id: "email:ada", customer_id: null, subscription_id: null, status: "none", tier: null, period_end: null, ending: 0, checked: 7 }),
    { status: "none", tier: null, periodEnd: null, ending: false, customer: null, subscription: null, checked: 7 });
});

test("a database at 0011 takes 0012 whole: nothing else changes, /api/health finds what it looks for, and one customer is one account's", async () => {
  const sqlite = new DatabaseSync(":memory:");
  const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
  const tags = journal.entries.map(e => e.tag);
  assert.deepEqual(tags.slice(11, 13), ["0011_ai_plans", "0012_plus"]);
  const before = tags.filter(tag => tag < "0012");
  for (const tag of before) sqlite.exec(readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8"));
  sqlite.exec("CREATE TABLE schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  for (const tag of before) sqlite.prepare("INSERT INTO schema_migrations VALUES (?, 1)").run(tag);
  sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES ('email:ada','ada@example.test','x','x',1)").run();
  sqlite.prepare("INSERT INTO ai_plans (id,account_id,group_id,name,at) VALUES ('p1','email:ada','','Dal',1)").run();
  const made = () => sqlite.prepare("SELECT type, name FROM sqlite_master").all().map(r => `${r.type}:${r.name}`);
  const kept = made();

  // What /api/health looks for, read off the route itself, as tests/group-store.test.mjs reads it.
  const source = readFileSync(new URL("../app/api/health/route.ts", import.meta.url), "utf8");
  const names = (list) => JSON.parse(new RegExp(`const ${list} = (\\[[^\\]]*\\])`).exec(source)[1]);
  const missing = () => [...names("TABLES").map(n => `table:${n}`), ...names("TRIGGERS").map(n => `trigger:${n}`), ...names("INDEXES").map(n => `index:${n}`)].filter(n => !made().includes(n));
  assert.ok(missing().includes("table:chow_plus") && missing().includes("index:chow_plus_customer"), "at 0011 this build is missing what 0012 makes");
  assert.equal(schemaServes("0011_ai_plans", tags.at(-1)), false, "and its schema doesn't serve it: /api/health answers 503 until the migration runs");

  const db = d1(sqlite), done = await migrate(db, { log: () => {} });
  assert.deepEqual(done.applied, tags.filter(tag => tag >= "0012"), "only what it hasn't had runs");
  assert.equal(done.applied[0], "0012_plus");
  const latest = sqlite.prepare("SELECT tag FROM schema_migrations ORDER BY tag DESC LIMIT 1").get().tag;
  assert.deepEqual([latest, schemaServes(latest, tags.at(-1)), schemaServes(latest, "0011_ai_plans")], [tags.at(-1), true, true],
    "recorded, as /api/health reads it; and a build rolled back to 0011 is still served by it");
  assert.deepEqual(missing(), []);
  assert.deepEqual((await migrate(db, { log: () => {} })).applied, [], "and it runs once");
  // What the migrations after 0012 make is theirs to say (tests/moderation.test.mjs takes a database from 0012 on):
  // the tables, indexes and triggers they create, by name. One that only changes chow_plus (0015 gives it a column,
  // see the next test) makes nothing.
  const since = tags.filter(tag => tag > "0012_plus").flatMap(tag => [...readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8")
    .matchAll(/CREATE (?:UNIQUE )?(?:TABLE|INDEX|TRIGGER) `([^`]+)`/g)].map(m => m[1]));
  assert.deepEqual(made().filter(n => !kept.includes(n) && !n.includes("sqlite_autoindex") && !since.includes(n.split(":")[1])).sort(),
    ["index:chow_plus_customer", "table:chow_plus"], "nothing else is made");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM chow_accounts").get().n + sqlite.prepare("SELECT COUNT(*) AS n FROM ai_plans").get().n, 2, "and what was there stays");
  assert.deepEqual(sqlite.prepare("SELECT * FROM chow_plus").all(), [], "nobody had a subscription before: nothing is filled in");

  const columns = sqlite.prepare("SELECT name, type, \"notnull\" AS required, dflt_value AS fallback, pk FROM pragma_table_info('chow_plus')").all().map(r => ({ ...r }));
  assert.deepEqual(columns, [
    { name: "account_id", type: "TEXT", required: 1, fallback: null, pk: 1 }, { name: "customer_id", type: "TEXT", required: 0, fallback: null, pk: 0 },
    { name: "subscription_id", type: "TEXT", required: 0, fallback: null, pk: 0 }, { name: "status", type: "TEXT", required: 1, fallback: "'none'", pk: 0 },
    { name: "period_end", type: "INTEGER", required: 0, fallback: null, pk: 0 }, { name: "ending", type: "INTEGER", required: 1, fallback: "0", pk: 0 },
    { name: "checked", type: "INTEGER", required: 1, fallback: "0", pk: 0 },
    // Since 0015: which of the two a subscription is for.
    { name: "tier", type: "TEXT", required: 0, fallback: null, pk: 0 },
  ]);
  // One row an account, and one account a customer; any number of accounts whose customer has gone.
  const put = (account, customer) => sqlite.prepare("INSERT INTO chow_plus (account_id,customer_id) VALUES (?,?)").run(account, customer);
  put("email:ada", "cus_1");
  assert.throws(() => put("email:ada", "cus_2"), /UNIQUE|PRIMARY/i);
  assert.throws(() => put("email:bo", "cus_1"), /UNIQUE/i);
  put("email:bo", null);
  put("email:cy", null);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM chow_plus").get().n, 3);
  assert.deepEqual(sqlite.prepare("SELECT DISTINCT tier FROM chow_plus").all().map(r => r.tier), [null], "and a row is for neither of the two until Stripe has said which");
  assert.equal(sqlite.prepare("EXPLAIN QUERY PLAN SELECT account_id FROM chow_plus WHERE customer_id='cus_1'").all().some(r => /chow_plus_customer/.test(r.detail)), true, "a customer's account is found by index");
});

test("a database at 0014 takes 0015: one column more, and a subscription there already was stands as chow+ until Stripe is next asked", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const sqlite = new DatabaseSync(":memory:");
  const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
  const tags = journal.entries.map(e => e.tag);
  assert.deepEqual(tags.slice(14, 16), ["0014_home_kitchen", "0015_plus_tiers"]);
  const before = tags.filter(tag => tag < "0015");
  for (const tag of before) sqlite.exec(readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8"));
  sqlite.exec("CREATE TABLE schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  for (const tag of before) sqlite.prepare("INSERT INTO schema_migrations VALUES (?, 1)").run(tag);
  // Rows as the one chow Plus left them: paying, behind on a payment, ended, set off for Checkout and never paid, and
  // an account whose customer went.
  const put = (account, customer, subscription, status, periodEnd = null, ending = 0) => sqlite.prepare("INSERT INTO chow_plus (account_id,customer_id,subscription_id,status,period_end,ending,checked) VALUES (?,?,?,?,?,?,?)")
    .run(account, customer, subscription, status, periodEnd, ending, NOW - DAY);
  put("email:ada", "cus_ada", "sub_ada", "active", NOW + 20 * DAY);
  put("email:bo", "cus_bo", "sub_bo", "past_due", NOW - DAY, 1);
  put("email:cy", "cus_cy", "sub_cy", "canceled", NOW - 40 * DAY);
  put("email:dee", "cus_dee", null, "none");
  put("email:eve", null, null, "none");
  const rows = () => Object.fromEntries(sqlite.prepare("SELECT * FROM chow_plus ORDER BY account_id").all().map(r => [r.account_id, { ...r }]));
  const was = rows();
  assert.ok(Object.values(was).every(r => !("tier" in r)), "at 0014 there is nothing to say which");
  const made = () => sqlite.prepare("SELECT type, name FROM sqlite_master").all().map(r => `${r.type}:${r.name}`).sort();
  const kept = made();
  assert.equal(schemaServes("0014_home_kitchen", tags.at(-1)), false, "and its schema doesn't serve this build: /api/health answers 503 until the migration runs");

  const db = d1(sqlite), done = await migrate(db, { log: () => {} });
  assert.deepEqual(done.applied, tags.filter(tag => tag >= "0015"), "only what it hasn't had runs");
  assert.equal(done.applied[0], "0015_plus_tiers");
  assert.deepEqual(sqlite.prepare("SELECT name FROM pragma_table_info('chow_plus')").all().map(r => r.name).at(-1), "tier");
  const since = tags.filter(tag => tag > "0015_plus_tiers").flatMap(tag => [...readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8")
    .matchAll(/CREATE (?:UNIQUE )?(?:TABLE|INDEX|TRIGGER) `([^`]+)`/g)].map(m => m[1]));
  // What a later migration adds is its own to answer for, and set aside here; one it only makes again under the name
  // it had (0016's `groups_listing`) was here before, and must still be.
  assert.deepEqual(made().filter(n => kept.includes(n) || !since.includes(n.split(":")[1])), kept, "no table, index or trigger is made or dropped");

  // A subscription there already was is chow+, going or not; a row with none is for neither. Nothing else about any row changes.
  const now = rows();
  assert.deepEqual(Object.fromEntries(Object.entries(now).map(([id, r]) => [id, r.tier])), { "email:ada": "plus", "email:bo": "plus", "email:cy": "plus", "email:dee": null, "email:eve": null });
  for (const [id, r] of Object.entries(now)) assert.deepEqual({ ...r, tier: undefined }, { ...was[id], tier: undefined }, id);
  // So whoever was paying for chow Plus has what chow+ unlocks straight away, nobody has what chow host does, and one
  // that had ended has neither.
  const read = async (id) => { const r = await getPlus(db, id); return [isPaying(r), tierOf(r), rowCovers(r, "plus"), rowCovers(r, "plusplus")]; };
  assert.deepEqual(await read("email:ada"), [true, "plus", true, false]);
  assert.deepEqual(await read("email:bo"), [true, "plus", true, false]);
  assert.deepEqual(await read("email:cy"), [false, null, false, false]);
  assert.deepEqual(await read("email:dee"), [false, null, false, false]);
  assert.deepEqual([...await withoutTier(db, Object.keys(now), "plus")].sort(), ["email:cy", "email:dee", "email:eve"]);
  assert.deepEqual([...await withoutTier(db, Object.keys(now), "plusplus")].sort(), Object.keys(now).sort());

  // And the next time Stripe is asked about one of them, its price says what it really is: Ada's was moved onto
  // chow host's since, Bo's is on a price that is neither of the two now.
  const stripe = stripeStandIn();
  const plus = { stripe: { key: stripe.key, base: STRIPE_API }, prices: stripe.prices };
  const subscription = (id, price, status) => ({ id, object: "subscription", status, created: seconds(NOW - 60 * DAY), items: { data: [{ id: `si_${id}`, price: { id: price }, current_period_end: seconds(NOW + 20 * DAY) }] } });
  const listing = (...subs) => async () => Response.json({ object: "list", data: subs });
  const ada_ = await syncCustomer(db, plus, "cus_ada", NOW, listing(subscription("sub_ada", stripe.prices.plusplus, "active")));
  assert.deepEqual([ada_.subscription_id, ada_.status, ada_.tier], ["sub_ada", "active", "plusplus"]);
  const bo_ = await syncCustomer(db, plus, "cus_bo", NOW, listing(subscription("sub_bo", "price_of_the_plus_there_was", "active")));
  assert.deepEqual([bo_.status, bo_.tier, isPaying(bo_), tierOf(bo_)], ["active", null, true, null]);
  assert.deepEqual((await migrate(db, { log: () => {} })).applied, [], "and it runs once: asked again, nothing is set back to chow+");
  assert.deepEqual([rows()["email:ada"].tier, rows()["email:bo"].tier], ["plusplus", null]);
});
