import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { changeGroup, createGroup } from "../app/lib/domain.ts";
import { insertGroup, updateGroup } from "../app/lib/group-store.ts";
import { ensureCustomer, plusSettings, syncCustomer } from "../app/lib/plus.ts";
import { STRIPE_API } from "../app/lib/stripe.ts";
import { migrated } from "./d1-sqlite.mjs";
import { startStripeStub } from "./stripe-stub.mjs";

// Paid spots need the group owner's chow host, through the routes themselves (POST and GET /api/chow, GET
// /api/calendar), run as they are against the real schema with a stand-in for Stripe on loopback
// (tests/stripe-stub.mjs): who is refused, with what (402 for the owner, 409 for everyone else), and that a refusal
// writes nothing; who is let through, and what is saved marked (`plusplus`); what each member is shown of the marks;
// and the day's first read pausing the marked spots whose group's owner's chow host has ended.
//
// The routes are the Worker's: node is told what `cloudflare:workers` is and where the extensionless imports are, as
// in tests/plus-route.test.mjs. Groups are seeded with the rules themselves, as tests/group-store.test.mjs saves
// them, which is also how a group stands that was going before anything needed Plus.
const env = {};
globalThis.__chowRouteEnv = env;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") return { url: "data:text/javascript,export const env = globalThis.__chowRouteEnv;", shortCircuit: true };
    if (/\/chatgpt-auth$/.test(specifier)) return { url: "data:text/javascript,export const getChatGPTUser = async () => null;", shortCircuit: true };
    if (/^\.{1,2}\//.test(specifier) && context.parentURL?.startsWith("file:")) {
      const file = fileURLToPath(new URL(specifier, context.parentURL));
      if (!existsSync(file) && existsSync(file + ".ts")) return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("file:") && url.endsWith(".json")) return { format: "json", source: readFileSync(fileURLToPath(url)), shortCircuit: true };
    return nextLoad(url, context);
  },
});
const { GET, POST } = await import("../app/api/chow/route.ts");
const { GET: calendar } = await import("../app/api/calendar/route.ts");

