import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { migrated } from "./d1-sqlite.mjs";
import { startStripeStub } from "./stripe-stub.mjs";

// POST /api/stripe itself (app/api/stripe/route.ts), Stripe's webhook, run as it is against the real schema with a
// stand-in for Stripe on loopback (tests/stripe-stub.mjs): what lets an event in (Stripe's signature over the body,
// and nothing else), that an event only ever makes chow ask Stripe how its customer stands, so the same one twice or
// two out of order change nothing, which of chow+ and chow host an account ends up on (the price its subscription is on
// at Stripe, never anything an event says), and what becomes of an event when chow or Stripe is having a bad moment.
//
// The route is the Worker's: node is told what `cloudflare:workers` is and where the extensionless imports are, as in
// tests/ratings-route.test.mjs. Nothing of the route is stood in for.
const env = {};
globalThis.__chowRouteEnv = env;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") return { url: "data:text/javascript,export const env = globalThis.__chowRouteEnv;", shortCircuit: true };
    if (/^\.{1,2}\//.test(specifier) && context.parentURL?.startsWith("file:")) {
      const file = fileURLToPath(new URL(specifier, context.parentURL));
      if (!existsSync(file) && existsSync(file + ".ts")) return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  },
});
const { POST } = await import("../app/api/stripe/route.ts");
const { ensureCustomer } = await import("../app/lib/plus.ts");

const ORIGIN = "http://127.0.0.1:5174";
const DAY = 86_400;
const NOW = Date.parse("2030-03-01T12:00:00Z");
const ada = { userId: "email:ada", email: "ada@example.test" }, bo = { userId: "email:bo", email: "bo@example.test" };

async function setUp(t) {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const stripe = await startStripeStub();
  t.after(() => stripe.close());
  const { sqlite, db } = migrated();
  for (const name of Object.keys(env)) delete env[name];
  Object.assign(env, { DB: db, ...stripe.settings });
  const access = { key: stripe.key, base: stripe.origin };
  const row = (accountId) => { const r = sqlite.prepare("SELECT * FROM chow_plus WHERE account_id=?").get(accountId); return r ? { ...r } : null; };
  /** How often Stripe has been asked for anyone's subscriptions. */
  const asked = () => stripe.requests.filter((r) => r.path === "/v1/subscriptions").length;
  const logged = t.mock.method(console, "error", () => {});
  const customer = await ensureCustomer(db, access, ada);
  return { stripe, sqlite, db, access, row, asked, logged, customer };
}
/** One event, posted as Stripe posts it unless told otherwise: its JSON, signed, with no cookie and no Origin. */
async function post(stripe, event, { raw = JSON.stringify(event), signature = stripe.signature(raw), headers = {} } = {}) {
  const res = await POST(new Request(`${ORIGIN}/api/stripe`, {
    method: "POST", body: raw,
    headers: { "Content-Type": "application/json; charset=utf-8", "User-Agent": "Stripe/1.0 (+https://stripe.com/docs/webhooks)", ...(signature === null ? {} : { "Stripe-Signature": signature }), ...headers },
  }));
  return { status: res.status, data: await res.json(), headers: res.headers };
}
const seconds = () => Math.floor(Date.now() / 1000);

test("paid at Checkout: the event names the customer, chow asks Stripe, and the account is on what it paid for", async t => {
  const { stripe, row, asked, customer, db, access } = await setUp(t);
  const sub = stripe.pay(customer, { periodEnd: seconds() + 30 * DAY });
  const done = await post(stripe, stripe.event("checkout.session.completed", { id: "cs_test_1", object: "checkout.session", mode: "subscription", customer, subscription: sub.id, client_reference_id: ada.userId }));
  assert.deepEqual([done.status, done.data], [200, { received: true }]);
  assert.deepEqual([done.headers.get("Cache-Control"), done.headers.get("X-Content-Type-Options")], ["no-store", "nosniff"]);
  assert.deepEqual(row(ada.userId), { account_id: ada.userId, customer_id: customer, subscription_id: sub.id, status: "active", tier: "plus", period_end: NOW + 30 * DAY * 1000, ending: 0, checked: NOW });
  assert.equal(asked(), 1);
  const [list] = stripe.requests.filter((r) => r.path === "/v1/subscriptions");
  assert.deepEqual([list.method, list.form, list.auth], ["GET", { customer, status: "all", limit: "10" }, `Bearer ${stripe.key}`]);
  // The same for chow host: the one event, the one question, and what Stripe says the subscription is for.
  const theirs = await ensureCustomer(db, access, bo);
  const run = stripe.pay(theirs, { price: "plusplus", periodEnd: seconds() + 30 * DAY });
  assert.equal((await post(stripe, stripe.event("checkout.session.completed", { id: "cs_test_2", object: "checkout.session", mode: "subscription", customer: theirs, subscription: run.id, client_reference_id: bo.userId }))).status, 200);
  assert.deepEqual(row(bo.userId), { account_id: bo.userId, customer_id: theirs, subscription_id: run.id, status: "active", tier: "plusplus", period_end: NOW + 30 * DAY * 1000, ending: 0, checked: NOW });
  assert.equal(row(ada.userId).tier, "plus", "each their own");
});

