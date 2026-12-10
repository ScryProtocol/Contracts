import { z } from "zod";
import { FOOD_STYLES, JOINING_ROLES, changeGroup, currentGroup, memberCount, need, pendingTurns, publicGroup, today } from "./domain.ts";
import { mascotId } from "./mascots.ts";
import { RATING_MAX, RATING_MIN, ratingProblem, shownRating } from "./ratings.ts";
import { recipeSchema } from "./recipe.ts";
import { SAMPLE_GROUPS } from "./sample-groups.ts";
import type { Action, Bootstrap, GroupListing, GroupState, Profile } from "./types";

const HOST = "demo:host";
const key = (actor: string) => `chow.practice.v1.${actor}`;
export const isDemoGroup = (id: string) => id.startsWith("sample:");
type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

// Validate device data before letting it reach the normal group screens.
const str = z.string();
const num = z.number().finite();
const strings = z.array(str);
const diner = z.object({ id: str, name: str, diet: str });
const profile = z.object({ name: str, color: z.enum(["yolk", "salmon", "matcha", "sakura", "ube", "soda"]), payNote: str.max(120).optional(), diners: z.array(diner).min(1).max(2) });
// A usual week, as the server keeps it. Optional, so practice spaces saved before usual weeks still load.
const plan = z.object({
  cook: z.object({ night: num, time: str, pickupTime: str, allowTable: z.boolean(), allowPickup: z.boolean(), seats: num }).optional(),
  // `byDay`: optional, so practice spaces saved before nights could differ still load, eating the one way every night.
  join: z.object({ dinerIds: strings.max(2), mode: z.enum(["table", "pickup"]), byDay: z.record(z.enum(["0", "1", "2", "3", "4", "5", "6"]), z.enum(["table", "pickup", "skip"])).optional() }).optional(),
  skipWeeks: strings.max(10).optional(), skipDates: strings.max(40).optional(),
});
// Optional wherever it's kept, so practice spaces saved before joining roles still load, and stay unchosen.
const joining = z.enum(JOINING_ROLES).optional();
// A paid spot's terms as agreed, and an ongoing spot as the server keeps it, weeks and all. Optional too.
const terms = z.object({ diners: z.number().int().min(1).max(2), cents: z.number().int().min(0), currency: z.enum(["GBP", "USD", "EUR"]) });
const spot = terms.extend({ from: str, at: num, paused: z.literal(true).optional(), weeks: strings.max(10).optional(), skipWeeks: strings.max(200).optional() });
const savedGroup = z.object({
  id: str, ownerId: str, name: str, description: str, area: str, color: profile.shape.color,
  eligibility: z.enum(["singles", "couples", "mixed"]), contributionRule: z.enum(["household", "individual"]),
  listed: z.boolean(), accepting: z.boolean(), maxDiners: num, weeklyPrice: num,
  currency: z.enum(["GBP", "USD", "EUR"]), nights: z.array(num), inviteCode: str,
  venues: z.array(z.object({ id: str, name: str, address: str, area: str, lat: num, lng: num, by: str })),
  // `hidden`: To do rows put away, by key (see Member.hidden). Optional, so practice spaces saved before still load.
  members: z.array(profile.extend({ userId: str, role: z.enum(["owner", "host", "member"]), joinedAt: num, cookVenueId: str.nullable().optional(), plan: plan.optional(), joiningRole: joining, spot: spot.optional(), hidden: strings.max(100).optional() })),
  // `answeredAt`: optional, so requests answered in spaces saved before it was kept still load.
  requests: z.array(z.object({ userId: str, name: str, diners: z.array(diner), message: str, status: z.enum(["pending", "declined", "withdrawn", "accepted"]), at: num, answeredAt: num.optional(), joiningRole: joining, spot: terms.optional() })),
  dinners: z.array(z.object({
    id: str, date: str, menu: str, ingredients: str, allergens: str, note: str,
    cookId: str, venueId: str, time: str, pickupTime: str, allowTable: z.boolean(), allowPickup: z.boolean(),
    seats: num, swapRequested: z.boolean(),
    rsvps: z.record(str, z.object({ dinerIds: strings, mode: z.enum(["table", "pickup", "skip"]), auto: z.literal(true).optional() })),
    planned: z.literal(true).optional(),
    // Optional: practice spaces saved before a given-up dinner waited for a replacement cook still load.
    replacing: z.object({ from: str, at: num }).optional(),
    // Optional: practice dinners saved before recipes existed still load.
    recipe: recipeSchema.optional(),
  })),
  chat: z.array(z.object({ id: str, userId: str, name: str, text: str, at: num })),
  paidSpots: z.record(str, z.record(str, num)),
  keptSpots: z.record(str, z.record(str, z.array(z.object({
    spots: z.number().int().min(1).max(2), cents: z.number().int().min(0).max(100000),
    nights: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  })).max(2))).optional(),
  termsRevision: z.number().int().min(1).optional(),
  payments: z.array(z.object({ key: str, week: str, from: str, to: str, cents: num, sent: z.boolean(), received: z.boolean(), mealId: str.optional(), kind: z.enum(["week", "night"]).optional(), night: str.optional() })),
  createdAt: num,
  // Both optional: practice spaces saved before these existed still load, and stay "not set".
  foodStyle: z.enum(FOOD_STYLES).optional(),
  joiningRoles: z.array(z.enum(JOINING_ROLES)).min(1).max(2).optional(),
  // Optional: practice spaces saved before zones existed still load, as London's.
  timeZone: str.optional(),
  // Optional: the day usual weeks were last rolled to (see GroupState.rolledOn). Spaces saved before it was kept still load.
  rolledOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  owedTurns: z.array(z.object({
    id: str, userId: str, week: str, status: z.enum(["pending", "fulfilled"]), createdAt: num,
    mealId: str.optional(), mealDate: str.optional(), fulfilledAt: num.optional(),
    // Missing stays missing (an older night owed to the group); null means nobody is named yet.
    toUserId: str.nullable().optional(), fromMealId: str.optional(), returnMealId: str.optional(), confirmedBy: str.optional(),
    // Kept through a reload, so a cook the member chose is never renamed from their bookings. Older spaces have none.
    date: str.optional(), chosen: z.literal(true).optional(),
    // A night owed for one cooked in the member's place. Older spaces have none.
    night: str.optional(),
  })).max(1000).optional(),
  dinnerRequests: z.array(z.object({
    id: str, date: str, userId: str, mode: z.enum(["table", "pickup"]), dinerIds: strings, at: num,
  })).max(400).optional(),
  // Optional too: spaces saved before anyone could pay a cook for one dinner still load. A payment saved before
  // households paid once has no basis, and stays per diner (see payBasis).
  dinnerPays: z.array(z.object({ mealId: str, userId: str, diners: z.number().int().min(1).max(2), at: num, basis: z.enum(["household", "diner"]).optional(), price: z.number().int().min(0).max(100000).optional() })).max(1000).optional(),
  // And spaces saved before nights could be called in.
  callIns: z.array(z.object({
    id: str, turnId: str, mealId: str, date: str, byUserId: str, toUserId: str,
    status: z.enum(["pending", "accepted", "declined"]), at: num, answeredAt: num.optional(),
  })).max(2000).optional(),
  // And spaces saved before one cook could be paid for a whole week. One made from a payment for one dinner keeps
  // where it came from; others never had it.
  weekPays: z.array(z.object({
    id: str, week: str, userId: str, toUserId: str, basis: z.enum(["household", "diner"]),
    diners: z.number().int().min(1).max(2), cents: z.number().int().min(0), at: num,
    fromDinner: z.object({ mealId: str, date: str, at: num }).optional(),
  })).max(1000).optional(),
  // And spaces saved before anyone could pay someone to cook their night, or owe them a night for it.
  nightPays: z.array(z.object({
    id: str, mealId: str, date: str, byUserId: str, toUserId: str.nullable(), cents: z.number().int().min(0), owe: z.literal(true).optional(),
    status: z.enum(["pending", "accepted", "declined"]), at: num, answeredAt: num.optional(),
  })).max(2000).optional(),
  // And payments of kinds no longer made, put away once their week was over (see ArchivedPay).
  archivedPays: z.array(z.object({
    key: str, week: str, from: str, to: str, cents: z.number().int().min(0), kind: z.enum(["week", "dinner"]), mealId: str.optional(), date: str.optional(), at: num,
  })).max(2000).optional(),
  // And what this household made of dinners that have happened, by dinner (see GroupState.ratings): only ever its own
  // score, as nobody else is in a practice group to give one, so never an average. Spaces saved before scores have none.
  ratings: z.record(str, z.object({ count: z.literal(1), average: z.null(), mine: z.number().int().min(RATING_MIN).max(RATING_MAX) })).optional(),
});
const saved = z.object({ version: z.literal(1), actor: str, groups: z.array(savedGroup).max(SAMPLE_GROUPS.length) });
/** A dinner's score as the rating control sends it (see "meal.rate"). */
const scored = z.object({ mealId: str.max(100), score: z.number().int().min(RATING_MIN).max(RATING_MAX) });

