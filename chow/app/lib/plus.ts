import { secretHash } from "./auth-crypto.ts";
import { covers, isTier } from "./plus-tiers.ts";
import { reportFailure } from "./report.ts";
import { isTestKey, readSubscription, stripeBase, stripeCall, type StripeAccess, type StripeSubscription } from "./stripe.ts";
import type { PlusTier, PlusView } from "./types";

/**
 * chow+ and chow host: chow's own two monthly subscriptions, an account on one at most, paid for on Stripe's Checkout and
 * managed in its Customer Portal (see app/api/plus and app/api/stripe). Nothing to do with the Money tab: what members
 * owe each other is still settled between them, and chow moves none of it. What each unlocks (see ./plus-tiers.ts):
 *  - chow+ ("plus"), a person's own: planning recipes with AI (see app/api/recipe);
 *  - chow host ("plusplus"), a group owner's: running paid spots in the groups they own (see ./plus-spots.ts), and all
 *    that chow+ gives. The households taking those spots need neither.
 * Which of the two a subscription is is read off the price it is on, and never taken from anywhere else: each has a
 * price of its own in Stripe, whose ids this deployment is told (see plusSettings).
 *
 * One row an account (chow_plus, see db/schema.ts) ties it to its Stripe customer before it is ever sent to pay. From
 * then on there is one way its row changes: syncCustomer asks Stripe for that customer's subscriptions and writes down
 * what it says. Every webhook about a subscription and every return from Stripe's pages does just that, so an event
 * arriving twice, late or out of order changes nothing, and what an event says of a subscription is never believed.
 * (The one thing taken on an event's word is that a customer has been deleted, which nothing undoes: see forgetCustomer.)
 *
 * Plain module (no Cloudflare imports): the database and the settings are handed in, so all of it runs under node:test.
 */

type PlusEnv = { STRIPE_SECRET_KEY?: string; STRIPE_WEBHOOK_SECRET?: string; STRIPE_PLUS_PRICE_ID?: string; STRIPE_PLUS_PLUS_PRICE_ID?: string; STRIPE_URL?: string };
export type PlusMode = "off" | "test" | "live" | "incomplete";
/**
 * Stripe's four settings as this deployment has them, or null unless they would do: the key, the webhook's signing
 * secret and a price each for chow+ and chow host, which must be two different prices (one price for both would give
 * chow host to whoever paid for chow+).
 */
function complete(env: PlusEnv) {
  const { STRIPE_SECRET_KEY: key, STRIPE_WEBHOOK_SECRET: webhookSecret, STRIPE_PLUS_PRICE_ID: plus, STRIPE_PLUS_PLUS_PRICE_ID: plusplus } = env;
  return key && webhookSecret && plus && plusplus && plus !== plusplus ? { key, webhookSecret, prices: { plus, plusplus } } : null;
}
/**
 * Where this deployment stands with chow+ and chow host, as /api/health says it: "off" with none of Stripe's four
 * settings, "incomplete" with only some, or with one price given for both (nobody is offered either, and it is worth
 * knowing why), else which of Stripe's two modes the key is for.
 */
export function plusMode(env: PlusEnv): PlusMode {
  const set = [env.STRIPE_SECRET_KEY, env.STRIPE_WEBHOOK_SECRET, env.STRIPE_PLUS_PRICE_ID, env.STRIPE_PLUS_PLUS_PRICE_ID].filter(Boolean).length;
  if (!complete(env)) return set ? "incomplete" : "off";
  return isTestKey(env.STRIPE_SECRET_KEY) ? "test" : "live";
}
/** The price each of the two is on in Stripe, by id. The prices themselves live there, and nowhere here. */
export type PlusPrices = Record<PlusTier, string>;
export type PlusSettings = { stripe: StripeAccess; webhookSecret: string; prices: PlusPrices };
/** What asking Stripe how a customer stands takes: how to reach it, and which price is which. */
export type PlusAccess = Pick<PlusSettings, "stripe" | "prices">;
/** Stripe's settings when chow+ and chow host are offered here: all four set. Null otherwise, and then nothing here talks to Stripe. */
export function plusSettings(env: PlusEnv): PlusSettings | null {
  const set = complete(env);
  return set ? { stripe: { key: set.key, base: stripeBase(env.STRIPE_URL, set.key) }, webhookSecret: set.webhookSecret, prices: set.prices } : null;
}

