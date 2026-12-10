import { env } from "cloudflare:workers";
import { z } from "zod";
import { withBase } from "../../lib/base-path";
import { getChowUser } from "../../lib/chow-auth";
import { ChowError, need } from "../../lib/domain";
import { requestOrigin } from "../../lib/origin";
import { StripeFailure, ensureCustomer, forgetCustomer, getPlus, plusSettings, plusView, syncCustomer, tierOf, type PlusSettings } from "../../lib/plus";
import { TIER_NAME, covers } from "../../lib/plus-tiers";
import { takeTurn } from "../../lib/rate-limit";
import { readBody } from "../../lib/request-body";
import { reportFailure, withRef } from "../../lib/report";
import { readSubscription, stripeCall, type StripeAnswer } from "../../lib/stripe";

// chow+ and chow host for the signed-in account (see app/lib/plus.ts): one route with an `action`. Paying and managing
// happen on Stripe's own pages, so two of the three answer with an address there for the browser to go to, and Stripe
// sends it back to chow with ?plus=done or ?plus=back (see app/chow-client.tsx).
//   - "checkout", with the `tier` wanted ("plus" for chow+, "plusplus" for chow host): Stripe's Checkout, to start that
//     subscription. Refused for an account that already has what it gives. An account on chow+ asking for chow host isn't
//     sent to pay for a second subscription: it goes to the portal's own page for moving the one it has to the other
//     price, where Stripe says what that costs before anything changes (see upgrade).
//   - "portal": Stripe's Customer Portal, to change the card, see receipts, change between the two, or cancel.
//   - "sync": asks Stripe how the account's subscription stands and writes it down, for the moment of coming back,
//     when the webhook may not have landed yet. It takes nothing from the request: only whose session it is.

const db = () => env.DB as D1Database;
const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200, more: Record<string, string> = {}) => Response.json(data, { status, headers: { ...headers, ...more } });
/** Each action asks Stripe a thing or three: 10 s of a rolling two minutes each (see takeTurn), so 12 at once, then one every 10 s. */
const TURN = { spacing: 10_000, window: 120_000 };
const NOT_HERE = "chow+ and chow host aren’t set up here.";

/** Stripe refused because the customer it was asked about has gone: deleted there, and chow never heard. */
const customerGone = (answer: StripeAnswer) => !answer.ok && answer.code === "resource_missing" && answer.param === "customer";
/** The address of one of Stripe's pages out of its answer, or a failure: only ever https, or the test stand-in's own. */
function pageUrl(what: string, answer: StripeAnswer, base: string): string {
  const url = answer.ok && typeof answer.data.url === "string" ? answer.data.url : "";
  if (url.startsWith("https://") || (base.startsWith("http://") && url.startsWith(`${base}/`))) return url;
  throw new StripeFailure(what, answer.ok ? { status: 502 } : answer);
}

/**
 * The portal's page for moving `subscriptionId`, a chow+ subscription, onto chow host's price: Stripe shows what it costs
 * for the rest of the month and changes nothing until it is confirmed there. It needs the portal's settings to allow
 * changing between the two prices (see README, "chow+ and chow host"). The subscription is read first for the id of its
 * line, which the change names.
 */