function baseGroup(listing: GroupListing): GroupState {
  const host: Profile = {
    name: "Practice host", color: listing.color,
    diners: Array.from({ length: listing.eligibility === "couples" ? 2 : 1 }, (_, i) => ({
      id: `${HOST}:${i}`, name: i ? "Practice partner" : "Practice host", diet: "",
    })),
  };
  return {
    id: listing.id, ownerId: HOST, name: listing.name, description: listing.description,
    area: listing.area, color: listing.color, eligibility: listing.eligibility,
    contributionRule: listing.contributionRule, listed: true, accepting: true,
    ...(listing.foodStyle ? { foodStyle: listing.foodStyle } : {}),
    maxDiners: listing.maxDiners, weeklyPrice: listing.weeklyPrice, currency: listing.currency,
    nights: [...listing.nights], inviteCode: "",
    venues: listing.locations.map((l, i) => ({
      ...l, id: `${listing.id}:venue:${i}`, by: HOST, name: `Practice kitchen ${i + 1}`,
      address: "Practice space only — no real meeting address.",
    })),
    members: [{ ...host, userId: HOST, role: "owner", joinedAt: 0 }],
    requests: [], dinners: [], chat: [], paidSpots: {}, payments: [], createdAt: 0,
  };
}

export function readDemoGroups(storage: Storage | undefined, actor: string): GroupState[] {
  try {
    const raw = storage?.getItem(key(actor));
    if (!raw || raw.length > 5_000_000) return [];
    const result = saved.safeParse(JSON.parse(raw));
    if (!result.success || result.data.actor !== actor) return [];
    return result.data.groups.filter(g =>
      SAMPLE_GROUPS.some(s => s.id === g.id) && g.ownerId === HOST
      && g.members.some(m => m.userId === HOST && m.role === "owner")
      && g.members.every(m => m.userId === HOST || m.userId === actor && m.role === "member")
      && g.members.every(m => !m.plan || m.userId === actor)
      // Only ever the member's own role and ongoing spot: the practice host never takes part one way or the other.
      && g.members.every(m => m.userId === actor || (!m.joiningRole && !m.spot))
      && g.requests.every(r => r.userId === actor)
      && (g.owedTurns ?? []).every(t => t.userId === actor && t.toUserId !== actor)
      && (g.dinnerRequests ?? []).every(r => r.userId === actor)
      && (g.dinnerPays ?? []).every(p => p.userId === actor)
      // Only ever the member paying someone else.
      && (g.weekPays ?? []).every(p => p.userId === actor && p.toUserId !== actor)
      && (g.archivedPays ?? []).every(a => a.from === actor && a.to !== actor)
      && (g.nightPays ?? []).every(p => p.byUserId === actor && p.toUserId !== actor)
      // Only ever a night the member owes, called in by the cook it's owed to.
      && (g.callIns ?? []).every(c => c.toUserId === actor && (g.owedTurns ?? []).some(t => t.id === c.turnId && t.userId === actor && t.toUserId === c.byUserId)),
    );
  } catch { return []; }
}

