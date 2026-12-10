// Deliberately fixed to the local built Worker; never run these account tests against production.
import { withBase } from "../app/lib/base-path.ts";
// The port npm run start:test listens on; CHOW_PORT picks another for both sides.
export const port = process.env.CHOW_PORT || "5174";
export const origin = `http://127.0.0.1:${port}`;
export const appUrl = (path) => origin + withBase(path);
// chow+ and chow host under test: where a stand-in for Stripe listens on this machine (tests/stripe-stub.mjs;
// CHOW_STRIPE_PORT picks another port for both sides), and the made-up settings npm run start:test gives the Worker to
// reach it, with a price each for the two.
export const stripePort = process.env.CHOW_STRIPE_PORT || "5176";
export const stripeTest = { STRIPE_SECRET_KEY: "sk_test_chow", STRIPE_WEBHOOK_SECRET: "whsec_chow_tests", STRIPE_PLUS_PRICE_ID: "price_chow_plus", STRIPE_PLUS_PLUS_PRICE_ID: "price_chow_plus_plus", STRIPE_URL: `http://127.0.0.1:${stripePort}` };
const network = crypto.getRandomValues(new Uint8Array(2));
const testIp = `198.18.${network[0]}.${network[1]}`;
export async function call(path, data, cookie = "", extra = {}) {
  const response = await fetch(appUrl(path), {
    method: data ? "POST" : "GET",
    headers: { Connection: "close", "CF-Connecting-IP": testIp, ...(cookie ? { Cookie: cookie } : {}),
      ...(data ? { Origin: origin, "Content-Type": "application/json" } : {}), ...extra },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  const raw = await response.text();
  const body = response.headers.get("Content-Type")?.includes("json") ? JSON.parse(raw) : { error: raw };
  return { status: response.status, data: body, headers: response.headers,
    cookie: response.headers.getSetCookie().map(x => x.split(";")[0]).join("; ") };
}
