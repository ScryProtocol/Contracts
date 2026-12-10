import { monday, coverage, coverGap, ledger, changesTransfer, cookCredit, dinnerRequests, firstBooking, owedIn, owedTurns, pendingTurns, pickedBooking, pickedTurns, platesCovered, repayMeal, returnMeals, settleProblem, turnCredit, turnFixed, waitingOn, FOOD_STYLES,
  autoPlate, inPlanReach, joinMode, PLAN_WEEKS, planDates, planEnd, plannedDinner, regularNight, weekdayOf, ledgerWeeks, paidPlates, callIns, callProblem, calledMeals, openCall,
  nightPays, paidMeals, payProblem, weekCooks, weekCredit, weekPayOf, weekPays, addDays, needsCook, nextWeek, planWeeks, sameTerms, spotTerms, spotWeek, weekStarted,
  sameNights, spotParts, archivedPays, dinnerPays, paidCents, weekEnd, dateIn } from "./calculations.ts";
import { isZone, zoneOf } from "./zones.ts";
export { DEFAULT_ZONE, zoneOf } from "./zones.ts";
export { monday, coverage, coverGap, ledger, cookCredit, dinnerRequests, owedCook, owedCredit, owedTurns, pendingTurns, pickedTurns, repayMeal, returnMeals, settleProblem, turnFixed, waitingOn, FOOD_STYLES,
  PLAN_WEEKS, autoPlate, joinMode, planDates, planEnd, planMealId, regularNight, dinnerPays, ledgerWeeks, paidCents, paidPlates, payBasis, paysIn, callIns, callProblem, calledMeals, openCall,
  nightPays, openPay, paidMeals, payProblem, ruleBasis, weekCooks, weekCredit, weekPayOf, weekPays, directPayChanges,
  nextWeek, planWeeks, sameTerms, spotTerms, spotTotal, spotWeek, weekStarted, payPrice, sharedNights, spotParts } from "./calculations.ts";
export { JOINING_ROLES, canAddSpots, isJoiningRole, joiningRoles, needsCover, takesEvery, takesRole } from "./joining.ts";
import { z } from "zod";
import { getCookLocation } from "./cook-location.ts";
import { CATERING_PROBLEM, HK_NOT_HERE, cateringWord, isCaHomeKitchen, kitchenProblem, postedKitchen } from "./home-kitchen.ts";
import { JOINING_ROLES, canAddSpots, joiningRoles, needsCover, roleAs, roleName, roleNoun, rolesNoun, takesEvery, takesRole } from "./joining.ts";
import { MASCOT_IDS, isMascot } from "./mascots.ts";
import { recipeMatches, recipeSchema } from "./recipe.ts";
import { todoKey, todos } from "./todo.ts";
import type { ArchivedPay, GroupState, Profile, Member, GroupListing, CallIn, Dinner, DinnerPay, NightPay, OngoingSpot, OwedTurn, MascotId, CookPlan, JoinPlan, JoiningRole, Payment, SpotPart, SpotTerms } from "./types";

export class ChowError extends Error {
  status: number;
  constructor(message: string, status = 422) { super(message); this.status = status; }
}
export function need(condition: unknown, message: string, status = 422): asserts condition {
  if (!condition) throw new ChowError(message, status);
}
export const uid = () => crypto.randomUUID();
/**
 * Who a change is by when whoever runs chow made it (see removeByOperator, and lib/moderation.ts): in no group, and
 * nobody's account, which are "email:…" or a hosting platform's own ids. The screens say "chow" for it.
 */
export const OPERATOR = "operator:chow";
/** Today where `g` is, as YYYY-MM-DD: what "past", "coming" and "tonight" mean for it (see zoneOf). With no group, London. */
export const today = (g?: Pick<GroupState, "timeZone"> | null) => dateIn(Date.now(), zoneOf(g));

const text = (max: number) => z.string().trim().max(max);
const name = text(70).min(1, "Please enter a name.");
export const color = z.enum(["yolk", "salmon", "matcha", "sakura", "ube", "soda"]);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s, "Choose a valid date.");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time.");
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const mascot = z.enum(MASCOT_IDS, { errorMap: () => ({ message: "Choose Simmer, Pip & Poppy, Brew, Radi or Crumb." }) });
// Optional so older clients that don't send a character can still save; see keepMascot.
export const profileSchema = z.object({ name, color, mascot: mascot.optional(), payNote: text(120).optional(), diners: z.array(z.object({ id: z.string().max(80).optional(), name, diet: text(500) })).min(1).max(2) });
/** The character to store: a new choice, else the saved one. Nothing stored reads as Simmer. */
export function keepMascot(chosen: MascotId | undefined, previous: Pick<Profile, "mascot"> | null): MascotId | undefined {
  const saved = previous?.mascot;
  return chosen ?? (isMascot(saved) ? saved : undefined);
}
const venueSchema = z.object({ name, address: text(300).min(1, "Add a private address."), area: text(120).min(1), lat: z.number().finite().min(-85).max(85), lng: z.number().finite().min(-180).max(180) });
/** A dinner as the cooking form sends it. */
// `recipe`: optional and nullable, so older screens that don't send it keep a saved one (see dinnerRecipe).
const mealInput = z.object({ id: z.string().optional(), date, menu: text(150).min(1), ingredients: text(2000), allergens: text(1000), note: text(2000), venueId: z.string().optional(), time, pickupTime: time, allowTable: z.boolean(), allowPickup: z.boolean(), seats: z.number().int().min(1).max(100), recipe: recipeSchema.nullish() });
/**
 * The recipe a dinner keeps once saved. Sent, it must belong to the menu and ingredients being saved, or the screen is
 * out of date. Not sent, it's kept only while the menu and ingredients are the dinner's own, so an older screen never throws
 * one away, and changed text never keeps a stale one. `null` clears it.
 */
function dinnerRecipe(sent: z.infer<typeof recipeSchema> | null | undefined, menu: string, ingredients: string, before?: Dinner) {
  if (sent) {
    need(recipeMatches(sent, menu, ingredients), "The recipe doesn’t match this dinner’s menu or ingredients any more. Plan it again, or take it off.", 422);
    return sent;
  }
  if (sent === undefined && before?.recipe && before.menu === menu && before.ingredients === ingredients) return before.recipe;
  return undefined;
}
export const joiningRole = z.enum(JOINING_ROLES, { errorMap: () => ({ message: "Choose Cook or Paid spot." }) });
/** A paid spot's terms exactly as the screen showed them: for the whole household, at the group's price per person. */
const spotInput = z.object({ diners: z.number().int().min(1).max(2), cents: z.number().int().min(0).max(100000), currency: z.enum(["GBP", "USD", "EUR"]) }).strict();
/** How many lines one "payment.settle" marks at most: Money offers its one button for no more, so what it sends always fits a request. */
export const SETTLE_MAX = 60;
/**
 * What Money's one button for a person sends (see "payment.settle"): which mark, the other household, every line it
 * covers by week and key with the amount the screen showed for it, and their total as the button said it.
 */
const settleInput = z.object({
  mark: z.enum(["sent", "received"]), userId: z.string().max(100),
  lines: z.array(z.object({ week: date, key: z.string().min(1).max(400), cents: z.number().int().min(1) })).min(1).max(SETTLE_MAX),
  cents: z.number().int().min(1), value: z.boolean(),
});
/**
 * A California home kitchen's permit as the group form sends it (see ./home-kitchen.ts): the parts filled in, and
 * `consent`, whether the box beside them is ticked. Strict: nothing else is kept.
 */
const kitchenInput = z.object({ permit: text(40), agency: text(120), business: text(70), address: text(200), consent: z.boolean() }).partial().strict();
const settings = z.object({
  name, description: text(1000), area: text(120).min(1), color,
  eligibility: z.enum(["singles", "couples", "mixed"]),
  contributionRule: z.enum(["household", "individual"]),
  listed: z.boolean(), accepting: z.boolean(), maxDiners: z.number().int().min(2).max(100),
  weeklyPrice: z.number().int().min(0).max(100000), currency: z.enum(["GBP", "USD", "EUR"]),
  nights: z.array(z.number().int().min(0).max(6)).min(1).max(7).refine(v => new Set(v).size === v.length),
  // Optional so older groups stay "not set"; only these four values are ever stored.
  foodStyle: z.enum(FOOD_STYLES).optional(),
  // Optional so older groups and screens keep taking both (see joiningRoles); one or both, each once.
  joiningRoles: z.array(joiningRole).min(1, "Take cooks, paid spots or both.").max(2).refine(v => new Set(v).size === v.length, "Choose each role once.").optional(),
  // Optional so groups saved before zones existed stay London's (see zoneOf): any time zone the runtime knows.
  timeZone: z.string().max(64).refine(isZone, "Choose a time zone from the list.").optional(),
  // Optional, and only ever a paid group's that cooks in California (see postKitchen); null takes it down.
  homeKitchen: kitchenInput.nullable().optional(),
});
export const memberCount = (g: GroupState) => g.members.reduce((n, m) => n + m.diners.length, 0);
export const fits = (g: Pick<GroupState, "eligibility">, count: number) => g.eligibility === "mixed" || count === (g.eligibility === "couples" ? 2 : 1);
export const host = (m: Member) => m.role === "owner" || m.role === "host";
/** How long a request to join stays on a group once it's answered: long enough to be seen, never to pile up. */
const ANSWERED_DAYS = 30;
/** Requests approved, declined or withdrawn more than ANSWERED_DAYS before `at` go. Ones still waiting always stay. */
function dropAnswered(g: GroupState, at: number) {
  const since = at - ANSWERED_DAYS * 24 * 60 * 60 * 1000;
  const kept = (r: GroupState["requests"][number]) => r.status === "pending" || (r.answeredAt ?? r.at) >= since;
  if (!g.requests.every(kept)) g.requests = g.requests.filter(kept);
}
export function membership(g: GroupState, actor: string) {
  const m = g.members.find(m => m.userId === actor);
  need(m, "Join this group first.", 403);
  return m;
}

/* ---------- a home kitchen in California ---------- */

/**
 * Posts what a host `sent` of the group's home kitchen permit (see HomeKitchen), or takes it down when that is null or
 * empty. Only on a paid group cooking in California, a number only with the agency that issued it, and only with the
 * host's consent to what chow must tell health agencies (see kitchenProblem). `consentAt` is when that was first
 * given, and stays while each save says so again; saying nothing of it is not consent.
 */
function postKitchen(g: GroupState, sent: z.infer<typeof kitchenInput> | null, at: number) {
  const { consent = false, ...fields } = sent ?? {};
  const posted = postedKitchen(fields);
  if (!Object.keys(posted).length && !consent) { delete g.homeKitchen; return; }
  need(isCaHomeKitchen(g), HK_NOT_HERE);
  const problem = kitchenProblem(posted, consent);
  need(!problem, problem);
  g.homeKitchen = { ...posted, ...(consent ? { consentAt: g.homeKitchen?.consentAt ?? at } : {}) };
}
/**
 * A home kitchen in California never advertises as "catering" (§114367.6(c), see cateringWord): so a paid group
 * cooking there can't be named or described with the word, nor a dinner's menu or note there use it.
 */
function noCatering(g: GroupState, ...words: (string | undefined)[]) {
  need(!isCaHomeKitchen(g) || !words.some(cateringWord), CATERING_PROBLEM);
}

/* ---------- joining roles: cook or an ongoing paid spot ---------- */

/**
 * The group's joining roles as saved: in picker order, and never spots alone where they're free, as someone has to
 * cook. They're who's let in or can switch now, never a money rule, so commitments don't fix them, and households
 * already in and requests waiting keep the role they have.
 */
function checkRoles(g: GroupState) {
  if (g.joiningRoles) g.joiningRoles = joiningRoles(g);
  need(g.weeklyPrice > 0 || takesRole(g, "cook"), "Spots are free here, so the group needs cooks. Take cooks too, or set a price for paid spots.");
}
/**
 * Why `g` won't let a household in, or switch it, `as` a joining role now ("" when it will). Unchosen, as older screens
 * send it and requests made before roles have it, only where the group takes every role, so its choice is never got round.
 */
function roleProblem(g: GroupState, as: JoiningRole | undefined): string {
  if (as) return takesRole(g, as) ? "" : `This group takes ${rolesNoun(g)} right now.`;
  return takesEvery(g) ? "" : `This group takes ${rolesNoun(g)} right now. Reload to choose how you’ll take part.`;
}
const STALE_SPOT = "The paid spot’s price or your household changed since you looked. Look again before choosing it.";
/**
 * Why a household taking part as a cook doesn't add spots to a week (see canAddSpots): it's in for every dinner without
 * them (see needsCover). Switching is offered only where the group takes spots now.
 */
const cookSpots = (g: GroupState) =>
  `You take part as a cook, so you don’t need ${roleNoun(g, "paid")}: you’re in for every dinner as you are${takesRole(g, "paid") ? `. To take ${roleNoun(g, "paid")} instead, switch to a ${roleName(g, "paid").toLowerCase()} in People` : ""}.`;
/** Whether anyone has a paid spot going on: an agreement in the group's currency, so the currency stays as it is. */
const spotsOn = (g: GroupState) => g.members.some(m => m.spot && !m.spot.paused);
/** Whether `g`'s usual weeks or ongoing spots have anything to roll forward. Groups without either are never touched. */
const planning = (g: GroupState) => g.members.some(m => m.plan || m.spot);
/**
 * Starts or resumes `m`'s ongoing paid spot on `terms`, exactly the ones shown: their whole household at the group's
 * price now. From the next complete week (`from`), so this week's cover stays as agreed; or, only when they choose it,
 * this week too, if nothing covers them in it yet: then this week's spots are added now, for the whole week, as if
 * taken by hand. Weeks they set by hand, and weeks still holding its spots from before a pause, stay as they are.
 */
function startSpot(g: GroupState, m: Member, terms: SpotTerms, from: string, now: string) {
  const shown = spotTerms(g, m.userId);
  need(shown && sameTerms(terms, shown), STALE_SPOT, 409);
  const week = monday(now);
  need(from === nextWeek(now) || from === week, "Start your spot next week, or this week too.");
  const was = m.spot;
  m.spot = { ...terms, from, at: Date.now(), ...(was?.weeks?.length ? { weeks: was.weeks } : {}), ...(was?.skipWeeks?.length ? { skipWeeks: was.skipWeeks } : {}) };
  if (from !== week) return;
  need(g.nights.some(n => addDays(week, n) >= now), "This week’s dinner nights are over. Start your spot next week.");
  const s = m.spot;
  if (s.skipWeeks?.includes(week)) s.skipWeeks = s.skipWeeks.filter(w => w !== week);
  const status = spotWeek(g, m.userId, week, now);
  need(status === "open" || status === "started", status === "spot" ? "Your spot already covers this week." : status === "paid"
    ? "A payment for this week is already marked, and a spot would change it. Start your spot next week."
    : "Something already covers you this week, so your spot starts next week. Change this week’s cover from the week itself.");
  (g.paidSpots[week] ||= {})[m.userId] = s.diners;
  s.weeks = [...new Set([...(s.weeks ?? []), week])].sort();
}
/**
 * Pauses `m`'s ongoing paid spot: it adds no more weeks, and its spots go from coming weeks nothing relies on yet. A week
 * keeps them once a dinner in it has happened, when taking them back would change a transfer already marked, or while a
 * plate they booked themselves or a day they asked for needs them; automatic plates go with them. `leaving`: their
 * plates are going too, so only what's happened or marked keeps them. Nothing else they cook, owe or pay changes.
 */
function pauseSpot(g: GroupState, m: Member, now: string, leaving = false) {
  const s = m.spot;
  if (!s) return;
  s.paused = true;
  for (const week of [...(s.weeks ?? [])]) {
    if (week < monday(now) || weekStarted(g, week, now)) continue;
    const spots = { ...g.paidSpots, [week]: { ...g.paidSpots[week] } };
    delete spots[week][m.userId];
    const without: GroupState = { ...g, paidSpots: spots };
    if (changesTransfer(g, without) || (!leaving && heldPlates(without, m.userId, week, now))) continue;
    g.paidSpots = spots;
    s.weeks = s.weeks?.filter(w => w !== week);
  }
}
/**
 * Whether a coming plate `uid` booked themselves in `week`, or a day they asked for there, would go uncovered in `g`.
 * Never for a household taking part as a cook, which needs no cover (see needsCover).
 */