const ORIGIN = "http://127.0.0.1:5174";
const DAY = 86_400_000;
// Tuesday 1 January 2030. This week began on 31 December; the next complete week is 7 January.
const NOW = Date.parse("2030-01-01T12:00:00Z");
const W1 = "2030-01-07", W2 = "2030-01-14", W3 = "2030-01-21", WED = "2030-01-09", THU = "2030-01-10";
const ADA = "email:ada", BO = "email:bo", LEE = "email:lee", CY = "email:cy", MO = "email:mo", DEE = "email:dee", FAY = "email:fay";
const household = (...names) => ({ name: names.join(" & "), color: "yolk", diners: names.map(n => ({ id: n.toLowerCase(), name: n, diet: "" })) });
const PEOPLE = { [ADA]: household("Ada"), [BO]: household("Bo"), [LEE]: household("Lee"), [CY]: household("Cy"), [MO]: household("Mo", "Eli"), [DEE]: household("Dee"), [FAY]: household("Fay") };
const terms = (who, cents = 2500) => ({ diners: PEOPLE[who].diners.length, cents, currency: "GBP" });
const paid = (who, cents) => ({ joiningRole: "paid", spot: terms(who, cents) });
const dinner = (date) => ({ date, menu: "Dal", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const token = (userId) => createHash("sha256").update(`token:${userId}`).digest("hex");
const cookie = (userId) => `chow_session=${token(userId)}`;
const seconds = (ms) => Math.floor(ms / 1000);
const OWNER_NEEDS = { error: "Paid spots need chow host." };
const MEMBER_NEEDS = { error: "Paid spots are off here until the group’s owner is on chow host." };

/** The world a test runs in. `plus: false`: a deployment with none of Stripe's settings. */
async function setUp(t, { plus = true } = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const stripe = await startStripeStub();
  t.after(() => stripe.close());
  const { sqlite, db } = migrated();
  for (const name of Object.keys(env)) delete env[name];
  Object.assign(env, { DB: db, ...(plus ? stripe.settings : {}) });
  for (const [userId, profile] of Object.entries(PEOPLE)) {
    sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES (?,?,?,?,1)").run(userId, `${userId.slice(6)}@example.test`, "x", "x");
    sqlite.prepare("INSERT INTO chow_sessions (id,account_id,version,expires) VALUES (?,?,1,?)")
      .run(createHash("sha256").update(`session:${token(userId)}`).digest("hex"), userId, Date.now() + 365 * DAY);
    sqlite.prepare("INSERT INTO profiles (id,data,version) VALUES (?,?,1)").run(userId, JSON.stringify(profile));
  }
  const row = (id) => ({ ...sqlite.prepare("SELECT data, version FROM groups WHERE id=?").get(id) });
  const doc = (id) => JSON.parse(row(id).data);
  const member = (id, who) => doc(id).members.find(m => m.userId === who);
  /** A change saved with the rules alone, past the route: how the group got to where the test begins. */
  const save = async (id, who, action, data = {}, applicant) => {
    const next = changeGroup(doc(id), who, PEOPLE[who], action, data, applicant);
    assert.equal((await db.batch([updateGroup(db, next, row(id).version)]))[0].results.length, 1, `${action} seeded`);
    return next;
  };
  /** A group Ada owns, on the map, with a spot costing £25 a week unless told otherwise. */
  const group = async (patch = {}) => {
    const g = createGroup(ADA, PEOPLE[ADA], {
      name: "Supper", description: "Dinner together", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
      listed: true, accepting: true, maxDiners: 12, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
      venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
    });
    assert.equal(await insertGroup(db, g, 1), true);
    return g.id;
  };
  /** `who` asks to join as `role` (none: as older screens asked) and Ada lets them in, with nothing asked of anyone's Plus. */
  const join = async (id, who, role) => {
    await save(id, who, "group.request", { ...(role ? { joiningRole: role } : {}), ...(role === "paid" ? { spot: terms(who, doc(id).weeklyPrice) } : {}) });
    await save(id, ADA, "request.approve", { userId: who }, PEOPLE[who]);
  };
  /** The account's row as it stands with `status`, on `tier` ("plusplus" for chow host by default), paid up to a month from now. */
  const plusRow = (who, status, more = {}) => sqlite.prepare(`INSERT INTO chow_plus (account_id,customer_id,status,tier,period_end,ending,checked) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(account_id) DO UPDATE SET status=excluded.status, tier=excluded.tier, period_end=excluded.period_end, ending=excluded.ending`)
    .run(who, `cus_${who}`, status, more.tier ?? "plusplus", more.periodEnd ?? Date.now() + 30 * DAY, more.ending ?? 0, Date.now());
  const plusOf = (who) => { const r = sqlite.prepare("SELECT * FROM chow_plus WHERE account_id=?").get(who); return r ? { ...r } : null; };
  const notices = () => sqlite.prepare("SELECT COUNT(*) AS n FROM notices").get().n;
  const asked = (method, path) => stripe.requests.filter((r) => r.method === method && r.path === path);
  const logged = t.mock.method(console, "error", () => {});
  return { stripe, sqlite, db, row, doc, member, save, group, join, plusRow, plusOf, notices, asked, logged };
}
/** One change, as the app's own page sends it. */
async function post(userId, action, fields = {}) {
  const res = await POST(new Request(`${ORIGIN}/api/chow`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cookie(userId) }, body: JSON.stringify({ action, ...fields }),
  }));
  return { status: res.status, data: await res.json() };
}
/** The same, which must save. */
async function ok(userId, action, fields) {
  const r = await post(userId, action, fields);
  assert.deepEqual([r.status, r.data.error], [200, undefined], `${userId} ${action}`);
  return r.data;
}
/** GET /api/chow as the app's page asks it. */
async function load(userId) {
  const res = await GET(new Request(`${ORIGIN}/api/chow`, { headers: { Cookie: cookie(userId) } }));
  assert.equal(res.status, 200);
  return res.json();
}
/** Lee cooks, Cy and the couple chose nothing; Ada cooks Wednesday, the couple Thursday, and they booked Wednesday on that. */
async function week(world, id) {
  const { join, save, doc } = world;
  await join(id, LEE, "cook");
  await join(id, CY);
  await join(id, MO);
  const venueId = doc(id).venues[0].id;
  await save(id, ADA, "meal.save", { ...dinner(WED), venueId });
  await save(id, MO, "meal.save", { ...dinner(THU), venueId });
  await save(id, MO, "rsvp.set", { mealId: doc(id).dinners.find(d => d.date === WED).id, mode: "pickup", dinerIds: ["mo", "eli"] });
  return { thursday: doc(id).dinners.find(d => d.date === THU).id };
}

