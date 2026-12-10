import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stripe, as much of it as chow+ and chow host need (see ./plus.ts): its REST API over plain fetch, form-encoded as it asks,
 * and the check that what arrives at POST /api/stripe is Stripe's own. No SDK and no Stripe.js: paying and managing a
 * subscription happen on Stripe's pages, reached by a redirect, so no card detail ever passes through chow and the
 * page loads nothing of Stripe's. Plain module (no Cloudflare imports), so all of it runs under node:test.
 */

export const STRIPE_API = "https://api.stripe.com";
/** The API version every request names, so what comes back never changes under chow when Stripe's default moves on. */
export const STRIPE_VERSION = "2026-11-18.endive";
export const STRIPE_TIMEOUT_MS = 10_000;

export type StripeParam = string | number | boolean | null | undefined | StripeParam[] | { [key: string]: StripeParam };
/**
 * `params` as Stripe reads a form: nested values as `a[b]=`, lists as `a[0][b]=`. Nothing is written for a value that
 * is null or undefined.
 */
export function formEncode(params: Record<string, StripeParam>): string {
  const pairs: string[] = [];
  const add = (key: string, value: StripeParam) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) value.forEach((v, i) => add(`${key}[${i}]`, v));
    else if (typeof value === "object") for (const [k, v] of Object.entries(value)) add(`${key}[${k}]`, v);
    else pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  };
  for (const [key, value] of Object.entries(params)) add(key, value);
  return pairs.join("&");
}

/** A test-mode key, secret or restricted: the only kind a stand-in is ever handed, and what /api/health calls "test". */
export const isTestKey = (key: string | undefined) => /^(sk|rk)_test_/.test(key ?? "");
/**
 * Where Stripe's API is asked: Stripe itself. STRIPE_URL moves it for a test's stand-in on this machine only, and only
 * beside a test-mode key: anywhere else it would hand the key to whoever the address names, so it is ignored.
 */
export function stripeBase(url: string | undefined, key: string | undefined): string {
  try {
    const given = url && isTestKey(key) ? new URL(url) : null;
    if (given && given.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(given.hostname)) return given.origin;
  } catch { /* not an address: the real one */ }
  return STRIPE_API;
}

/** The key requests are made with, and where they go (see stripeBase). */
export type StripeAccess = { key: string; base: string };
/** What Stripe answered: its object, or only how it refused: the status, and its error's `code` and `param`. Never its words. */
export type StripeAnswer = { ok: true; data: Record<string, unknown> } | { ok: false; status: number; code?: string; param?: string };

/**
 * One request to Stripe's API, with a timeout. `params` go in the body of a POST and in the address otherwise.
 * `idempotencyKey` is sent on a POST only (Stripe ignores it elsewhere): asked again under the same key, Stripe gives
 * the answer it gave before instead of doing it twice. A request that never got an answer has status 0. Stripe's own
 * error text is neither returned nor logged: it can quote what was sent.
 */
