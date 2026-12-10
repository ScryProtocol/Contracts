import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { STRIPE_API, STRIPE_VERSION, formEncode, isTestKey, readSubscription, stripeBase, stripeCall, verifyStripeSignature } from "../app/lib/stripe.ts";

// Stripe as chow speaks to it (app/lib/stripe.ts): the form it sends, where it sends it, what it keeps of an answer,
// and whether a webhook is Stripe's own.

test("a form is written as Stripe reads it: nested values in brackets, lists by number, nothing for what isn't there", () => {
  assert.equal(formEncode({ mode: "subscription", customer: "cus_1" }), "mode=subscription&customer=cus_1");
  const checkout = formEncode({
    mode: "subscription", line_items: [{ price: "price_1", quantity: 1 }], subscription_data: { metadata: { account: "email:ada", tier: "plusplus" } },
    client_reference_id: "email:ada", success_url: "https://chow.eat/?plus=done", skipped: undefined, empty: null,
  });
  assert.deepEqual([...new URLSearchParams(checkout)], [
    ["mode", "subscription"], ["line_items[0][price]", "price_1"], ["line_items[0][quantity]", "1"], ["subscription_data[metadata][account]", "email:ada"],
    ["subscription_data[metadata][tier]", "plusplus"], ["client_reference_id", "email:ada"], ["success_url", "https://chow.eat/?plus=done"],
  ]);
  assert.ok(!/[\[\] :/?]/.test(checkout), "every key and value is escaped");
  // What a person typed can't add a field of its own, or end one early.
  const tricky = formEncode({ email: "a&b=c d+é@example.test", metadata: { "we ird": "x&y[z]=1" }, on: true, off: false, n: 0 });
  assert.deepEqual([...new URLSearchParams(tricky)], [["email", "a&b=c d+é@example.test"], ["metadata[we ird]", "x&y[z]=1"], ["on", "true"], ["off", "false"], ["n", "0"]]);
  assert.equal(formEncode({ list: ["a", "b"], deep: [{ a: [1, 2] }] }), "list%5B0%5D=a&list%5B1%5D=b&deep%5B0%5D%5Ba%5D%5B0%5D=1&deep%5B0%5D%5Ba%5D%5B1%5D=2");
  // The portal's page that moves a subscription from chow+'s price to chow host's (see upgrade in app/api/plus), as Stripe reads it.
  const move = formEncode({
    customer: "cus_1", return_url: "https://chow.eat/?plus=back",
    flow_data: {
      type: "subscription_update_confirm",
      subscription_update_confirm: { subscription: "sub_1", items: [{ id: "si_1", price: "price_plusplus", quantity: 1 }] },
      after_completion: { type: "redirect", redirect: { return_url: "https://chow.eat/?plus=done" } },
    },
  });
  assert.deepEqual([...new URLSearchParams(move)], [
    ["customer", "cus_1"], ["return_url", "https://chow.eat/?plus=back"], ["flow_data[type]", "subscription_update_confirm"],
    ["flow_data[subscription_update_confirm][subscription]", "sub_1"], ["flow_data[subscription_update_confirm][items][0][id]", "si_1"],
    ["flow_data[subscription_update_confirm][items][0][price]", "price_plusplus"], ["flow_data[subscription_update_confirm][items][0][quantity]", "1"],
    ["flow_data[after_completion][type]", "redirect"], ["flow_data[after_completion][redirect][return_url]", "https://chow.eat/?plus=done"],
  ]);
  assert.equal(formEncode({}), "");
});

test("requests go to Stripe itself; a stand-in is believed only on this machine, and only beside a test-mode key", () => {
  assert.equal(stripeBase(undefined, "sk_live_x"), STRIPE_API);
  assert.equal(stripeBase(undefined, "sk_test_x"), "https://api.stripe.com");
  for (const local of ["http://127.0.0.1:5176", "http://localhost:5176", "http://[::1]:5176"]) assert.equal(stripeBase(local, "sk_test_x"), local, local);
  assert.equal(stripeBase("http://127.0.0.1:5176/v1/?x=1", "rk_test_x"), "http://127.0.0.1:5176", "its address and no more, with a restricted test key too");
  // Anywhere else would be handed the key.
  for (const elsewhere of ["https://127.0.0.1:5176", "http://stripe.example", "http://127.0.0.1.evil.example", "https://api.stripe.com.evil.example", "http://10.0.0.5:5176", "ftp://127.0.0.1", "not an address", ""]) {
    assert.equal(stripeBase(elsewhere, "sk_test_x"), STRIPE_API, elsewhere);
  }
  // And a live key goes nowhere but Stripe, whatever STRIPE_URL says.
  for (const key of ["sk_live_x", "rk_live_x", "", undefined, "sk_test", "xsk_test_x"]) assert.equal(stripeBase("http://127.0.0.1:5176", key), STRIPE_API, String(key));
  assert.deepEqual(["sk_test_1", "rk_test_1", "sk_live_1", "rk_live_1", "pk_test_1", "", undefined].map(isTestKey), [true, true, false, false, false, false, false]);
});