test("where chow host isn't offered, every way of taking a paid spot is open as it always was, and nothing is marked", async t => {
  const world = await setUp(t, { plus: false });
  const { group, doc, member, stripe } = world;
  const groupId = await group();
  const { thursday } = await week(world, groupId);
  await ok(BO, "group.request", { groupId, ...paid(BO) });
  await ok(ADA, "request.approve", { groupId, userId: BO });
  await ok(LEE, "member.joining", { groupId, ...paid(LEE), from: W1 });
  await ok(LEE, "member.spot", { groupId, spot: null });
  await ok(LEE, "member.spot", { groupId, spot: terms(LEE), from: W1 });
  await ok(CY, "week.cover", { groupId, week: W1, spots: 1, owed: 0 });
  await ok(CY, "week.spots", { groupId, week: W2, count: 1 });
  await ok(MO, "meal.remove", { groupId, mealId: thursday, replace: { week: W1, spots: 2, owed: 0 } });
  assert.deepEqual([member(groupId, BO).spot.paused, member(groupId, LEE).spot.paused, doc(groupId).paidSpots[W1]], [undefined, undefined, { [BO]: 1, [LEE]: 1, [CY]: 1, [MO]: 2 }]);
  assert.ok(!JSON.stringify(doc(groupId)).includes("\"plusplus\""), "no spot is marked");
  // A day on, the read rolls the group forward and pauses nothing; and nobody is shown anything of Plus.
  t.mock.timers.tick(DAY);
  const data = await load(BO);
  assert.deepEqual(["plus" in data, doc(groupId).rolledOn, member(groupId, BO).spot.paused], [false, "2030-01-02", undefined]);
  assert.equal(stripe.requests.length, 0);
});

test("where it is, a group whose owner lacks chow host refuses pricing or taking a paid spot (402 for owner, 409 for others), and writes nothing", async t => {
  const world = await setUp(t);
  const { group, join, save, row, doc, member, plusRow, notices, stripe } = world;
  // Ada is only on chow+ (not chow host): not enough to make or price a paid group.
  plusRow(ADA, "active", { tier: "plus" });
  const createdPaid = await post(ADA, "group.create", {
    name: "Paid", description: "Dinner", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
    listed: true, accepting: true, maxDiners: 12, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
    venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 },
  });
  assert.deepEqual([createdPaid.status, createdPaid.data], [402, OWNER_NEEDS]);
  // Members having chow host themselves does nothing for Ada's group.
  plusRow(BO, "active", { tier: "plusplus" });

  const groupId = await group();
  const { thursday } = await week(world, groupId);
  // Bo's spot was going before anything needed chow host, and is paused; Fay's still goes.
  await join(groupId, BO, "paid");
  await save(groupId, BO, "member.spot", { spot: null });
  await join(groupId, FAY, "paid");
  const before = row(groupId), told = notices();
  const refused = async (who, action, fields, expected = who === ADA ? [402, OWNER_NEEDS] : [409, MEMBER_NEEDS]) => {
    const r = await post(who, action, { groupId, ...fields });
    assert.deepEqual([r.status, r.data], expected, `${action}: the one line, and nothing else`);
    assert.deepEqual([row(groupId), notices()], [before, told], `${action}: the group is as it was, at the same version, and nobody is told`);
  };
  await refused(DEE, "group.request", paid(DEE));
  await refused(LEE, "member.joining", { ...paid(LEE), from: W1 });
  await refused(CY, "member.joining", { ...paid(CY), from: "2029-12-31" });
  await refused(BO, "member.spot", { spot: terms(BO), from: W1 });
  await refused(CY, "week.cover", { week: W1, spots: 1, owed: 0 });
  await refused(CY, "week.spots", { week: W1, count: 1 });
  await refused(MO, "meal.remove", { mealId: thursday, replace: { week: W1, spots: 2, owed: 0 } });
  // The owner taking a paid spot or re-pricing the group gets 402 ("Paid spots need chow host.").
  await refused(ADA, "member.joining", { ...paid(ADA), from: W1 });
  await refused(ADA, "group.update", { weeklyPrice: 3000 });

  // Every other refusal comes first: what the rules say of a change is said as ever, in their words.
  const stale = await post(DEE, "group.request", { groupId, ...paid(DEE, 2000) });
  assert.deepEqual([stale.status, stale.data.error], [409, "The paid spot’s price or your household changed since you looked. Look again before choosing it."]);
  const quote = await post(CY, "week.cover", { groupId, week: W1, spots: 1, owed: 0, termsRevision: 7 });
  assert.deepEqual([quote.status, quote.data.error], [409, "The spot’s price or dinner nights changed since you looked. Review them and choose again."]);
  assert.equal((await post(LEE, "week.cover", { groupId, week: W1, spots: 1, owed: 0 })).status, 422, "a cook adds no spots, chow host or not");
  assert.deepEqual(row(groupId), before);

  // What takes no paid spot is as open as ever: cooking, owing a night, pausing, non-price settings.
  await ok(DEE, "group.request", { groupId, joiningRole: "cook" });
  await ok(ADA, "request.approve", { groupId, userId: DEE });
  await ok(CY, "week.cover", { groupId, week: W1, spots: 0, owed: 1, owedTo: ADA });
  await ok(MO, "meal.remove", { groupId, mealId: thursday, replace: { week: W1, spots: 0, owed: 1, owedTo: ADA } });
  await ok(FAY, "member.spot", { groupId, spot: null });
  await save(groupId, FAY, "member.spot", { spot: terms(FAY), from: W1 });
  await ok(ADA, "group.update", { groupId, description: "Still open for cooking" });
  // What was agreed before stays: Fay's spot goes on as it was, unmarked.
  assert.deepEqual([member(groupId, FAY).spot.cents, member(groupId, FAY).spot.paused, doc(groupId).paidSpots[W1][FAY]], [2500, undefined, 1]);
  assert.ok(!JSON.stringify(doc(groupId)).includes("\"plusplus\""));
  assert.equal(stripe.requests.length, 0, "none of them had a stale row to ask Stripe about");
});