test("which of the two it is follows the price at Stripe: moved up, moved down, onto something else, and never on an event's word", async t => {
  const { stripe, row, customer } = await setUp(t);
  const sub = stripe.pay(customer, { periodEnd: seconds() + 30 * DAY });
  const told = async (type, object = sub) => { t.mock.timers.tick(1000); assert.equal((await post(stripe, stripe.event(type, structuredClone(object)))).status, 200, type); return [row(ada.userId).status, row(ada.userId).tier]; };
  assert.deepEqual(await told("customer.subscription.created"), ["active", "plus"]);
  // Moved to chow host's price on the portal's page (see "upgrade" in app/api/plus), and Stripe says so.
  stripe.change(sub.id, { price: "plusplus" });
  assert.deepEqual(await told("customer.subscription.updated"), ["active", "plusplus"]);
  assert.equal(row(ada.userId).subscription_id, sub.id, "the same subscription throughout");
  // An event that calls it chow host, by price, by metadata or by name, of a subscription Stripe has on chow+'s price.
  stripe.change(sub.id, { price: "plus" });
  const claims = { ...structuredClone(sub), metadata: { account: ada.userId, tier: "plusplus" }, tier: "plusplus", items: { data: [{ id: sub.items.data[0].id, price: { id: stripe.prices.plusplus } }] } };
  assert.deepEqual(await told("customer.subscription.updated", claims), ["active", "plus"]);
  // Behind on a payment it is still what it was for; on a price that is neither's, it is going and for neither.
  stripe.change(sub.id, { price: "plusplus", status: "past_due" });
  assert.deepEqual(await told("customer.subscription.updated"), ["past_due", "plusplus"]);
  stripe.change(sub.id, { price: "price_something_else", status: "active" });
  assert.deepEqual(await told("customer.subscription.updated"), ["active", null]);
  // Two at once, as only Stripe's dashboard could make them: the higher is the one that counts, whichever is newer.
  const second = stripe.pay(customer, { price: "plus", created: seconds() + 60 });
  assert.deepEqual([...(await told("customer.subscription.created", second)), row(ada.userId).subscription_id], ["active", "plus", second.id]);
  stripe.change(sub.id, { price: "plusplus" });
  assert.deepEqual([...(await told("customer.subscription.updated")), row(ada.userId).subscription_id], ["active", "plusplus", sub.id]);
  stripe.change(sub.id, { status: "canceled" });
  assert.deepEqual([...(await told("customer.subscription.deleted")), row(ada.userId).subscription_id], ["active", "plus", second.id]);
});

test("each change to a subscription arrives as an event, and the row follows Stripe: ending, behind on a payment, ended", async t => {
  const { stripe, row, customer } = await setUp(t);
  const sub = stripe.pay(customer, { periodEnd: seconds() + 30 * DAY });
  const told = async (type, object = sub) => { t.mock.timers.tick(1000); assert.equal((await post(stripe, stripe.event(type, structuredClone(object)))).status, 200, type); return row(ada.userId); };
  assert.deepEqual([(await told("customer.subscription.created")).status, row(ada.userId).tier], ["active", "plus"]);
  stripe.change(sub.id, { cancelAtPeriodEnd: true });
  assert.deepEqual([(await told("customer.subscription.updated")).status, row(ada.userId).ending], ["active", 1], "cancelled in the portal: on until what's paid for runs out");
  stripe.change(sub.id, { cancelAtPeriodEnd: false, cancelAt: seconds() + 30 * DAY });
  assert.equal((await told("customer.subscription.updated")).ending, 1, "or set to end on a date");
  const renewsTo = seconds() + 60 * DAY;
  stripe.change(sub.id, { cancelAt: null, status: "past_due", periodEnd: renewsTo });
  assert.deepEqual([(await told("customer.subscription.updated")).status, row(ada.userId).ending, row(ada.userId).period_end], ["past_due", 0, renewsTo * 1000]);
  stripe.change(sub.id, { status: "canceled" });
  assert.deepEqual([(await told("customer.subscription.deleted")).status, row(ada.userId).subscription_id], ["canceled", sub.id]);
  assert.equal(row(ada.userId).tier, "plus", "what it was for all along");
  // The customer where an event carries it whole rather than by id.
  stripe.change(sub.id, { status: "active" });
  assert.equal((await told("customer.subscription.updated", { ...sub, customer: { id: customer, object: "customer" } })).status, "active");
});

