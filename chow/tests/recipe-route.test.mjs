import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { PLUS_PLAN } from "../app/lib/plus-tiers.ts";
import { PLAN_URL } from "../app/lib/recipe.ts";
import { migrated } from "./d1-sqlite.mjs";
import { stripeTest } from "./local-http.mjs";
import { stripeStandIn } from "./stripe-stub.mjs";

// POST /api/recipe itself (app/api/recipe/route.ts), run as it is against the real schema, with the provider stood in
// for at fetch: what leaves for Anthropic when a member plans a dinner for their group. Nobody's name goes, with an
// accent or without, from a food note, a recent menu, a recent plan or the dish names the planner says it was just
// shown; the brief goes as written; and a plan for the recipe book carries nothing of any group. And who may plan at all:
// everyone, as ever, on a deployment that offers no chow+; where it does (see app/lib/plus.ts), the account planning
// needs chow+ of its own, or chow host, and without it is refused before a turn is taken or anything leaves.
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
const { POST } = await import("../app/api/recipe/route.ts");
const { ensureCustomer } = await import("../app/lib/plus.ts");

const ORIGIN = "http://127.0.0.1:5174";
const G = "00000000-0000-4000-8000-0000000000bb";
const token = (userId) => createHash("sha256").update(`token:${userId}`).digest("hex");
const cookie = (userId) => `chow_session=${token(userId)}`;
const profile = (name, diners) => ({ name, color: "yolk", diners: diners.map(([id, n, diet]) => ({ id, name: n, diet })) });
/** As each household has saved itself: the names and notes the plan is made from. */
const PROFILES = {
  "u-zoe": profile("Zoë & José", [["d-zoe", "Zoë", "Zoë is coeliac. José can’t have peanuts, says Zoe"], ["d-jose", "José", ""]]),
  "u-ada": profile("The Lovelace family", [["d-ada", "Ada Lovelace", "Ada eats no fish. Mail ada@example.com"]]),
  "u-jo": profile("Jo", [["d-jo", "Jo", "Jo loves Jollof rice"]]),
};
/** The group as it was saved a while ago: Zoë's household under the name it had then, and no notes yet. */
const group = () => ({
  id: G, ownerId: "u-zoe", name: "Supper", listed: false, inviteCode: "code", requests: [],
  members: Object.entries(PROFILES).map(([userId, p]) => ({ userId, name: userId === "u-zoe" ? "Zed" : p.name, color: "yolk", role: userId === "u-zoe" ? "owner" : "member", joinedAt: 1,
    diners: p.diners.map(d => ({ ...d, diet: "" })) })),
  dinners: [{ id: "m1", date: "2030-01-02", menu: "Émile’s onion soup", cookId: "u-ada", rsvps: {} }, { id: "m2", date: "2030-01-01", menu: "José's paella", cookId: "u-zoe", rsvps: {} }],
});
const planned = { name: "Red lentil dal", servings: 4, prepMinutes: 10, cookMinutes: 25, ingredients: [{ quantity: "200 g", item: "red lentils" }], steps: ["Simmer."], allergens: [],
  nutrition: { kcal: 310, proteinG: 18, carbsG: 46, fatG: 6, fiberG: 12, sodiumMg: 420 } };

const DAY = 86_400_000;
/**
 * The world a test runs in. `plus`: a deployment that offers chow+ and chow host, with Stripe's settings as the test
 * server has them and a stand-in for Stripe (tests/stripe-stub.mjs) behind the same fetch the provider's is behind, so
 * nothing leaves this process. Without it there are no such settings, as before there were any.
 */