test("with the owner on chow host (active, trialing or behind on a payment), anyone takes a paid spot, and an ongoing one started here is saved marked", async t => {
  const world = await setUp(t);
  const { group, join, doc, member, plusRow, stripe } = world;
  const groupId = await group();
  const { thursday } = await week(world, groupId);
  await join(groupId, FAY, "paid");

  for (const status of ["active", "trialing", "past_due"]) {
    plusRow(ADA, status);
    const data = await load(CY);
    assert.equal(data.groups[0].paidSpotsOff, undefined, `${status}: paidSpotsOff is unset`);
  }
  plusRow(ADA, "active", { ending: 1 });
  // None of Bo, Lee, Cy, Mo or Fay has any subscription of their own.
  await ok(BO, "group.request", { groupId, ...paid(BO) });
  assert.ok(!JSON.stringify(doc(groupId).requests).includes("\"plusplus\""), "a request has nothing going to mark");
  await ok(ADA, "request.approve", { groupId, userId: BO });
  assert.deepEqual([member(groupId, BO).spot.plusplus, member(groupId, BO).spot.from], [true, W1]);
  // Switched to from cooking; paused, the mark stays; resumed, it is marked afresh.
  await ok(LEE, "member.joining", { groupId, ...paid(LEE), from: W1 });
  assert.equal(member(groupId, LEE).spot.plusplus, true);
  await ok(LEE, "member.spot", { groupId, spot: null });
  assert.deepEqual([member(groupId, LEE).spot.paused, member(groupId, LEE).spot.plusplus], [true, true]);
  await ok(LEE, "member.spot", { groupId, spot: terms(LEE), from: W1 });
  assert.deepEqual([member(groupId, LEE).spot.paused, member(groupId, LEE).spot.plusplus], [undefined, true]);
  // Spots added to a week by hand are just that week's: there is no ongoing spot to mark.
  await ok(CY, "week.cover", { groupId, week: W1, spots: 1, owed: 0 });
  await ok(MO, "meal.remove", { groupId, mealId: thursday, replace: { week: W1, spots: 2, owed: 0 } });
  assert.deepEqual([member(groupId, CY).spot, member(groupId, MO).spot, doc(groupId).paidSpots[W1][CY], doc(groupId).paidSpots[W1][MO]], [undefined, undefined, 1, 2]);
  // Nor do they mark an older ongoing spot beside them: Fay's was going before, and stays as it was agreed.
  await ok(FAY, "week.cover", { groupId, week: W2, spots: 0, owed: 0 });
  await ok(FAY, "week.cover", { groupId, week: W2, spots: 1, owed: 0 });
  assert.deepEqual([member(groupId, FAY).spot.plusplus, member(groupId, FAY).spot.paused, member(groupId, FAY).spot.skipWeeks], [undefined, undefined, [W2]]);
  // Carried on at a new price, it is started here, and marked.
  await ok(ADA, "group.update", { groupId, weeklyPrice: 3000 });
  await ok(FAY, "member.spot", { groupId, spot: terms(FAY, 3000), from: W1 });
  assert.deepEqual([member(groupId, FAY).spot.cents, member(groupId, FAY).spot.plusplus], [3000, true]);
  assert.equal(stripe.requests.length, 0, "rows in date are believed as they are");

  // Each household is shown its own mark, and nobody else's.
  for (const [who, marks] of [[BO, [true, false, false]], [LEE, [false, true, false]], [ADA, [false, false, false]], [CY, [false, false, false]]]) {
    const members = (await load(who)).groups[0].members;
    assert.deepEqual([BO, LEE, FAY].map(id => members.find(m => m.userId === id).spot.plusplus === true), marks, who);
    assert.deepEqual([BO, LEE, FAY].map(id => "plusplus" in members.find(m => m.userId === id).spot), marks, who);
  }
});