test("what an event says is never believed: only what Stripe answers when asked", async t => {
  const { stripe, sqlite, row, customer, db, access } = await setUp(t);
  // Signed and all, an event is old news by the time it lands: this one says "active" of a subscription since ended.
  const sub = stripe.pay(customer, { status: "canceled" });
  const stale = stripe.event("customer.subscription.updated", { ...structuredClone(sub), status: "active", items: { data: [{ current_period_end: seconds() + 365 * DAY }] } });
  assert.equal((await post(stripe, stale)).status, 200);
  assert.deepEqual([row(ada.userId).status, row(ada.userId).period_end], ["canceled", sub.items.data[0].current_period_end * 1000]);
  // Nor does one account's event carry anything to another's row: it names a customer, and that customer's account is the one asked about.
  const theirs = await ensureCustomer(db, access, bo);
  stripe.pay(theirs);
  assert.equal((await post(stripe, stripe.event("checkout.session.completed", { id: "cs_test_2", customer: theirs, client_reference_id: ada.userId, metadata: { account: ada.userId } }))).status, 200);
  assert.deepEqual([row(bo.userId).status, row(bo.userId).tier], ["active", "plus"]);
  assert.equal(row(ada.userId).status, "canceled", "naming Ada's account in Bo's event gives Ada nothing");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM chow_plus").get().n, 2);
});

test("the same event twice, or two the wrong way round, change nothing", async t => {
  const { stripe, row, asked, customer } = await setUp(t);
  const sub = stripe.pay(customer, { periodEnd: seconds() + 30 * DAY });
  const created = stripe.event("customer.subscription.created", structuredClone(sub));
  stripe.change(sub.id, { status: "canceled" });
  const deleted = stripe.event("customer.subscription.deleted", structuredClone(sub));
  // Stripe sends "deleted" and then, late, the "created" from before it.
  assert.equal((await post(stripe, deleted)).status, 200);
  const ended = row(ada.userId);
  assert.equal(ended.status, "canceled");
  for (const again of [created, deleted, created]) {
    assert.equal((await post(stripe, again)).status, 200);
    assert.deepEqual(row(ada.userId), ended);
  }
  assert.equal(asked(), 4, "each made chow ask; each time Stripe said the same");
});

test("not Stripe's: unsigned, signed with another secret, changed on the way, or signed too long ago", async t => {
  const { stripe, row, asked, customer } = await setUp(t);
  stripe.pay(customer);
  const event = stripe.event("checkout.session.completed", { id: "cs_test_1", customer });
  const raw = JSON.stringify(event);
  const refused = async (how, options) => {
    const r = await post(stripe, event, options);
    assert.deepEqual([r.status, r.data], [400, { error: "That signature isn’t right." }], how);
  };
  await refused("no signature", { signature: null });
  await refused("an empty one", { signature: "" });
  await refused("not a signature", { signature: "t=now,v1=yes" });
  await refused("another secret", { signature: stripe.signature(raw, { secret: "whsec_somebody_elses" }) });
  await refused("the secret itself, in place of a signature", { signature: `t=${seconds()},v1=${stripe.secret}` });
  await refused("a body changed after signing", { raw: raw.replace(customer, "cus_test_0002"), signature: stripe.signature(raw) });
  await refused("a body put back together from its JSON", { raw: JSON.stringify(event, null, 2), signature: stripe.signature(raw) });
  await refused("signed more than five minutes ago", { signature: stripe.signature(raw, { t: seconds() - 301 }) });
  await refused("only a v0", { signature: stripe.signature(raw).replace("v1=", "v0=") });
  await refused("a cookie and the right Origin are no signature", { signature: null, headers: { Origin: ORIGIN, Cookie: `chow_session=${"a".repeat(64)}` } });
  assert.equal(asked(), 0, "nothing was asked of Stripe");
  assert.equal(row(ada.userId).status, "none", "and nothing written");
  // The very same event, signed, is let in: five minutes old at the most, and while a secret is rolled, under either.
  assert.equal((await post(stripe, event, { signature: stripe.signature(raw, { t: seconds() - 300 }) })).status, 200);
  const rolled = `${stripe.signature(raw, { secret: "whsec_the_new_one" })},${stripe.signature(raw).split(",")[1]}`;
  assert.equal((await post(stripe, event, { signature: rolled })).status, 200);
  assert.equal(row(ada.userId).status, "active");
});

