// A stand-in for Stripe, for tests on this machine: the part of its REST API chow+ and chow host use (app/lib/plus.ts,
// app/api/plus), form-encoded in and JSON out, refusing the way Stripe refuses, and the signature its webhooks carry
// (app/api/stripe). Customers and subscriptions live in memory and go with it. Nothing here is Stripe's code, and no
// request ever leaves this machine. It has two prices, one each for chow+ and chow host (`prices`).
//
//   POST   /v1/customers                 a new customer; an Idempotency-Key seen before gets the answer it got then
//   DELETE /v1/customers/:id             gone for good, and its subscriptions cancelled
//   GET    /v1/subscriptions?customer=…  that customer's subscriptions, newest first
//   GET    /v1/subscriptions/:id         one subscription
//   POST   /v1/checkout/sessions         an address to pay at, for one of the two prices
//   POST   /v1/billing_portal/sessions   an address to manage at; with flow_data, the page that moves a subscription
//                                        to another price once it is confirmed there (see confirm)
//
// Beside those, what a test needs to play Stripe and the person paying (see stripeStandIn):
//   pay(customer, { … })       the customer pays at Checkout: a subscription, active and for chow+ unless told otherwise
//   settle(session)            the same, for the price the Checkout page handed out was for
//   confirm(session)           the customer confirms on the portal's page that moves their subscription to another price
//   change(subscription, { … }) what the portal, a renewal or a failed card does to one
//   remove(customer)           deleted from Stripe's own dashboard, with nobody told
//   failing(status, code)      Stripe has a bad moment: every request is refused until failing() again
//   event(type, object)        an event as Stripe posts it, and signature(body) the header it comes with
//   requests, sessions         everything it was asked, and the pages it handed out
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { stripeTest } from "./local-http.mjs";

const DAY = 24 * 60 * 60;
const LIVE = ["active", "trialing", "past_due"];
/** `a[b][0]=c` as the object it spells. */
function readForm(text) {
  const out = {};
  for (const [key, value] of new URLSearchParams(text)) {
    const path = key.split(/\]\[|\[|\]/).filter((part, i) => i === 0 || part !== "");
    let at = out;
    for (const part of path.slice(0, -1)) at = at[part] ??= {};
    at[path.at(-1)] = value;
  }
  return out;
}

/**
 * Stripe in memory. `answer` is the whole of it; `fetcher` hands it requests the way fetch would, with no network at
 * all, for the modules that take one (app/lib/plus.ts). startStripeStub (below) serves the same thing over loopback,
 * for the routes, which use the real fetch. `tag` goes into every id it makes: for stand-ins that come and go beside
 * one database that stays (tests/plus-http.mjs), where two must never hand out the same customer.
 */