export async function stripeCall(
  stripe: StripeAccess, method: "GET" | "POST" | "DELETE", path: string, params?: Record<string, StripeParam>,
  { idempotencyKey, fetcher = fetch }: { idempotencyKey?: string; fetcher?: typeof fetch } = {},
): Promise<StripeAnswer> {
  const form = params ? formEncode(params) : "";
  const posting = method === "POST";
  try {
    const res = await fetcher(`${stripe.base}${path}${!posting && form ? `?${form}` : ""}`, {
      method,
      headers: {
        Authorization: `Bearer ${stripe.key}`, "Stripe-Version": STRIPE_VERSION,
        ...(posting ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        ...(posting && idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      ...(posting ? { body: form } : {}),
      signal: AbortSignal.timeout(STRIPE_TIMEOUT_MS),
    });
    const data = await res.json().catch(() => null) as Record<string, unknown> | null;
    const read = data && typeof data === "object" && !Array.isArray(data) ? data : null;
    if (res.ok && read) return { ok: true, data: read };
    const error = (read?.error && typeof read.error === "object" ? read.error : {}) as { code?: unknown; param?: unknown };
    // An answer that says it worked and can't be read is no answer chow can use.
    return { ok: false, status: res.ok ? 502 : res.status, ...(typeof error.code === "string" ? { code: error.code } : {}), ...(typeof error.param === "string" ? { param: error.param } : {}) };
  } catch {
    return { ok: false, status: 0 };
  }
}

/**
 * Whether `raw`, the body exactly as it arrived, was signed by Stripe with `secret` (the webhook endpoint's signing
 * secret) within `tolerance` seconds of `nowSeconds`. The Stripe-Signature header is `t=<seconds>,v1=<hex>[,v1=…]`:
 * each v1 is HMAC-SHA256 over `<t>.<raw>`, and there are several while a secret is being rolled, so any one matching
 * will do. Everything else in the header (v0, and whatever comes later) is ignored, as Stripe asks.
 */
export function verifyStripeSignature(raw: string, header: string | null | undefined, secret: string, nowSeconds: number, tolerance = 300): boolean {
  if (!header || !secret) return false;
  let stamp = "";
  const given: string[] = [];
  for (const part of header.split(",")) {
    const eq = part.indexOf("=");
    if (eq < 1) continue;
    const name = part.slice(0, eq).trim(), value = part.slice(eq + 1).trim();
    if (name === "t") stamp = value;
    else if (name === "v1") given.push(value);
  }
  if (!/^\d{1,12}$/.test(stamp) || Math.abs(nowSeconds - Number(stamp)) > tolerance) return false;
  const expected = createHmac("sha256", secret).update(`${stamp}.${raw}`, "utf8").digest();
  return given.some((candidate) => /^[a-f0-9]{64}$/.test(candidate) && timingSafeEqual(Buffer.from(candidate, "hex"), expected));
}

/** One line of a subscription: its own id, which changing its price names, and the id of the price it is on. */
export type StripeItem = { id: string; price: string };
/** A subscription as chow keeps it: times in ms. `ending`: set to stop rather than renew. `items`: what it is for (see StripeItem). */
export type StripeSubscription = { id: string; status: string; periodEnd: number | null; ending: boolean; created: number; items: StripeItem[] };
/**
 * Reads one of Stripe's subscription objects, or null when it isn't one. What is paid for runs to the end of the
 * current period, which sits on the subscription's item (since API version 2025-03-31.basil; on the subscription
 * itself before). Cancelling from the portal sets `cancel_at_period_end` or a `cancel_at` date, depending on how the
 * subscription bills: either means it is ending. Which of chow's subscriptions it is is told by the price its item is
 * on (see subscriptionTier in ./plus.ts): an item's `price` is the price itself, or only its id where it isn't
 * expanded. An item that names no price is left out.
 */
export function readSubscription(value: unknown): StripeSubscription | null {
  const s = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  if (typeof s.id !== "string" || !s.id || typeof s.status !== "string") return null;
  const data = (s.items && typeof s.items === "object" ? (s.items as { data?: unknown }).data : null);
  const lines = (Array.isArray(data) ? data : []).filter((item): item is Record<string, unknown> => !!item && typeof item === "object");
  const end = lines[0]?.current_period_end ?? s.current_period_end;
  const items = lines.flatMap((line): StripeItem[] => {
    const price = typeof line.price === "string" ? line.price : (line.price && typeof line.price === "object" ? (line.price as { id?: unknown }).id : undefined);
    return typeof line.id === "string" && line.id && typeof price === "string" && price ? [{ id: line.id, price }] : [];
  });
  return {
    id: s.id, status: s.status,
    periodEnd: typeof end === "number" && Number.isFinite(end) ? end * 1000 : null,
    ending: s.cancel_at_period_end === true || typeof s.cancel_at === "number",
    created: typeof s.created === "number" && Number.isFinite(s.created) ? s.created * 1000 : 0,
    items,
  };
}