function setUp(t, { plus = false } = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-01-03T12:00:00Z") });
  const { sqlite, db } = migrated();
  const stripe = plus ? stripeStandIn({ origin: stripeTest.STRIPE_URL }) : null;
  for (const name of Object.keys(env)) delete env[name];
  Object.assign(env, { DB: db, ANTHROPIC_API_KEY: "test-key", ...(plus ? stripeTest : {}) });
  for (const userId of [...Object.keys(PROFILES), "u-out"]) {
    sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES (?,?,?,?,1)").run(userId, `${userId}@example.test`, "x", "x");
    sqlite.prepare("INSERT INTO chow_sessions (id,account_id,version,expires) VALUES (?,?,1,?)")
      .run(createHash("sha256").update(`session:${token(userId)}`).digest("hex"), userId, Date.now() + 86_400_000);
    if (PROFILES[userId]) sqlite.prepare("INSERT INTO profiles (id,data,version) VALUES (?,?,1)").run(userId, JSON.stringify(PROFILES[userId]));
  }
  sqlite.prepare("INSERT INTO groups (id,data,version) VALUES (?,?,1)").run(G, JSON.stringify(group()));
  // An AI plan of the group's from before, named after someone in it.
  sqlite.prepare("INSERT INTO ai_plans (id,account_id,group_id,name,at) VALUES ('p1','u-ada',?,'Lovelace’s lentil pie',1)").run(G);
  /** Everything sent to the provider, and nowhere else: the stand-in answers with a plan. What is Stripe's to answer goes to its own stand-in. */
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (stripe && String(url).startsWith(`${stripe.origin}/`)) return stripe.fetcher(url, init);
    asked.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(planned) }] }), { status: 200 });
  });
  /** The account's row as it stands on `tier` with `status`, paid up to a month from now unless told when: as Stripe was last heard to say. */
  const on = (userId, tier, status = "active", periodEnd = Date.now() + 30 * DAY) => sqlite.prepare(`INSERT INTO chow_plus (account_id,customer_id,subscription_id,status,tier,period_end,checked) VALUES (?1,?2,?3,?4,?5,?6,?7)
    ON CONFLICT(account_id) DO UPDATE SET status=excluded.status, tier=excluded.tier, period_end=excluded.period_end`).run(userId, `cus_${userId}`, `sub_${userId}`, status, tier, periodEnd, Date.now());
  const plusRow = (userId) => { const r = sqlite.prepare("SELECT * FROM chow_plus WHERE account_id=?").get(userId); return r ? { ...r } : null; };
  const count = (table) => sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  return { sqlite, db, asked, stripe, on, plusRow, count };
}
async function post(userId, body, headers = {}) {
  const res = await POST(new Request(`${ORIGIN}/api/recipe`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...(userId ? { Cookie: cookie(userId) } : {}), ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
  return { status: res.status, data: await res.json() };
}
const NAMES = ["Zoë", "José", "Zoe", "Jose", "Émile", "Emile", "Ada", "Lovelace", "Zed", "ada@example.com"];

test("a group's plan leaves with its food notes, menus, plans and the names just shown, and with nobody's name in any of them", async t => {
  const { asked } = setUp(t);
  const res = await post("u-jo", { groupId: G, brief: "Something José would like, with basil", portions: 4, minutes: 45,
    avoid: ["Zoë’s Jollof rice", "Ada Lovelace's favourite stew", "Mushroom risotto"] });
  assert.deepEqual([res.status, res.data], [200, { recipe: planned }]);
  assert.equal(asked.length, 1);
  const [{ url, headers, body }] = asked;
  assert.deepEqual([url, headers["x-api-key"]], [PLAN_URL, "test-key"]);
  const prompt = body.messages[0].content;
  // The notes as the households have them now (the group's own copy is older), each with its names gone.
  assert.ok(prompt.includes("- someone is coeliac. someone can’t have peanuts, says someone"), prompt);
  assert.ok(prompt.includes("- someone eats no fish. Mail [email removed]"), prompt);
  assert.ok(prompt.includes("- someone loves Jollof rice"), prompt);
  // Recent plans, menus, and what the planner said it had just been shown.
  for (const dish of ["someone’s lentil pie", "Émile’s onion soup", "someone's paella", "someone’s Jollof rice", "someone's favourite stew", "Mushroom risotto"]) {
    assert.ok(prompt.includes(`- ${dish}`), `${dish}: ${prompt}`);
  }
  // The brief goes as the cook wrote it, and is the only place a name of the group's can be: Émile is in nobody's household.
  assert.ok(prompt.includes(JSON.stringify("Something José would like, with basil")));
  const rest = JSON.stringify(body).replace(JSON.stringify("Something José would like, with basil").slice(1, -1), "");
  for (const name of NAMES.filter(n => n !== "Émile" && n !== "Emile")) assert.ok(!rest.includes(name), `${name} was sent`);
  for (const secret of [G, "u-zoe", "u-ada", "u-jo", "d-zoe", "code"]) assert.ok(!JSON.stringify(body).includes(secret), `${secret} was sent`);
});

test("a plan for the recipe book carries nothing of any group, and what it was just shown goes as given", async t => {
  const { asked } = setUp(t);
  const res = await post("u-jo", { brief: "A quick soup", portions: 4, minutes: 45, avoid: ["Zoë’s Jollof rice", "write to me@example.com"] });
  assert.equal(res.status, 200);
  const prompt = asked[0].body.messages[0].content;
  assert.ok(prompt.includes("- None noted."));
  assert.ok(prompt.includes("- Zoë’s Jollof rice"), "no group was named, so there are no names to look for");
  assert.ok(prompt.includes("- write to [email removed]"));
  for (const gone of ["coeliac", "paella", "lentil pie"]) assert.ok(!prompt.includes(gone), gone);
});

test("nothing leaves for anyone outside the group, signed out, or from another site's page", async t => {
  const { asked } = setUp(t);
  const plan = { groupId: G, brief: "A quick soup", portions: 2, minutes: 30 };
  assert.deepEqual([(await post("u-out", plan)).status, (await post("u-out", plan)).data], [403, { error: "Join this group first." }]);
  assert.equal((await post(null, plan)).status, 401);
  assert.equal((await post("u-jo", plan, { Origin: "https://evil.example" })).status, 403);
  assert.equal((await post("u-jo", plan, { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await post("u-jo", { ...plan, avoid: Array.from({ length: 11 }, (_, i) => `Dish ${i}`) })).status, 422);
  delete env.ANTHROPIC_API_KEY;
  assert.equal((await post("u-jo", plan)).status, 503);
  assert.deepEqual(asked, []);
});

// A plan for a dinner of the group, and one for the recipe book: for as many as the stand-in's recipe serves, so it is taken as planned.
const DINNER = { groupId: G, brief: "A quick soup", portions: planned.servings, minutes: 30 }, MINE = { brief: "A quick soup", portions: planned.servings, minutes: 30 };
const NEEDS = { error: "Plan with AI needs chow+." };

test("where chow+ is offered a plan needs it: without, 402 in the words the screens share, and a refusal costs nothing", async t => {
  const { asked, stripe, on, count } = setUp(t, { plus: true });
  assert.equal(PLUS_PLAN, NEEDS.error);
  // For a dinner of their group and for the recipe book alike: it is planning that needs it, wherever the plan is for.
  for (const plan of [DINNER, MINE]) {
    const res = await post("u-jo", plan);
    assert.deepEqual([res.status, res.data], [402, NEEDS], JSON.stringify(plan));
  }
  // However often they try: no turn of the hour's twelve is taken, nothing is kept, nothing leaves for the provider, and
  // Stripe is asked nothing, as an account that never set off to pay has nothing there to ask about.
  for (let i = 0; i < 15; i++) assert.equal((await post("u-jo", MINE)).status, 402);
  assert.deepEqual([count("rate_limits"), count("ai_plans"), asked, stripe.requests], [0, 1, [], []]);
  // On chow+, the very next one is planned, exactly as it would have been: all twelve turns are still theirs.
  on("u-jo", "plus");
  for (let i = 0; i < 12; i++) assert.deepEqual([(await post("u-jo", MINE)).status, asked.length], [200, i + 1]);
  const held = await post("u-jo", MINE);
  assert.deepEqual([held.status, held.data.error, asked.length], [429, "You’ve planned a lot of recipes just now. Try again in a few minutes.", 12]);
  assert.deepEqual(stripe.requests, [], "a row paid up is believed as it stands");
});

test("chow+ plans while it is on, on trial or behind on a payment, and chow host gives the same; one that has ended, or is for neither, doesn't", async t => {
  const { asked, stripe, on } = setUp(t, { plus: true });
  const says = async (tier, status) => { on("u-jo", tier, status); t.mock.timers.tick(5 * 60_000); return (await post("u-jo", DINNER)).status; };
  for (const [tier, status] of [["plus", "active"], ["plus", "trialing"], ["plus", "past_due"], ["plusplus", "active"], ["plusplus", "trialing"], ["plusplus", "past_due"]]) {
    assert.equal(await says(tier, status), 200, `${tier} ${status}`);
  }
  assert.equal(asked.length, 6);
  for (const [tier, status] of [["plus", "canceled"], ["plus", "unpaid"], ["plus", "incomplete"], ["plus", "incomplete_expired"], ["plus", "none"], ["plusplus", "canceled"], ["plusplus", "paused"],
    [null, "active"], ["gold", "active"], ["PLUS", "active"], [null, "none"]]) {
    assert.equal(await says(tier, status), 402, `${tier} ${status}`);
  }
  assert.deepEqual([asked.length, stripe.requests], [6, []]);
});

test("it is the planner's own account that needs it: nobody plans on the group owner's chow host, or on another member's chow+", async t => {
  const { asked, on } = setUp(t, { plus: true });
  // Zoë owns the group and runs it on chow host; Ada, a member, has chow+ of her own; Jo has neither.
  on("u-zoe", "plusplus");
  on("u-ada", "plus");
  const jo = await post("u-jo", DINNER);
  assert.deepEqual([jo.status, jo.data, asked.length], [402, NEEDS, 0]);
  assert.deepEqual([(await post("u-zoe", DINNER)).status, (await post("u-ada", DINNER)).status, asked.length], [200, 200, 2]);
  // With chow+ of his own Jo's plan leaves as any member's does: the group's notes, and nothing of who is on what.
  on("u-jo", "plus");
  const res = await post("u-jo", DINNER);
  assert.deepEqual([res.status, res.data], [200, { recipe: planned }]);
  const sent = JSON.stringify(asked[2].body);
  assert.ok(asked[2].body.messages[0].content.includes("- someone eats no fish. Mail [email removed]"));
  for (const word of ["chow+", "plusplus", "cus_", "sub_", stripeTest.STRIPE_SECRET_KEY, stripeTest.STRIPE_PLUS_PRICE_ID]) assert.ok(!sent.includes(word), `${word} was sent`);
});

test("every other refusal comes first, so chow+ is only ever asked of someone who could otherwise plan", async t => {
  const { asked, on, count } = setUp(t, { plus: true });
  // Nobody here has chow+. Outside the group, signed out, another site's page, not JSON, not a brief: each as it always was.
  assert.deepEqual([(await post("u-out", DINNER)).status, (await post("u-out", DINNER)).data], [403, { error: "Join this group first." }]);
  assert.equal((await post(null, DINNER)).status, 401);
  assert.equal((await post("u-jo", DINNER, { Origin: "https://evil.example" })).status, 403);
  assert.equal((await post("u-jo", DINNER, { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await post("u-jo", { ...DINNER, brief: "" })).status, 422);
  assert.equal((await post("u-jo", { ...DINNER, groupId: "00000000-0000-4000-8000-0000000000cc" })).status, 404);
  // Someone in no group at all still has a recipe book, and needs chow+ for a plan there like anyone.
  assert.deepEqual((await post("u-out", MINE)).data, NEEDS);
  // Where no recipes are planned there is nothing to need it for: said as that, to those with chow+ and without.
  delete env.ANTHROPIC_API_KEY;
  on("u-ada", "plus");
  for (const who of ["u-jo", "u-ada"]) {
    const off = await post(who, DINNER);
    assert.deepEqual([off.status, off.data], [503, { error: "Recipe planning isn’t turned on for this site yet. You can still write the dinner yourself." }], who);
  }
  assert.deepEqual([asked, count("rate_limits")], [[], 0]);
});

test("with any of Stripe's four settings missing, or one price for both, no chow+ is offered and everyone plans as before", async t => {
  const { asked, count } = setUp(t, { plus: true });
  assert.equal((await post("u-jo", MINE)).status, 402);
  let planned = 0;
  const open = async (why) => { t.mock.timers.tick(5 * 60_000); assert.deepEqual([(await post("u-jo", MINE)).status, asked.length], [200, ++planned], why); };
  for (const missing of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PLUS_PRICE_ID", "STRIPE_PLUS_PLUS_PRICE_ID"]) {
    const kept = env[missing];
    delete env[missing];
    await open(`without ${missing}`);
    env[missing] = kept;
  }
  env.STRIPE_PLUS_PLUS_PRICE_ID = env.STRIPE_PLUS_PRICE_ID;
  await open("one price for both");
  env.STRIPE_PLUS_PLUS_PRICE_ID = stripeTest.STRIPE_PLUS_PLUS_PRICE_ID;
  assert.equal((await post("u-jo", MINE)).status, 402, "all four back, and it is asked for again");
  assert.equal(count("chow_plus"), 0, "nobody was given anything meanwhile");
});

test("a row two days past what it paid for is asked of Stripe before it is believed; with Stripe out of reach it is believed, and dinner is planned", async t => {
  const { sqlite, db, asked, stripe, plusRow } = setUp(t, { plus: true });
  const logged = t.mock.method(console, "error", () => {});
  const seconds = () => Math.floor(Date.now() / 1000);
  const listed = () => stripe.requests.filter((r) => r.method === "GET" && r.path === "/v1/subscriptions").length;
  // Jo paid for chow+ a month and three days ago, and chow last heard it was on, paid up to three days ago.
  const customer = await ensureCustomer(db, { key: stripe.key, base: stripe.origin }, { userId: "u-jo", email: "u-jo@example.test" });
  const sub = stripe.pay(customer, { periodEnd: seconds() - 3 * 86_400, created: seconds() - 33 * 86_400 });
  const stale = () => sqlite.prepare("UPDATE chow_plus SET subscription_id=?, status='active', tier='plus', period_end=?, checked=? WHERE account_id='u-jo'").run(sub.id, Date.now() - 3 * DAY, Date.now() - 3 * DAY);
  stale();

  // The "it ended" never arrived: Stripe is asked, says so, and nothing is planned on a subscription that stopped.
  stripe.change(sub.id, { status: "canceled" });
  const ended = await post("u-jo", MINE);
  assert.deepEqual([ended.status, ended.data, listed(), asked.length], [402, NEEDS, 1, 0]);
  assert.deepEqual([plusRow("u-jo").status, plusRow("u-jo").checked], ["canceled", Date.now()], "and what Stripe said is written down");
  assert.equal((await post("u-jo", MINE)).status, 402);
  assert.equal(listed(), 1, "once it is known to have ended there is nothing more to ask");

  // The renewal's event never arrived: Stripe is asked, says it is paid up, and the plan is made.
  stale();
  stripe.change(sub.id, { status: "active", periodEnd: seconds() + 27 * 86_400 });
  assert.deepEqual([(await post("u-jo", MINE)).status, listed(), asked.length], [200, 2, 1]);
  assert.equal(plusRow("u-jo").period_end, (seconds() + 27 * 86_400) * 1000);
  // Moved to chow host in the portal meanwhile, with that event lost too: it gives chow+'s planning all the same.
  stale();
  stripe.change(sub.id, { price: "plusplus" });
  t.mock.timers.tick(5 * 60_000);
  assert.deepEqual([(await post("u-jo", MINE)).status, plusRow("u-jo").tier, listed()], [200, "plusplus", 3]);

  // Stripe having a bad moment: the row is believed as it stands, the failure is logged, and nobody waits for dinner.
  stale();
  stripe.failing(503);
  t.mock.timers.tick(5 * 60_000);
  assert.deepEqual([(await post("u-jo", MINE)).status, asked.length], [200, 3]);
  const entry = JSON.parse(logged.mock.calls[0].arguments[0]);
  assert.deepEqual([logged.mock.callCount(), entry.where, entry.asking, entry.name, entry.message], [1, "plus", "fresh", "StripeFailure", "Stripe subscriptions: 503 api_error"]);
  assert.deepEqual([plusRow("u-jo").status, plusRow("u-jo").period_end], ["active", Date.now() - 3 * DAY - 5 * 60_000], "left exactly as it was");
});