export function saveDemoGroups(storage: Storage | undefined, actor: string, groups: GroupState[]) {
  try {
    if (!storage) throw new Error("Device storage unavailable");
    storage.setItem(key(actor), JSON.stringify({ version: 1, actor, groups }));
  }
  catch { throw new Error("Your device couldn’t save this practice group. Free some browser storage and try again."); }
}

export function withDemoGroups(data: Bootstrap, saved: GroupState[]): Bootstrap {
  const actor = data.user?.id;
  const own = actor ? saved : [];
  const listings = SAMPLE_GROUPS.map(listing => {
    const g = own.find(g => g.id === listing.id) || baseGroup(listing);
    const current = publicGroup(g, actor);
    return { ...listing, memberCount: memberCount(g), householdCount: g.members.length, relationship: current.relationship,
      joiningRoles: current.joiningRoles, ...(current.requestRole ? { requestRole: current.requestRole } : {}),
      ...(current.requestSpot ? { requestSpot: current.requestSpot } : {}) };
  });
  // As the server shows real groups: requests for days that have passed are gone (see currentGroup).
  const groups = own.filter(g => g.members.some(m => m.userId === actor)).map(currentGroup).map(g => ({
    ...g, members: g.members.map(m => m.userId === actor && data.profile
      ? { ...m, name: data.profile.name, color: data.profile.color, mascot: mascotId(data.profile.mascot), payNote: data.profile.payNote, diners: m.diners.map(d => data.profile!.diners.find(p => p.id === d.id) || d) }
      : m),
  }));
  return { ...data, listings: [...data.listings, ...listings], groups: [...data.groups, ...groups] };
}