function heldPlates(g: GroupState, uid: string, week: string, now: string) {
  if (!needsCover(g.members.find(m => m.userId === uid))) return false;
  const cover = coverage(g, uid, week), free = returnMeals(g);
  return g.dinners.some(d => {
    const r = monday(d.date) === week && d.date >= now ? d.rsvps[uid] : undefined;
    return !!r && !r.auto && r.mode !== "skip" && free.get(d.id)?.toUserId !== uid && cover + paidPlates(g, uid, d, free) < r.dinerIds.length;
  }) || dinnerRequests(g).some(r => r.userId === uid && monday(r.date) === week && r.date >= now && cover < r.dinerIds.length);
}
/**
 * `m` set `week`'s cover by hand: their ongoing spot leaves that week as they set it from now on, its spots there their
 * own choice, so pausing never takes them back and rolling forward never adds more.
 */
function setByHand(m: Member, week: string) {
  const s = m.spot;
  if (!s) return;
  if (s.weeks?.includes(week)) s.weeks = s.weeks.filter(w => w !== week);
  if (!s.skipWeeks?.includes(week)) s.skipWeeks = [...(s.skipWeeks ?? []), week].sort();
}

/* ---------- changing the price or dinner nights ---------- */

/** An old cover form cannot take a new shared spot at terms its member has not reviewed. */
function checkSpotQuote(g: GroupState, revision: unknown) {
  need((revision === undefined && g.termsRevision === undefined) || revision === (g.termsRevision ?? 0),
    "The spot’s price or dinner nights changed since you looked. Review them and choose again.", 409);
}

/**
 * Just before the group's price or dinner nights change, everything already agreed on them keeps the terms it was agreed
 * on: every household's paid spots in every week, past and coming, as they stand (see spotParts), and each direct payment
 * for one dinner saved before. A payment to one cook for the week, or to cook someone's night, keeps its own amount
 * anyway, offers still waiting included, and an ongoing spot its own price, adding no more weeks until its household
 * carries on at the new one (see spotWeek). Owed nights, bookings and recorded transfers never depended on either.
 * Anything agreed from then on, this week included, is on the new terms.
 */
function keepTerms(g: GroupState) {
  for (const [week, spots] of Object.entries(g.paidSpots)) for (const who of Object.keys(spots)) {
    const parts = spotParts(g, week, who);
    if (parts.length) ((g.keptSpots ||= {})[week] ||= {})[who] = parts.map(p => ({ ...p, nights: [...p.nights] }));
  }
  if (g.dinnerPays) g.dinnerPays = g.dinnerPays.map(p => (p.price === undefined ? { ...p, price: g.weeklyPrice } : p));
}
const onTermsNow = (g: GroupState, p: SpotPart) => p.cents === g.weeklyPrice && sameNights(p.nights, g.nights);
/**
 * Kept terms follow the spots they're for: never more of them than there are, none once those spots have gone, so a
 * spot taken again later is on the terms then, and none for the newest ones once they're the terms now anyway.
 */
function tidyKept(g: GroupState) {
  if (!g.keptSpots) return;
  for (const [week, byWho] of Object.entries(g.keptSpots)) {
    for (const who of Object.keys(byWho)) {
      const parts = spotParts(g, week, who);
      while (parts.length && onTermsNow(g, parts[parts.length - 1])) parts.pop();
      if (parts.length) byWho[who] = parts; else delete byWho[who];
    }
    if (!Object.keys(byWho).length) delete g.keptSpots[week];
  }
  if (!Object.keys(g.keptSpots).length) delete g.keptSpots;
}

/**
 * Every coming plate and day asked for is covered, apart from those of households taking part as cooks, which need none
 * (see needsCover). `own`: `actor` just gave up a night they cook, which now waits for a replacement cook.
 */
function checkCommitments(g: GroupState, actor: string, action: string, own = false) {
  const free = returnMeals(g);
  const needs = (who: string) => needsCover(g.members.find(m => m.userId === who));
  for (const d of g.dinners.filter(d => d.date >= today(g))) for (const [who, r] of Object.entries(d.rsvps)) {
    if (r.mode !== "skip" && needs(who) && free.get(d.id)?.toUserId !== who && coverage(g, who, monday(d.date)) + paidPlates(g, who, d, free) < r.dinerIds.length) throw new ChowError(lostCover(g, actor, action, who, false, own));
  }
  for (const r of dinnerRequests(g)) {
    if (needs(r.userId) && coverage(g, r.userId, monday(r.date)) < r.dinerIds.length) throw new ChowError(lostCover(g, actor, action, r.userId, true, own));
  }
}
/**
 * Why a change can't take away `who`'s cover. Giving up a night you cook can keep your own plates by owing a night, or
 * where your way of taking part allows it taking a spot, as you do it (see keepPlates); nobody else can choose that for
 * you, so a host or someone taking over is told who must. Paying someone to cook the night instead keeps it yours (see
 * NightPay). `own`: the cook gave up their own night, and someone else's booking there relied on them cooking it (a
 * payment to them for that dinner, or a free dinner they owed, saved before): only that household can change it.
 */
function lostCover(g: GroupState, actor: string, action: string, who: string, waiting: boolean, own = false): string {
  const giving = action === "meal.remove" || action === "plan.skipWeek";
  if (who === actor) {
    const spotsOk = canAddSpots(g.members.find(m => m.userId === actor));
    const keep = spotsOk ? "take a spot or owe a night" : "owe a night";
    if (giving) return waiting
      ? `This would remove the cover for a dinner you’re waiting for a cook on. Withdraw that request, or choose to ${keep} for it as you give this up.`
      : `This would remove cooking cover for an existing booking. Change the booking, or choose to ${keep} for it as you give this up.`;
    const other = spotsOk ? "add paid spots or owe a night" : "owe a night";
    return waiting
      ? "This would remove the cover for a dinner someone is waiting for a cook on. Withdraw that request first, or keep the cover."
      : `This would remove cooking cover for an existing booking. Change the booking, ${other} first.`;
  }
  const name = g.members.find(m => m.userId === who)?.name ?? "another household";
  const what = waiting ? `the cover for a dinner ${name} is waiting for a cook on` : `cooking cover for an existing booking of ${name}’s`;
  if (action === "meal.take") return `This would remove ${what}, so this night can’t be taken over yet. They can give it up themselves and choose how to cover ${waiting ? "that dinner" : "that booking"}; then anyone can claim it.`;
  if (own && !waiting) return `Giving this up would leave ${name}’s booking here without cover, as it relied on you cooking it. Only they can change that booking or its cover: ask them first, then give it up.`;
  if (giving) return `This would remove ${what}. Only they can choose how to cover it as they give this up, or ${waiting ? "withdraw that request" : "change that booking"} first.`;
  return `This would remove ${what}. Only they can change ${waiting ? "that request" : "that booking"} or its cover.`;
}
/** Whether a night owed for a picked day still goes with that day (see tidyDays). */
function keepsDay(g: GroupState, t: OwedTurn, now: string) {
  const d = g.dinners.find(x => x.date === t.date);
  if (d?.cookId === t.userId) return false; // cooking it yourself: nobody is owed for it
  const r = d?.rsvps[t.userId];
  if (t.date! < now) return !!r && r.mode !== "skip"; // the day has passed: kept only if they ate there
  if (!d) return dinnerRequests(g).some(x => x.userId === t.userId && x.date === t.date); // still waiting for a cook
  return r?.mode !== "skip"; // a takeover clears bookings, and they can book the new cook again
}
/**
 * A night no longer going with its picked day is ordinary cover for its week again: dropped when nothing its
 * debtor booked or is waiting for that week relies on it, else still owed to the cook they chose, or, with none
 * chosen, owed to the cook of their first dinner that week.
 */
function release(g: GroupState, t: OwedTurn) {
  delete t.date;
  const from = firstBooking(g, t.userId, t.week);
  if (!t.chosen) t.toUserId = from?.cookId ?? null;
  if (from) t.fromMealId = from.id; else delete t.fromMealId;
  const without: GroupState = { ...g, owedTurns: owedTurns(g).filter(x => x !== t) };
  if (platesCovered(without, t.userId, t.week)) g.owedTurns = without.owedTurns;
}
/**
 * Keeps "pick a day, owe a night" true to the dinners. A request waits only on a coming day nobody has claimed,
 * by a current member. A night owed for a picked day follows its debtor's plate there and is released once it
 * can't: they withdrew or skipped, cook that day themselves, or the day passed without them eating there.
 * A dinner given up that nobody took over before its night never happened, so it goes, bookings and all.
 */
function tidyDays(g: GroupState, now: string) {
  if (g.dinners.some(d => needsCook(d) && d.date < now)) g.dinners = g.dinners.filter(d => !needsCook(d) || d.date >= now);
  if (g.dinnerRequests) g.dinnerRequests = g.dinnerRequests.filter(r => r.date >= now && !g.dinners.some(d => d.date === r.date) && g.members.some(m => m.userId === r.userId));
  for (const t of owedTurns(g)) if (t.status === "pending" && t.date && !keepsDay(g, t, now)) release(g, t);
  tidyCalls(g, now);
  tidyNightPays(g, now);
  archivePays(g, now);
}
/* ---------- payments of kinds no longer made, put away once their week is over ---------- */

/**
 * The payments of kinds no longer made whose week is over on `now`: a cook paid for a whole week (see WeekPay), and a
 * dinner's cook paid directly (see DinnerPay), one for a dinner that's gone included. Until then each keeps covering
 * what it was agreed for, exactly as before.
 */
function legacyOver(g: GroupState, now: string) {
  const over = (week: string) => weekEnd(week) < now;
  return {
    weekly: weekPays(g).filter(p => over(p.week)),
    direct: dinnerPays(g).filter(p => { const d = g.dinners.find(x => x.id === p.mealId); return !d || over(monday(d.date)); }),
  };
}
/**
 * Puts away each payment of a kind no longer made once its week is over: one frozen line of what was owed then, under
 * the same key Money marked it by, so marks already made still hold and it can still be settled (see ArchivedPay).
 * Every line is taken as Money shows it just before anything goes, so a direct payment a weekly one took over stays
 * taken over. Nothing in a week that's over relied on their cover, and nothing works them out again.
 */