/** A fetch that answers `status` with `body` and keeps what it was asked. */
function recording(status = 200, body = { id: "cus_1" }) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url: String(url), ...init });
    return typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status });
  };
  return { calls, fetcher };
}
const access = { key: "sk_test_secret", base: "https://api.stripe.com" };

test("a request carries the key, the pinned version and a timeout; a POST its form, and only a POST an idempotency key", async () => {
  const post = recording();
  assert.deepEqual(await stripeCall(access, "POST", "/v1/customers", { email: "ada@example.test", metadata: { account: "email:ada" } }, { idempotencyKey: "key-1", fetcher: post.fetcher }),
    { ok: true, data: { id: "cus_1" } });
  const [sent] = post.calls;
  assert.equal(sent.url, "https://api.stripe.com/v1/customers");
  assert.equal(sent.method, "POST");
  assert.deepEqual(sent.headers, { Authorization: "Bearer sk_test_secret", "Stripe-Version": STRIPE_VERSION, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": "key-1" });
  assert.equal(sent.body, "email=ada%40example.test&metadata%5Baccount%5D=email%3Aada");
  assert.ok(sent.signal instanceof AbortSignal);
  assert.match(STRIPE_VERSION, /^\d{4}-\d{2}-\d{2}\.[a-z]+$/);

  const plain = recording();
  await stripeCall(access, "POST", "/v1/billing_portal/sessions", { customer: "cus_1" }, { fetcher: plain.fetcher });
  assert.ok(!("Idempotency-Key" in plain.calls[0].headers), "none unless asked for");

  // Reading and deleting: the parameters go in the address, with no body, no content type and no idempotency key.
  for (const method of ["GET", "DELETE"]) {
    const asked = recording(200, { object: "list", data: [] });
    await stripeCall(access, method, "/v1/subscriptions", { customer: "cus_1", status: "all", limit: 10 }, { idempotencyKey: "key-2", fetcher: asked.fetcher });
    assert.equal(asked.calls[0].url, "https://api.stripe.com/v1/subscriptions?customer=cus_1&status=all&limit=10", method);
    assert.deepEqual(asked.calls[0].headers, { Authorization: "Bearer sk_test_secret", "Stripe-Version": STRIPE_VERSION }, method);
    assert.ok(!("body" in asked.calls[0]), method);
  }
  const bare = recording(200, { id: "cus_1", deleted: true });
  await stripeCall(access, "DELETE", "/v1/customers/cus_1", undefined, { fetcher: bare.fetcher });
  assert.equal(bare.calls[0].url, "https://api.stripe.com/v1/customers/cus_1", "nothing to add to the address");
  const local = recording();
  await stripeCall({ key: "sk_test_secret", base: "http://127.0.0.1:5176" }, "POST", "/v1/customers", {}, { fetcher: local.fetcher });
  assert.equal(local.calls[0].url, "http://127.0.0.1:5176/v1/customers");
});

test("a refusal is its status, code and field, and never Stripe's own words", async () => {
  const words = "No such customer: 'cus_gone'; a similar object exists for ada@example.test";
  const missing = recording(400, { error: { type: "invalid_request_error", code: "resource_missing", param: "customer", message: words, doc_url: "https://stripe.com/docs/error-codes/resource-missing" } });
  const refused = await stripeCall(access, "POST", "/v1/checkout/sessions", { customer: "cus_gone" }, { fetcher: missing.fetcher });
  assert.deepEqual(refused, { ok: false, status: 400, code: "resource_missing", param: "customer" });
  assert.ok(!JSON.stringify(refused).includes("ada@example.test"));

  assert.deepEqual(await stripeCall(access, "GET", "/v1/subscriptions", {}, { fetcher: recording(401, { error: { type: "invalid_request_error", message: "Invalid API Key provided" } }).fetcher }), { ok: false, status: 401 });
  assert.deepEqual(await stripeCall(access, "GET", "/v1/subscriptions", {}, { fetcher: recording(429, { error: { type: "invalid_request_error", code: "rate_limit" } }).fetcher }), { ok: false, status: 429, code: "rate_limit" });
  // Not JSON at all (a proxy's error page), or JSON that isn't an object.
  assert.deepEqual(await stripeCall(access, "GET", "/v1/subscriptions", {}, { fetcher: recording(502, "<html>Bad gateway</html>").fetcher }), { ok: false, status: 502 });
  assert.deepEqual(await stripeCall(access, "GET", "/v1/subscriptions", {}, { fetcher: recording(500, { error: "oops" }).fetcher }), { ok: false, status: 500 });
  assert.deepEqual(await stripeCall(access, "GET", "/v1/subscriptions", {}, { fetcher: recording(500, { error: { code: 7, param: ["x"] } }).fetcher }), { ok: false, status: 500 }, "a code is a word, or it isn't kept");
  // "It worked", with nothing chow can read: not an answer.
  for (const body of ["", "null", "[]", '"ok"', "<html>"]) {
    assert.deepEqual(await stripeCall(access, "GET", "/v1/subscriptions", {}, { fetcher: recording(200, body).fetcher }), { ok: false, status: 502 }, body);
  }
  // Never reached, or never answered in time: status 0, and nothing thrown.
  assert.deepEqual(await stripeCall(access, "GET", "/v1/subscriptions", {}, { fetcher: async () => { throw new TypeError("fetch failed"); } }), { ok: false, status: 0 });
  assert.deepEqual(await stripeCall(access, "GET", "/v1/subscriptions", {}, { fetcher: async () => { throw new DOMException("The operation timed out.", "TimeoutError"); } }), { ok: false, status: 0 });
});

const SECRET = "whsec_test_secret";
const NOW = 1_800_000_000;
const sign = (body, t = NOW, secret = SECRET) => createHmac("sha256", secret).update(`${t}.${body}`, "utf8").digest("hex");
const BODY = JSON.stringify({ id: "evt_1", type: "customer.subscription.updated", data: { object: { id: "sub_1", customer: "cus_1" } } });

test("a webhook is Stripe's when its body, as it arrived, was signed with the endpoint's secret a moment ago", () => {
  const header = `t=${NOW},v1=${sign(BODY)}`;
  assert.equal(verifyStripeSignature(BODY, header, SECRET, NOW), true);
  assert.equal(verifyStripeSignature(BODY, header, SECRET, NOW + 299), true, "still within five minutes");
  assert.equal(verifyStripeSignature(BODY, header, SECRET, NOW + 300), true);
  // A body changed by so much as a space, or put back together from its JSON, is somebody else's.
  assert.equal(verifyStripeSignature(BODY + " ", header, SECRET, NOW), false);
  assert.equal(verifyStripeSignature(BODY.replace("cus_1", "cus_2"), header, SECRET, NOW), false);
  assert.equal(verifyStripeSignature(JSON.stringify(JSON.parse(BODY), null, 1), header, SECRET, NOW), false);
  assert.equal(verifyStripeSignature("", header, SECRET, NOW), false);
  // The right body under another secret, or none.
  assert.equal(verifyStripeSignature(BODY, header, "whsec_another", NOW), false);
  assert.equal(verifyStripeSignature(BODY, header, "", NOW), false);
  assert.equal(verifyStripeSignature(BODY, `t=${NOW},v1=${sign(BODY, NOW, "whsec_another")}`, SECRET, NOW), false);
});

test("a signature from too long ago, or from too far ahead, is refused: a captured event can't be sent again later", () => {
  const header = `t=${NOW},v1=${sign(BODY)}`;
  assert.equal(verifyStripeSignature(BODY, header, SECRET, NOW + 301), false, "a second past five minutes");
  assert.equal(verifyStripeSignature(BODY, header, SECRET, NOW + 86_400), false);
  assert.equal(verifyStripeSignature(BODY, header, SECRET, NOW - 301), false, "nor one dated ahead of this clock by more");
  assert.equal(verifyStripeSignature(BODY, header, SECRET, NOW - 300), true);
  assert.equal(verifyStripeSignature(BODY, header, SECRET, NOW + 600, 900), true, "the tolerance is the caller's to widen");
  // The time is part of what was signed: moving it in the header doesn't make an old event new.
  assert.equal(verifyStripeSignature(BODY, `t=${NOW + 86_400},v1=${sign(BODY)}`, SECRET, NOW + 86_400), false);
});

test("any one v1 will do, as while a secret is rolled; v0 and whatever else the header holds are ignored", () => {
  const old = sign(BODY, NOW, "whsec_before_the_roll"), fresh = sign(BODY);
  assert.equal(verifyStripeSignature(BODY, `t=${NOW},v1=${old},v1=${fresh}`, SECRET, NOW), true);
  assert.equal(verifyStripeSignature(BODY, `t=${NOW},v1=${fresh},v1=${old}`, SECRET, NOW), true);
  assert.equal(verifyStripeSignature(BODY, `t=${NOW},v1=${old},v1=${old}`, SECRET, NOW), false);
  assert.equal(verifyStripeSignature(BODY, `t=${NOW}, v1=${fresh} , v0=${"a".repeat(64)},future=1,destination=we_1`, SECRET, NOW), true, "spaces and later schemes change nothing");
  // The right signature under any name but v1 is not a signature.
  assert.equal(verifyStripeSignature(BODY, `t=${NOW},v0=${fresh}`, SECRET, NOW), false);
  assert.equal(verifyStripeSignature(BODY, `t=${NOW},v2=${fresh},V1=${fresh}`, SECRET, NOW), false);
});

test("a header that isn't one is refused, without a throw", () => {
  const good = sign(BODY);
  const bad = [null, undefined, "", ",", "=", "t", "garbage", `v1=${good}`, `t=${NOW}`, `t=,v1=${good}`, `t=soon,v1=${good}`, `t=-${NOW},v1=${good}`, `t=${NOW}.5,v1=${good}`,
    `t=${NOW},v1=`, `t=${NOW},v1=${good.slice(0, 62)}`, `t=${NOW},v1=${good}00`, `t=${NOW},v1=${good.toUpperCase()}`, `t=${NOW},v1=${"z".repeat(64)}`, `t=${NOW};v1=${good}`,
    `t=${"9".repeat(40)},v1=${good}`, `${NOW},${good}`];
  for (const header of bad) assert.equal(verifyStripeSignature(BODY, header, SECRET, NOW), false, String(header));
});

test("a body with more than ASCII in it is signed over its UTF-8 bytes", () => {
  const body = JSON.stringify({ id: "evt_2", data: { object: { customer: "cus_1", description: "Zoë’s crème brûlée 🍮 für Ada" } } });
  const bytes = Buffer.from(body, "utf8");
  const header = `t=${NOW},v1=${createHmac("sha256", SECRET).update(`${NOW}.`).update(bytes).digest("hex")}`;
  assert.equal(verifyStripeSignature(body, header, SECRET, NOW), true);
  // The same bytes read as text the way a request's body is (see readBody in app/lib/request-body.ts).
  assert.equal(verifyStripeSignature(new TextDecoder().decode(bytes), header, SECRET, NOW), true);
  assert.equal(verifyStripeSignature(body.replace("ë", "e"), header, SECRET, NOW), false);
});

test("a subscription is read off its item: when the period paid for ends, in ms, and whether it is set to stop", () => {
  const now = { id: "sub_1", object: "subscription", status: "active", created: 1_800_000_000, cancel_at_period_end: false, cancel_at: null,
    items: { object: "list", data: [{ id: "si_1", current_period_end: 1_802_592_000 }, { id: "si_2", current_period_end: 1_900_000_000 }] } };
  assert.deepEqual(readSubscription(now), { id: "sub_1", status: "active", periodEnd: 1_802_592_000_000, ending: false, created: 1_800_000_000_000, items: [] });
  // As the API gave it before the period moved onto the item (2025-03-31.basil).
  assert.deepEqual(readSubscription({ id: "sub_1", status: "past_due", created: 1_800_000_000, current_period_end: 1_802_592_000 }),
    { id: "sub_1", status: "past_due", periodEnd: 1_802_592_000_000, ending: false, created: 1_800_000_000_000, items: [] });
  assert.equal(readSubscription({ ...now, current_period_end: 1 }).periodEnd, 1_802_592_000_000, "the item's, where both are there");
  // Cancelled from the portal, either way Stripe writes that down.
  assert.equal(readSubscription({ ...now, cancel_at_period_end: true }).ending, true);
  assert.equal(readSubscription({ ...now, cancel_at: 1_802_592_000 }).ending, true);
  assert.equal(readSubscription({ ...now, cancel_at_period_end: "true", cancel_at: "soon" }).ending, false, "only what Stripe itself would send");
  // With nothing to say when, there is no period; with no id or status, there is no subscription.
  assert.deepEqual(readSubscription({ id: "sub_2", status: "incomplete" }), { id: "sub_2", status: "incomplete", periodEnd: null, ending: false, created: 0, items: [] });
  assert.equal(readSubscription({ id: "sub_2", status: "active", items: { data: [] } }).periodEnd, null);
  assert.equal(readSubscription({ id: "sub_2", status: "active", items: { data: [{ current_period_end: "1802592000" }] } }).periodEnd, null);
  for (const not of [null, undefined, "sub_1", 7, [], {}, { id: "sub_1" }, { status: "active" }, { id: "", status: "active" }, { id: 7, status: "active" }]) assert.equal(readSubscription(not), null, JSON.stringify(not));
});

test("and what it is for: each line's own id, and the id of the price it is on, which says whether it is chow+ or chow host", () => {
  const sub = (data) => ({ id: "sub_1", status: "active", created: 1_800_000_000, items: { object: "list", data } });
  // As Stripe gives a subscription: the price itself on each line.
  const whole = sub([{ id: "si_1", object: "subscription_item", current_period_end: 1_802_592_000, quantity: 1, price: { id: "price_plus", object: "price", unit_amount: 499, currency: "usd", recurring: { interval: "month" } } }]);
  assert.deepEqual(readSubscription(whole), { id: "sub_1", status: "active", periodEnd: 1_802_592_000_000, ending: false, created: 1_800_000_000_000, items: [{ id: "si_1", price: "price_plus" }] });
  assert.deepEqual(readSubscription(whole).items, [{ id: "si_1", price: "price_plus" }], "the id and no more: what a price costs lives in Stripe");
  // Or only its id, where the price isn't expanded.
  assert.deepEqual(readSubscription(sub([{ id: "si_1", price: "price_plusplus" }])).items, [{ id: "si_1", price: "price_plusplus" }]);
  // Every line it has, in Stripe's order.
  assert.deepEqual(readSubscription(sub([{ id: "si_1", price: { id: "price_a" } }, { id: "si_2", price: "price_b" }, { id: "si_3", price: { id: "price_a" } }])).items,
    [{ id: "si_1", price: "price_a" }, { id: "si_2", price: "price_b" }, { id: "si_3", price: "price_a" }]);
  // A line that names no price, or has no id of its own to change it by, is left out: it says nothing of what was paid for.
  const odd = [{ id: "si_1" }, { id: "si_2", price: null }, { id: "si_3", price: {} }, { id: "si_4", price: { id: "" } }, { id: "si_5", price: { id: 7 } }, { id: "si_6", price: "" }, { id: "si_7", price: 7 },
    { id: "si_8", price: ["price_a"] }, { price: "price_a" }, { id: "", price: "price_a" }, { id: 9, price: { id: "price_a" } }, { id: "si_ok", price: { id: "price_ok" } }];
  assert.deepEqual(readSubscription(sub(odd)).items, [{ id: "si_ok", price: "price_ok" }]);
  // The older `plan` beside a line is not read for it.
  assert.deepEqual(readSubscription(sub([{ id: "si_1", plan: { id: "price_a" } }])).items, []);
  // What isn't a line at all is passed over, and the period is the first real line's.
  const mixed = readSubscription(sub([null, "si_x", 7, { id: "si_1", price: "price_a", current_period_end: 1_802_592_000 }]));
  assert.deepEqual([mixed.items, mixed.periodEnd], [[{ id: "si_1", price: "price_a" }], 1_802_592_000_000]);
  // No lines, or nothing where the lines should be: a subscription still, for nothing chow knows.
  for (const items of [undefined, null, {}, { data: null }, { data: "si_1" }, { data: {} }, "items", []]) {
    assert.deepEqual(readSubscription({ id: "sub_1", status: "active", created: 5, items }), { id: "sub_1", status: "active", periodEnd: null, ending: false, created: 5000, items: [] }, JSON.stringify(items));
  }
});