export function stripeStandIn({ key = stripeTest.STRIPE_SECRET_KEY, secret = stripeTest.STRIPE_WEBHOOK_SECRET,
  prices = { plus: stripeTest.STRIPE_PLUS_PRICE_ID, plusplus: stripeTest.STRIPE_PLUS_PLUS_PRICE_ID }, origin = "https://stripe.test", tag = "" } = {}) {
  /** id → { id, email, metadata, created, deleted } */
  const customers = new Map();
  /** id → a subscription object as Stripe's API gives it, the period on its item */
  const subscriptions = new Map();
  /** Idempotency-Key → what was sent with it and what was answered */
  const replays = new Map();
  const requests = [], sessions = [];
  let made = 0, outage = null;
  const seconds = () => Math.floor(Date.now() / 1000);
  const next = (prefix) => `${prefix}_test_${tag}${String(++made).padStart(4, "0")}`;
  const refusal = (status, code, param, message, type = "invalid_request_error") => ({ status, body: { error: { type, code, ...(param ? { param } : {}), message } } });
  const noSuchCustomer = (id, status, param) => refusal(status, "resource_missing", param, `No such customer: '${id}'`);
  const known = (id) => { const c = customers.get(id); return c && !c.deleted ? c : null; };

  /** The price a test names: one of the two by what it is for ("plus", "plusplus"), or any id as it is. chow+'s with none named. */
  const priceOf = (named = "plus") => prices[named] ?? named;
  const world = {
    key, secret, prices, origin, customers, subscriptions, requests, sessions,
    /** When true, asking for a deleted customer's subscriptions gives an empty list rather than "no such customer". */
    quietAboutDeleted: false,

    pay(customerId, { price, status = "active", periodEnd = seconds() + 30 * DAY, created = seconds(), cancelAtPeriodEnd = false, cancelAt = null } = {}) {
      if (!known(customerId)) throw new Error(`stripe stub: no customer ${customerId} to pay`);
      const id = next("sub");
      const sub = { id, object: "subscription", customer: customerId, status, created, cancel_at_period_end: cancelAtPeriodEnd, cancel_at: cancelAt,
        items: { object: "list", data: [{ id: next("si"), object: "subscription_item", current_period_end: periodEnd, price: { id: priceOf(price), object: "price" } }] }, metadata: {} };
      subscriptions.set(id, sub);
      return sub;
    },
    /** The customer pays on the Checkout page `session` (one of `sessions`, or its address): a subscription to the price that page was for. */
    settle(session, more = {}) {
      const page = typeof session === "string" ? sessions.find((s) => s.url === session) : session;
      if (page?.object !== "checkout.session") throw new Error("stripe stub: no such Checkout page to pay on");
      return world.pay(page.customer, { price: page.form.line_items[0].price, ...more });
    },
    /** The customer confirms on the portal page `session`, which was made to move their subscription to another price: it moves. */
    confirm(session) {
      const page = typeof session === "string" ? sessions.find((s) => s.url === session) : session;
      const update = page?.object === "billing_portal.session" ? page.flow?.subscription_update_confirm : null;
      if (!update) throw new Error("stripe stub: no such portal page to confirm a change on");
      const sub = subscriptions.get(update.subscription);
      for (const line of Object.values(update.items)) sub.items.data.find((item) => item.id === line.id).price = { id: line.price, object: "price" };
      return sub;
    },
    change(subscriptionId, { status, periodEnd, cancelAtPeriodEnd, cancelAt, price } = {}) {
      const sub = subscriptions.get(subscriptionId);
      if (!sub) throw new Error(`stripe stub: no subscription ${subscriptionId} to change`);
      if (status !== undefined) sub.status = status;
      if (periodEnd !== undefined) sub.items.data[0].current_period_end = periodEnd;
      if (cancelAtPeriodEnd !== undefined) sub.cancel_at_period_end = cancelAtPeriodEnd;
      if (cancelAt !== undefined) sub.cancel_at = cancelAt;
      if (price !== undefined) sub.items.data[0].price = { id: priceOf(price), object: "price" };
      return sub;
    },
    remove(customerId) {
      const customer = customers.get(customerId);
      if (!customer) throw new Error(`stripe stub: no customer ${customerId} to remove`);
      customer.deleted = true;
      for (const sub of subscriptions.values()) if (sub.customer === customerId && sub.status !== "canceled") sub.status = "canceled";
    },
    failing(status, code = "api_error") { outage = status ? { status, code } : null; },
    /** The subscriptions a customer has, as the API would list them with status=all. */
    of(customerId) { return [...subscriptions.values()].filter((s) => s.customer === customerId).sort((a, b) => b.created - a.created); },

    event(type, object, more = {}) {
      return { id: next("evt"), object: "event", api_version: "2026-11-18.endive", created: seconds(), livemode: false, type, data: { object }, ...more };
    },
    /** The Stripe-Signature header for `body` (the text exactly as it will be posted), signed now unless told when, with the endpoint's secret unless told another. */
    signature(body, { t = seconds(), secret: signedWith = secret } = {}) {
      return `t=${t},v1=${createHmac("sha256", signedWith).update(`${t}.${body}`, "utf8").digest("hex")},v0=${"0".repeat(64)}`;
    },

    /** One request, answered: `{ status, body }`. */
    answer(method, url, headers, raw = "") {
      const { pathname, search } = new URL(url, origin);
      const lower = Object.fromEntries(Object.entries(headers ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)]));
      const form = readForm(method === "POST" ? raw : search.slice(1));
      requests.push({ method, path: pathname, form, auth: lower.authorization ?? "", version: lower["stripe-version"] ?? "", contentType: lower["content-type"] ?? "", idempotencyKey: lower["idempotency-key"] ?? "" });
      if (lower.authorization !== `Bearer ${key}`) return refusal(401, undefined, undefined, "Invalid API Key provided: sk_test_****");
      if (outage) return refusal(outage.status, outage.code, undefined, "An error occurred with our connection to Stripe. Request was retried.", "api_error");
      const idempotent = method === "POST" && lower["idempotency-key"] ? `${pathname} ${lower["idempotency-key"]}` : "";
      if (idempotent && replays.has(idempotent)) {
        const before = replays.get(idempotent);
        if (before.raw !== raw) return refusal(400, undefined, undefined, "Keys for idempotent requests can only be used with the same parameters they were first used with.", "idempotency_error");
        return before.answer;
      }
      const result = route(method, pathname, form);
      // As Stripe keeps them: what it did, not what it refused to look at.
      if (idempotent && result.status < 400) replays.set(idempotent, { raw, answer: structuredClone(result) });
      return result;
    },
    async fetcher(input, init = {}) {
      const headers = init.headers instanceof Headers ? Object.fromEntries(init.headers) : init.headers ?? {};
      const { status, body } = world.answer(init.method ?? "GET", String(input), headers, typeof init.body === "string" ? init.body : "");
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    },
  };

  function route(method, pathname, form) {
    if (method === "POST" && pathname === "/v1/customers") {
      const customer = { id: next("cus"), object: "customer", email: form.email ?? null, metadata: form.metadata ?? {}, created: seconds(), livemode: false };
      customers.set(customer.id, { ...customer, deleted: false });
      return { status: 200, body: customer };
    }
    const one = /^\/v1\/customers\/([^/]+)$/.exec(pathname);
    if (method === "DELETE" && one) {
      const id = decodeURIComponent(one[1]);
      if (!known(id)) return noSuchCustomer(id, 404, "id");
      world.remove(id);
      return { status: 200, body: { id, object: "customer", deleted: true } };
    }
    if (method === "GET" && pathname === "/v1/subscriptions") {
      const id = form.customer ?? "";
      if (!known(id) && !(world.quietAboutDeleted && customers.has(id))) return noSuchCustomer(id, 400, "customer");
      const wanted = form.status ?? "";
      const all = known(id) ? world.of(id).filter((s) => (wanted === "all" ? true : wanted ? s.status === wanted : s.status !== "canceled")) : [];
      const limit = Number(form.limit ?? 10);
      return { status: 200, body: { object: "list", url: "/v1/subscriptions", has_more: all.length > limit, data: structuredClone(all.slice(0, limit)) } };
    }
    const oneSub = /^\/v1\/subscriptions\/([^/]+)$/.exec(pathname);
    if (method === "GET" && oneSub) {
      const sub = subscriptions.get(decodeURIComponent(oneSub[1]));
      if (!sub || !known(sub.customer)) return refusal(404, "resource_missing", "id", `No such subscription: '${decodeURIComponent(oneSub[1])}'`);
      return { status: 200, body: structuredClone(sub) };
    }
    if (method === "POST" && pathname === "/v1/checkout/sessions") {
      if (form.mode !== "subscription") return refusal(400, "parameter_invalid_empty", "mode", "You must provide `mode`.");
      if (!known(form.customer)) return noSuchCustomer(form.customer, 400, "customer");
      const line = form.line_items?.[0] ?? {};
      if (!Object.values(prices).includes(line.price)) return refusal(400, "resource_missing", "line_items[0][price]", `No such price: '${line.price}'`);
      if (!form.success_url) return refusal(400, "parameter_missing", "success_url", "Missing required param: success_url.");
      const id = next("cs");
      const session = { id, object: "checkout.session", mode: "subscription", customer: form.customer, client_reference_id: form.client_reference_id ?? null,
        success_url: form.success_url, cancel_url: form.cancel_url ?? null, url: `${world.origin}/c/pay/${id}`, form };
      sessions.push(session);
      return { status: 200, body: { ...session, form: undefined } };
    }
    if (method === "POST" && pathname === "/v1/billing_portal/sessions") {
      if (!known(form.customer)) return noSuchCustomer(form.customer, 400, "customer");
      const flow = form.flow_data ?? null;
      if (flow) {
        // The one flow chow asks for: the page that moves a subscription of this customer's to another known price.
        const update = flow.type === "subscription_update_confirm" ? flow.subscription_update_confirm : null;
        if (!update) return refusal(400, "parameter_unknown", "flow_data[type]", "Invalid flow_data[type].");
        const sub = subscriptions.get(update.subscription);
        if (!sub || sub.customer !== form.customer) return refusal(400, "resource_missing", "flow_data[subscription_update_confirm][subscription]", `No such subscription: '${update.subscription}'`);
        for (const line of Object.values(update.items ?? {})) {
          if (!sub.items.data.some((item) => item.id === line.id)) return refusal(400, "resource_missing", "flow_data[subscription_update_confirm][items][0][id]", `No such subscription item: '${line.id}'`);
          if (!Object.values(prices).includes(line.price)) return refusal(400, "resource_missing", "flow_data[subscription_update_confirm][items][0][price]", `No such price: '${line.price}'`);
        }
        if (!Object.keys(update.items ?? {}).length) return refusal(400, "parameter_missing", "flow_data[subscription_update_confirm][items]", "Missing required param: items.");
      }
      const id = next("bps");
      const session = { id, object: "billing_portal.session", customer: form.customer, return_url: form.return_url ?? null, flow, url: `${world.origin}/p/session/${id}${flow ? "/flow" : ""}`, form };
      sessions.push(session);
      return { status: 200, body: { ...session, form: undefined } };
    }
    return refusal(404, undefined, undefined, `Unrecognized request URL (${method}: ${pathname}).`);
  }
  world.live = (customerId) => world.of(customerId).some((s) => LIVE.includes(s.status));
  return world;
}

/** The stand-in over loopback, on a free port unless told one: what STRIPE_URL points a Worker, or a route under test, at. */
export function startStripeStub({ port = 0, ...options } = {}) {
  const world = stripeStandIn(options);
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { status, body } = world.answer(req.method, req.url, req.headers, Buffer.concat(chunks).toString());
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(Number(port), "127.0.0.1", () => {
      world.origin = `http://127.0.0.1:${server.address().port}`;
      /** The settings that point chow at this stand-in, as its environment would hold them. */
      world.settings = { STRIPE_SECRET_KEY: world.key, STRIPE_WEBHOOK_SECRET: world.secret, STRIPE_PLUS_PRICE_ID: world.prices.plus, STRIPE_PLUS_PLUS_PRICE_ID: world.prices.plusplus, STRIPE_URL: world.origin };
      world.close = () => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); });
      resolve(world);
    });
  });
}