test("a group whose spots are free is never asked about: every check is on what a spot costs", async t => {
  const world = await setUp(t);
  const { group, join, save, doc, member, stripe } = world;
  const groupId = await group({ weeklyPrice: 0 });
  await join(groupId, CY);
  await ok(BO, "group.request", { groupId, ...paid(BO, 0) });
  await ok(ADA, "request.approve", { groupId, userId: BO });
  await ok(CY, "week.cover", { groupId, week: W1, spots: 1, owed: 0 });
  await ok(CY, "member.joining", { groupId, ...paid(CY, 0), from: W1 });
  assert.deepEqual([member(groupId, BO).spot.cents, member(groupId, BO).spot.plusplus, member(groupId, CY).spot.plusplus], [0, undefined, undefined]);
  // Pricing a free group needs the owner's chow host.
  const priced = await post(ADA, "group.update", { groupId, weeklyPrice: 2500 });
  assert.deepEqual([priced.status, priced.data], [402, OWNER_NEEDS]);
  // Priced earlier, the free spots hold where they are; carrying on at a price waits on the owner's chow host.
  await save(groupId, ADA, "group.update", { weeklyPrice: 2500 });
  const carried = await post(BO, "member.spot", { groupId, spot: terms(BO), from: W1 });
  assert.deepEqual([carried.status, carried.data], [409, MEMBER_NEEDS]);
  // And making spots free again needs nothing.
  await ok(ADA, "group.update", { groupId, weeklyPrice: 0 });
  await ok(BO, "week.cover", { groupId, week: W3, spots: 1, owed: 0 });
  assert.ok(!JSON.stringify(doc(groupId)).includes("\"plusplus\""));
  assert.equal(stripe.requests.length, 0);
});

test("an approval needs the owner's chow host: without it the owner is told 402, and the request stays waiting", async t => {
  const world = await setUp(t);
  const { group, save, row, doc, member, plusRow, notices } = world;
  const groupId = await group();
  plusRow(ADA, "active");
  await ok(BO, "group.request", { groupId, ...paid(BO) });
  // Ada's chow host ends before she approves Bo's request.
  plusRow(ADA, "canceled");
  const before = row(groupId), told = notices();
  const refused = await post(ADA, "request.approve", { groupId, userId: BO });
  assert.deepEqual([refused.status, refused.data], [402, OWNER_NEEDS]);
  assert.deepEqual([row(groupId), notices()], [before, told]);
  assert.deepEqual([doc(groupId).requests.map(r => [r.userId, r.status]), member(groupId, BO)], [[[BO, "pending"]], undefined]);
  // A cook's request beside them is approved as ever; declining needs nothing either.
  await save(groupId, MO, "group.request", paid(MO));
  await ok(LEE, "group.request", { groupId, joiningRole: "cook" });
  await ok(ADA, "request.approve", { groupId, userId: LEE });
  await ok(ADA, "request.decline", { groupId, userId: MO });
  // Back on chow host, Bo is let in, marked.
  plusRow(ADA, "past_due");
  await ok(ADA, "request.approve", { groupId, userId: BO });
  assert.deepEqual([member(groupId, BO).spot.plusplus, member(groupId, BO).joiningRole], [true, "paid"]);
});