/** An account's row, as the table has it (see chow_plus in db/schema.ts). `tier`: which of the two its subscription is for, null for neither. */
export type PlusRow = { account_id: string; customer_id: string | null; subscription_id: string | null; status: string; tier: string | null; period_end: number | null; ending: number; checked: number };
/** Stripe couldn't be asked, or refused: what was asked of it, with the status and code it gave. Never its words. */
export class StripeFailure extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(what: string, answer: { status: number; code?: string }) {
    super(`Stripe ${what}: ${answer.status}${answer.code ? ` ${answer.code}` : ""}`);
    this.name = "StripeFailure";
    this.status = answer.status;
    this.code = answer.code;
  }
}

/** A failed card keeps a subscription while Stripe is still trying it (past_due), and loses it when Stripe gives up. */
const LIVE: ReadonlySet<string> = new Set(["active", "trialing", "past_due"]);
/** Whether the row's subscription is going, and so being billed: whichever of the two it is for, or neither (see endPlus). */
export const isPaying = (row: Pick<PlusRow, "status"> | null | undefined): boolean => !!row && LIVE.has(row.status);
/** Which of the two the account is on by its row: its going subscription's, or null with none going, or one for neither. */
export const tierOf = (row: Pick<PlusRow, "status" | "tier"> | null | undefined): PlusTier | null => (row && isPaying(row) && isTier(row.tier) ? row.tier : null);
/** Whether the row gives what `tier` unlocks (see covers in ./plus-tiers.ts: chow host gives chow+'s too). */
export const rowCovers = (row: Pick<PlusRow, "status" | "tier"> | null | undefined, tier: PlusTier): boolean => covers(tierOf(row), tier);

export async function getPlus(db: D1Database, accountId: string): Promise<PlusRow | null> {
  return db.prepare("SELECT * FROM chow_plus WHERE account_id=?").bind(accountId).first<PlusRow>();
}

/**
 * What a signed-in account is shown of where it stands (see Bootstrap in ./types), or nothing where neither is
 * offered. `planning`: recipes can be planned here, so there is a chow+ to offer. Times are absolute, so the answer is
 * the same at every poll until something changes.
 */
export function plusView(settings: PlusSettings | null, row: PlusRow | null, planning = false): PlusView | undefined {
  if (!settings) return undefined;
  const tier = tierOf(row), offer = planning ? { planning: true as const } : {};
  if (!row || !tier) return { active: false, ...offer };
  return { active: true, tier, ...(row.period_end ? { ends: row.period_end } : {}), ...(row.ending ? { ending: true } : {}), ...(row.status === "past_due" ? { due: true } : {}), ...offer };
}

/**
 * What chow holds about an account's subscription, for its own copy of its data (see GET /api/auth?export=1): null
 * when it never set off for Checkout. Stripe holds the rest (the card, the receipts) and gives it from the portal.
 */
export function ownPlus(row: PlusRow | null) {
  return row ? { status: row.status, tier: isTier(row.tier) ? row.tier : null, periodEnd: row.period_end, ending: !!row.ending, customer: row.customer_id, subscription: row.subscription_id, checked: row.checked } : null;
}

/**
 * The Stripe customer for `user`'s account, made the first time it is needed: with the account's email, so Stripe's
 * receipts reach it, and its id, so the customer can be traced back from Stripe's side.
 *
 * Asked twice at once, or again after an answer that never arrived, Stripe makes one customer and not two: the request
 * carries an idempotency key of the account's own, and Stripe answers a key it has seen with what it answered before,
 * for a day at least. That is also why the key has the row's `checked` in it: once a customer has gone (see
 * forgetCustomer, which moves `checked` on), the old key would only be answered with the customer that went. And the
 * email, since Stripe refuses a key that comes back with different contents.
 */
