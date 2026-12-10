// chow host for the HTTP integration tests (tests/*integration.mjs). They run against the built Worker that npm run
// start:test starts with chow+ and chow host on, where a group's paid spots need its owner's chow host
// (app/lib/plus-spots.ts): so the account that owns a group with a price is given chow host first, the way an owner gets
// it. Off to Checkout, paid on the page Stripe hands out, and back. The households taking the spots need nothing.
//
// Stripe is the stand-in (tests/stripe-stub.mjs), listening where the test server was told Stripe is (stripePort in
// tests/local-http.mjs). It lives in the test file's own process, started the first time it is needed, so each file
// plays its own Stripe; its ids carry a tag of this run, as the one database outlives it and a customer belongs to one
// account. The runner waits for each file to end (scripts/integration-tests.mjs), and a server still listening would
// keep it waiting for ever: a file that gave anyone a subscription calls endPlus() once it is done.
import assert from "node:assert/strict";
import { call, stripePort } from "./local-http.mjs";
import { startStripeStub } from "./stripe-stub.mjs";

let stripe = null;

/**
 * The account `post` speaks for gets chow host (or chow+, with `tier` "plus", where the test server plans recipes):
 * checkout, the payment at Stripe, and the return that asks Stripe how it stands. `post` sends one body to POST
 * /api/plus as that account and gives back `{ status, data }`: with a cookie here (see givePlus), or as a signed-in
 * page in the browser tests (tests/e2e).
 */
export async function givePlusBy(post, tier = "plusplus") {
  stripe ??= await startStripeStub({ port: stripePort, tag: `${crypto.randomUUID().slice(0, 8)}_` });
  const checkout = await post({ action: "checkout", tier });
  assert.equal(checkout.status, 200, `checkout: ${JSON.stringify(checkout.data)}`);
  const session = stripe.sessions.find((s) => s.url === checkout.data.url);
  assert.ok(session, `the stand-in handed out no such page: ${checkout.data.url}`);
  stripe.settle(session);
  const back = await post({ action: "sync" });
  assert.deepEqual([back.status, back.data.plus?.active, back.data.plus?.tier], [200, true, tier], `sync: ${JSON.stringify(back.data)}`);
}
/** The same for the account signed in with `cookie`. */
export const givePlus = (cookie, tier = "plusplus") => givePlusBy((body) => call("/api/plus", body, cookie), tier);

/** Stops this file's stand-in, so the file can end. Nothing to do when nobody was given Plus. */
export async function endPlus() {
  const running = stripe;
  stripe = null;
  await running?.close();
}