test("a day on, the first read pauses marked spots whose group's owner's chow host has ended, and asks Stripe nothing; the calendar feed does the same", async t => {
  const world = await setUp(t);
  const { group, join, doc, member, plusRow, row, stripe } = world;
  const groupId = await group();
  await join(groupId, FAY, "paid");
  plusRow(ADA, "active");
  for (const who of [BO, LEE]) {
    await ok(who, "group.request", { groupId, ...paid(who) });
    await ok(ADA, "request.approve", { groupId, userId: who });
  }
  const feed = (await load(ADA)).calendar;
  assert.match(feed, /^\/api\/calendar\?u=email%3Aada&k=[a-f0-9]{64}$/);
  // Ada's chow host ends. Today's roll has been and gone, so spots go on until tomorrow's; taking a new one is refused at once,
  // and GET /api/chow marks the group `paidSpotsOff`.
  plusRow(ADA, "canceled");
  const boBefore = await load(BO);
  assert.equal(boBefore.groups[0].paidSpotsOff, true);
  assert.equal(member(groupId, BO).spot.paused, undefined);
  assert.equal((await post(BO, "week.cover", { groupId, week: W2, spots: 0, owed: 0 })).status, 200, "lowering is always theirs");
  assert.deepEqual((await post(BO, "week.cover", { groupId, week: W2, spots: 1, owed: 0 })).data, MEMBER_NEEDS);

  t.mock.timers.tick(DAY);
  const v = row(groupId).version;
  const ada = await load(ADA);
  assert.deepEqual([row(groupId).version, doc(groupId).rolledOn], [v + 1, "2030-01-02"], "one save, by whoever read first");
  assert.deepEqual([member(groupId, BO).spot.paused, member(groupId, BO).spot.plusplus, doc(groupId).paidSpots[W1][BO]], [true, true, undefined]);
  assert.deepEqual([member(groupId, LEE).spot.paused, member(groupId, FAY).spot.paused], [true, undefined], "Bo and Lee are paused; Fay's spot never needed chow host");
  // Everyone sees Bo's spot paused; only Bo is shown that it was marked `plusplus`.
  const seen = ada.groups[0].members.find(m => m.userId === BO).spot;
  assert.deepEqual([seen.paused, "plusplus" in seen], [true, false]);
  const bo = await load(BO);
  assert.deepEqual([bo.groups[0].paidSpotsOff, bo.groups[0].members.find(m => m.userId === BO).spot.plusplus, bo.groups[0].members.find(m => m.userId === BO).spot.paused], [true, true, true]);
  assert.equal(row(groupId).version, v + 1, "and the day's later reads save nothing");
  // Resuming it is taking it again.
  assert.deepEqual((await post(BO, "member.spot", { groupId, spot: terms(BO), from: W1 })).data, MEMBER_NEEDS);

  // The next day the calendar app asks first on a second group whose owner's chow host just ended.
  const g2 = await group({ name: "Second", venue: { name: "Ada's 2", address: "43 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 } });
  plusRow(ADA, "active");
  await ok(CY, "group.request", { groupId: g2, ...paid(CY) });
  await ok(ADA, "request.approve", { groupId: g2, userId: CY });
  plusRow(ADA, "unpaid");
  t.mock.timers.tick(DAY);
  const v2 = row(g2).version;
  const res = await calendar(new Request(`${ORIGIN}${feed}`));
  assert.deepEqual([res.status, res.headers.get("Content-Type")], [200, "text/calendar; charset=utf-8"]);
  assert.deepEqual([row(g2).version, doc(g2).rolledOn, member(g2, CY).spot.paused], [v2 + 1, "2030-01-03", true]);
  assert.equal(stripe.requests.length, 0, "not one of those reads, nor a refusal by a row in date, asked Stripe anything");

  // chow host taken away from the deployment later: the marks mean nothing, and a spot the lapse paused resumes freely.
  for (const name of Object.keys(stripe.settings)) delete env[name];
  await ok(BO, "member.spot", { groupId, spot: terms(BO), from: W1 });
  assert.deepEqual([member(groupId, BO).spot.paused, "plusplus" in member(groupId, BO).spot], [undefined, false]);
});

test("a stale owner row is asked of Stripe before it is believed, once per request however often the save is retried; an outage believes it", async t => {
  const world = await setUp(t);
  const { group, join, save, db, doc, member, plusOf, asked, stripe, logged } = world;
  const groupId = await group();
  await join(groupId, CY);
  // Ada's chow host paid up to the 11th, as chow last heard.
  const plus = plusSettings(env);
  const customer = await ensureCustomer(db, plus.stripe, { userId: ADA, email: "ada@example.test" }, stripe.fetcher);
  const sub = stripe.pay(customer, { price: "plusplus", periodEnd: seconds(NOW + 10 * DAY) });
  await syncCustomer(db, plus, customer, NOW, stripe.fetcher);

  const lists = () => asked("GET", "/v1/subscriptions").length;
  const before = lists();
  // In date, nobody is asked about.
  await ok(CY, "week.cover", { groupId, week: W1, spots: 1, owed: 0 });
  assert.equal(lists(), before);

  // A fortnight on, with not a word from Stripe since. Ada's subscription ended on the 11th, and the webhook was lost.
  t.mock.timers.tick(13 * DAY);
  stripe.change(sub.id, { status: "canceled" });
  const refused = await post(BO, "group.request", { groupId, ...paid(BO) });
  assert.deepEqual([refused.status, refused.data], [409, MEMBER_NEEDS]);
  assert.deepEqual([lists(), plusOf(ADA).status], [before + 1, "canceled"], "asked once, and written down");
  assert.deepEqual((await post(BO, "group.request", { groupId, ...paid(BO) })).data, MEMBER_NEEDS);
  assert.equal(lists(), before + 1, "off now: nothing left to ask");

  // Ada renewed, and only that webhook was lost. The save loses to another change the first time round, and is
  // tried again: Stripe is still asked once.
  stripe.change(sub.id, { status: "active", periodEnd: seconds(NOW + 40 * DAY) });
  world.sqlite.prepare("UPDATE chow_plus SET status='active', period_end=?, checked=? WHERE account_id=?").run(NOW + 10 * DAY, NOW, ADA);
  let raced = false;
  env.DB = { ...db, batch: async (statements) => {
    if (!raced && statements.some(s => /^UPDATE groups SET data/.test(s.sql))) { raced = true; await save(groupId, ADA, "group.update", { description: "Meanwhile" }); }
    return db.batch(statements);
  } };
  await ok(LEE, "group.request", { groupId, ...paid(LEE) });
  env.DB = db;
  assert.deepEqual([raced, doc(groupId).description, doc(groupId).requests.filter(r => r.status === "pending").map(r => r.userId)], [true, "Meanwhile", [LEE]]);
  assert.deepEqual([lists(), plusOf(ADA).period_end], [before + 2, NOW + 40 * DAY]);

  // Stripe out of reach as Cy adds a spot: the row is believed as it stands, the failure logged, and dinner goes on.
  world.sqlite.prepare("UPDATE chow_plus SET period_end=?, checked=? WHERE account_id=?").run(NOW + 10 * DAY, NOW, ADA);
  stripe.failing(503);
  await ok(CY, "week.cover", { groupId, week: W3, spots: 1, owed: 0 });
  stripe.failing(0);
  assert.equal(doc(groupId).paidSpots[W3][CY], 1);
  const entry = JSON.parse(logged.mock.calls.at(-1).arguments[0]);
  assert.deepEqual([logged.mock.callCount(), entry.where, entry.asking, entry.message], [1, "plus", "fresh", "Stripe subscriptions: 503 api_error"]);
  assert.equal(member(groupId, CY).spot, undefined);
});