async function upgrade(plus: PlusSettings, customer: string, subscriptionId: string, home: string): Promise<StripeAnswer> {
  const found = await stripeCall(plus.stripe, "GET", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`);
  const line = found.ok ? readSubscription(found.data)?.items.find((item) => item.price === plus.prices.plus) : undefined;
  if (!line) throw new StripeFailure("subscription", found.ok ? { status: 502 } : found);
  return stripeCall(plus.stripe, "POST", "/v1/billing_portal/sessions", {
    customer, return_url: `${home}?plus=back`,
    flow_data: {
      type: "subscription_update_confirm",
      subscription_update_confirm: { subscription: subscriptionId, items: [{ id: line.id, price: plus.prices.plusplus, quantity: 1 }] },
      after_completion: { type: "redirect", redirect: { return_url: `${home}?plus=done` } },
    },
  });
}

export async function POST(request: Request) {
  let action: string | undefined;
  try {
    need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
    need(request.headers.get("Origin") === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
    const raw = await readBody(request, 1000, () => new ChowError("This update is too large.", 413));
    need(raw !== null, "Send an update.", 400);
    const user = await getChowUser(request);
    need(user, "Sign in to continue.", 401);
    let input: Record<string, unknown>;
    try { input = JSON.parse(raw); } catch { throw new ChowError("Invalid JSON.", 400); }
    need(input && typeof input === "object" && !Array.isArray(input), "Invalid update.", 400);
    const asked = z.enum(["checkout", "portal", "sync"]).safeParse(input.action);
    need(asked.success, "Choose checkout, portal or sync.", 422);
    action = asked.data;
    // Which of the two to pay for: only Checkout asks, and it never guesses.
    const wanted = z.enum(["plus", "plusplus"]).safeParse(input.tier);
    need(action !== "checkout" || wanted.success, "Choose chow+ or chow host.", 422);
    const plus = plusSettings(env);
    need(plus, NOT_HERE, 503);
    // chow+ is for planning recipes: where this deployment plans none, there is none to sell.
    const planning = !!env.ANTHROPIC_API_KEY;
    const now = Date.now();
    if (!await takeTurn(`plus:${user.userId}`, now, TURN.spacing, TURN.window)) {
      return json({ error: "Give it a moment, then try again." }, 429, { "Retry-After": String(TURN.spacing / 1000) });
    }
    const held = await getPlus(db(), user.userId);

    if (action === "sync") {
      const row = held?.customer_id ? await syncCustomer(db(), plus, held.customer_id, now) : held;
      return json({ ok: true, plus: plusView(plus, row, planning) });
    }

    // Where Stripe sends them back: the app's own address, never one a request names where the deployment has said its own.
    const home = `${env.APP_ORIGIN || requestOrigin(request)}${withBase("/")}`;
    if (action === "portal") {
      need(held?.customer_id, "You’re not on chow+ or chow host yet.", 409);
      const session = await stripeCall(plus.stripe, "POST", "/v1/billing_portal/sessions", { customer: held.customer_id, return_url: `${home}?plus=back` });
      if (customerGone(session)) {
        await forgetCustomer(db(), held.customer_id, now);
        throw new ChowError("You’re not on chow+ or chow host any more.", 409);
      }
      return json({ url: pageUrl("portal", session, plus.stripe.base) });
    }

    const tier = wanted.data!;
    need(tier !== "plus" || planning, "Recipe planning isn’t turned on here, so there’s no chow+ to get.", 503);
    // Stripe is asked first how the account stands: one that already has what this gives is never sent to pay again.
    const row = held?.customer_id ? await syncCustomer(db(), plus, held.customer_id, now) : held;
    const on = tierOf(row);
    need(!covers(on, tier), on === tier ? `You’re already on ${TIER_NAME[tier]}.` : "You’re on chow host, which gives you everything chow+ does.", 409);
    if (on === "plus" && row?.customer_id && row.subscription_id) {
      // On chow+ and wanting chow host: the subscription they have moves up, so they are never billed for both.
      return json({ url: pageUrl("upgrade", await upgrade(plus, row.customer_id, row.subscription_id, home), plus.stripe.base) });
    }
    const checkout = (customer: string) => stripeCall(plus.stripe, "POST", "/v1/checkout/sessions", {
      mode: "subscription", customer, line_items: [{ price: plus.prices[tier], quantity: 1 }],
      client_reference_id: user.userId, subscription_data: { metadata: { account: user.userId, tier } },
      success_url: `${home}?plus=done`, cancel_url: `${home}?plus=back`,
    });
    let customer = await ensureCustomer(db(), plus.stripe, user);
    let session = await checkout(customer);
    if (customerGone(session)) {
      // Forgotten, and a new customer made, so the same press still gets them to Checkout.
      await forgetCustomer(db(), customer, now);
      customer = await ensureCustomer(db(), plus.stripe, user);
      session = await checkout(customer);
    }
    return json({ url: pageUrl("checkout", session, plus.stripe.base) });
  } catch (e) { return failure(e, action); }
}

function failure(e: unknown, action?: string) {
  if (e instanceof ChowError) return json({ error: e.message }, e.status);
  // Stripe's side: its status and code go in the log, never its words, and the person is told to try again.
  const ref = reportFailure("api/plus", e, { action });
  if (e instanceof StripeFailure) return json({ error: withRef("Chow couldn’t reach Stripe just now. Please try again.", ref), ref }, 502);
  return json({ error: withRef("Chow couldn’t do that just now. Please try again.", ref), ref }, 500);
}
