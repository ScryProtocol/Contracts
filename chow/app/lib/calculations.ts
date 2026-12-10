import { getCookLocation } from "./cook-location.ts";
import { canAddSpots, needsCover } from "./joining.ts";
import type { ArchivedPay, CallIn, ContributionRule, Dinner, DinnerPay, DinnerRequest, GroupState, JoinMode, JoinPlan, NightPay, OwedTurn, PayBasis, Payment, RSVP, SpotPart, SpotTerms, WeekPay } from "./types";

export const FOOD_STYLES = ["meat", "vegetarian", "vegan", "pescatarian"] as const;

export function monday(date: string) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  return d.toISOString().slice(0, 10);
}
/** The Sunday that ends the week starting `week`. */
export function weekEnd(week: string) {
  const d = new Date(week + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
}
const eats = (d: Dinner, userId: string) => !!d.rsvps[userId] && d.rsvps[userId].mode !== "skip";
/**
 * Whether `d` was given up and waits for a replacement cook. Nobody cooks it meanwhile: it's nobody's cooking, never a
 * cook anyone pays, owes or is named for, and its bookings wait for whoever takes it over.
 */
export const needsCook = (d: Pick<Dinner, "replacing">) => !!d.replacing;

/* ---------- owed cooking nights ---------- */

/** Owed nights, tolerating groups saved before they existed. */
export const owedTurns = (g: Pick<GroupState, "owedTurns">): OwedTurn[] => g.owedTurns ?? [];
/**
 * The nights `userId` owes as cover for `week`: never one owed for a night someone cooked in their place, which covers
 * nothing (see OwedTurn.night).
 */
export const owedIn = (g: Pick<GroupState, "owedTurns">, userId: string, week: string) =>
  owedTurns(g).filter(t => t.userId === userId && t.week === week && !t.night);
export const pendingTurns = (g: Pick<GroupState, "owedTurns">, userId: string) =>
  owedTurns(g).filter(t => t.userId === userId && t.status === "pending");
/** Call-ins, tolerating groups saved before they existed. */
export const callIns = (g: Pick<GroupState, "callIns">): CallIn[] => g.callIns ?? [];
/** The call-in on owed night `turnId` that's waiting for an answer or was accepted: never more than one. */
export const openCall = (g: Pick<GroupState, "callIns">, turnId: string) => callIns(g).find(c => c.turnId === turnId && c.status !== "declined");
/**
 * Cooking nights a debtor accepted to cover for the cook they owe, by dinner, while they still cook them. Each counts as
 * that cook's cooking for its week, never the debtor's, and makes the night up once it has happened (see settleProblem).
 */
export function calledMeals(g: Pick<GroupState, "callIns" | "dinners">): Map<string, CallIn> {
  const called = new Map<string, CallIn>();
  for (const c of callIns(g)) {
    if (c.status === "accepted" && g.dinners.some(d => d.id === c.mealId && d.cookId === c.toUserId)) called.set(c.mealId, c);
  }
  return called;
}
/** Offers to cook someone's night in their place, for pay or a night owed, tolerating groups saved before they existed. */
export const nightPays = (g: Pick<GroupState, "nightPays">): NightPay[] => g.nightPays ?? [];
/** The offer or ask to cook dinner `mealId` that's waiting for an answer or was accepted: never more than one. */
export const openPay = (g: Pick<GroupState, "nightPays">, mealId: string) => nightPays(g).find(p => p.mealId === mealId && p.status !== "declined");
/**
 * Cooking nights someone accepted to cook in their cook's place, for pay or a night owed, by dinner, while they still
 * cook them. Each counts as its old cook's cooking for its week, never the new cook's, and its old cook owes them the
 * amount agreed, or the night (see OwedTurn.night).
 */
export function paidMeals(g: Pick<GroupState, "nightPays" | "dinners">): Map<string, NightPay> {
  const paid = new Map<string, NightPay>();
  for (const p of nightPays(g)) {
    if (p.status === "accepted" && p.toUserId && g.dinners.some(d => d.id === p.mealId && d.cookId === p.toUserId)) paid.set(p.mealId, p);
  }
  return paid;
}
/**
 * Dinners already making up an owed night: settled ones, earlier return dinners the cook booked free, and cooking
 * nights covered for the cook it's owed to. They never also count as cooking for their own week.
 */
export function settlingMeals(g: Pick<GroupState, "owedTurns" | "callIns" | "dinners">): Set<string> {
  return new Set([...owedTurns(g).flatMap(t => [
    ...(t.status === "fulfilled" && t.mealId ? [t.mealId] : []),
    ...(t.returnMealId ? [t.returnMealId] : []),
  ]), ...calledMeals(g).keys()]);
}

/** Diners covered by a number of cooking (or owed) nights: the household rule covers everyone with one. */
export function turnCredit(rule: ContributionRule, diners: number, turns: number) {
  return Math.min(diners, rule === "household" ? (turns ? diners : 0) : turns);
}
export function cookCredit(g: GroupState, userId: string, week: string) {
  const m = g.members.find(m => m.userId === userId);
  if (!m) return 0;
  const used = settlingMeals(g), called = calledMeals(g), paid = paidMeals(g);
  // A cooking night of yours someone covers, for a night they owe you or for pay, is still your cooking that week, and
  // never theirs.
  const cooks = g.dinners.filter(d => monday(d.date) === week && (d.cookId === userId ? !used.has(d.id) && !paid.has(d.id)
    : (called.get(d.id) ?? paid.get(d.id))?.byUserId === userId)).length;
  return turnCredit(g.contributionRule, m.diners.length, cooks);
}
export function owedCredit(g: GroupState, userId: string, week: string) {
  const m = g.members.find(m => m.userId === userId);
  return m ? turnCredit(g.contributionRule, m.diners.length, owedIn(g, userId, week).length) : 0;
}
/** Weekly payments to one cook, tolerating groups saved before they existed. */
export const weekPays = (g: Pick<GroupState, "weekPays">): WeekPay[] => g.weekPays ?? [];
/** `userId`'s payment to one cook for `week`: never more than one. */
export const weekPayOf = (g: Pick<GroupState, "weekPays">, userId: string, week: string) => weekPays(g).find(p => p.userId === userId && p.week === week);
/**
 * The day, where the group is, `p` was agreed on or last raised. Dinners before it had already happened then, so it
 * never takes over what was paid for them directly (see paidPlates).
 */
export const agreedOn = (p: Pick<WeekPay, "at">, g?: Pick<GroupState, "timeZone">) => dateIn(p.at, g?.timeZone || "Europe/London");
/** Diners `userId`'s weekly payment covers in `week`: the whole household when paid once for it, else those paid for. */
export function weekCredit(g: GroupState, userId: string, week: string) {
  const m = g.members.find(m => m.userId === userId), p = weekPayOf(g, userId, week);
  return m && p ? Math.min(m.diners.length, p.basis === "household" ? m.diners.length : p.diners) : 0;
}
/** `weekly`: false leaves out a payment to one cook for the week, for a dinner that happened before it was agreed. */
export function coverage(g: GroupState, userId: string, week: string, weekly = true) {
  const m = g.members.find(m => m.userId === userId);
  if (!m) return 0;
  return Math.min(m.diners.length, cookCredit(g, userId, week) + (g.paidSpots[week]?.[userId] || 0) + owedCredit(g, userId, week) + (weekly ? weekCredit(g, userId, week) : 0));
}

/* ---------- paying one cook for the whole week, saved before paying covered your own night ---------- */

/** The basis paying a cook is priced on under the group's rule now: once for the household, or per diner. */
export const ruleBasis = (g: Pick<GroupState, "contributionRule">): PayBasis => (g.contributionRule === "household" ? "household" : "diner");
/**
 * Who cooks a dinner in `week`, other than `userId`, soonest first: the cooks `userId` could choose to owe a night for
 * it. The server and the screens share this list.
 */
export function weekCooks(g: Pick<GroupState, "dinners" | "members">, userId: string, week: string): string[] {
  return [...new Set(g.dinners.filter(d => monday(d.date) === week && !needsCook(d) && d.cookId !== userId && g.members.some(m => m.userId === d.cookId))
    .sort((a, b) => a.date.localeCompare(b.date)).map(d => d.cookId))];
}

/* ---------- paying one dinner's cook directly, saved before paying the cook covered the week ---------- */

/** Direct dinner payments, tolerating groups saved before they existed. None are made any more (see WeekPay). */
export const dinnerPays = (g: Pick<GroupState, "dinnerPays">): DinnerPay[] => g.dinnerPays ?? [];
/** Payments of kinds no longer made, put away once their week was over (see ArchivedPay), tolerating groups without any. */
export const archivedPays = (g: Pick<GroupState, "archivedPays">): ArchivedPay[] => g.archivedPays ?? [];
/** `userId`'s direct payments for dinners in `week`. */
export const paysIn = (g: Pick<GroupState, "dinnerPays" | "dinners">, userId: string, week: string) =>
  dinnerPays(g).filter(p => p.userId === userId && g.dinners.some(d => d.id === p.mealId && monday(d.date) === week));
/**
 * The basis `userId` pays `mealId`'s cook on: that of their payment there, as it was agreed. Payments saved before
 * households paid once have no basis and stay per diner.
 */
export function payBasis(g: Pick<GroupState, "dinnerPays" | "contributionRule">, userId: string, mealId: string): PayBasis {
  const p = dinnerPays(g).find(x => x.mealId === mealId && x.userId === userId);
  return p ? p.basis ?? "diner" : ruleBasis(g);
}
/** What paying a cook directly for `diners` at one dinner costs on `basis`: `price` once for a household, else for each diner. */
export const payCents = (price: number, basis: PayBasis, diners: number) => (diners <= 0 ? 0 : basis === "household" ? price : price * diners);
/** The price `userId`'s direct payment for `mealId` is on: the one it was agreed at, when the group's has changed since. */
export function payPrice(g: Pick<GroupState, "dinnerPays" | "weeklyPrice">, userId: string, mealId: string): number {
  return dinnerPays(g).find(x => x.mealId === mealId && x.userId === userId)?.price ?? g.weeklyPrice;
}
/**
 * How many of `userId`'s diners at `meal` their direct payment pays for: never more than their plate there needs beyond
 * their week's cover, and none on a dinner they skip, cook, eat free as a return dinner, or that waits for a replacement
 * cook, as there's nobody to pay there. Paid once for the household,
 * that's whichever of them come; per diner, only as many as were paid for. A payment to one cook for the week only
 * takes over from dinners still to come when it was agreed: one that had already happened stays paid for as agreed,
 * to its own cook, marked or not.
 */
export function paidPlates(g: GroupState, userId: string, meal: Dinner, free = returnMeals(g)): number {
  const paid = dinnerPays(g).filter(p => p.mealId === meal.id && p.userId === userId).reduce((n, p) => n + p.diners, 0);
  if (!paid || !eats(meal, userId) || meal.cookId === userId || needsCook(meal) || free.get(meal.id)?.toUserId === userId) return 0;
  const week = monday(meal.date), wp = weekPayOf(g, userId, week);
  const open = meal.rsvps[userId].dinerIds.length - coverage(g, userId, week, !wp || meal.date >= agreedOn(wp, g));
  return Math.max(0, Math.min(payBasis(g, userId, meal.id) === "household" ? open : paid, open));
}
/** What `userId` pays `meal`'s cook directly, as Money shows it: the diners paid for there, priced on their payment's basis and price. */
export function paidCents(g: GroupState, userId: string, meal: Dinner, free = returnMeals(g)): number {
  return payCents(payPrice(g, userId, meal.id), payBasis(g, userId, meal.id), paidPlates(g, userId, meal, free));
}

/* ---------- asking for a day nobody has claimed ---------- */

/** Dinner requests, tolerating groups saved before they existed. */
export const dinnerRequests = (g: Pick<GroupState, "dinnerRequests">): DinnerRequest[] => g.dinnerRequests ?? [];
/** Who's waiting for a cook on `date`, earliest first. */
export const waitingOn = (g: Pick<GroupState, "dinnerRequests">, date: string) =>
  dinnerRequests(g).filter(r => r.date === date).sort((a, b) => a.at - b.at);
/** `userId`'s pending owed nights picked for `date`: owed to whoever cooks it for them. */
export const pickedTurns = (g: Pick<GroupState, "owedTurns">, userId: string, date: string) =>
  owedTurns(g).filter(t => t.userId === userId && t.status === "pending" && t.date === date);

/* ---------- who an owed night goes to ---------- */

/**
 * The dinner a night owed for a picked day goes to: that day's, once its debtor eats there and someone else cooks. One
 * waiting for a replacement cook has nobody to owe yet.
 */
export function pickedBooking(g: Pick<GroupState, "dinners">, t: OwedTurn): Dinner | undefined {
  return t.date ? g.dinners.find(d => d.date === t.date && !needsCook(d) && d.cookId !== t.userId && eats(d, t.userId)) : undefined;
}
/** The first dinner `userId` booked to eat in `week`, with a cook. A night they owe that week is owed to its cook. */
export function firstBooking(g: Pick<GroupState, "dinners">, userId: string, week: string): Dinner | undefined {
  return g.dinners.filter(d => monday(d.date) === week && !needsCook(d) && d.cookId !== userId && eats(d, userId))
    .sort((a, b) => a.date.localeCompare(b.date))[0];
}
/** Who a night owed by `userId` in `week` goes to from today's bookings, or null before they've booked a dinner. */
export const owedCook = (g: Pick<GroupState, "dinners">, userId: string, week: string) => firstBooking(g, userId, week)?.cookId ?? null;
/**
 * Whether `t`'s cook can no longer change: an older night owed to the group, a made-up night, or once the
 * dinner that named the cook has happened. With nothing booked, once the week is over. A cook its debtor chose never
 * changes; this is when they can ask for it, once its debtor's first dinner that week has happened, the same way.
 */
export function turnFixed(g: Pick<GroupState, "dinners">, t: OwedTurn, today: string): boolean {
  if (t.toUserId === undefined || t.status !== "pending") return true;
  const from = t.fromMealId ? g.dinners.find(d => d.id === t.fromMealId) : undefined;
  return from ? from.date < today : weekEnd(t.week) < today;
}
/**
 * The member `t` is owed to, while they're still in the group: only covering one of their cooking nights makes it up.
 * Otherwise there's nobody to cover for, and an extra later night of the debtor's own cooking does, as it always did.
 */
export function owedMember(g: Pick<GroupState, "members">, t: OwedTurn): string | null {
  return t.toUserId && g.members.some(m => m.userId === t.toUserId) ? t.toUserId : null;
}

/**
 * Return dinners, saved before covering a cooking night was the only way to repay one: each dinner the cook it repays
 * booked free, or ate when it made up their night, mapped to the owed night it's bound to. None are made any more, and
 * an owed night never makes a dinner free by itself. One already saved stays free while it's booked, and after it has
 * happened; one let go is gone for good (see releaseReturns).
 */
export function returnMeals(g: Pick<GroupState, "owedTurns" | "dinners">): Map<string, OwedTurn> {
  const free = new Map<string, OwedTurn>();
  for (const t of owedTurns(g)) {
    const d = t.returnMealId ? g.dinners.find(x => x.id === t.returnMealId) : undefined;
    if (d && t.toUserId && d.cookId === t.userId && eats(d, t.toUserId) && !free.has(d.id)) free.set(d.id, t);
  }
  return free;
}

/**
 * Every plate `userId` booked or is waiting for in `week` is covered, apart from earlier return dinners they eat free. An
 * earlier direct payment covers its own dinner. A household taking part as a cook needs no cover (see needsCover).
 */
export function platesCovered(g: GroupState, userId: string, week: string) {
  if (!needsCover(g.members.find(m => m.userId === userId))) return true;
  const cover = coverage(g, userId, week);
  const free = returnMeals(g);
  return g.dinners.every(d => {
    const r = monday(d.date) === week ? d.rsvps[userId] : undefined;
    return !r || r.mode === "skip" || free.get(d.id)?.toUserId === userId || cover + paidPlates(g, userId, d, free) >= r.dinerIds.length;
  }) && dinnerRequests(g).every(r => r.userId !== userId || monday(r.date) !== week || cover >= r.dinerIds.length);
}

export type CoverGap = { week: string; diners: number; dates: string[]; spots: number; owed: number | string };
/**
 * What `userId` is missing in `week` to keep every coming plate there: dinners booked by hand or automatically, and
 * days asked for. Earlier return dinners they eat free need nothing, nor do diners an earlier direct payment covers
 * there. `dates`: the plates it leaves uncovered. With it, the least extra cover of each kind under the group's rule: a
 * paid spot per diner missing, or owed nights, one for a household or one per diner. Never anyone covered twice: `owed`
 * says why when an owed night can't fit. Null when nothing is missing, as it never is for a household taking part as a
 * cook (see needsCover).
 */
export function coverGap(g: GroupState, userId: string, week: string, today: string): CoverGap | null {
  const m = g.members.find(x => x.userId === userId);
  if (!m || !needsCover(m)) return null;
  const n = m.diners.length, cover = coverage(g, userId, week), free = returnMeals(g);
  const plates = [
    ...g.dinners.filter(d => d.date >= today && monday(d.date) === week && eats(d, userId) && free.get(d.id)?.toUserId !== userId)
      .map(d => ({ date: d.date, k: d.rsvps[userId].dinerIds.length - paidPlates(g, userId, d, free) })),
    ...dinnerRequests(g).filter(r => r.userId === userId && r.date >= today && monday(r.date) === week).map(r => ({ date: r.date, k: r.dinerIds.length })),
  ];
  const diners = Math.min(n, Math.max(0, ...plates.map(p => p.k))) - cover;
  if (diners <= 0) return null;
  const owed = g.contributionRule === "household" ? 1 : diners;
  const fits = cookCredit(g, userId, week) + weekCredit(g, userId, week) + (g.paidSpots[week]?.[userId] || 0) + turnCredit(g.contributionRule, n, owedIn(g, userId, week).length + owed) <= n;
  return {
    week, diners, dates: plates.filter(p => p.k > cover).map(p => p.date).sort(), spots: diners,
    owed: fits ? owed : `A paid spot already covers one of you this week, and an owed night would cover you both.${canAddSpots(m) ? " Take a paid spot for the other one of you instead." : ""}`,
  };
}

/**
 * The dinner that repays `turn`: the cooking night of the cook it's owed to that its debtor accepted to cover (see
 * CallIn), or a return dinner the cook booked free, saved before that was the only way. It makes the night up once it
 * has happened, and nothing else does while the cook is in the group.
 */
export function repayMeal(g: Pick<GroupState, "owedTurns" | "callIns" | "dinners">, turn: OwedTurn): Dinner | undefined {
  const call = openCall(g, turn.id);
  if (call?.status === "accepted") return calledMeals(g).get(call.mealId) === call ? g.dinners.find(d => d.id === call.mealId) : undefined;
  return turn.returnMealId && returnMeals(g).get(turn.returnMealId)?.id === turn.id ? g.dinners.find(d => d.id === turn.returnMealId) : undefined;
}

/**
 * Why `meal` can't make up `turn` ("" when it can). The server and the screens share this check. Owed to a cook in the
 * group, only the cooking night of theirs its debtor accepted to cover makes it up (or an earlier return dinner already
 * bound to it), once it has happened. Owed to the group, to nobody, or to a cook who has left, there's nobody to cover
 * for: an extra later night of the debtor's own cooking does, on top of their own cover for that week.
 */
export function settleProblem(g: GroupState, turn: OwedTurn, meal: Dinner, today: string): string {
  if (turn.status !== "pending") return "This owed night is already made up.";
  if (meal.cookId !== turn.userId) return "Use a dinner you cooked yourself.";
  const repay = repayMeal(g, turn);
  if (repay || owedMember(g, turn)) {
    if (!repay) return "Only covering one of their cooking nights makes this up. The cook you owe can ask you to cover one; you accept or decline.";
    if (repay.id !== meal.id) {
      return openCall(g, turn.id)?.status === "accepted"
        ? "You’re covering another of their cooking nights for this one. Mark that dinner once it’s happened."
        : "An earlier booking already repays this night with another of your dinners. Mark that one once it’s happened.";
    }
    return meal.date >= today ? "Wait until that dinner has happened, then mark it." : "";
  }
  const week = monday(meal.date);
  if (week <= turn.week) return "Use a dinner from a later week than the one you owed.";
  if (meal.date >= today) return "Wait until that dinner has happened, then mark it.";
  if (paidMeals(g).has(meal.id)) return `You cooked that dinner in someone else’s place, ${paidMeals(g).get(meal.id)?.owe ? "for a night they owe you" : "for pay"}, so it can’t also make up a night you owe.`;
  if (settlingMeals(g).has(meal.id)) return "That dinner already made up another owed night.";
  // The dinner stops counting for its own week, so every plate you booked that week must stay covered.
  const after: GroupState = { ...g, owedTurns: owedTurns(g).map(t => (t.id === turn.id ? { ...t, status: "fulfilled" as const, mealId: meal.id } : t)) };
  if (!platesCovered(after, turn.userId, week)) return "That dinner is what covered your own plates that week, so it can’t also make up an owed night.";
  if (changesTransfer(g, after)) return "Making this up with that dinner would change a payment for that week that’s already marked sent or paid. Undo that mark first, then mark it made up.";
  return "";
}

/**
 * Why the cook `turn` is owed to can't ask its debtor to cover `meal`, one of their own coming cooking nights ("" when
 * they can). The server and the screens share this check. `except`: a request already made, checked again.
 */
export function callProblem(g: GroupState, turn: OwedTurn, meal: Dinner, today: string, except?: string): string {
  if (turn.status !== "pending") return "This owed night is already made up.";
  if (!turn.toUserId || meal.cookId !== turn.toUserId) return "Pick one of your own cooking nights.";
  if (!g.members.some(m => m.userId === turn.toUserId) || !g.members.some(m => m.userId === turn.userId)) return "They’re no longer in this group.";
  if (!turnFixed(g, turn, today)) {
    return turn.night ? "You can ask for this night once you’ve cooked their dinner for it."
      : turn.chosen ? "You can ask for this night once their first dinner that week has happened." : "You can ask for this night once their dinner with you that week has happened.";
  }
  if (turn.returnMealId) return "An earlier booking with one of their dinners already repays this night.";
  if (meal.date < today) return "That dinner has passed.";
  if (monday(meal.date) <= turn.week) return "Pick one of your cooking nights from a later week than the one they owe for.";
  if (settlingMeals(g).has(meal.id)) return "This dinner makes up a night you owe, so it can’t be handed over.";
  if (paidMeals(g).has(meal.id)) return `You’re cooking this night in someone else’s place, ${paidMeals(g).get(meal.id)?.owe ? "for a night they owe you" : "for pay"}, so it can’t be handed over.`;
  if (openPay(g, meal.id)) return `You’ve offered this night for someone to cook, ${openPay(g, meal.id)?.owe ? "for a night you’d owe them" : "for pay"}. Cancel that offer first.`;
  const open = callIns(g).filter(c => c.id !== except && c.status !== "declined");
  if (open.some(c => c.turnId === turn.id)) return "You’ve already asked them to cover a night for this one.";
  if (open.some(c => c.mealId === meal.id)) return "Someone has already been asked to cover this dinner.";
  return "";
}

/* ---------- someone cooking your night in your place, for pay or a night owed ---------- */

/**
 * Why `byUserId` can't have `to`, or, `null`, anyone in the group, cook `meal`, one of their own coming cooking nights,
 * in their place, for pay or for a night they'd owe ("" when they can). One request to cover a dinner at a time, whether
 * offered so, called in for a night owed or as a swap. The server and the screens share this check. `except`: an offer
 * already made, checked again.
 */
export function payProblem(g: GroupState, byUserId: string, meal: Dinner, to: string | null, today: string, except?: string): string {
  if (!g.members.some(m => m.userId === byUserId)) return "They’re no longer in this group.";
  if (needsCook(meal) || meal.cookId !== byUserId) return "Pick one of your own cooking nights.";
  if (meal.date < today) return "That dinner has passed.";
  if (calledMeals(g).has(meal.id) || paidMeals(g).has(meal.id)) return "You’re cooking this night in someone else’s place, so it stays yours to cook.";
  if (settlingMeals(g).has(meal.id)) return "This dinner makes up a night you owe, so it can’t be handed over.";
  if (meal.swapRequested) return "You’ve asked for a swap on this night. Cancel the swap first.";
  if (callIns(g).some(c => c.mealId === meal.id && c.status === "pending")) return "You’ve asked someone who owes you a night to cover this one. Cancel that request first.";
  if (nightPays(g).some(p => p.id !== except && p.mealId === meal.id && p.status === "pending")) return "You’ve already offered this night. Cancel that offer to change it.";
  if (to === byUserId) return "Choose someone else: it’s your own night.";
  if (to !== null && !g.members.some(m => m.userId === to)) return "They’re not in this group. Choose someone else, or offer it to anyone.";
  return "";
}

/* ---------- money ---------- */

/**
 * The dinners in `week` that `from`'s paid spots pay for: every night someone else cooks, except an earlier return
 * dinner its cook owed them, which is free, and a cooking night of theirs someone covers, for a night they were owed or
 * for pay, which is still theirs. A night waiting for a replacement cook has nobody to pay until someone takes it over.
 */
export function paidNights(g: GroupState, week: string, from: string, free = returnMeals(g)): Dinner[] {
  const called = calledMeals(g), paid = paidMeals(g);
  return g.dinners.filter(d => monday(d.date) === week && !needsCook(d) && d.cookId !== from && free.get(d.id)?.toUserId !== from
    && called.get(d.id)?.byUserId !== from && paid.get(d.id)?.byUserId !== from);
}
/** Whether two lists of dinner nights are the same nights, in any order. */
export const sameNights = (a: number[], b: number[]) => a.length === b.length && a.every(n => b.includes(n));
/**
 * `from`'s paid spots in `week`, each with the terms it's on, oldest first: those kept from before the group's price or
 * dinner nights changed (see SpotPart), then the rest on its terms now. Spots that go, go newest first, so kept terms
 * never pass to a spot taken since.
 */
export function spotParts(g: Pick<GroupState, "paidSpots" | "keptSpots" | "weeklyPrice" | "nights">, week: string, from: string): SpotPart[] {
  let left = g.paidSpots[week]?.[from] || 0;
  const parts: SpotPart[] = [];
  for (const p of g.keptSpots?.[week]?.[from] ?? []) {
    const spots = Math.min(left, p.spots);
    if (spots <= 0) break;
    parts.push({ ...p, spots });
    left -= spots;
  }
  if (left > 0) parts.push({ spots: left, cents: g.weeklyPrice, nights: g.nights });
  return parts;
}
/** The dinners of paidNights `from`'s paid spots in `week` pay a share of: those on the nights a spot was taken for. */
export function sharedNights(g: GroupState, week: string, from: string, free = returnMeals(g)): Dinner[] {
  const parts = spotParts(g, week, from);
  return paidNights(g, week, from, free).filter(d => parts.some(p => p.nights.includes(weekdayOf(d.date))));
}

/**
 * Every number of nights a week can have (1 to 7) divides this, so a share of a spot's price for some of them is an
 * exact whole number of 1/SHARE_SCALE pennies (see shareOut).
 */
export const SHARE_SCALE = 420;
/**
 * `exact` amounts, each in 1/`scale` pennies, in whole pennies that add up to their total rounded to the penny (half
 * up): each rounded down, then the pennies left over one each to the largest fractions, a tie to the earlier in
 * `exact`. `fixed[i]`, when it's `exact[i]` rounded down or up, is kept as it is (a transfer already marked) and the
 * rest share what's left the same way, never below their own amount rounded down nor above it rounded up.
 */
export function shareOut(exact: number[], scale: number, fixed: (number | undefined)[] = []): number[] {
  const down = exact.map(n => Math.floor(n / scale)), up = exact.map(n => Math.ceil(n / scale));
  const kept = exact.map((_, i) => (fixed[i] === down[i] || fixed[i] === up[i] ? fixed[i] : undefined));
  const total = Math.floor((2 * exact.reduce((a, b) => a + b, 0) + scale) / (2 * scale));
  let left = total - exact.reduce((sum, _, i) => sum + (kept[i] ?? down[i]), 0);
  const out = exact.map((_, i) => kept[i] ?? down[i]);
  const order = exact.map((_, i) => i).filter(i => kept[i] === undefined && exact[i] % scale > 0)
    .sort((a, b) => exact[b] % scale - exact[a] % scale || a - b);
  for (const i of order) if (left-- > 0) out[i]++;
  return out;
}
/** A line's marks as Money last saved them: sent, received, and whether a host wrote it off rather than anyone settling it. */
const marks = (old?: Payment) => ({ sent: !!old?.sent, received: !!old?.received, ...(old?.writtenOff ? { writtenOff: old.writtenOff } : {}) });
export function ledger(g: GroupState, week: string): Payment[] {
  const lines: Payment[] = [];
  const free = returnMeals(g);
  for (const [from, count] of Object.entries(g.paidSpots[week] || {})) {
    if (!count) continue;
    // Each spot pays its share of each night it was taken for, at its own price: the group's terms now, or those kept
    // from before they changed. A dinner on a night none was taken for gets nothing from them.
    const parts = spotParts(g, week, from);
    const cooks = new Map<string, { nights: number[]; first: string }>();
    for (const d of paidNights(g, week, from, free)) {
      const day = weekdayOf(d.date), cook = cooks.get(d.cookId) ?? { nights: parts.map(() => 0), first: d.date };
      parts.forEach((p, i) => { if (p.nights.includes(day)) cook.nights[i]++; });
      if (d.date < cook.first) cook.first = d.date;
      cooks.set(d.cookId, cook);
    }
    // Shared out to the penny: the cooks' shares add up to exactly what the spots cost for the nights cooked, a penny
    // left over going to whoever cooks first that week. A share already marked sent or received keeps its amount.
    const order = [...cooks.keys()].sort((a, b) => cooks.get(a)!.first.localeCompare(cooks.get(b)!.first) || a.localeCompare(b));
    const key = (to: string) => `${week}|${from}|${to}`;
    const shares = shareOut(
      order.map(to => parts.reduce((sum, p, i) => sum + p.cents * p.spots * cooks.get(to)!.nights[i] * (SHARE_SCALE / p.nights.length), 0)),
      SHARE_SCALE, order.map(to => g.payments.find(p => p.key === key(to) && (p.sent || p.received))?.cents));
    for (const to of cooks.keys()) {
      const cents = shares[order.indexOf(to)];
      const old = g.payments.find(p => p.key === key(to) && p.cents === cents);
      if (cents) lines.push({ key: key(to), week, from, to, cents, ...marks(old) });
    }
  }
  // One cook paid for the whole week: the amount agreed, all to the cook chosen, on a line of its own.
  for (const p of weekPays(g)) {
    if (p.week !== week || !p.cents) continue;
    const key = `${week}|${p.userId}|${p.toUserId}|week`;
    const old = g.payments.find(x => x.key === key && x.cents === p.cents);
    lines.push({ key, week, from: p.userId, to: p.toUserId, cents: p.cents, ...marks(old), kind: "week" });
  }
  // Someone paid to cook a night in its cook's place: the amount agreed, all to whoever cooks it, a line for each night.
  // One cooked for a night owed instead has no amount, so no line (see OwedTurn.night).
  for (const p of paidMeals(g).values()) {
    if (monday(p.date) !== week || !p.cents || !p.toUserId) continue;
    const key = `${week}|${p.byUserId}|${p.toUserId}|night|${p.mealId}`;
    const old = g.payments.find(x => x.key === key && x.cents === p.cents);
    lines.push({ key, week, from: p.byUserId, to: p.toUserId, cents: p.cents, ...marks(old), kind: "night", night: p.mealId });
  }
  // Earlier direct payments, each on a line of its own, all to that dinner's cook: once for a household, or for each diner paid for.
  const seen = new Set<string>();
  for (const p of dinnerPays(g)) {
    const d = g.dinners.find(x => x.id === p.mealId);
    if (!d || monday(d.date) !== week) continue;
    const key = `${week}|${p.userId}|${d.cookId}|${d.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cents = paidCents(g, p.userId, d, free);
    const old = g.payments.find(x => x.key === key && x.cents === cents);
    if (cents) lines.push({ key, week, from: p.userId, to: d.cookId, cents, ...marks(old), mealId: d.id });
  }
  // Payments of kinds no longer made, put away once their week was over: each exactly as it was then, under its old key,
  // so its marks still hold and it can still be settled (see ArchivedPay).
  for (const a of archivedPays(g)) {
    if (a.week !== week) continue;
    const old = g.payments.find(x => x.key === a.key && x.cents === a.cents);
    lines.push({ key: a.key, week, from: a.from, to: a.to, cents: a.cents, ...marks(old), archived: true, ...(a.kind === "week" ? { kind: "week" as const } : a.mealId ? { mealId: a.mealId } : {}) });
  }
  return lines;
}
/**
 * Every week with money in it: paid spots, a cook paid for the week, someone paid to cook a night, an earlier direct
 * payment for one of its dinners, or a payment put away as history.
 */
export function ledgerWeeks(g: GroupState): string[] {
  const weeks = new Set([...Object.keys(g.paidSpots), ...weekPays(g).map(p => p.week), ...[...paidMeals(g).values()].filter(p => p.cents).map(p => monday(p.date)), ...archivedPays(g).map(a => a.week)]);
  for (const p of dinnerPays(g)) {
    const d = g.dinners.find(x => x.id === p.mealId);
    if (d) weeks.add(monday(d.date));
  }
  return [...weeks].sort();
}

/**
 * What a change from `before` to `after` does to `userId`'s direct payments for dinners in `week`, as Money shows them:
 * `kept`, each still owed exactly as agreed, and `changed`, each that shrinks or goes, with its amount after (0 when it
 * goes). The screens show both before a payment to one cook for the week is confirmed.
 */
export function directPayChanges(before: GroupState, after: GroupState, userId: string, week: string) {
  const now = ledger(after, week), cents = (l: Payment) => now.find(x => x.key === l.key)?.cents ?? 0;
  const mine = ledger(before, week).filter(l => l.from === userId && l.mealId);
  return { kept: mine.filter(l => cents(l) === l.cents), changed: mine.filter(l => cents(l) !== l.cents).map(line => ({ line, cents: cents(line) })) };
}

/** Whether `after` would change a transfer `before` records as sent or received. */
export function changesTransfer(before: GroupState, after: GroupState): boolean {
  // One ledger per week asked about: a group with years of marked payments asks about the same few weeks many times.
  const lines = new Map<string, Payment[]>();
  const after_ = (week: string) => {
    let l = lines.get(week);
    if (!l) lines.set(week, l = ledger(after, week));
    return l;
  };
  return before.payments.some(p => (p.sent || p.received) && after_(p.week).find(l => l.key === p.key)?.cents !== p.cents);
}

/* ---------- a usual week: a regular cooking night, and joining dinners automatically ---------- */

/** How far usual weeks reach: this week and the next three, from tomorrow on. Today is always up to people themselves. */
export const PLAN_WEEKS = 4;
export function addDays(date: string, n: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** The calendar date the moment `ms` falls on in `timeZone`, as YYYY-MM-DD. */
export const dateIn = (ms: number, timeZone = "Europe/London") =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
/** Whole days from `from` to `to`, both YYYY-MM-DD: negative when `to` is the earlier. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + "T12:00:00Z") - Date.parse(from + "T12:00:00Z")) / 86400000);
/** Monday = 0 through Sunday = 6, as in `GroupState.nights`. */
export const weekdayOf = (date: string) => (new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7;
/** The last day usual weeks reach from `today`. */
export const planEnd = (today: string) => weekEnd(addDays(monday(today), 7 * (PLAN_WEEKS - 1)));
/** Whether usual weeks act on `date` yet: after today, up to planEnd. */
export const inPlanReach = (date: string, today: string) => date > today && date <= planEnd(today);
/** The coming dates of a regular night that usual weeks act on. */
export function planDates(night: number, today: string): string[] {
  return Array.from({ length: PLAN_WEEKS }, (_, i) => addDays(monday(today), 7 * i + night)).filter(d => inPlanReach(d, today));
}

/** A planned dinner's id. The same cook and night always give the same id, so every copy of the group agrees on it. */
export function planMealId(userId: string, date: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < userId.length; i++) { h ^= userId.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `plan-${date}-${(h >>> 0).toString(36)}`;
}

/**
 * The dinner `userId`'s regular night claims on `date`: their usual settings at their cook location, no menu until
 * they give one, and everyone waiting for a cook that night booked in as they asked.
 */
export function plannedDinner(g: GroupState, userId: string, date: string): Dinner | undefined {
  const c = g.members.find(m => m.userId === userId)?.plan?.cook;
  const venue = getCookLocation(g, userId);
  if (!c || !venue) return undefined;
  const rsvps: Record<string, RSVP> = {};
  for (const r of waitingOn(g, date)) if (r.userId !== userId) rsvps[r.userId] = { mode: r.mode, dinerIds: [...r.dinerIds] };
  return {
    id: planMealId(userId, date), date, menu: "", ingredients: "", allergens: "", note: "", cookId: userId, venueId: venue.id,
    time: c.time, pickupTime: c.pickupTime, allowTable: c.allowTable, allowPickup: c.allowPickup, seats: c.seats, swapRequested: false, rsvps, planned: true,
  };
}

/**
 * Where `userId`'s regular night stands on `date`. "open": claimed with the next change or load. "cooking": they
 * cook that day; "taken": someone else does; "replacing": a dinner given up there waits for a replacement cook, never
 * claimed back for anyone; "skipped": they skip that week; "covered": they already pay or owe for
 * that week, pay a cook for it, or paid for one of its dinners, so cooking isn't added on top; "place": no cook location; "waiting": someone waiting for a cook that
 * night asked for a plate the usual settings don't offer; "paid": claiming it would change a transfer already marked;
 * "off": not one of the group's dinner nights any more; "none": no regular night. The server and the screens share this.
 */
export type NightStatus = "open" | "cooking" | "taken" | "replacing" | "skipped" | "covered" | "place" | "waiting" | "paid" | "off" | "none";
export function regularNight(g: GroupState, userId: string, date: string): NightStatus {
  const m = g.members.find(x => x.userId === userId);
  const c = m?.plan?.cook;
  if (!m || !c) return "none";
  if (!g.nights.includes(c.night)) return "off";
  const d = g.dinners.find(x => x.date === date);
  if (d) return d.cookId === userId ? "cooking" : needsCook(d) ? "replacing" : "taken";
  const week = monday(date);
  if (m.plan?.skipWeeks?.includes(week)) return "skipped";
  if ((g.paidSpots[week]?.[userId] || 0) > 0 || owedIn(g, userId, week).length > 0 || weekPayOf(g, userId, week) || paysIn(g, userId, week).length > 0) return "covered";
  const meal = plannedDinner(g, userId, date);
  if (!meal) return "place";
  const plates = Object.values(meal.rsvps);
  const table = m.diners.length + plates.filter(r => r.mode === "table").reduce((n, r) => n + r.dinerIds.length, 0);
  if (table > meal.seats || plates.some(r => (r.mode === "table" && !meal.allowTable) || (r.mode === "pickup" && !meal.allowPickup))) return "waiting";
  if (changesTransfer(g, { ...g, dinners: [...g.dinners, meal] })) return "paid";
  return "open";
}

/** How a usual week eats on `night` of the week (0 = Monday): what it says for that night, else its `mode`. */
export const joinMode = (j: JoinPlan, night: number): JoinMode => j.byDay?.[night] ?? j.mode;

/**
 * Whether `userId`'s usual week books them into `meal`. "joined" or "skipped": it booked or skipped them, or skips
 * them with the next change (a night they said they won't come, or a night of the week they skip). "open": booked with
 * the next change or load, the way they eat that night of the week (see joinMode).
 * "answered": they answered themselves, which always sticks. Not booked: "cover", their week isn't covered for
 * everyone they bring, never for a household taking part as a cook (see needsCover); "full", no room at the table for
 * all of them; "mode", their way of eating isn't offered;
 * "replacing", it waits for a replacement cook, so nobody new is booked until someone takes it over.
 * "out": today, past or beyond PLAN_WEEKS. "cook": it's theirs. "none": they don't join automatically.
 * Never partly: a household is booked as it asked or not at all, and only ever on cover it already has.
 */
export type PlateStatus = "open" | "joined" | "skipped" | "answered" | "cover" | "full" | "mode" | "replacing" | "out" | "cook" | "none";
export function autoPlate(g: GroupState, userId: string, meal: Dinner, today: string): PlateStatus {
  const m = g.members.find(x => x.userId === userId);
  const j = m?.plan?.join;
  if (!m || !j || !j.dinerIds.every(id => m.diners.some(x => x.id === id))) return "none";
  if (meal.cookId === userId) return "cook";
  const r = meal.rsvps[userId];
  if (r) return !r.auto ? "answered" : r.mode === "skip" ? "skipped" : "joined";
  if (!inPlanReach(meal.date, today)) return "out";
  const mode = joinMode(j, weekdayOf(meal.date));
  if (mode === "skip" || m.plan?.skipDates?.includes(meal.date)) return "skipped";
  if (needsCook(meal)) return "replacing";
  if ((mode === "table" && !meal.allowTable) || (mode === "pickup" && !meal.allowPickup)) return "mode";
  if (needsCover(m) && coverage(g, userId, monday(meal.date)) < j.dinerIds.length) return "cover";
  if (mode === "table") {
    const cook = g.members.find(x => x.userId === meal.cookId)?.diners.length ?? 0;
    const seated = Object.values(meal.rsvps).filter(x => x.mode === "table").reduce((n, x) => n + x.dinerIds.length, 0);
    if (cook + seated + j.dinerIds.length > meal.seats) return "full";
  }
  return "open";
}

/* ---------- an ongoing paid spot ---------- */

/** The weeks usual weeks reach from `today`, by their Mondays: this one and the next PLAN_WEEKS - 1. */
export const planWeeks = (today: string) => Array.from({ length: PLAN_WEEKS }, (_, i) => addDays(monday(today), 7 * i));
/** The first complete week after `today`: where an ongoing spot starts unless its household asks for this week too. */
export const nextWeek = (today: string) => addDays(monday(today), 7);
/** Whether a dinner in `week` has already happened: its cover can be added to, never taken back. */
export const weekStarted = (g: Pick<GroupState, "dinners">, week: string, today: string) => g.dinners.some(d => monday(d.date) === week && d.date < today);
/** An ongoing spot for `userId`'s whole household at the group's price now, as it would be agreed. */
export function spotTerms(g: Pick<GroupState, "members" | "weeklyPrice" | "currency">, userId: string): SpotTerms | null {
  const m = g.members.find(x => x.userId === userId);
  return m ? { diners: m.diners.length, cents: g.weeklyPrice, currency: g.currency } : null;
}
export const sameTerms = (a: SpotTerms, b: SpotTerms) => a.diners === b.diners && a.cents === b.cents && a.currency === b.currency;
/** What `terms` come to each week for the whole household: the group's per-person price for each diner. */
export const spotTotal = (terms: SpotTerms) => terms.cents * terms.diners;

/**
 * Where `userId`'s ongoing paid spot stands in `week`. "spot": it put their spots there. "open": it puts them there with
 * the next change or load. Otherwise it leaves the week alone: "cooking", their cooking covers them; "covered", spots,
 * owed nights, a payment to one cook or a direct payment already do; "hand", they set the week by hand; "paused", it's
 * paused, or they no longer take part with paid spots; "before", it starts later; "started", a dinner that week has
 * already happened; "price", the group's price or their household changed since they agreed it; "paid", it would
 * change a transfer already marked. "none": no ongoing spot. The server and the screens share this.
 */
export type SpotStatus = "spot" | "open" | "cooking" | "covered" | "hand" | "paused" | "before" | "started" | "price" | "paid" | "none";
export function spotWeek(g: GroupState, userId: string, week: string, today: string): SpotStatus {
  const m = g.members.find(x => x.userId === userId), s = m?.spot;
  if (!m || !s) return "none";
  const spots = g.paidSpots[week]?.[userId] || 0;
  if (spots > 0 && s.weeks?.includes(week)) return "spot";
  if (cookCredit(g, userId, week)) return "cooking";
  if (spots > 0 || owedIn(g, userId, week).length > 0 || weekPayOf(g, userId, week) || paysIn(g, userId, week).length > 0) return "covered";
  if (s.skipWeeks?.includes(week)) return "hand";
  if (s.paused || m.joiningRole !== "paid") return "paused";
  if (week < s.from) return "before";
  if (weekStarted(g, week, today)) return "started";
  const now = spotTerms(g, userId);
  if (!now || !sameTerms(s, now)) return "price";
  if (changesTransfer(g, { ...g, paidSpots: { ...g.paidSpots, [week]: { ...g.paidSpots[week], [userId]: s.diners } } })) return "paid";
  return "open";
}