export async function ensureCustomer(db: D1Database, stripe: StripeAccess, user: { userId: string; email: string }, fetcher?: typeof fetch): Promise<string> {
  const held = await getPlus(db, user.userId);
  if (held?.customer_id) return held.customer_id;
  const made = await stripeCall(stripe, "POST", "/v1/customers", { email: user.email, metadata: { account: user.userId } },
    { idempotencyKey: secretHash("plus-customer", `${user.userId}:${held?.checked ?? 0}:${user.email}`), fetcher });
  const id = made.ok && typeof made.data.id === "string" ? made.data.id : "";
  if (!id) throw new StripeFailure("customers", made.ok ? { status: 502 } : made);
  // Whoever lands first keeps theirs; both then read the same one back.
  await db.prepare(`INSERT INTO chow_plus (account_id,customer_id) VALUES (?1,?2)
    ON CONFLICT(account_id) DO UPDATE SET customer_id=excluded.customer_id WHERE chow_plus.customer_id IS NULL`).bind(user.userId, id).run();
  const kept = (await getPlus(db, user.userId))?.customer_id;
  if (!kept) throw new Error("ensureCustomer: the account's row has no customer");
  return kept;
}

/**
 * Which of the two `sub` is for, by the prices its items are on: chow host if any is on its price, else chow+ if any is
 * on that one, else null: a subscription to something else, which unlocks nothing here.
 */
export function subscriptionTier(sub: Pick<StripeSubscription, "items">, prices: PlusPrices): PlusTier | null {
  const on = (price: string) => sub.items.some((item) => item.price === price);
  return on(prices.plusplus) ? "plusplus" : on(prices.plus) ? "plus" : null;
}
/**
 * The one that counts of a customer's subscriptions: a going one if there is one, chow host before chow+ before one for
 * neither, else the newest there has been. So a customer who somehow has two is on the higher.
 */
function pickSubscription(all: StripeSubscription[], prices: PlusPrices): StripeSubscription | null {
  const rank = (s: StripeSubscription) => {
    if (!LIVE.has(s.status)) return 0;
    const tier = subscriptionTier(s, prices);
    return tier === "plusplus" ? 3 : tier === "plus" ? 2 : 1;
  };
  return [...all].sort((a, b) => rank(b) - rank(a) || b.created - a.created)[0] ?? null;
}

/**
 * Asks Stripe how `customerId`'s subscription stands and writes it on the account's row, with which of the two it is
 * for (see subscriptionTier); returns the row as it is afterwards, or null for a customer no account here has (nothing
 * is asked of Stripe then). `now` is taken before Stripe is asked and the write only lands over a row checked no
 * later, so of two of these at once the one that asked later is the one that stays, however slowly the other's answer
 * came back. A customer Stripe no longer has is forgotten (see forgetCustomer). Any other failure throws, with nothing
 * changed: the caller says so, and Stripe tries its webhook again.
 */
export async function syncCustomer(db: D1Database, plus: PlusAccess, customerId: string, now = Date.now(), fetcher?: typeof fetch): Promise<PlusRow | null> {
  const held = await db.prepare("SELECT account_id FROM chow_plus WHERE customer_id=?").bind(customerId).first<{ account_id: string }>();
  if (!held) return null;
  const listed = await stripeCall(plus.stripe, "GET", "/v1/subscriptions", { customer: customerId, status: "all", limit: 10 }, { fetcher });
  if (!listed.ok) {
    if (listed.code !== "resource_missing") throw new StripeFailure("subscriptions", listed);
    await forgetCustomer(db, customerId, now);
    return getPlus(db, held.account_id);
  }
  const all = (Array.isArray(listed.data.data) ? listed.data.data : []).map(readSubscription).filter((s): s is StripeSubscription => s !== null);
  const sub = pickSubscription(all, plus.prices);
  await db.prepare("UPDATE chow_plus SET subscription_id=?2, status=?3, period_end=?4, ending=?5, tier=?7, checked=?6 WHERE customer_id=?1 AND checked<=?6")
    .bind(customerId, sub?.id ?? null, sub?.status ?? "none", sub?.periodEnd ?? null, sub?.ending ? 1 : 0, now, sub ? subscriptionTier(sub, plus.prices) : null).run();
  return getPlus(db, held.account_id);
}

/**
 * Stripe no longer has `customerId` (deleted there, which ends its subscriptions too): the account that had it has no
 * customer and no subscription from here on, and its next one is a new customer. `checked` always moves on, which is
 * what makes that next customer's idempotency key a new one (see ensureCustomer).
 */
export async function forgetCustomer(db: D1Database, customerId: string, now = Date.now()): Promise<void> {
  await db.prepare("UPDATE chow_plus SET customer_id=NULL, subscription_id=NULL, status='none', tier=NULL, period_end=NULL, ending=0, checked=MAX(checked+1,?2) WHERE customer_id=?1")
    .bind(customerId, now).run();
}