test("the signature is the only way in: no session, Origin or content type is asked for, and none helps", async t => {
  const { stripe, row, customer } = await setUp(t);
  stripe.pay(customer);
  const event = stripe.event("customer.subscription.created", { id: "sub_x", customer });
  for (const headers of [{ "Content-Type": "text/plain" }, { Origin: "https://dashboard.stripe.com" }, { Origin: "https://evil.example", Cookie: "chow_session=x" }]) {
    assert.equal((await post(stripe, event, { headers })).status, 200, JSON.stringify(headers));
  }
  assert.equal(row(ada.userId).status, "active");
});

test("a customer deleted at Stripe is forgotten on Stripe's say-so, with nothing more to ask", async t => {
  const { stripe, row, asked, customer, db, access } = await setUp(t);
  stripe.pay(customer);
  await post(stripe, stripe.event("checkout.session.completed", { id: "cs_test_1", customer }));
  assert.deepEqual([row(ada.userId).status, row(ada.userId).tier], ["active", "plus"]);
  const theirs = await ensureCustomer(db, access, bo);
  stripe.remove(customer);
  t.mock.timers.tick(5000);
  const before = asked();
  const gone = await post(stripe, stripe.event("customer.deleted", { id: customer, object: "customer", email: ada.email }));
  assert.deepEqual([gone.status, gone.data], [200, { received: true }]);
  assert.deepEqual(row(ada.userId), { account_id: ada.userId, customer_id: null, subscription_id: null, status: "none", tier: null, period_end: null, ending: 0, checked: NOW + 5000 });
  assert.equal(asked(), before);
  assert.equal(row(bo.userId).customer_id, theirs, "nobody else's");
  // The subscription's own "deleted" lands after its customer has gone, and again: about nobody now.
  for (let i = 0; i < 2; i++) assert.equal((await post(stripe, stripe.event("customer.subscription.deleted", { id: "sub_x", customer }))).status, 200);
  assert.equal((await post(stripe, stripe.event("customer.deleted", { id: customer }))).status, 200);
  assert.equal(asked(), before);
  assert.equal(row(ada.userId).checked, NOW + 5000);
});

test("events about nobody here, or about something else, are taken and dropped", async t => {
  const { stripe, row, asked, logged } = await setUp(t);
  const before = row(ada.userId);
  const dropped = [
    stripe.event("checkout.session.completed", { id: "cs_x", customer: "cus_somebody_elses" }),
    stripe.event("customer.subscription.updated", { id: "sub_x", customer: "cus_somebody_elses", status: "active" }),
    stripe.event("customer.deleted", { id: "cus_somebody_elses" }),
    stripe.event("checkout.session.completed", { id: "cs_x", customer: null }),
    stripe.event("checkout.session.completed", { id: "cs_x" }),
    stripe.event("customer.subscription.updated", { id: "sub_x", customer: 7 }),
    stripe.event("customer.subscription.updated", null),
    stripe.event("invoice.payment_failed", { id: "in_x", customer: before.customer_id }),
    stripe.event("customer.updated", { id: before.customer_id }),
    stripe.event("charge.refunded", { id: "ch_x", customer: before.customer_id }),
    { id: "evt_bare" },
    {},
  ];
  for (const event of dropped) {
    const r = await post(stripe, event);
    assert.deepEqual([r.status, r.data], [200, { received: true }], JSON.stringify(event).slice(0, 80));
  }
  assert.equal(asked(), 0, "Stripe was asked nothing");
  assert.deepEqual(row(ada.userId), before);
  assert.equal(logged.mock.callCount(), 0, "and none of it is a failure");
});

