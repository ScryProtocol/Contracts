import { env } from "cloudflare:workers";
import { ChowError, need } from "../../lib/domain";
import { forgetCustomer, plusSettings, syncCustomer } from "../../lib/plus";
import { readBody } from "../../lib/request-body";
import { reportFailure, withRef } from "../../lib/report";
import { verifyStripeSignature } from "../../lib/stripe";

// Stripe's door: the webhook endpoint it posts events to, for chow+ and chow host (see app/lib/plus.ts). There is no session and
// no Origin here: what lets a request in is Stripe's signature over the body exactly as it arrived, made with the
// endpoint's signing secret, and nothing is read out of the body before that holds. Even then an event is only ever a
// nudge: it names a customer, and chow asks Stripe itself how that customer stands (syncCustomer). So the same event
// twice, or events out of order, change nothing. The one thing taken on an event's word is that a customer was
// deleted, which nothing undoes. Events about anything else, or about a customer no account here has, are answered
// 200 and dropped. A failure of chow's own answers 500, and Stripe sends the event again later. The body is never
// logged: only an event's type and id.

const db = () => env.DB as D1Database;
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
/** Each of these names a customer whose subscription may have changed: paid for at Checkout, made, changed (a renewal, a failed card, a cancellation set or undone), or ended. */
const ABOUT_A_SUBSCRIPTION = new Set(["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"]);
const text = (value: unknown) => (typeof value === "string" && value ? value.slice(0, 200) : undefined);

export async function POST(request: Request) {
  let type: string | undefined, event: string | undefined;
  try {
    const plus = plusSettings(env);
    need(plus, "chow+ and chow host aren’t set up here.", 503);
    const raw = await readBody(request, 65536, () => new ChowError("That event is too large.", 413));
    need(raw !== null, "Send an event.", 400);
    need(verifyStripeSignature(raw, request.headers.get("Stripe-Signature"), plus.webhookSecret, Math.floor(Date.now() / 1000)), "That signature isn’t right.", 400);
    let sent: { id?: unknown; type?: unknown; data?: { object?: unknown } };
    try { sent = JSON.parse(raw); } catch { throw new ChowError("Invalid JSON.", 400); }
    need(sent && typeof sent === "object" && !Array.isArray(sent), "Invalid event.", 400);
    type = text(sent.type);
    event = text(sent.id);
    const object = (sent.data?.object && typeof sent.data.object === "object" ? sent.data.object : {}) as { id?: unknown; customer?: unknown };
    if (type === "customer.deleted") {
      // Deleted at Stripe, which can't be undone there: nothing to ask it.
      const customer = text(object.id);
      if (customer) await forgetCustomer(db(), customer);
    } else if (type && ABOUT_A_SUBSCRIPTION.has(type)) {
      // The customer's id, or the customer itself where an event carries it whole.
      const customer = text(object.customer) ?? text((object.customer as { id?: unknown } | null)?.id);
      if (customer) await syncCustomer(db(), plus, customer);
    }
    return json({ received: true });
  } catch (e) {
    if (e instanceof ChowError) return json({ error: e.message }, e.status);
    const ref = reportFailure("api/stripe", e, { type, event });
    return json({ error: withRef("Chow couldn’t take that event just now.", ref), ref }, 500);
  }
}