/** How long past the end of what it paid for a subscription may still read as going before Stripe is asked again. */
export const PLUS_GRACE_MS = 2 * 24 * 60 * 60 * 1000;
/**
 * `row`, asked of Stripe again first when it says a subscription is going but what was paid for ran out more than two
 * days ago: a renewal moves that date on as it happens, so either a webhook was lost or the subscription has ended,
 * and a lost "it ended" must not mean chow+ or chow host for ever. What they unlock asks this before it believes a row
 * (see hasTier).
 */
export async function freshPlus(db: D1Database, plus: PlusAccess, row: PlusRow | null, now = Date.now(), fetcher?: typeof fetch): Promise<PlusRow | null> {
  if (!row?.customer_id || !isPaying(row) || row.period_end === null || row.period_end + PLUS_GRACE_MS >= now) return row;
  return syncCustomer(db, plus, row.customer_id, now, fetcher);
}

/**
 * Whether `accountId` has what `tier` unlocks now, for what is unlocked to ask as it is used (planning a recipe in
 * app/api/recipe; a paid spot taken in a group it owns, see app/api/chow): its row, asked of Stripe again first once
 * it has gone stale (see freshPlus), so a lost "subscription ended" can't keep things unlocked. With Stripe out of
 * reach the row is believed as it is, and the failure logged: an outage never blocks dinner.
 */
export async function hasTier(db: D1Database, plus: PlusAccess, accountId: string, tier: PlusTier, now = Date.now(), fetcher?: typeof fetch): Promise<boolean> {
  const row = await getPlus(db, accountId);
  try {
    return rowCovers(await freshPlus(db, plus, row, now, fetcher), tier);
  } catch (e) {
    if (!(e instanceof StripeFailure)) throw e;
    reportFailure("plus", e, { asking: "fresh" });
    return rowCovers(row, tier);
  }
}

/**
 * Which of `accountIds` haven't what `tier` unlocks, by their rows as they stand: for the daily roll, which pauses the
 * ongoing spots in a group whose owner's chow host has ended (see keepUp in ./group-store.ts), and for telling a group's
 * people that paid spots are off there (see app/api/chow). Read in bounded batches, and nothing is asked of Stripe, so
 * a page load never waits on it; a row gone stale is asked about the next time what it unlocks is used (see hasTier).
 */
export async function withoutTier(db: D1Database, accountIds: string[], tier: PlusTier): Promise<Set<string>> {
  const out = new Set(accountIds), ids = [...out];
  // D1 parameter limit: read in bounded batches.
  for (let i = 0; i < ids.length; i += 80) {
    const some = ids.slice(i, i + 80);
    const rows = await db.prepare(`SELECT account_id, status, tier FROM chow_plus WHERE account_id IN (${some.map(() => "?").join(",")})`).bind(...some).all<Pick<PlusRow, "account_id" | "status" | "tier">>();
    for (const r of rows.results) if (rowCovers(r, tier)) out.delete(r.account_id);
  }
  return out;
}

/**
 * Ends an account's subscription for good, as the account is deleted (see DELETE /api/auth): its customer is deleted
 * at Stripe, which cancels the subscription at once, with no refund. True when there is nothing left there to bill: no
 * customer to begin with, deleted now, or already gone. False when Stripe couldn't be asked or refused, and the caller
 * keeps the account, so nobody is billed for an account that no longer exists. `stripe` is null where Stripe's
 * settings have been taken away: nothing can be cancelled from here then, so only an account that isn't paying may go.
 */
export async function endPlus(stripe: StripeAccess | null, row: PlusRow | null, fetcher?: typeof fetch): Promise<boolean> {
  if (!row?.customer_id) return true;
  if (!stripe) return !isPaying(row);
  const gone = await stripeCall(stripe, "DELETE", `/v1/customers/${encodeURIComponent(row.customer_id)}`, undefined, { fetcher });
  return gone.ok || gone.status === 404 || gone.code === "resource_missing";
}

/** The statement that forgets an account's row, for the batch that deletes the account, after endPlus has said yes. */
export function forgetPlus(db: D1Database, accountId: string): D1PreparedStatement {
  return db.prepare("DELETE FROM chow_plus WHERE account_id=?").bind(accountId);
}