test("Stripe out of reach as an event lands: 500, so Stripe sends it again; the log has its type and id and none of its contents", async t => {
  const { stripe, row, logged, customer } = await setUp(t);
  stripe.pay(customer);
  const event = stripe.event("checkout.session.completed", { id: "cs_test_1", customer, customer_details: { email: ada.email, name: "Ada Lovelace" } });
  stripe.failing(503);
  const failed = await post(stripe, event);
  assert.equal(failed.status, 500);
  assert.match(failed.data.error, /^Chow couldn’t take that event just now \(ref [a-f0-9]{8}\)\.$/);
  assert.equal(row(ada.userId).status, "none");
  assert.equal(logged.mock.callCount(), 1);
  const line = logged.mock.calls[0].arguments[0];
  const entry = JSON.parse(line);
  assert.deepEqual([entry.where, entry.ref, entry.type, entry.event, entry.name, entry.message], ["api/stripe", failed.data.ref, "checkout.session.completed", event.id, "StripeFailure", "Stripe subscriptions: 503 api_error"]);
  for (const secret of [ada.email, "Ada Lovelace", customer, stripe.key, stripe.secret, "connection to Stripe"]) assert.ok(!line.includes(secret), `the log says nothing of ${secret}`);
  // Sent again once Stripe is back, as Stripe does: it lands.
  stripe.failing(0);
  assert.equal((await post(stripe, event)).status, 200);
  assert.equal(row(ada.userId).status, "active");

  // chow's own trouble is the same to Stripe: 500 and a line, and the event comes again.
  env.DB = { prepare() { throw new Error("D1_ERROR: no such table: chow_plus"); } };
  const broken = await post(stripe, event);
  assert.equal(broken.status, 500);
  assert.equal(JSON.parse(logged.mock.calls[1].arguments[0]).event, event.id);
});

test("turned away as they are: where chow+ and chow host aren't set up, too large, signed but not an event", async t => {
  const { stripe, row, asked, customer } = await setUp(t);
  const event = stripe.event("checkout.session.completed", { id: "cs_test_1", customer });
  const said = async (...args) => { const r = await post(stripe, ...args); return [r.status, r.data.error]; };
  // Signed rightly, and still not something to act on.
  for (const raw of ["", "{not json", "null", "[]", '"checkout.session.completed"', "7"]) {
    const wanted = raw === "" || raw === "{not json" ? [400, "Invalid JSON."] : [400, "Invalid event."];
    assert.deepEqual(await said(null, { raw, signature: stripe.signature(raw) }), wanted, raw);
  }
  const bodiless = await POST(new Request(`${ORIGIN}/api/stripe`, { method: "POST", headers: { "Stripe-Signature": stripe.signature("") } }));
  assert.deepEqual([bodiless.status, await bodiless.json()], [400, { error: "Send an event." }]);
  // Larger than any event chow listens for: refused whole, before its signature is so much as looked at.
  const big = JSON.stringify({ ...event, padding: "x".repeat(70_000) });
  assert.deepEqual(await said(null, { raw: big, signature: stripe.signature(big) }), [413, "That event is too large."]);
  const fits = JSON.stringify({ ...event, padding: "x".repeat(60_000) });
  assert.equal((await post(stripe, null, { raw: fits, signature: stripe.signature(fits) })).status, 200);
  const before = asked();

  // With any of Stripe's four settings missing nothing is let in: there is no secret to check against, or no telling
  // which of the two a subscription is for.
  const NOT_HERE = "chow+ and chow host aren’t set up here.";
  for (const missing of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PLUS_PRICE_ID", "STRIPE_PLUS_PLUS_PRICE_ID"]) {
    const kept = env[missing];
    delete env[missing];
    assert.deepEqual(await said(event), [503, NOT_HERE], missing);
    assert.deepEqual(await said(event, { signature: stripe.signature(JSON.stringify(event), { secret: "" }) }), [503, NOT_HERE], "nor is an empty secret a secret");
    env[missing] = kept;
  }
  // Nor with one price given for both, which would make every chow+ a chow host.
  env.STRIPE_PLUS_PLUS_PRICE_ID = env.STRIPE_PLUS_PRICE_ID;
  assert.deepEqual(await said(event), [503, NOT_HERE]);
  env.STRIPE_PLUS_PLUS_PRICE_ID = stripe.prices.plusplus;
  assert.equal(asked(), before);
  assert.equal(row(ada.userId).status, "none");
});