export function changeDemoGroups(groups: GroupState[], actor: string, profile: Profile, action: Action, fields: Record<string, unknown>): GroupState[] {
  const listing = SAMPLE_GROUPS.find(g => g.id === fields.groupId);
  need(listing, "This practice group isn’t available.", 404);
  const g = currentGroup(groups.find(g => g.id === listing.id) || baseGroup(listing));
  // Nobody real to nudge in a practice group: nothing changes.
  if (action === "meal.remind") return groups;
  if (action === "meal.rate") {
    // A dinner's score, by the same rule as in a real group (see ratingProblem), kept on this device with the rest of
    // the space and sent nowhere. Its household's is the only score there can be, so no average ever shows.
    const { mealId, score } = scored.parse(fields);
    const problem = ratingProblem(g, mealId, actor, today(g));
    need(!problem, problem);
    return [...groups.filter(x => x.id !== listing.id), { ...g, ratings: { ...g.ratings, [mealId]: shownRating(1, score, score) } }];
  }
  if (action === "group.leave") {
    need(g.members.some(m => m.userId === actor), "Join this group first.");
    // Same rule as real groups: owed nights are never dropped silently.
    need(!pendingTurns(g, actor).length, "Make up your owed cooking nights before leaving. An owed night for a week that hasn’t started can be removed from that week instead.");
    return groups.filter(x => x.id !== listing.id); // Leaving also resets this private practice space.
  }
  const next = action === "demo.approve"
    ? changeGroup(g, HOST, g.members.find(m => m.userId === HOST)!, "request.approve", { userId: actor }, profile)
    : changeGroup(g, actor, profile, action, fields);
  return [...groups.filter(x => x.id !== listing.id), next];
}

export function checkDemoProfile(groups: GroupState[], actor: string, fields: Record<string, unknown>) {
  const member = groups.flatMap(g => g.members).find(m => m.userId === actor);
  if (!member || !Array.isArray(fields.diners)) return;
  need(fields.diners.length === member.diners.length, "Leave your practice groups before changing household size.");
}