function archivePays(g: GroupState, now: string) {
  const { weekly, direct } = legacyOver(g, now);
  if (!weekly.length && !direct.length) return;
  const lines: ArchivedPay[] = [];
  for (const p of weekly) if (p.cents) lines.push({ key: `${p.week}|${p.userId}|${p.toUserId}|week`, week: p.week, from: p.userId, to: p.toUserId, cents: p.cents, kind: "week", at: p.at });
  const free = returnMeals(g), seen = new Set<string>();
  for (const p of direct) {
    const d = g.dinners.find(x => x.id === p.mealId);
    if (!d) continue; // its dinner is gone, so nothing was owed for it (see tidyPays)
    const week = monday(d.date), key = `${week}|${p.userId}|${d.cookId}|${d.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cents = paidCents(g, p.userId, d, free);
    if (cents) lines.push({ key, week, from: p.userId, to: d.cookId, cents, kind: "dinner", mealId: d.id, date: d.date, at: p.at });
  }
  g.weekPays = weekPays(g).filter(p => !weekly.includes(p));
  if (!g.weekPays.length) delete g.weekPays;
  g.dinnerPays = dinnerPays(g).filter(p => !direct.includes(p));
  if (!g.dinnerPays.length) delete g.dinnerPays;
  if (lines.length) g.archivedPays = [...archivedPays(g), ...lines];
}
/**
 * Keeps call-ins true to their nights and dinners. A request waits only while it could still be accepted; a declined
 * one says so until its dinner has passed. An accepted one stays with its dinner while its debtor cooks it, and for
 * good once it has made the night up. One whose dinner went before that frees its night, still owed.
 */
function tidyCalls(g: GroupState, now: string) {
  if (!g.callIns) return;
  const called = calledMeals(g);
  g.callIns = g.callIns.filter(c => {
    const t = owedTurns(g).find(x => x.id === c.turnId), d = g.dinners.find(x => x.id === c.mealId);
    if (!t || !d) return false;
    if (c.status === "accepted") return called.get(d.id) === c || t.status === "fulfilled";
    if (c.status === "declined") return t.status === "pending" && c.date >= now;
    return !callProblem(g, t, d, now, c.id);
  });
}
/**
 * Keeps payments to cook a night true to their dinners. An offer or ask waits only while it could still be accepted; a
 * declined ask says so until its dinner has passed, while its cook still cooks it. An accepted one stays with its dinner
 * for good, while whoever took it cooks it, which they do until it has happened (see heldBy).
 */
function tidyNightPays(g: GroupState, now: string) {
  if (!g.nightPays) return;
  const paid = paidMeals(g);
  g.nightPays = g.nightPays.filter(p => {
    const d = g.dinners.find(x => x.id === p.mealId);
    if (!d) return false;
    if (p.status === "accepted") return paid.get(d.id) === p;
    if (p.status === "declined") return p.date >= now && d.cookId === p.byUserId;
    return !payProblem(g, p.byUserId, d, p.toUserId, now, p.id);
  });
}
const STALE_OWED = "Who’s cooking that week changed since you looked. Look again and choose who you’ll owe.";
/**
 * The cook `actor` chose to owe a night to for `week`, checked as the week stands now: anyone else still in the group
 * cooking a dinner that week (see weekCooks), never themselves. `null`, for a picked day only: whoever cooks that day
 * for them, once someone does. Older screens send nothing, and their nights are named as before (see nameCooks).
 */
function owedChoice(g: GroupState, actor: string, week: string, value: unknown, day = false): string | null | undefined {
  const to = z.string().min(1).max(100).nullable().optional().parse(value);
  if (to === null) need(day, "Choose which of that week’s cooks you’ll owe.");
  if (!to) return to;
  need(to !== actor, "You can’t owe yourself a night: your own cooking already counts for you.");
  need(weekCooks(g, actor, week).includes(to), g.members.some(x => x.userId === to) ? STALE_OWED : "They’re not in this group. Choose one of that week’s cooks.", 409);
  return to;
}
/** `k` new nights `userId` owes for `week`: to the cook `to` they chose, else named later (see nameCooks). */
const newTurns = (userId: string, week: string, k: number, to?: string | null, date?: string): OwedTurn[] =>
  Array.from({ length: k }, () => ({ id: uid(), userId, week, status: "pending" as const, createdAt: Date.now(), toUserId: to ?? null, ...(to ? { chosen: true as const } : {}), ...(date ? { date } : {}) }));
/**
 * Covers `k` of `m`'s diners in `date`'s week with nights owed to `to`, the cook they chose, or, `null`, to whoever
 * cooks that day. Only cover still missing is added: one night covers a household, or one diner under the per-diner
 * rule, and nobody is covered twice. Older screens choose nothing (`undefined`), and their unfixed, unchosen owed
 * nights that week move to the day as they always did; a choice never moves a debt already there. A household taking
 * part as a cook needs no cover, so it never owes for a day (see needsCover).
 */
function oweOn(g: GroupState, m: Member, date: string, k: number, now: string, to?: string | null) {
  if (!needsCover(m)) return;
  const week = monday(date), n = m.diners.length;
  if (to === undefined) for (const t of owedIn(g, m.userId, week)) {
    if (t.status === "pending" && !t.date && t.toUserId !== undefined && !t.returnMealId && !t.chosen && !turnFixed(g, t, now)) {
      t.date = date; t.toUserId = null; delete t.fromMealId;
    }
  }
  const short = k - coverage(g, m.userId, week);
  if (short <= 0) return;
  const add = g.contributionRule === "household" ? 1 : short;
  need(cookCredit(g, m.userId, week) + weekCredit(g, m.userId, week) + (g.paidSpots[week]?.[m.userId] || 0) + turnCredit(g.contributionRule, n, owedIn(g, m.userId, week).length + add) <= n,
    "A paid spot already covers one of you this week, and an owed night here would cover you both. Ask for just that one of you, or switch your cover to an owed night first.");
  g.owedTurns = [...owedTurns(g), ...newTurns(m.userId, week, add, to, date)];
}
/**
 * An earlier return dinner that's given up, taken over or no longer booked by the cook it repays lets its owed night go
 * back to being owed, for good: no new one is ever booked (see returnMeals).
 */
function releaseReturns(g: GroupState) {
  const free = returnMeals(g);
  for (const t of owedTurns(g)) if (t.returnMealId && free.get(t.returnMealId) !== t) delete t.returnMealId;
}
/**
 * Names who each pending owed night is owed to, unless its debtor chose: the cook of the first dinner they booked
 * that week, or, for a picked day, the cook of that day's dinner once they're booked there.
 * It follows their bookings until that dinner has happened, then stays. Older nights stay owed to the group.
 * A cook chosen stays chosen: that dinner only says when they can ask for the night (see turnFixed). A night owed for
 * one cooked in its debtor's place stays with that dinner and its cook (see OwedTurn.night).
 */
function nameCooks(g: GroupState) {
  const now = today(g);
  for (const t of owedTurns(g)) {
    if (t.night || turnFixed(g, t, now)) continue;
    const from = t.date ? pickedBooking(g, t) : firstBooking(g, t.userId, t.week);
    if (!t.chosen) t.toUserId = from?.cookId ?? null;
    if (from) t.fromMealId = from.id; else delete t.fromMealId;
  }
}
function checkLedger(before: GroupState, after: GroupState) {
  need(!changesTransfer(before, after), "This would change a recorded transfer. Clear its sent/received confirmation first.");
}

/* ---------- usual weeks ---------- */

/**
 * Ongoing paid spots rolled forward to `now`: each one puts its household's spots, on the terms agreed, in every week
 * usual weeks reach that it's open for (see spotWeek). Never a week that has started, that anything else covers or
 * that they set by hand, never twice, and never at another price. Weeks that have passed drop off its lists, so they
 * never pile up. Nothing is ever marked sent or paid: what's owed shows in Money, as for any paid spot.
 */
function placeSpots(g: GroupState, now: string) {
  const first = monday(now);
  for (const m of g.members) {
    const s = m.spot;
    if (!s) continue;
    if (s.weeks?.some(w => w < first)) s.weeks = s.weeks.filter(w => w >= first);
    if (s.skipWeeks?.some(w => w < first)) s.skipWeeks = s.skipWeeks.filter(w => w >= first);
    for (const week of planWeeks(now)) {
      if (spotWeek(g, m.userId, week, now) !== "open") continue;
      (g.paidSpots[week] ||= {})[m.userId] = s.diners;
      s.weeks = [...new Set([...(s.weeks ?? []), week])].sort();
    }
  }
}
/**
 * How a household joins automatically, as it's kept: `byDay` only for the group's dinner nights where it eats another
 * way than `mode`, never the night it cooks itself (`cookNight`), and left out when there are none. So a usual week that
 * eats the same way every night is kept exactly as one saved before nights could differ.
 */
function tidyJoin(g: GroupState, join: JoinPlan, cookNight: number | undefined): JoinPlan {
  const byDay: NonNullable<JoinPlan["byDay"]> = {};
  for (const night of g.nights) {
    const mode = joinMode(join, night);
    if (night !== cookNight && mode !== join.mode) byDay[night] = mode;
  }
  return { dinerIds: join.dinerIds, mode: join.mode, ...(Object.keys(byDay).length ? { byDay } : {}) };
}
/**
 * Rolls every household's usual week forward to `now`, the same way whoever works it out: each regular night still
 * open is claimed (see regularNight), then each ongoing paid spot covers the weeks nothing else does (see placeSpots),
 * then each household joining automatically is booked into every coming dinner its cover, the table and the cook's
 * options allow, the way it eats that night of the week (see joinMode), or skipped on nights it said it won't come and
 * nights of the week it skips (see autoPlate). Beyond ongoing spots, which only add what
 * their households agreed to, it never adds a second cook, another household's answer, cover, a debt or money.
 */
function planAhead(g: GroupState, now: string) {
  // Skips that have passed go, so they never pile up.
  for (const m of g.members) {
    const p = m.plan;
    if (p?.skipWeeks?.some(w => w < monday(now))) p.skipWeeks = p.skipWeeks.filter(w => w >= monday(now));
    if (p?.skipDates?.some(d => d < now)) p.skipDates = p.skipDates.filter(d => d >= now);
  }
  for (const m of g.members) {
    const c = m.plan?.cook;
    if (!c) continue;
    for (const day of planDates(c.night, now)) {
      if (regularNight(g, m.userId, day) !== "open") continue;
      // As when anyone claims a night people asked for: they're booked in as asked (see plannedDinner).
      const dinner = plannedDinner(g, m.userId, day)!;
      if (waitingOn(g, day).length) g.dinnerRequests = dinnerRequests(g).filter(r => r.date !== day);
      g.dinners.push(dinner);
    }
  }
  // After regular nights, so cooking always comes first; before automatic plates, which are booked on them.
  placeSpots(g, now);
  const coming = g.dinners.filter(d => inPlanReach(d.date, now)).sort((a, b) => a.date.localeCompare(b.date));
  for (const d of coming) for (const m of g.members) {
    const j = m.plan?.join;
    if (!j || d.rsvps[m.userId]) continue;
    const status = autoPlate(g, m.userId, d, now);
    const mode = joinMode(j, weekdayOf(d.date));
    if (status === "open" && mode !== "skip") d.rsvps[m.userId] = { mode, dinerIds: [...j.dinerIds], auto: true };
    else if (status === "skipped") d.rsvps[m.userId] = { mode: "skip", dinerIds: [], auto: true };
  }
}
/**
 * Usual weeks and ongoing spots rolled forward to `now`, with requests and owed nights following any night just claimed
 * or booked; the group then keeps `now` as the day it was rolled to (see bringUp). One nobody plans in keeps none.
 */
function rollPlans(g: GroupState, now: string) {
  if (!planning(g)) { delete g.rolledOn; return; }
  planAhead(g, now);
  tidyDays(g, now);
  nameCooks(g);
  g.rolledOn = now;
}
/** At most how many missed days are rolled again (see missedDays): a little more than usual weeks reach. */
const CATCH_UP_DAYS = 7 * (PLAN_WEEKS + 1);
/**
 * The days between the one `g`'s usual weeks were last rolled forward to and `now`, oldest first, at most
 * CATCH_UP_DAYS of them. A group saved before that day was kept misses yesterday at least: tonight was in reach then.
 */
function missedDays(g: GroupState, now: string): string[] {
  if (!planning(g)) return [];
  const last = g.rolledOn && !isNaN(Date.parse(g.rolledOn + "T12:00:00Z")) ? g.rolledOn : addDays(now, -2);
  const after = addDays(last, 1), earliest = addDays(now, -CATCH_UP_DAYS);
  const days: string[] = [];
  for (let day = after > earliest ? after : earliest; day < now; day = addDays(day, 1)) days.push(day);
  return days;
}
/**
 * `g` as it stands on `now`, in place: tidied (see tidyDays), with its usual weeks and ongoing spots rolled forward a
 * day at a time over every day missed since it was last rolled, as a change on each of them would have, then to `now`.
 * Usual weeks only ever claim nights after the day they're rolled to (see planDates), so a night shown as coming on a
 * day nobody saved stays claimed on its own day and after: a dinner never drops off on its night, nor out of history
 * after, for want of someone saving in between. Tonight is still never claimed by a usual week first saved today.
 */
function bringUp(g: GroupState, now: string) {
  for (const day of missedDays(g, now)) { tidyDays(g, day); rollPlans(g, day); }
  tidyDays(g, now);
  rollPlans(g, now);
}
/**
 * Whether `g` as saved hasn't been rolled forward today and has usual weeks or ongoing spots to roll: a read then saves
 * it rolled (see keepUp in lib/group-store.ts), once a day at most.
 */
export const rollDue = (g: GroupState) => planning(g) && g.rolledOn !== today(g);
/**
 * `uid`'s own automatic plates go with the cover they relied on, so changing your cover never fails on plates
 * you didn't book yourself. Plates you booked yourself still hold it in place (see checkCommitments). A household
 * taking part as a cook relies on no cover, so its plates stay (see needsCover).
 */
function dropLostPlates(g: GroupState, uid: string, now: string) {
  if (!needsCover(g.members.find(m => m.userId === uid))) return;
  const free = returnMeals(g);
  for (const d of g.dinners) {
    const r = d.rsvps[uid];
    if (d.date >= now && r?.auto && r.mode !== "skip" && free.get(d.id)?.toUserId !== uid && coverage(g, uid, monday(d.date)) + paidPlates(g, uid, d, free) < r.dinerIds.length) delete d.rsvps[uid];
  }
}

/* ---------- paying one cook for the whole week, saved before paying covered your own night ---------- */

/**
 * Paying one cook for a whole week, as screens showed it before paying covered your own night instead: who gets it, the
 * basis, how many, and the total. Read only to keep or stop one already saved, and to refuse new ones plainly.
 */
const weekPayInput = z.object({
  toUserId: z.string().min(1).max(100), basis: z.enum(["household", "diner"]),
  diners: z.number().int().min(1).max(2), cents: z.number().int().min(0).max(10000000),
}).strict();
const STALE_WEEK = "What paying the cook covers changed since you looked. Look again before paying.";
const NO_DINNER_PAY = "Paying now covers one of your own cooking nights, cooked by someone else in your place, so it’s no longer paid dinner by dinner. Look again before paying.";
const NO_WEEK_PAY = "Paying now covers one of your own cooking nights, cooked by someone else in your place, so it no longer pays a cook for your whole week. Look again: owe a night for the week instead, or pay someone to cook a night of yours, from Give up night on that night.";
const NO_FREE_RETURN = "An owed night no longer makes a dinner free. The cook who owes you can cover one of your cooking nights instead: ask them from Money.";

/* ---------- paying one dinner's cook directly, saved before paying the cook covered the week ---------- */

/**
 * Direct payments follow their plates. One for a dinner that's gone, taken over, skipped or no longer booked goes; one
 * covering diners that cooking, paid spots, owed nights, a weekly payment or a return dinner now cover shrinks to what's
 * left. Its price never grows: paid once for a household, whichever of them come stay on that one price. A weekly
 * payment agreed once its dinner had happened never takes it over (see paidPlates).
 */
function tidyPays(g: GroupState) {
  if (!g.dinnerPays) return;
  const free = returnMeals(g), seen = new Set<string>();
  g.dinnerPays = g.dinnerPays.flatMap((p): DinnerPay[] => {
    const d = g.dinners.find(x => x.id === p.mealId);
    if (!d || seen.has(`${p.mealId}|${p.userId}`)) return [];
    seen.add(`${p.mealId}|${p.userId}`);
    const diners = paidPlates(g, p.userId, d, free);
    return diners ? [{ ...p, diners }] : [];
  });
}
const STALE_COVER = "Your week changed since you looked. Look again before giving this up.";
/** Making a payment for one dinner cover its whole week, as older screens offered: no longer done. */
const NO_WIDEN = "Paying now covers one of your own cooking nights, never your whole week, so a payment for one dinner stays for its own dinner. Nothing was changed.";

/**
 * A planned dinner leaving its cook, given up or taken over, skips their regular night that week rather than coming
 * back. `always`: any dinner of theirs on their usual night does.
 */
function skipFor(g: GroupState, d: Dinner, always = false) {
  const p = g.members.find(m => m.userId === d.cookId)?.plan;
  if ((!d.planned && !always) || !p?.cook || p.cook.night !== weekdayOf(d.date)) return;
  const week = monday(d.date);
  if (!p.skipWeeks?.includes(week)) p.skipWeeks = [...(p.skipWeeks ?? []), week].sort();
}
/** Takes a coming dinner off. Whoever picked its day and owes its cook a night goes back to waiting for a cook, with the same plate. */
function giveUp(g: GroupState, d: Dinner) {
  const back = Object.entries(d.rsvps).filter(([who, r]) => r.mode !== "skip" && who !== d.cookId && pickedTurns(g, who, d.date).length > 0);
  if (back.length) g.dinnerRequests = [...dinnerRequests(g), ...back.map(([who, r]) => ({ id: uid(), date: d.date, userId: who, mode: r.mode as "table" | "pickup", dinerIds: r.dinerIds, at: Date.now() }))];
  g.dinners = g.dinners.filter(x => x.id !== d.id);
  skipFor(g, d);
}
/**
 * Its cook gives up a coming dinner: they're off it at once, and it waits for a replacement cook anyone in the group can
 * take over (see "meal.accept"). Its date, times, ways of eating, seats and everyone's bookings stay for whoever takes
 * it; the menu, ingredients, allergens, note and place were the cook's, so they go. Meanwhile nobody cooks it: it's
 * nobody's cooking that week, and their household isn't booked there in its place. A night on their usual night is
 * skipped that week, so it never comes back to them.
 */
function needCook(g: GroupState, d: Dinner) {
  // A payment for this one dinner, saved before, can't go to a cook who isn't cooking it, so it would go: never once marked.
  need(!paidHere(g, d), "This would change a recorded transfer: a payment for this dinner is marked sent or paid. Clear its sent/received confirmation first.");
  skipFor(g, d, true);
  Object.assign(d, { replacing: { from: d.cookId, at: Date.now() }, cookId: "", venueId: "", menu: "", ingredients: "", allergens: "", note: "", swapRequested: false });
  // The cook's recipe goes with their cooking: a replacement cook plans their own.
  delete d.recipe;
  delete d.planned;
}
/** Whether a payment for `d` alone, saved before paying the cook covered the week, is marked sent or paid. */
const paidHere = (g: GroupState, d: Dinner) => ledger(g, monday(d.date)).some(l => l.mealId === d.id && (l.sent || l.received));
/** Seats the cook's household takes at `d`'s table: none while it waits for a replacement cook. */
const cookSeats = (g: GroupState, d: Dinner) => (needsCook(d) ? 0 : membership(g, d.cookId).diners.length);
const NO_COOK_YET = "Nobody’s cooking this yet: it needs a replacement cook. Book once someone takes it over, or take it over yourself.";
const NOT_REPLACING = "That dinner isn’t waiting for a replacement cook any more: someone may have taken it over. Look again.";

/* ---------- someone cooking a night in its cook's place ---------- */

/**
 * `d` cooked by `cook` in its cook's place, at `venueId`. Everyone booked stays booked as they are, and the new cook's
 * own plate goes, as their household is counted as the cook's. The menu, ingredients, allergens, note and recipe were
 * the old cook's, so they go for the new cook to give their own; times, ways of eating and seats stay. A regular night of
 * the old cook's is skipped that week, so it never comes back. Refused with `full`, changing nothing, when the new
 * cook's household and everyone at the table wouldn't fit.
 */
function cookInstead(g: GroupState, d: Dinner, cook: Member, venueId: string, full: string) {
  const rsvps = { ...d.rsvps };
  delete rsvps[cook.userId];
  const table = cook.diners.length + Object.values(rsvps).filter(r => r.mode === "table").reduce((n, r) => n + r.dinerIds.length, 0);
  need(table <= d.seats, full);
  skipFor(g, d);
  Object.assign(d, { cookId: cook.userId, venueId, rsvps, swapRequested: false, menu: "", ingredients: "", allergens: "", note: "" });
  delete d.recipe;
  delete d.planned;
}
/**
 * Where `m` cooks a dinner they take over in someone's place, chosen as they accept, never a default: where it is now,
 * another of the group's cook locations, or `venue`, a new one for this dinner, checked like any location and added in
 * this same change, so an acceptance refused for any reason leaves no location behind. That's this dinner's place only,
 * so their own cook location stays as it is, as when adding a place without making it yours.
 */
function cookPlace(g: GroupState, m: Member, input: Record<string, unknown>): string {
  const venueId = z.string().max(100).optional().parse(input.venueId);
  const fresh = input.venue === undefined ? undefined : venueSchema.strict().parse(input.venue);
  need(!(venueId && fresh), "Choose one of the group’s locations or add a new one, not both.");
  need(venueId || fresh, "Choose where you’ll cook this dinner, so everyone booked knows where to go.");
  if (!fresh) {
    need(g.venues.some(v => v.id === venueId), "That place isn’t one of this group’s cook locations. Choose another.", 404);
    return venueId ?? "";
  }
  need(g.venues.length < 30, "A group can have up to 30 locations. Choose one of them instead.");
  const previous = getCookLocation(g, m.userId);
  const venue = { ...fresh, id: uid(), by: m.userId };
  g.venues.push(venue);
  if (!previous) m.cookVenueId = null;
  return venue.id;
}
/**
 * Why a cooking night someone agreed to cover, for a night they owe, for pay or for a night owed to them, can't be given
 * up or handed on before it happens.
 */
function heldBy(g: GroupState, actor: string, c: CallIn | NightPay) {
  const name = (who: string | null) => g.members.find(m => m.userId === who)?.name ?? "a former member";
  const mine = actor === c.toUserId;
  const why = "turnId" in c ? (mine ? "for the night you owe them" : "for a night they owe")
    : c.owe ? (mine ? "for a night they’ll owe you" : "for a night owed to them") : "for pay";
  return mine
    ? `You agreed to cover ${name(c.byUserId)}’s cooking night here, ${why}, so it stays yours to cook. You can still edit it.`
    : `${name(c.toUserId)} agreed to cover ${name(c.byUserId)}’s cooking night here, ${why}, so it stays theirs to cook.`;
}

/* ---------- asking for an owed night back: covering the cook's cooking night ---------- */

const CALL_GONE = "That request isn’t there any more: it was cancelled, or its night or dinner changed.";
/**
 * Accepts `c`: its debtor takes over cooking its dinner, at their chosen location `venueId` (see cookInstead). Weekly
 * payments to the old cook stay theirs, as agreed. Refused, changing nothing, when the new cook's household and everyone
 * at the table wouldn't fit, or a payment already marked would change.
 */
function handOver(g: GroupState, actor: string, c: CallIn, venueId: string) {
  const t = owedTurns(g).find(x => x.id === c.turnId), d = g.dinners.find(x => x.id === c.mealId);
  need(t && d, CALL_GONE, 409);
  const problem = callProblem(g, t, d, today(g), c.id);
  need(!problem, problem);
  const cook = membership(g, c.toUserId);
  const by = g.members.find(m => m.userId === c.byUserId)?.name ?? "the cook";
  cookInstead(g, d, cook, venueId, actor === c.toUserId
    ? `Your household and everyone booked at the table wouldn’t fit its ${d.seats} seats. Ask ${by} to add seats, or decline.`
    : `${cook.name}’s household and everyone booked at the table wouldn’t fit its ${d.seats} seats. Add seats from Edit dinner first, or pick another night.`);
  c.status = "accepted";
  c.answeredAt = Date.now();
  // Payments themselves never change here, so the ones marked are checked against what's owed now.
  need(!changesTransfer(g, g), "A payment for that week is already marked sent or paid, and handing this dinner over would change it. Undo that mark first.");
}

/* ---------- someone cooking your night in your place, for pay or a night owed ---------- */

const PAY_GONE = "That offer isn’t there any more: it was cancelled, or its dinner changed.";
const STALE_NIGHT = "The group’s price changed since you looked. Look again before offering your night.";
/**
 * Accepts `p`: whoever takes it, the member asked or, for an offer to anyone, `actor`, takes over cooking its dinner at
 * `venueId` (see cookInstead). It stays its cook's cooking for its week, never the new cook's, and its cook owes them
 * the amount agreed, or, offered for a night owed, a night: chosen as theirs, from this dinner, and never cover for its
 * week (see OwedTurn.night), so they can ask for it once the dinner has happened. Weekly payments to its cook stay
 * theirs, as agreed. Refused, changing nothing, when the new cook's household and everyone at the table wouldn't fit, or
 * a payment already marked would change.
 */
function payOver(g: GroupState, actor: string, p: NightPay, venueId: string) {
  const d = g.dinners.find(x => x.id === p.mealId);
  need(d, PAY_GONE, 409);
  const to = p.toUserId ?? actor;
  const problem = payProblem(g, p.byUserId, d, to, today(g), p.id);
  need(!problem, problem);
  const cook = membership(g, to);
  const by = g.members.find(m => m.userId === p.byUserId)?.name ?? "the cook";
  cookInstead(g, d, cook, venueId, actor === to
    ? `Your household and everyone booked at the table wouldn’t fit its ${d.seats} seats. Ask ${by} to add seats, or ${p.toUserId ? "decline" : "leave it for someone else"}.`
    : `${cook.name}’s household and everyone booked at the table wouldn’t fit its ${d.seats} seats. Add seats from Edit dinner first, or ask someone else.`);
  p.toUserId = to;
  p.status = "accepted";
  p.answeredAt = Date.now();
  if (p.owe) {
    g.owedTurns = [...owedTurns(g), { id: uid(), userId: p.byUserId, week: monday(p.date), status: "pending", createdAt: Date.now(), toUserId: to, chosen: true, fromMealId: d.id, night: d.id }];
  }
  need(!changesTransfer(g, g), "A payment for that week is already marked sent or paid, and handing this dinner over would change it. Undo that mark first.");
}
/**
 * Cover chosen to keep your own plates as you give up a night that covered them: paid spots or owed nights to add, never
 * both, with `owedTo`, the cook you choose to owe (see owedChoice). Spots are never for a household taking part as a cook
 * (see canAddSpots). `weekPay`, one cook paid for your whole week, and `pay`, each dinner's cook paid separately, are what
 * older screens sent before paying covered your own night instead: both are refused, never taken on other terms.
 */
const keepCover = z.union([
  z.object({ week: date, spots: z.number().int().min(0).max(2), owed: z.number().int().min(0).max(2), owedTo: z.string().min(1).max(100).optional(), termsRevision: z.number().int().min(0).optional() }).strict(),
  z.object({ week: date, weekPay: weekPayInput }).strict(),
  z.object({ week: date, pay: z.array(z.object({ mealId: z.string().max(100), cookId: z.string().min(1).max(100), diners: z.number().int().min(1).max(2) }).strict()).max(14), cents: z.number().int().min(0).max(10000000) }).strict(),
]);
type KeepCover = z.infer<typeof keepCover>;
/**
 * Keeps `actor`'s own coming plates in the week of `d`, a night they just gave up, with the cover they chose: exactly
 * the paid spots or owed nights (to a cook they choose) coverGap finds missing once it's gone, nothing more. It only
 * adds, so what they already pay or owe stays as it was. A week that changed since they looked, another cook or any
 * other amount changes nothing.
 */
function keepPlates(g: GroupState, actor: string, d: Dinner, keep: KeepCover, now: string) {
  need(keep.week === monday(d.date), "Choose the week of the night you’re giving up.");
  if ("pay" in keep) throw new ChowError(NO_DINNER_PAY, 409);
  if ("weekPay" in keep) throw new ChowError(NO_WEEK_PAY, 409);
  releaseReturns(g);
  const gap = coverGap(g, actor, keep.week, now);
  need((keep.spots > 0) !== (keep.owed > 0), "Choose to take a spot or owe a night.");
  need(!keep.spots || canAddSpots(g.members.find(x => x.userId === actor)), cookSpots(g));
  need(!keep.owedTo || keep.owed > 0, "Choose who you’ll owe only when owing a night.");
  need(gap, STALE_COVER, 409);
  if (keep.owed && typeof gap.owed === "string") throw new ChowError(gap.owed);
  need(keep.spots ? keep.spots === gap.spots : keep.owed === gap.owed, STALE_COVER, 409);
  if (keep.spots) {
    checkSpotQuote(g, keep.termsRevision);
    const spots = (g.paidSpots[keep.week] ||= {});
    spots[actor] = (spots[actor] || 0) + keep.spots;
  } else {
    // Owed to the cook they chose from the week as it is without this night. Older screens choose nobody, and
    // it's owed to the cook of their first dinner that week (see nameCooks).
    g.owedTurns = [...owedTurns(g), ...newTurns(actor, keep.week, keep.owed, owedChoice(g, actor, keep.week, keep.owedTo))];
  }
}
/** The group just after `actor` gives up `mealId`, as that change finds it, or null when it isn't a coming night of theirs. */
function givenUp(g: GroupState, actor: string, mealId: string) {
  if (!g.dinners.some(x => x.id === mealId && x.cookId === actor)) return null;
  const next = currentGroup(g);
  const d = next.dinners.find(x => x.id === mealId);
  if (!d || d.cookId !== actor || d.date < today(g) || paidHere(next, d)) return null;
  needCook(next, d);
  releaseReturns(next);
  return { next, week: monday(d.date) };
}
/** What giving up `mealId` would leave its cook `actor` missing to keep their own plates that week (see coverGap), as that change finds it. */
export function giveUpGap(g: GroupState, actor: string, mealId: string) {
  const after = givenUp(g, actor, mealId);
  return after ? coverGap(after.next, actor, after.week, today(g)) : null;
}
/** A planned night nobody has given a menu for yet takes on new usual settings, while everyone booked still fits. */
function retime(g: GroupState, d: Dinner, c: CookPlan) {
  const plates = Object.values(d.rsvps);
  const table = (g.members.find(m => m.userId === d.cookId)?.diners.length ?? 0) + plates.filter(r => r.mode === "table").reduce((n, r) => n + r.dinerIds.length, 0);
  if ((c.allowTable || !plates.some(r => r.mode === "table")) && (c.allowPickup || !plates.some(r => r.mode === "pickup")) && c.seats >= table) {
    Object.assign(d, { time: c.time, pickupTime: c.pickupTime, allowTable: c.allowTable, allowPickup: c.allowPickup, seats: c.seats });
  }
}
/**
 * The group with usual weeks and ongoing spots rolled forward to today, exactly as the next change would save it, or
 * null when that changes nothing but the day it counts as rolled to. Groups where nobody has saved a usual week or an
 * ongoing spot are never touched.
 */
export function rollForward(g: GroupState): GroupState | null {
  const now = today(g);
  const { weekly, direct } = legacyOver(g, now);
  // Groups without a usual week or an ongoing spot are touched only to put away a payment whose week is over.
  if (!planning(g) && !weekly.length && !direct.length) return null;
  const next = structuredClone(g);
  bringUp(next, now);
  // The day it was rolled to, moving on alone, is bookkeeping: nothing anyone sees has changed.
  return JSON.stringify({ ...next, rolledOn: g.rolledOn }) === JSON.stringify(g) ? null : next;
}
/**
 * What keeps `userId` in the group for now, as leaving and being removed check it: coming dinners they cook, lines of
 * money with them on that aren't marked paid once their ongoing spot has let go of the weeks it can, and cooking nights
 * they still owe. All empty, and they can go. The screens show the same before asking.
 */
export function leaveBlockers(g: GroupState, userId: string, now = today(g)) {
  const view = currentGroup(g);
  const m = view.members.find(x => x.userId === userId);
  if (m) pauseSpot(view, m, now, true);
  return {
    cooking: view.dinners.filter(d => d.date >= now && d.cookId === userId).sort((a, b) => a.date.localeCompare(b.date)),
    transfers: ledgerWeeks(view).flatMap(w => ledger(view, w)).filter(l => (l.from === userId || l.to === userId) && !l.received),
    owed: pendingTurns(view, userId),
  };
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** Why a host can't simply remove `target` yet, in a sentence, or "" when nothing holds them (see leaveBlockers). */
export function stillHere(target: Member, b: ReturnType<typeof leaveBlockers>): string {
  const parts: string[] = [];
  if (b.cooking.length) parts.push(`still cooks ${plural(b.cooking.length, "coming night")}`);
  if (b.transfers.length) parts.push(`has ${plural(b.transfers.length, "payment")} not marked paid`);
  if (b.owed.length) parts.push(`owes ${plural(b.owed.length, "cooking night")}`);
  if (!parts.length) return "";
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  return `${target.name} ${list}. Settle that first, or remove them anyway: their nights wait for a replacement cook, money with them on it is marked paid by you, and owed nights are written off.`;
}
/** Why a host can't remove `target` anyway: `n` of the lines it would mark paid are the host's own debt to them. */
const ownDebt = (target: Member, n: number) =>
  `You owe ${target.name} on ${plural(n, "payment")} not marked paid. Pay it and have it marked received in Money first, or ask another host to remove them: nobody writes off their own debt.`;
/**
 * `target` goes "anyway" (see "member.remove"), from `g` as it stands today: the nights they cook wait for a
 * replacement cook with every booking kept (one only a usual week claimed just goes), asks to or from them just go,
 * owed nights are marked made up as written off by `actor`, and they leave as anyone leaves. Returns every line still
 * open with them on it as the group then stands, at what it comes to then, so a mark put on one sits on a line that
 * is really there: what writing off marks paid.
 */
function removeAnyway(g: GroupState, target: Member, actor: string, at: number): Payment[] {
  const userId = target.userId, now = today(g);
  for (const d of [...g.dinners]) {
    if (d.date < now || d.cookId !== userId) continue;
    if (onlyPlanned(d)) g.dinners = g.dinners.filter(x => x.id !== d.id);
    else needCook(g, d);
  }
  // Nothing waits on them any more: asks to cook in someone's place, or to cover a night they owe, just go.
  if (g.callIns) g.callIns = g.callIns.filter(c => c.status !== "pending" || (c.byUserId !== userId && c.toUserId !== userId));
  if (g.nightPays) g.nightPays = g.nightPays.filter(p => p.status !== "pending" || (p.byUserId !== userId && p.toUserId !== userId));
  for (const t of g.owedTurns ?? []) if (t.status === "pending" && t.userId === userId) Object.assign(t, { status: "fulfilled", fulfilledAt: at, confirmedBy: actor, writtenOff: { by: actor, at } });
  pauseSpot(g, target, now, true);
  dropMember(g, target, now);
  return ledgerWeeks(g).flatMap(w => ledger(g, w)).filter(x => (x.from === userId || x.to === userId) && !x.received);
}
/**
 * What `actor` owes `userId` that removing them anyway would mark paid: the host's own debt, which they can't write
 * off (see "member.remove"). Read off the group as it would stand once they're gone, as the server reads it: a coming
 * night they cook goes to a replacement cook, and what was owed them for it with it. The screens ask before offering.
 */
export function ownDebtOnRemoval(g: GroupState, actor: string, userId: string): Payment[] {
  const view = currentGroup(g);
  const target = view.members.find(x => x.userId === userId);
  return target ? removeAnyway(view, target, actor, Date.now()).filter(l => l.from === actor) : [];
}/**
 * `m` goes: their coming plates, dinner requests and spots in weeks still to come go with them. History stays, and so
 * does a spot in a week that has started or that a transfer already marked rests on (the rule pauseSpot keeps): that
 * money is owed or settled like any other, and Money goes on saying so. Taking such a spot away would leave marks
 * with no line under them, which every later change would then be refused for.
 */
function dropMember(g: GroupState, m: Member, now: string) {
  for (const d of g.dinners) if (d.date >= now) delete d.rsvps[m.userId];
  if (g.dinnerRequests) g.dinnerRequests = g.dinnerRequests.filter(r => r.userId !== m.userId);
  for (const week of Object.keys(g.paidSpots)) {
    if (week < monday(now) || !(m.userId in g.paidSpots[week]) || weekStarted(g, week, now)) continue;
    const spots = { ...g.paidSpots, [week]: { ...g.paidSpots[week] } };
    delete spots[week][m.userId];
    if (changesTransfer(g, { ...g, paidSpots: spots })) continue;
    g.paidSpots = spots;
  }
  g.members = g.members.filter(x => x.userId !== m.userId);
}
/** A coming dinner that exists only because a usual week claimed it: no menu yet, and nobody booked it by hand. */
const onlyPlanned = (d: Dinner) => !!d.planned && !d.menu && Object.values(d.rsvps).every(r => r.auto);
export function publicGroup(g: GroupState, actor?: string): GroupListing {
  const request = g.requests.find(r => r.userId === actor), requestStatus = request?.status;
  // Explicit projection: never return private address, IDs, food notes, invites, or chat.
  return {
    id: g.id, name: g.name, description: g.description, area: g.area, color: g.color,
    eligibility: g.eligibility, contributionRule: g.contributionRule, listed: g.listed,
    accepting: g.accepting, maxDiners: g.maxDiners, weeklyPrice: g.weeklyPrice,
    currency: g.currency, nights: g.nights,
    // Only an explicit host choice is shown; older groups stay "not set" rather than guessed.
    ...(g.foodStyle && (FOOD_STYLES as readonly string[]).includes(g.foodStyle) ? { foodStyle: g.foodStyle } : {}),
    // The clock its nights turn on, so screens outside the group read "tonight" as it does (see zoneOf).
    ...(g.timeZone ? { timeZone: g.timeZone } : {}),
    // A paid group cooking in California is a home kitchen there, told from its places as they are (see isCaHomeKitchen):
    // what its hosts posted of their permit, for anyone to read, `{}` with nothing posted yet. No other group has one.
    ...(isCaHomeKitchen(g) ? { homeKitchen: postedKitchen(g.homeKitchen) } : {}),
    // Who can ask to join as what now; older groups take both. Of anyone's own role, only your waiting request's.
    joiningRoles: joiningRoles(g),
    ...(requestStatus === "pending" && request?.joiningRole ? { requestRole: request.joiningRole } : {}),
    ...(requestStatus === "pending" && request?.spot ? { requestSpot: request.spot } : {}),
    memberCount: memberCount(g), householdCount: g.members.length,
    locations: [...new Map(g.venues.map(v => {
      const lat = Math.round(v.lat * 50) / 50, lng = Math.round(v.lng * 50) / 50;
      return [`${lat},${lng}`, { lat, lng, area: v.area }] as const;
    })).values()],
    relationship: g.members.some(m => m.userId === actor) ? "member" : requestStatus && requestStatus !== "accepted" ? requestStatus : "none",
  };
}
/**
 * What the groups table keeps as `g`'s listing (see db/schema.ts): while it's listed and open, its public projection
 * as anyone outside it sees it (see publicGroup), with when it began, to put listings in order; else null. Saved
 * listings stay as they were made until their group's next save, so a change to what publicGroup gives ships with a
 * migration setting `listing` back to null: each is then made again from its group the first time it's read.
 */
export function listingOf(g: GroupState): string | null {
  return g.listed && !g.closed ? JSON.stringify({ ...publicGroup(g), createdAt: g.createdAt }) : null;
}

/* ---------- how big a group's document can grow ---------- */

/** The size (UTF-8 bytes of its JSON) past which a group takes on nothing new, only changes that wind it down. */
export const GROWTH_CAP = 750_000;
/** The size no change takes a group past, those included: well inside what one row holds. */
export const SIZE_CAP = 950_000;
/**
 * Whether `action`, taking `before` to `after` with `input`, settles up or winds the group down: marking a payment or
 * taking a mark back, making up an owed night, letting a household go, closing, taking the group off the map or closing
 * it to requests, answering or withdrawing a request, or calling off a dinner, a booking, a day asked for, a usual week,
 * a paid spot or an ask to cover a night. A full group can always do these (see sizeProblem), so it's never stuck.
 */
export function windsDown(before: GroupState, after: GroupState, action: string, input: Input): boolean {
  switch (action) {
    case "payment.sent": case "payment.received": case "payment.settle": case "turn.settle": case "turn.confirm":
    case "member.remove": case "group.leave": case "group.close": case "request.decline": case "request.withdraw":
    case "meal.remove": case "day.withdraw": case "call.cancel": case "call.decline": case "night.cancel": case "night.decline":
      return true;
    case "rsvp.set": return input.mode === "skip";
    case "plan.save": return input.cook === null && input.join === null;
    case "plan.skipWeek": return input.skip === true;
    case "member.spot": return input.spot === null;
    case "group.update":
      // Off the map or closed to requests, and nothing else about it changed.
      return (Object.keys(settings.shape) as (keyof typeof settings.shape)[]).every(k => (k === "listed" || k === "accepting")
        ? !after[k] || after[k] === before[k] : JSON.stringify(after[k]) === JSON.stringify(before[k]));
    default: return false;
  }
}
/**
 * Why `after` can't be saved for its size, `bytes` (see GROWTH_CAP), or "" when it can: under GROWTH_CAP anything is,
 * and up to SIZE_CAP a change that winds the group down (see windsDown).
 */
export function sizeProblem(before: GroupState, after: GroupState, action: string, input: Input, bytes: number): string {
  if (bytes < GROWTH_CAP || (bytes <= SIZE_CAP && windsDown(before, after, action, input))) return "";
  return "This group’s history is full, so it can’t take on anything new. It can still settle up, let households go and close: start a fresh group for new dinners.";
}

/** The group as it stands today, before anyone's next change saves it: see bringUp. */
export function currentGroup(g: GroupState): GroupState {
  const next = structuredClone(g);
  bringUp(next, today(g));
  return next;
}
export function privateGroup(g: GroupState, actor: string) {
  const m = membership(g, actor);
  const view = currentGroup(g);
  // A call-in is between its two people until it's accepted; then everyone sees who cooks, and why.
  const calls = view.callIns ? { callIns: view.callIns.filter(c => c.status === "accepted" || c.byUserId === actor || c.toUserId === actor) } : {};
  // So is an ask to cook a night for pay. An offer to anyone is everyone's to take.
  const pays = view.nightPays ? { nightPays: view.nightPays.filter(p => p.status === "accepted" || p.toUserId === null || p.byUserId === actor || p.toUserId === actor) } : {};
  // Whether an ongoing spot was started while it needed the owner's chow host is its own household's to know (see
  // OngoingSpot.plusplus): what paused a spot is between its household and the group's owner. The mark of the chow
  // Plus there was before means nothing now, and is shown to nobody.
  const members = view.members.map(x => (x.spot && (x.spot.plus || (x.spot.plusplus && x.userId !== actor)) ? { ...x, spot: unmarked(x.spot, x.userId === actor) } : x));
  return { ...view, ...calls, ...pays, members, requests: host(m) ? view.requests : [], inviteCode: host(m) ? view.inviteCode : "" };
}
function unmarked(spot: OngoingSpot, own: boolean): OngoingSpot {
  const shown = { ...spot };
  delete shown.plus;
  if (!own) delete shown.plusplus;
  return shown;
}
export function createGroup(actor: string, p: Profile, input: unknown): GroupState {
  const v = settings.extend({ venue: venueSchema }).parse(input);
  need(fits(v, p.diners.length), "This group type must include your household.");
  const { venue, homeKitchen: kitchen, ...s } = v;
  const venueId = uid();
  // The owner's own joining role starts unchosen, like anyone's, until they choose it from People.
  const g: GroupState = { ...s, id: uid(), ownerId: actor, inviteCode: uid().replaceAll("-", ""), venues: [{ ...venue, id: venueId, by: actor }],
    members: [{ ...p, userId: actor, role: "owner", joinedAt: Date.now(), cookVenueId: venueId }], requests: [], dinners: [], chat: [], paidSpots: {}, payments: [], createdAt: Date.now() };
  checkRoles(g);
  if (kitchen) postKitchen(g, kitchen, g.createdAt);
  noCatering(g, g.name, g.description, g.homeKitchen?.business);
  return g;
}
type Input = Record<string, unknown>;
export function changeGroup(original: GroupState, actor: string, profile: Profile, action: string, input: Input, applicant?: Profile): GroupState {
  need(!original.closed, "This group has closed.", 410);
  const g = structuredClone(original);
  dropAnswered(g, Date.now());
  // Every change starts from the usual weeks as they stand today, as everyone sees them.
  bringUp(g, today(g));
  const str = (k: string) => z.string().max(100).parse(input[k]);
  const m = g.members.find(m => m.userId === actor);
  const isHost = !!m && host(m);
  // Set only when the actor gives up a night they cook, in this change, and it waits for a replacement cook.
  let own = false;
  if (action === "group.request") {
    need(!m, "You already belong to this group.");
    need(g.listed || input.inviteCode === g.inviteCode, "Use a valid invite for this private group.", 403);
    need(g.accepting, "This group is not accepting requests.");
    need(fits(g, profile.diners.length), "This group's singles/couples rule does not fit your household.");
    need(memberCount(g) + profile.diners.length <= g.maxDiners, "There isn't room for your whole household yet.");
    // Cook or Paid spot, as they chose it, and only one the group takes. Older screens choose neither: let in only where
    // the group takes both, and left unchosen until they choose themselves (see "member.joining").
    const joining = joiningRole.optional().parse(input.joiningRole);
    const problem = roleProblem(g, joining);
    need(!problem, problem);
    // A paid spot is asked for on exactly the terms shown, for their whole household at the group's price now, and
    // approval holds to them. Nothing else has terms to agree.
    const spot = joining === "paid" ? spotInput.optional().parse(input.spot) : undefined;
    need(joining === "paid" ? spot : input.spot === undefined, joining === "paid" ? "Look at the paid spot’s price before asking." : "Only a paid spot has a price to agree.");
    const shown = { diners: profile.diners.length, cents: g.weeklyPrice, currency: g.currency };
    need(!spot || sameTerms(spot, shown), STALE_SPOT, 409);
    g.requests = g.requests.filter(r => r.userId !== actor);
    need(g.requests.filter(r => r.status === "pending").length < 200, "The host needs to review existing requests first.");
    g.requests.push({ userId: actor, name: profile.name, diners: profile.diners, message: text(500).parse(input.message || ""), status: "pending", at: Date.now(),
      ...(joining ? { joiningRole: joining } : {}), ...(spot ? { spot } : {}) });
    return g;
  }
  if (action === "request.withdraw") {
    const r = g.requests.find(r => r.userId === actor && r.status === "pending");
    need(r, "There is no pending request.");
    r.status = "withdrawn"; r.answeredAt = Date.now(); return g;
  }
  need(m, "Only accepted members can do this.", 403);
  if (action === "member.joining") {
    // Your own way of taking part, and only ever yours: nobody signs anyone else up for paid spots, hosts included.
    // Switching goes to a role the group takes now; the one you have stays yours whatever it takes. Switching to a paid
    // spot starts your ongoing spot on the terms shown, from the week you chose; switching to cooking pauses it. Your
    // usual week, dinners you cook, owed nights and payments stay as they are: you still pick your cooking nights.
    need(input.userId === undefined || input.userId === actor, "Only they can choose how they take part.", 403);
    const joining = joiningRole.parse(input.joiningRole);
    if (joining !== m.joiningRole) {
      const problem = roleProblem(g, joining);
      need(!problem, problem);
      m.joiningRole = joining;
      if (joining === "paid") startSpot(g, m, spotInput.parse(input.spot), date.parse(input.from), today(g));
      else if (m.spot && !m.spot.paused) pauseSpot(g, m, today(g));
    } else need(input.spot === undefined, joining === "paid" ? "You already take part with a paid spot. Pause or resume it from People." : "You already take part as a cook.");
  } else if (action === "member.spot") {
    // Pause your ongoing spot (`spot: null`), or resume it on the terms shown, from the week you chose. Only ever your own.
    need(input.userId === undefined || input.userId === actor, "Only they can start or pause their own paid spot.", 403);
    const terms = spotInput.nullable().parse(input.spot);
    if (terms) {
      need(m.joiningRole === "paid", "Choose to take part with a paid spot first.");
      // One going on terms the group has since changed adds no more weeks (see spotWeek) until they carry on at the terms
      // now. Weeks it already covers keep the terms they were agreed on.
      need(!m.spot || m.spot.paused || !sameTerms(m.spot, spotTerms(g, actor)!), "Your paid spot is already going.");
      startSpot(g, m, terms, date.parse(input.from), today(g));
    } else {
      need(m.spot && !m.spot.paused, "Your paid spot is already paused.");
      pauseSpot(g, m, today(g));
    }
  } else if (action === "group.update") {
    need(isHost, "Only hosts can change the group.", 403);
    const { homeKitchen: kitchen, ...patch } = settings.partial().parse(input);
    // A new price or new dinner nights apply from now on, this week included. Everything already agreed keeps the ones
    // it was agreed on first (see keepTerms), so no booking, payment or mark changes with them.
    if ((patch.weeklyPrice !== undefined && patch.weeklyPrice !== g.weeklyPrice) || (patch.nights && !sameNights(patch.nights, g.nights))
      || (patch.currency !== undefined && patch.currency !== g.currency)) {
      keepTerms(g);
      g.termsRevision = (g.termsRevision ?? 0) + 1;
    }
    Object.assign(g, patch);
    // A home kitchen's permit goes up, changes or comes down as sent, on the price as it now is. And nothing a host
    // just wrote, or a price that just made the group a paid one, leaves a California home kitchen called "catering".
    if (kitchen !== undefined) postKitchen(g, kitchen, Date.now());
    if (kitchen !== undefined || patch.name !== undefined || patch.description !== undefined || patch.weeklyPrice !== undefined) noCatering(g, g.name, g.description, g.homeKitchen?.business);
    // Taken off the map by whoever runs chow (see GroupState.mapHold): it stays off, whatever its hosts choose, until they lift that.
    need(!g.listed || !g.mapHold, "chow has taken this group off the map, so it can’t go back on for now. It still works by invite link.");
    need(g.members.every(x => fits(g, x.diners.length)), "The group type must include every current household.");
    need(memberCount(g) <= g.maxDiners, "Capacity cannot be below current diner count.");
    checkRoles(g);
    const rules = ["contributionRule", "currency"] as const;
    if (rules.some(k => original[k] !== g[k])) {
      // What every week's cover and every amount mean, so fixed after the first commitment. Owed nights count as
      // commitments too: their meaning depends on the contribution rule. So do ongoing paid spots, agreed in the currency.
      need(g.dinners.length === 0 && Object.values(g.paidSpots).every(v => Object.values(v).every(n => !n)) && owedTurns(g).length === 0 && weekPays(g).length === 0 && nightPays(g).length === 0 && !spotsOn(original), "How cooking counts and the currency are fixed after the first commitment. Start a new group for different ones.");
    }
  } else if (action === "group.invite") {
    need(isHost, "Only hosts can replace the invite.", 403); g.inviteCode = uid().replaceAll("-", "");
  } else if (action === "request.approve" || action === "request.decline") {
    need(isHost, "Only hosts can review requests.", 403);
    const userId = str("userId"), r = g.requests.find(r => r.userId === userId && r.status === "pending");
    need(r, "This request has already been handled.");
    if (action === "request.approve") {
      need(applicant, "This person's profile is unavailable.");
      need(!g.members.some(x => x.userId === userId), "They are already a member.");
      need(g.accepting && fits(g, applicant.diners.length), "The group is closed or the household no longer fits.");
      need(memberCount(g) + applicant.diners.length <= g.maxDiners, "There isn't room for both diners. No places were reserved.");
      // The request as the host saw it, when their screen says (older screens don't): asked again since, it's looked at again.
      const seen = z.object({ at: z.number(), joiningRole: joiningRole.nullable() }).strict().optional().parse(input.seen);
      need(!seen || (seen.at === r.at && seen.joiningRole === (r.joiningRole ?? null)), `${r.name} changed their request since you looked. Look again before approving.`, 409);
      // In exactly as they asked, while the group takes it: a cook, a paid spot, or, asked before roles or from older
      // screens, unchosen. A request the group no longer takes waits as it is, for the host to decline or take it again.
      const joining = r.joiningRole;
      need(!roleProblem(g, joining), joining
        ? `${r.name} asked to join ${roleAs(g, joining)}, and this group takes ${rolesNoun(g)} now. Take ${roleNoun(g, joining)} too in settings to approve, or decline.`
        : `${r.name} asked before choosing Cook or Paid spot, and this group takes ${rolesNoun(g)} now. They can withdraw and ask again, or take both in settings to approve.`);
      // A paid spot only ever on the terms they asked for: the price and household they were shown are still the group's
      // and theirs, or nobody is let in on terms they didn't see. Their ongoing spot starts the next complete week.
      const asked = joining === "paid" ? r.spot : undefined;
      need(joining !== "paid" || (asked && sameTerms(asked, { diners: applicant.diners.length, cents: g.weeklyPrice, currency: g.currency })),
        `${r.name} asked for a paid spot at a price or for a household that has changed since. They can withdraw and ask again on the terms now, or you can decline.`, 409);
      g.members.push({ ...applicant, userId, role: "member", joinedAt: Date.now(), ...(joining ? { joiningRole: joining } : {}),
        ...(asked ? { spot: { ...asked, from: nextWeek(today(g)), at: Date.now() } } : {}) });
      r.status = "accepted";
    } else r.status = "declined";
    r.answeredAt = Date.now();
  } else if (action === "member.role") {
    need(m.role === "owner", "Only the owner can change hosts.", 403);
    const target = membership(g, str("userId"));
    need(target.role !== "owner", "The owner role cannot be changed.");
    target.role = z.enum(["host", "member"]).parse(input.role);
  } else if (action === "group.leave") {
    need(m.role !== "owner", "The group owner must stay. Hand the group over to a host, or close it, first.");
    const blockers = leaveBlockers(g, actor);
    need(!blockers.cooking.length, m.plan?.cook
      ? "Stop your usual cooking night, then hand over the nights still planned, before leaving."
      : "Arrange your upcoming cooking turns before leaving.");
    // Leaving ends an ongoing spot: its spots go from coming weeks, but a week that has started or a payment already
    // marked keeps them, to be settled like any other.
    pauseSpot(g, m, today(g), true);
    need(!blockers.transfers.length, "Settle outstanding transfers before leaving.");
    need(!blockers.owed.length, "Make up your owed cooking nights before leaving. An owed night for a week that hasn’t started can be removed from that week instead.");
    dropMember(g, m, today(g));
  } else if (action === "member.remove") {
    // A host removes a household, with the same checks as leaving. `writeOff` is the host's way past them: the nights
    // they cook wait for a replacement cook with every booking kept (one only a usual week claimed just goes), owed
    // nights are marked made up as written off, and every unsettled line with them on it is marked paid, by the host.
    need(isHost, "Only hosts can remove a household.", 403);
    const userId = str("userId");
    need(userId !== actor, "Leave the group from People instead.");
    const target = membership(g, userId);
    need(target.role !== "owner", "The owner can’t be removed. They can hand the group over first.");
    need(m.role === "owner" || target.role !== "host", "Only the owner can remove a host.", 403);
    const writeOff = z.boolean().optional().parse(input.writeOff) === true;
    if (!writeOff) {
      const blockers = leaveBlockers(g, userId);
      need(!stillHere(target, blockers), stillHere(target, blockers));
      pauseSpot(g, target, today(g), true);
      dropMember(g, target, today(g));
    } else {
      // Every line still open with them on it is marked paid, by the host. Never by a host who owes them on one of
      // those lines: nobody marks their own debt paid. They settle it first, or another host does the removing.
      const at = Date.now();
      const open = removeAnyway(g, target, actor, at);
      const mine = open.filter(x => x.from === actor);
      need(!mine.length, ownDebt(target, mine.length));
      for (const l of open) {
        g.payments = [...g.payments.filter(p => p.key !== l.key), { ...l, sent: true, received: true, writtenOff: { by: actor, at } }];
      }
    }
  } else if (action === "group.transfer") {
    // The owner hands the group to one of its hosts, and becomes a host, so they can leave like anyone.
    need(m.role === "owner", "Only the owner can hand the group over.", 403);
    const target = membership(g, str("userId"));
    need(target.userId !== actor, "You already own this group.");
    need(target.role === "host", "Make them a host first, then hand the group over.");
    target.role = "owner";
    m.role = "host";
    g.ownerId = target.userId;
  } else if (action === "group.close") {
    // Off the map and out of everyone's list, with nothing changed again: once every dinner has happened, Money is
    // settled and no cooking night is still owed. Nights only a usual week claimed just go; requests still waiting are
    // declined.
    need(m.role === "owner", "Only the owner can close the group.", 403);
    // Usual weeks and ongoing spots stop: nothing is claimed or covered in a group that's closing.
    for (const x of g.members) { delete x.plan; pauseSpot(g, x, today(g), true); }
    g.dinners = g.dinners.filter(d => d.date < today(g) || !onlyPlanned(d));
    need(!g.dinners.some(d => d.date >= today(g)), "Dinners are still coming up. Close the group once they’ve happened, or once their cooks have given them up.");
    need(!ledgerWeeks(g).some(w => ledger(g, w).some(l => !l.received)), "Settle what’s owed in Money first. Then the group can close.");
    // So are owed cooking nights, like money: made up, or written off by removing their household anyway.
    const owed = owedTurns(g).filter(t => t.status === "pending" && g.members.some(x => x.userId === t.userId));
    need(!owed.length, `${plural(owed.length, "owed cooking night")} ${owed.length === 1 ? "is" : "are"} still to be made up. Make ${owed.length === 1 ? "it" : "them"} up first, or remove that household anyway to write ${owed.length === 1 ? "it" : "them"} off. Then the group can close.`);
    for (const r of g.requests) if (r.status === "pending") Object.assign(r, { status: "declined", answeredAt: Date.now() });
    g.closed = { at: Date.now(), by: actor };
    g.listed = false;
    g.accepting = false;
  } else if (action === "venue.add") {
    need(g.venues.length < 30, "A group can have up to 30 locations.");
    const makeDefault = z.boolean().optional().parse(input.makeDefault);
    const previous = getCookLocation(g, actor);
    const venue = { ...venueSchema.parse(input), id: uid(), by: actor };
    g.venues.push(venue);
    if (makeDefault === true || (makeDefault === undefined && !previous)) m.cookVenueId = venue.id;
    else if (!previous && makeDefault === false) m.cookVenueId = null;
  } else if (action === "venue.default") {
    need(input.userId === undefined || input.userId === actor, "Choose only your own cook location.", 403);
    const venueId = str("venueId");
    need(g.venues.some(v => v.id === venueId), "Choose a cook location in this group.", 404);
    m.cookVenueId = venueId;
  } else if (action === "venue.remove") {
    const v = g.venues.find(v => v.id === str("venueId"));
    need(v, "Location not found.", 404); need(isHost || v.by === actor, "Only this location's creator or a host can remove it.", 403);
    need(g.venues.length > 1, "Keep at least one group location.");
    need(!g.dinners.some(d => d.venueId === v.id && d.date >= today(g)), "An upcoming dinner uses this location.");
    g.venues = g.venues.filter(x => x.id !== v.id);
    for (const member of g.members) if (member.cookVenueId === v.id) delete member.cookVenueId;
  } else if (action === "meal.save") {
    const v = mealInput.parse(input);
    need(v.date >= today(g), "Past dinners cannot be changed.");
    noCatering(g, v.menu, v.note);
    const existing = v.id ? g.dinners.find(d => d.id === v.id) : undefined;
    // A night that stops being one of the group's takes nothing new, but a dinner already claimed on it stays its cook's
    // to edit, and a day people were already waiting for a cook on can still be cooked for them.
    need(g.nights.includes(weekdayOf(v.date)) || existing?.date === v.date || waitingOn(g, v.date).length > 0, "Choose a configured cooking night.");
    need(v.allowTable || v.allowPickup, "Offer eating together, pickup, or both.");
    if (v.id) need(existing, "Dinner not found.", 404);
    // A dinner waiting for a replacement cook is only ever taken over, explicitly (see "meal.accept"): never edited into
    // someone's cooking, hosts included, nor claimed again as if it were an open night.
    const waits = g.dinners.find(d => d.date === v.date && needsCook(d));
    need(!waits, "This night needs a replacement cook: its dinner and bookings are waiting for one. Take it over from the night itself.", 409);
    if (existing) { need(existing.date >= today(g), "Past dinners cannot be changed."); need(existing.cookId === actor || isHost, "Only the cook or a host can edit this dinner.", 403); need(existing.date === v.date, "Keep the existing date, or remove this dinner first."); }
    const venueId = v.venueId || existing?.venueId || getCookLocation(g, actor)?.id;
    need(venueId && g.venues.some(x => x.id === venueId), "Choose or add your cook location before claiming this dinner.");
    need(!g.dinners.some(d => d.date === v.date && d.id !== existing?.id), "Someone has already claimed this night.");
    // Editing a regular night's dinner, menu included, keeps it that household's usual night.
    const { recipe: sent, ...fields } = v;
    const d: Dinner = { ...fields, venueId, id: existing?.id || uid(), cookId: existing?.cookId || actor, swapRequested: existing?.swapRequested || false, rsvps: existing?.rsvps || {}, ...(existing?.planned ? { planned: true as const } : {}) };
    const recipe = dinnerRecipe(sent, v.menu, v.ingredients, existing);
    if (recipe) d.recipe = recipe;
    // Claiming a night people asked for books them in exactly as they asked, so the checks below cover them too.
    // The cook's own request is simply replaced by cooking it.
    const asked = existing ? [] : waitingOn(g, d.date);
    for (const r of asked) if (r.userId !== d.cookId) d.rsvps[r.userId] = { mode: r.mode, dinerIds: r.dinerIds };
    if (asked.length) g.dinnerRequests = dinnerRequests(g).filter(r => r.date !== d.date);
    const cook = membership(g, d.cookId);
    const occupied = cook.diners.length + Object.values(d.rsvps).filter(r => r.mode === "table").reduce((n, r) => n + r.dinerIds.length, 0);
    need(d.seats >= occupied, asked.length ? "Seats must cover your household and everyone waiting to eat together." : "Seats must cover the cook household and confirmed diners.");
    need(!Object.values(d.rsvps).some(r => (r.mode === "table" && !d.allowTable) || (r.mode === "pickup" && !d.allowPickup)), asked.length ? "Someone waiting for this night asked for that option. Keep it available." : "A confirmed diner uses that option. Keep it available.");
    g.dinners = [...g.dinners.filter(x => x.id !== d.id), d];
  } else if (action === "meal.accept") {
    // Taking over a dinner its cook gave up: any member may, only for themselves, and only while it still waits for a
    // replacement cook as their screen showed it (`asked`: when it was given up), so exactly one cook ever takes it. They
    // cook it with the menu and the place they choose, for everyone booked: every booking stays exactly as it is, and
    // their own goes, as their household is counted as the cook's. Times, ways of eating and seats are theirs to review,
    // never so that anyone booked loses their seat or way of eating.
    const v = mealInput.extend({ id: z.string().min(1).max(100), asked: z.number().optional() }).parse(input);
    const d = g.dinners.find(x => x.id === v.id);
    // One whose night has passed is already gone (see tidyDays).
    need(d && d.replacing && (v.asked === undefined || v.asked === d.replacing.at), NOT_REPLACING, 409);
    need(v.date === d.date, "Keep its date: everyone booked is booked for that night.");
    noCatering(g, v.menu, v.note);
    need(v.allowTable || v.allowPickup, "Offer eating together, pickup, or both.");
    need(v.venueId && g.venues.some(x => x.id === v.venueId), "Choose where you’ll cook it, so everyone booked knows where to go.");
    const rsvps = { ...d.rsvps };
    delete rsvps[actor];
    const table = m.diners.length + Object.values(rsvps).filter(r => r.mode === "table").reduce((n, r) => n + r.dinerIds.length, 0);
    need(v.seats >= table, `Your household and everyone booked at the table need ${table} seats. Add seats to take it over.`);
    need(!Object.values(rsvps).some(r => (r.mode === "table" && !v.allowTable) || (r.mode === "pickup" && !v.allowPickup)), "Someone booked uses that option. Keep it available.");
    Object.assign(d, { menu: v.menu, ingredients: v.ingredients, allergens: v.allergens, note: v.note, venueId: v.venueId, time: v.time, pickupTime: v.pickupTime,
      allowTable: v.allowTable, allowPickup: v.allowPickup, seats: v.seats, cookId: actor, rsvps, swapRequested: false });
    delete d.replacing;
    // Taking it over starts a fresh recipe: the previous cook's is never kept, only one planned for this menu here.
    delete d.recipe;
    const recipe = dinnerRecipe(v.recipe, v.menu, v.ingredients);
    if (recipe) d.recipe = recipe;
    // Payments themselves never change here, so the ones marked are checked against what's owed now.
    need(!changesTransfer(g, g), "A payment for that week is already marked sent or paid, and taking this dinner over would change it. Undo that mark in Money first.");
  } else if (["meal.remove", "meal.swap", "meal.take", "rsvp.set"].includes(action)) {
    const d = g.dinners.find(d => d.id === str("mealId"));
    need(d, "Dinner not found.", 404); need(d.date >= today(g), "Past dinners cannot be changed.");
    // A cooking night someone agreed to cover for another, for a night they owe or for pay, stays theirs until it has happened.
    const held = calledMeals(g).get(d.id) ?? paidMeals(g).get(d.id);
    if (action === "meal.remove") {
      // Sent again, or from a screen that hadn't caught up: it's given up already, and never removed by its old cook.
      need(d.replacing?.from !== actor, "You’ve already given this up: it’s waiting for a replacement cook. Anyone in the group can take it over, you included.", 409);
      need(d.cookId === actor || isHost, "Only the cook or host can release a dinner.", 403);
      if (held) throw new ChowError(heldBy(g, actor, held));
      // Paying or owing to keep plates is the cook's own choice, never a host's for them.
      need(input.replace === undefined || d.cookId === actor, "Only the cook can choose to pay or owe for their own plates.", 403);
      const keep = z.object({ replace: keepCover.optional() }).parse(input).replace;
      // Its cook giving it up is off it at once, and it waits for a replacement cook with everyone's bookings (see
      // needCook). A host removing someone else's dinner, or one waiting for a replacement, takes it off (see giveUp).
      // Either way a regular night is skipped that week only.
      own = d.cookId === actor;
      if (own) needCook(g, d); else giveUp(g, d);
      if (keep) keepPlates(g, actor, d, keep, today(g));
    } else if (action === "meal.swap") {
      need(d.cookId === actor, "Only the cook can request a swap.", 403);
      if (held) throw new ChowError(heldBy(g, actor, held));
      const requested = z.boolean().parse(input.requested);
      // One request to cover a night at a time: a swap, or paying someone to cook it (see payProblem).
      need(!requested || !nightPays(g).some(p => p.mealId === d.id && p.status === "pending"), "You’ve offered this night for someone to cook in your place. Cancel that offer first, then ask for a swap.");
      d.swapRequested = requested;
    } else if (action === "meal.take") {
      need(d.swapRequested && d.cookId !== actor, "This cooking turn is not available.");
      if (held) throw new ChowError(heldBy(g, actor, held));
      need(input.replace === undefined, "Only the cook can choose to pay or owe for their own plates.", 403);
      need(d.seats >= m.diners.length, "There are not enough seats for your household.");
      // A regular night handed over is skipped that week for its old cook, and is an ordinary dinner for the new one.
      skipFor(g, d);
      d.cookId = actor; d.swapRequested = false; d.rsvps = {}; delete d.planned;
      // The previous cook's recipe isn't theirs to keep: the new cook plans their own (see meal.save).
      delete d.recipe;
    } else {
      need(d.cookId !== actor, "The cook household is already counted.");
      const mode = z.enum(["table", "pickup", "skip"]).parse(input.mode);
      const dinerIds = z.array(z.string()).max(2).parse(input.dinerIds);
      need(new Set(dinerIds).size === dinerIds.length && dinerIds.every(id => m.diners.some(x => x.id === id)), "Select your own diners.");
      need(mode === "skip" ? !dinerIds.length : dinerIds.length > 0, "Choose at least one diner, or skip.");
      need(mode !== "table" || d.allowTable, "Eating together is not available.");
      need(mode !== "pickup" || d.allowPickup, "Pickup is not available.");
      // Waiting for a replacement cook, bookings there can change or be skipped as ever, but nobody new books.
      need(!needsCook(d) || mode === "skip" || (!!d.rsvps[actor] && d.rsvps[actor].mode !== "skip"), NO_COOK_YET);
      // A return dinner booked free before covering a cooking night was the only way to repay one stays free while it's
      // booked, whichever way they eat; skipping it lets it go for good (see releaseReturns). No new one is ever made.
      const free = mode !== "skip" && returnMeals(g).get(d.id)?.toUserId === actor;
      need(!z.boolean().optional().parse(input.owedBack) || free || mode === "skip", NO_FREE_RETURN, 409);
      // Paying one dinner's cook separately, or this dinner's cook for the whole week, is what older screens offered:
      // refused, never taken on other terms. Paying now covers your own cooking night (see NightPay).
      need(input.pay === undefined, NO_DINNER_PAY, 409);
      need(input.weekPay === undefined, NO_WEEK_PAY, 409);
      // A household taking part as a cook books on its role alone, whether or not it cooks that week (see needsCover).
      const plate: Dinner = { ...d, rsvps: { ...d.rsvps, [actor]: { mode, dinerIds } } };
      const short = mode === "skip" || free || !needsCover(m) ? 0 : dinerIds.length - coverage(g, actor, monday(d.date)) - paidPlates(g, actor, plate);
      need(short <= 0, canAddSpots(m) ? "Cook, add paid spots or owe a night for these diners first." : "Cook or owe a night for these diners first.");
      if (mode === "table") {
        const occupied = cookSeats(g, d) + Object.entries(d.rsvps).filter(([who, r]) => who !== actor && r.mode === "table").reduce((n, [, r]) => n + r.dinerIds.length, 0);
        need(occupied + dinerIds.length <= d.seats, "There aren't enough seats for everyone selected. No partial booking was made.");
      }
      d.rsvps[actor] = { mode, dinerIds };
    }
  } else if (action === "week.spots" || action === "week.cover") {
    // One atomic edit of a week's paid spots, owed nights and any payment to one cook saved before. "week.spots" is the
    // older paid-only form.
    const week = date.parse(input.week);
    need(monday(week) === week && week >= monday(today(g)), "Choose this week or a future week.");
    const n = m.diners.length, household = g.contributionRule === "household";
    const mine = owedIn(g, actor, week);
    const fulfilled = mine.filter(t => t.status === "fulfilled").length;
    const oldSpots = g.paidSpots[week]?.[actor] || 0, oldOwed = mine.length;
    const spots = z.number().int().min(0).max(n).parse(action === "week.spots" ? input.count : input.spots);
    if (spots > oldSpots) checkSpotQuote(g, input.termsRevision);
    const owed = action === "week.spots" ? oldOwed : z.number().int().min(0).max(household ? 1 : n).parse(input.owed);
    // A cook's spots saved here can stay or go, under the guards below, but never grow (see canAddSpots).
    need(spots <= oldSpots || canAddSpots(m), cookSpots(g));
    // The cook any night added here is owed to: one of that week's cooks, checked as it stands now.
    const owedTo = action === "week.cover" ? owedChoice(g, actor, week, input.owedTo) : undefined;
    const started = g.dinners.some(d => monday(d.date) === week && d.date < today(g));
    // A payment to one cook for the week, saved before paying covered your own night instead: kept as it is, or, `null`,
    // stopped, only ever as it was shown (`was`), while it's unmarked (see checkLedger) and the week hasn't started. No
    // new one is made, nor one moved to another cook or raised (see WeekPay). Screens without weekly payments leave it
    // out, and one already there stays as it is.
    const pay = action === "week.cover" && input.weekPay !== undefined ? weekPayInput.nullable().parse(input.weekPay) : undefined;
    const was = z.object({ toUserId: z.string().max(100), cents: z.number().int() }).strict().optional().parse(action === "week.cover" ? input.was : undefined);
    const oldPay = weekPayOf(g, actor, week);
    const keepPay = !!oldPay && !!pay && pay.toUserId === oldPay.toUserId && pay.basis === oldPay.basis && pay.diners === oldPay.diners && pay.cents === oldPay.cents;
    if (pay !== undefined) {
      need(oldPay ? !!was && was.toUserId === oldPay.toUserId && was.cents === oldPay.cents : !was, STALE_WEEK, 409);
      need(pay === null || keepPay, NO_WEEK_PAY, 409);
      if (oldPay && pay === null) {
        need(!started, "This week has started, so its payment to the cook stays as agreed: it can’t stop now.");
        g.weekPays = weekPays(g).filter(p => p !== oldPay);
      }
    } else need(!was, STALE_WEEK, 409);
    const credits = cookCredit(g, actor, week) + weekCredit(g, actor, week);
    if (spots > oldSpots || owed > oldOwed) {
      need(credits + spots + turnCredit(g.contributionRule, n, owed) <= n, credits
        ? (cookCredit(g, actor, week) ? "Your cooking turns already cover those diners." : "Your payment to the cook already covers those diners this week.")
        : "Choose a paid spot or an owed night for each person, not both.");
    }
    need(owed >= fulfilled, "Owed nights that were made up stay on record.");
    need(spots >= oldSpots || !started, "A paid week has started; spots cannot be reduced after a dinner.");
    need(owed >= oldOwed || !started, "This week has started, so an owed night can’t be dropped.");
    // Nights owed for a picked day are dropped last, so a request keeps its cook while it can.
    const pending = mine.filter(t => t.status === "pending").sort((a, b) => Number(!a.date) - Number(!b.date) || a.createdAt - b.createdAt);
    if (spots !== oldSpots || g.paidSpots[week]?.[actor] !== undefined) (g.paidSpots[week] ||= {})[actor] = spots;
    if (owed !== oldOwed) {
      // Drop the newest pending nights first; made-up history is never removed.
      const drop = new Set(pending.slice(pending.length - Math.max(0, oldOwed - owed)).map(t => t.id));
      // New nights are owed to the cook they chose, never someone their bookings suggest. Older screens choose nobody,
      // and theirs aren't owed to anyone until a dinner that week is booked (see nameCooks).
      g.owedTurns = [...owedTurns(g).filter(t => !drop.has(t.id)), ...newTurns(actor, week, Math.max(0, owed - oldOwed), owedTo)];
    }
    // Saved by hand: an ongoing spot leaves this week as it's set now, whatever happens to it later.
    setByHand(m, week);
  } else if (action === "turn.settle") {
    const turn = owedTurns(g).find(t => t.id === str("turnId"));
    need(turn, "That owed night wasn’t found.", 404);
    need(turn.userId === actor, "Only the person who owes this night can mark it made up.", 403);
    const meal = g.dinners.find(d => d.id === str("mealId"));
    need(meal, "Dinner not found.", 404);
    // Owed to a cook in the group, only the cooking night of theirs they covered does, once it has happened (see settleProblem).
    // Nothing becomes free by it: that night was the repayment itself.
    const problem = settleProblem(g, turn, meal, today(g));
    need(!problem, problem);
    turn.status = "fulfilled";
    turn.mealId = meal.id;
    turn.mealDate = meal.date;
    turn.fulfilledAt = Date.now();
  } else if (action === "turn.confirm") {
    // The cook it's owed to marks it made up once their cooking night it was repaid with has happened: never before,
    // and never with nothing to show for it. An earlier return dinner bound to it counts the same way.
    const turn = owedTurns(g).find(t => t.id === str("turnId"));
    need(turn, "That owed night wasn’t found.", 404);
    need(!!turn.toUserId && turn.toUserId === actor, "Only the cook this night is owed to can mark it made up.", 403);
    need(turn.status === "pending", "This owed night is already made up.");
    need(turnFixed(g, turn, today(g)), turn.night ? "Wait until you’ve cooked their dinner for it, then ask them to cover one of yours."
      : turn.chosen ? "Wait until their first dinner that week has happened, then mark it." : "Wait until their dinner with you that week has happened, then mark it.");
    const repay = repayMeal(g, turn);
    const debtor = g.members.find(x => x.userId === turn.userId)?.name ?? "They";
    need(repay, `Only covering one of your cooking nights makes this up. Ask ${debtor} to cover one: they accept or decline, and once it’s happened either of you marks it made up.`);
    if (repay.date >= today(g)) {
      throw new ChowError(openCall(g, turn.id)?.status === "accepted"
        ? `${debtor} agreed to cover your ${DAYS[weekdayOf(repay.date)]} cooking night for this. Mark it made up once that’s happened.`
        : `Your ${DAYS[weekdayOf(repay.date)]} booking with ${debtor} repays this night. Mark it made up once that’s happened.`);
    }
    turn.status = "fulfilled";
    turn.confirmedBy = actor;
    turn.mealId = repay.id;
    turn.mealDate = repay.date;
    turn.fulfilledAt = Date.now();
  } else if (action === "call.ask") {
    // Ask for a night you're owed back: its debtor covers one of your own coming cooking nights, if they accept.
    // Until then nothing about the dinner, anyone's cover, money or the night changes.
    const turn = owedTurns(g).find(t => t.id === str("turnId"));
    need(turn, "That owed night wasn’t found.", 404);
    need(turn.toUserId === actor, "Only the cook this night is owed to can ask for it.", 403);
    const d = g.dinners.find(x => x.id === str("mealId"));
    need(d, "Dinner not found.", 404);
    need(d.cookId === actor, "Pick one of your own cooking nights.", 403);
    const problem = callProblem(g, turn, d, today(g));
    need(!problem, problem);
    const call: CallIn = { id: uid(), turnId: turn.id, mealId: d.id, date: d.date, byUserId: actor, toUserId: turn.userId, status: "pending", at: Date.now() };
    // Tried as if accepted where it's cooked now, so a dinner that couldn't be handed over isn't asked for.
    const trial = structuredClone(g), tried = { ...call };
    trial.callIns = [...callIns(trial), tried];
    handOver(trial, actor, tried, d.venueId);
    // It replaces one they declined for the same night.
    g.callIns = [...callIns(g).filter(c => c.turnId !== turn.id), call];
  } else if (action === "call.cancel") {
    const callId = str("callId");
    const c = callIns(g).find(x => x.id === callId);
    need(c, CALL_GONE, 404);
    need(c.byUserId === actor, "Only the cook who asked for this night can cancel the request.", 403);
    need(c.status === "pending", c.status === "accepted" ? "They’ve already accepted, so that dinner is theirs to cook now." : "They’ve already declined it.", 409);
    g.callIns = callIns(g).filter(x => x !== c);
  } else if (action === "call.accept" || action === "call.decline") {
    // Only the person who owes the night answers: never a host for them.
    const callId = str("callId");
    const c = callIns(g).find(x => x.id === callId);
    need(c, CALL_GONE, 404);
    need(c.toUserId === actor, "Only the person who owes this night can accept or decline it.", 403);
    need(c.status === "pending", `You’ve already ${c.status === "accepted" ? "accepted" : "declined"} it.`, 409);
    if (action === "call.decline") {
      c.status = "declined";
      c.answeredAt = Date.now();
    } else handOver(g, actor, c, cookPlace(g, m, input));
  } else if (action === "night.ask") {
    // Have someone cook one of your own coming cooking nights in your place: `toUserId`, the member you choose to ask,
    // or, `null`, anyone in the group, for the group's price exactly as shown or, `owe`, for a night you'll owe them,
    // in any group. It stays your cooking for its week. Until someone accepts, nothing about the dinner, anyone's cover,
    // money or the night changes.
    const owe = z.literal(true).optional().parse(input.owe);
    need(owe || g.weeklyPrice > 0, "Spots are free in this group, so there’s nothing to pay. Owe a night for it instead, ask for a swap, or give the night up.");
    const d = g.dinners.find(x => x.id === str("mealId"));
    need(d, "Dinner not found.", 404);
    need(d.cookId === actor, "Pick one of your own cooking nights.", 403);
    const to = z.string().min(1).max(100).nullable().parse(input.toUserId);
    if (owe) need(input.cents === undefined, "Choose to pay or to owe a night for it, not both.");
    else need(z.number().int().min(0).max(10000000).parse(input.cents) === g.weeklyPrice, STALE_NIGHT, 409);
    const problem = payProblem(g, actor, d, to, today(g));
    need(!problem, problem);
    const pay: NightPay = { id: uid(), mealId: d.id, date: d.date, byUserId: actor, toUserId: to, cents: owe ? 0 : g.weeklyPrice, ...(owe ? { owe } : {}), status: "pending", at: Date.now() };
    // Asked of someone, tried as if they accepted where it's cooked now, so a dinner they couldn't take isn't asked for.
    if (to) {
      const trial = structuredClone(g), tried = { ...pay };
      trial.nightPays = [...nightPays(trial), tried];
      payOver(trial, actor, tried, d.venueId);
    }
    // It replaces one declined on the same night.
    g.nightPays = [...nightPays(g).filter(p => p.mealId !== d.id || p.status !== "declined"), pay];
  } else if (action === "night.cancel") {
    const p = nightPays(g).find(x => x.id === str("payId"));
    need(p, PAY_GONE, 404);
    need(p.byUserId === actor, "Only the cook who offered this night can cancel it.", 403);
    need(p.status === "pending", p.status === "accepted" ? "It’s already been accepted, so that dinner is theirs to cook now." : "They’ve already declined it.", 409);
    g.nightPays = nightPays(g).filter(x => x !== p);
  } else if (action === "night.accept" || action === "night.decline") {
    // Only the member asked answers an ask; anyone in the group but its cook can take an offer to anyone. Never a host
    // for them: whoever takes it cooks it.
    const p = nightPays(g).find(x => x.id === str("payId"));
    need(p, PAY_GONE, 404);
    const theirs = p.toUserId === actor || (p.toUserId === null && p.byUserId !== actor);
    need(theirs || p.status === "accepted", p.byUserId === actor ? "It’s your own night: cancel the offer instead." : "Only the member it was offered to can accept or decline it.", 403);
    need(p.status === "pending", p.status === "declined" ? "You’ve already declined it." : p.toUserId === actor ? "You’ve already accepted it." : "Someone else has already taken it.", 409);
    if (action === "night.decline") {
      need(p.toUserId === actor, "It’s offered to anyone, so there’s nothing to decline: leave it for someone else.");
      p.status = "declined";
      p.answeredAt = Date.now();
    } else payOver(g, actor, p, cookPlace(g, m, input));
  } else if (action === "day.request") {
    // Pick a dinner night and owe a night: to `owedTo`, the cook they choose from that week's cooks, or, `null`, to
    // whoever cooks it, already or once someone claims it. Never a cook nobody chose: older screens choose nothing,
    // and theirs goes to whoever cooks it, as it always did.
    const v = z.object({ date, mode: z.enum(["table", "pickup"]), dinerIds: z.array(z.string()).min(1).max(2) }).parse(input);
    need(v.date >= today(g), "That day has passed.");
    // A dinner already on a night that stopped being one of the group's can still be booked, and a request already
    // waiting on one changed, as before.
    need(g.nights.includes(weekdayOf(v.date)) || g.dinners.some(d => d.date === v.date) || dinnerRequests(g).some(r => r.userId === actor && r.date === v.date), "Choose one of the group’s dinner nights.");
    need(new Set(v.dinerIds).size === v.dinerIds.length && v.dinerIds.every(id => m.diners.some(x => x.id === id)), "Select your own diners.");
    const d = g.dinners.find(x => x.date === v.date);
    if (d) {
      need(d.cookId !== actor, "You’re cooking this one.");
      // Waiting for a replacement cook, only a plate already booked there can change, as when booking it (see "rsvp.set").
      need(!needsCook(d) || (!!d.rsvps[actor] && d.rsvps[actor].mode !== "skip"), NO_COOK_YET);
      need(returnMeals(g).get(d.id)?.toUserId !== actor, "You’re already booked here, from an earlier free booking for a night this cook owed you.");
      need(v.mode !== "table" || d.allowTable, "Eating together is not available.");
      need(v.mode !== "pickup" || d.allowPickup, "Pickup is not available.");
      if (v.mode === "table") {
        const occupied = cookSeats(g, d) + Object.entries(d.rsvps).filter(([who, r]) => who !== actor && r.mode === "table").reduce((n, [, r]) => n + r.dinerIds.length, 0);
        need(occupied + v.dinerIds.length <= d.seats, "There aren't enough seats for everyone selected. No partial booking was made.");
      }
    } else {
      const before = dinnerRequests(g);
      need(before.length < 400 || before.some(r => r.userId === actor && r.date === v.date), "This group has a lot of open requests. Wait for some to be cooked first.");
      // Changing a request starts again, so its owed nights are released first and cover never stacks.
      g.dinnerRequests = before.filter(r => !(r.userId === actor && r.date === v.date));
      for (const t of pickedTurns(g, actor, v.date)) release(g, t);
    }
    oweOn(g, m, v.date, v.dinerIds.length, today(g), owedChoice(g, actor, monday(v.date), input.owedTo, true));
    if (d) d.rsvps[actor] = { mode: v.mode, dinerIds: v.dinerIds };
    else g.dinnerRequests = [...dinnerRequests(g), { id: uid(), date: v.date, userId: actor, mode: v.mode, dinerIds: v.dinerIds, at: Date.now() }];
  } else if (action === "day.withdraw") {
    // Its owed nights are released afterwards (see tidyDays).
    const day = date.parse(input.date);
    if (!dinnerRequests(g).some(r => r.userId === actor && r.date === day)) {
      const d = g.dinners.find(x => x.date === day);
      need(!d?.rsvps[actor], "Someone has just claimed that night, so you’re booked in. Skip it there if you can’t come.");
      throw new ChowError("You haven’t asked for dinner that day.");
    }
    g.dinnerRequests = dinnerRequests(g).filter(r => !(r.userId === actor && r.date === day));
  } else if (action === "plan.save") {
    // Your usual week: the night you cook every week, and how you join everyone else's dinners. Saving starts,
    // changes or stops either; nothing is planned for a household until it saves one.
    const v = z.object({
      cook: z.object({ night: z.number().int().min(0).max(6), time, pickupTime: time, allowTable: z.boolean(), allowPickup: z.boolean(), seats: z.number().int().min(1).max(100) }).nullable(),
      join: z.object({
        dinerIds: z.array(z.string()).min(1).max(2), mode: z.enum(["table", "pickup"]),
        // Optional: a usual week that eats the same way every night is sent, and kept, without it.
        byDay: z.record(z.enum(["0", "1", "2", "3", "4", "5", "6"]), z.enum(["table", "pickup", "skip"])).optional(),
      }).nullable(),
    }).parse(input);
    const now = today(g), c = v.cook, was = m.plan;
    if (c) {
      need(g.nights.includes(c.night), "Choose one of the group’s dinner nights.");
      need(c.allowTable || c.allowPickup, "Offer eating together, pickup, or both.");
      need(c.seats >= m.diners.length, "Seats must cover your own household.");
      need(getCookLocation(g, actor), "Choose or add your cook location before picking a usual night.");
      const other = g.members.find(x => x.userId !== actor && x.plan?.cook?.night === c.night);
      need(!other, `${DAYS[c.night]} is already ${other?.name ?? "another household"}’s usual night. Pick another, or cook a ${DAYS[c.night]} they skip.`);
    }
    if (v.join) need(new Set(v.join.dinerIds).size === v.join.dinerIds.length && v.join.dinerIds.every(id => m.diners.some(x => x.id === id)), "Select your own diners.");
    const join = v.join ? tidyJoin(g, v.join, c?.night) : null;
    // Skipping every night there is to eat joins nothing: said, rather than saved as joining.
    const eating = g.nights.filter(n => n !== c?.night);
    need(!join || !eating.length || eating.some(n => joinMode(join, n) !== "skip"), "Pick at least one night to eat, or turn off joining automatically.");
    // Your coming planned nights follow the new plan where nothing hangs on them. One somebody has booked, or that
    // you already gave a menu, stays as an ordinary dinner you cook: give it up from the night itself if you must.
    for (const d of g.dinners.filter(x => x.cookId === actor && x.planned && x.date > now)) {
      if (c && weekdayOf(d.date) === c.night) { if (!d.menu) retime(g, d, c); continue; }
      if (d.menu || Object.entries(d.rsvps).some(([who, r]) => who !== actor && r.mode !== "skip")) delete d.planned;
      else g.dinners = g.dinners.filter(x => x !== d);
    }
    // Automatic plates follow a new choice of who and how: where either changed for a dinner's night of the week, the
    // old one goes and the new one is booked below; a night you eat as before keeps its plate, and its seat.
    // Answers you gave yourself stay, and so does today's plate.
    const old = was?.join;
    const sameDiners = JSON.stringify(old?.dinerIds) === JSON.stringify(join?.dinerIds);
    for (const d of g.dinners) {
      if (d.date <= now || !d.rsvps[actor]?.auto) continue;
      const night = weekdayOf(d.date);
      if (!old || !join || !sameDiners || joinMode(old, night) !== joinMode(join, night)) delete d.rsvps[actor];
    }
    if (c || join) m.plan = { ...(c ? { cook: c } : {}), ...(join ? { join } : {}), skipWeeks: c ? was?.skipWeeks ?? [] : [], skipDates: join ? was?.skipDates ?? [] : [] };
    else delete m.plan;
  } else if (action === "plan.skipWeek") {
    // Skip cooking one coming week, or cook it after all. Your usual night carries on the week after.
    // `replace`: pay or owe to keep your own plates that week, as when giving the night up (see keepPlates).
    const v = z.object({ week: date, skip: z.boolean(), release: z.boolean().optional(), replace: keepCover.optional() }).parse(input);
    const now = today(g), p = m.plan, c = p?.cook;
    need(p && c, "Pick your usual night first.");
    need(monday(v.week) === v.week && v.week >= monday(now) && v.week <= monday(planEnd(now)), "Choose one of the coming weeks.");
    const d = v.skip ? g.dinners.find(x => x.cookId === actor && x.planned && monday(x.date) === v.week && weekdayOf(x.date) === c.night) : undefined;
    need(!v.replace || d, STALE_COVER, 409);
    p.skipWeeks = (p.skipWeeks ?? []).filter(w => w !== v.week);
    if (v.skip) {
      p.skipWeeks = [...p.skipWeeks, v.week].sort();
      if (d) {
        need(d.date >= now, "That night has passed.");
        // Never a silent cancellation: the screen showing nobody booked is not enough once someone has.
        const booked = Object.entries(d.rsvps).some(([who, r]) => who !== actor && r.mode !== "skip");
        need(v.release || !booked, "People are booked for that night now. Look again before skipping it.");
        // With people booked it's given up, waiting for a replacement cook with their bookings; nobody booked, it just goes.
        own = booked;
        if (booked) needCook(g, d); else giveUp(g, d);
        if (v.replace) keepPlates(g, actor, d, v.replace, now);
      }
    }
  } else if (action === "plan.skipDay") {
    // Not this one: a coming dinner night you won't be booked into automatically, whoever cooks it. Or join after all.
    const v = z.object({ date, skip: z.boolean() }).parse(input);
    const now = today(g), p = m.plan;
    need(p && p.join, "Turn on joining dinners automatically first.");
    need(inPlanReach(v.date, now) && (g.nights.includes(weekdayOf(v.date)) || g.dinners.some(d => d.date === v.date) || waitingOn(g, v.date).length > 0), "Choose one of the coming dinner nights.");
    p.skipDates = (p.skipDates ?? []).filter(x => x !== v.date);
    if (v.skip) p.skipDates = [...p.skipDates, v.date].sort();
    // An automatic answer for that night follows the change below; an answer you gave yourself stays.
    const d = g.dinners.find(x => x.date === v.date);
    if (d?.rsvps[actor]?.auto) delete d.rsvps[actor];
  } else if (action === "todo.hide" || action === "todo.show") {
    // A row of the Week tab's To do list put away with its ✕, or brought back: hidden for this household here on every
    // device, by the row's key (see todoKey). What it asks for is still done where it always was, so nothing else
    // changes. Only a row that's listed can be put away, and ones that have gone are let go of, so the list never piles up.
    const key = z.string().min(1).max(300).parse(input.key);
    const listed = new Set(todos(g, actor, today(g)).map(todoKey));
    const hidden = (m.hidden ?? []).filter(k => listed.has(k) && k !== key);
    if (action === "todo.hide" && listed.has(key)) hidden.push(key);
    if (hidden.length) m.hidden = hidden; else delete m.hidden;
  } else if (action === "chat.send") {
    g.chat.push({ id: uid(), userId: actor, name: profile.name, text: text(1000).min(1).parse(input.text), at: Date.now() });
    g.chat = g.chat.slice(-500);
    let chatBytes = 0, first = g.chat.length;
    const encoder = new TextEncoder();
    while (first > 0) {
      chatBytes += encoder.encode(JSON.stringify(g.chat[first - 1])).byteLength;
      if (chatBytes > 400000) break;
      first--;
    }
    g.chat = g.chat.slice(first);
  } else if (action === "payment.sent" || action === "payment.received") {
    const week = date.parse(input.week);
    const from = action === "payment.sent" ? actor : str("fromUserId");
    const to = action === "payment.received" ? actor : str("toUserId");
    const value = z.boolean().parse(input.value);
    // A direct payment for one dinner is named by it, a payment to one cook for the week by `weekPay`, and a payment to
    // cook someone's night by `night`, that dinner; with none, it's the week's paid-spot line, as older screens send.
    const mealId = input.mealId === undefined ? undefined : z.string().max(100).parse(input.mealId);
    const night = input.night === undefined ? undefined : z.string().max(100).parse(input.night);
    const kind = z.boolean().optional().parse(input.weekPay) ? "week" : night ? "night" : undefined;
    const line = ledger(g, week).find(p => p.from === from && p.to === to && p.cents === input.cents && p.mealId === mealId && p.night === night && p.kind === kind);
    need(line, "The balance has changed. Refresh before recording a transfer.");
    if (action === "payment.sent") line.sent = value; else line.received = value;
    g.payments = [...g.payments.filter(p => p.key !== line.key), line];
  } else if (action === "payment.settle") {
    // Money's one button for a person: lines between the actor and `userId`, all one way, marked in one change. `mark`
    // "sent" is what the actor owes them, "received" what they owe the actor. Each line is named by its week and key
    // with the amount the screen showed, and `cents` is their total as the button said it. Every one must still stand
    // exactly so, or nothing is marked: a total that has moved on is never marked as it was.
    const v = settleInput.parse(input);
    const [from, to] = v.mark === "sent" ? [actor, v.userId] : [v.userId, actor];
    const weeks = new Map<string, Payment[]>();
    const lines = v.lines.flatMap(l => {
      const week = weeks.get(l.week) ?? ledger(g, l.week);
      weeks.set(l.week, week);
      const line = week.find(p => p.key === l.key && p.from === from && p.to === to && p.cents === l.cents);
      return line ? [line] : [];
    });
    const keys = new Set(lines.map(l => l.key));
    need(lines.length === v.lines.length && keys.size === lines.length && lines.reduce((sum, l) => sum + l.cents, 0) === v.cents,
      "The balance has changed. Refresh before recording a transfer.");
    for (const line of lines) if (v.mark === "sent") line.sent = v.value; else line.received = v.value;
    g.payments = [...g.payments.filter(p => !keys.has(p.key)), ...lines];
  } else if (action === "payment.widen") {
    // Your own payment for one dinner, made to cover its whole week instead, as older screens offered. Paying now covers
    // your own cooking night, so it stays for its own dinner, and one made to cover the week before stays as it is.
    throw new ChowError(NO_WIDEN, 409);
  } else throw new ChowError("Unknown action.", 400);
  return settled(original, g, actor, action, own);
}
/**
 * The operator removes `userId`'s household from `original` (see removeHousehold in lib/moderation.ts), as a host
 * removes one anyway (see "member.remove"), whoever in the group that leaves owing whom: the nights they cook wait for
 * a replacement cook with every booking kept, asks to or from them go, the nights they owe are written off, and every
 * line still open with them on it is marked paid, each by OPERATOR, who is nobody in the group and owes nobody in it.
 * Never the owner: a group is its owner's until they hand it over, so it is taken off the map instead.
 */
export function removeByOperator(original: GroupState, userId: string, at = Date.now()): GroupState {
  need(!original.closed, "This group has closed.", 410);
  const g = structuredClone(original);
  dropAnswered(g, at);
  bringUp(g, today(g));
  const target = g.members.find(m => m.userId === userId);
  need(target, "That household isn’t in this group.", 404);
  need(target.role !== "owner", `${target.name} owns this group, and a group is its owner’s until they hand it over. Take it off the map instead.`, 409);
  for (const l of removeAnyway(g, target, OPERATOR, at)) {
    g.payments = [...g.payments.filter(p => p.key !== l.key), { ...l, sent: true, received: true, writtenOff: { by: OPERATOR, at } }];
  }
  return settled(original, g, OPERATOR, "member.remove", false);
}
/**
 * `g`, changed from `original` by `actor`'s `action`, as it is saved: everything that follows from a change follows
 * (cover, direct payments, days asked for, kept terms, usual weeks), and nothing that must hold is broken by it (every
 * plate still covered, no recorded transfer moved). `own`: `actor` gave up a night they cook in this change.
 */
function settled(original: GroupState, g: GroupState, actor: string, action: string, own: boolean): GroupState {
  // Before cooking is recounted: a return dinner that's gone or taken over no longer uses its owed night.
  releaseReturns(g);
  // Cooking replaces other cover for the diners it now covers: pending owed nights first
  // (no money is attached to them), then paid spots. Made-up nights are history and stay,
  // and so do nights an earlier return dinner is booked with, or whose cook's night someone is covering.
  // A payment to one cook for the week stays as agreed, and counts before either.
  if (action === "meal.save" || action === "meal.take" || action === "meal.accept") {
    const weeks = new Set([...Object.keys(g.paidSpots), ...owedTurns(g).filter(t => t.status === "pending").map(t => t.week)]);
    for (const week of weeks) for (const person of g.members) {
      const who = person.userId, n = person.diners.length;
      const credits = cookCredit(g, who, week);
      if (!credits) continue;
      const mine = owedIn(g, who, week);
      // Nights owed for a picked day are kept first, so whoever cooks it is still who they owe.
      const pending = mine.filter(t => t.status === "pending" && !t.returnMealId && openCall(g, t.id)?.status !== "accepted").sort((a, b) => Number(!a.date) - Number(!b.date) || a.createdAt - b.createdAt);
      const room = n - credits - weekCredit(g, who, week) - turnCredit(g.contributionRule, n, mine.length - pending.length);
      const spots = g.paidSpots[week]?.[who] || 0;
      const keepSpots = Math.max(0, Math.min(spots, room));
      if (keepSpots !== spots) g.paidSpots[week][who] = keepSpots;
      // An ongoing spot's spots all given way to cooking: the week is theirs to cover again, as any week nothing covers.
      if (!keepSpots && person.spot?.weeks?.includes(week)) person.spot.weeks = person.spot.weeks.filter(w => w !== week);
      const left = room - keepSpots;
      const keepPending = g.contributionRule === "household" ? (left >= n ? pending.length : 0) : Math.max(0, Math.min(pending.length, left));
      const drop = new Set(pending.slice(keepPending).map(t => t.id));
      if (drop.size) g.owedTurns = owedTurns(g).filter(t => !drop.has(t.id));
    }
  }
  dropLostPlates(g, actor, today(g));
  // Direct payments follow whatever just changed too: a plate skipped or gone, or other cover now there. Before usual
  // weeks roll on, so a week no longer paid for directly can be claimed in this same change (see regularNight).
  tidyPays(g);
  // Requests and picked-day nights follow whatever just changed: a withdrawal, a skip, a claim, a takeover.
  tidyDays(g, today(g));
  // Kept terms follow any spots that just went, before ongoing spots add more on the terms now.
  tidyKept(g);
  // So do usual weeks and ongoing spots: a night freed or skipped, cover added, a plan or spot saved. Never at the cost
  // of this change, though: a claim that would alter a transfer this change just un-marked waits for the next load instead.
  if (planning(g)) {
    const ahead = structuredClone(g);
    rollPlans(ahead, today(g));
    if (!changesTransfer(original, ahead)) Object.assign(g, ahead);
    // Meanwhile it counts as rolled to yesterday, so the next roll does today again and nothing shown now is missed.
    else g.rolledOn = addDays(today(g), -1);
  } else delete g.rolledOn;
  nameCooks(g);
  checkCommitments(g, actor, action, own);
  checkLedger(original, g);
  // And never saved at odds with itself: a transfer this very change marked must sit on a line the result still has.
  checkLedger(g, g);
  return g;
}
