import { cookCredit, ledger, monday, owedIn, weekCooks, weekPayOf } from "./calculations.ts";
import { canAddSpots } from "./joining.ts";
import type { GroupState, PayBasis } from "./types";

/* ---------- covering a week without cooking, as one choice ---------- */

/**
 * How the "Can't cook?" sheet covers a week, chosen once: the week as saved (`now`), a night owed to a cook, a couple
 * covered two ways (`mix`), shared paid spots, or dropping what can still be dropped (`none`). Exactly one is picked, so
 * the week is never paid or owed for twice. Paying is for one of your own cooking nights, from that night (see NightPay),
 * never for a week: a payment to one cook for the week saved before shows as it is, and can only stay or stop.
 */
export type CoverWay = "now" | "owe" | "mix" | "spots" | "none";
/** A couple covered two ways, one way each. */
export type CoverMix = "spot+owe";
export const MIXES: readonly CoverMix[] = ["spot+owe"];

/** What the choice is made from: a household's week as saved, and what can still change. */
export type CoverFacts = {
  /** Diners in the household: 1 or 2. */
  n: number;
  /** Owed nights count once for the whole household, not per diner. */
  household: boolean;
  /** Diners the household's own cooking covers that week. */
  credits: number;
  /** The revision shown when new shared spots are chosen; absent until a group's priced terms first change. */
  termsRevision?: number;
  /** That week's other cooks: who could be owed. */
  cooks: string[];
  /** A dinner that week has happened, so paid spots and owed nights saved can't go down. */
  started: boolean;
  /**
   * Taking part as a cook: in for every dinner without cover, so nothing new is owed or added; spots and owed nights saved
   * can stay or go (see needsCover).
   */
  asCook: boolean;
  spots: number;
  owed: number;
  /** Owed nights already made up: they stay on record. */
  fulfilled: number;
  /**
   * The payment to one cook for the week, saved before paying covered your own night instead. `fixed`: it can't stop, as
   * the week has started or it's marked in Money.
   */
  pay: { to: string; basis: PayBasis; diners: number; cents: number; fixed: boolean } | null;
};
/** What's picked so far: the way, how many of a couple it covers, the mix, and the cook chosen to owe. Nothing is saved until Save. */
export type CoverDraft = { way: CoverWay | null; k: number | null; mix: CoverMix | null; oweTo: string };
export const NO_DRAFT: CoverDraft = { way: null, k: null, mix: null, oweTo: "" };
/** The payment to one cook for the week saved before, once saved: kept as it is, or stopped. Never a new one. */
export type CoverPay = "keep" | "stop";
/** The week once saved: paid spots, owed nights, and any payment to one cook saved before. */
export type CoverTarget = { spots: number; owed: number; pay: CoverPay };
/**
 * A way offered: how many of a couple it could cover (they choose when there's more than one), its mixes, or why it
 * can't be picked now: nobody else cooking, or an owed night that would cover one of a couple twice.
 */
export type CoverOption = { way: CoverWay; ks: number[]; mixes: CoverMix[]; off: "" | "cooks" | "household" };
/** What a draft still needs before it can be saved, or "". */
export type CoverMissing = "" | "way" | "k" | "mix" | "oweTo";

/** `userId`'s week as the cover choice sees it, or null when they're not in the group. */
export function coverFacts(g: GroupState, userId: string, week: string, today: string): CoverFacts | null {
  const m = g.members.find((x) => x.userId === userId);
  if (!m) return null;
  const n = m.diners.length, turns = owedIn(g, userId, week), wp = weekPayOf(g, userId, week);
  const line = ledger(g, week).find((l) => l.kind === "week" && l.from === userId);
  const marked = !!line?.sent || !!line?.received;
  const started = g.dinners.some((d) => monday(d.date) === week && d.date < today);
  return {
    n, household: g.contributionRule === "household", credits: cookCredit(g, userId, week),
    ...(g.termsRevision === undefined ? {} : { termsRevision: g.termsRevision }),
    cooks: weekCooks(g, userId, week), started, asCook: !canAddSpots(m), spots: g.paidSpots[week]?.[userId] || 0, owed: turns.length,
    fulfilled: turns.filter((t) => t.status === "fulfilled").length,
    pay: wp ? { to: wp.toUserId, basis: wp.basis, diners: wp.diners, cents: wp.cents, fixed: started || marked } : null,
  };
}

const owedCover = (f: CoverFacts, owed: number) => (f.household ? (owed ? f.n : 0) : Math.min(f.n, owed));
/** Diners the payment saved covers while it's kept: the household when paid once for it, else those paid for. */
const payCover = (f: CoverFacts, p: CoverPay) => (p === "keep" && f.pay ? (f.pay.basis === "household" ? f.n : Math.min(f.n, f.pay.diners)) : 0);
/** Diners covered once `t` is saved, cooking included: more than `n` covers someone twice. */
export const coverCount = (f: CoverFacts, t: CoverTarget) => f.credits + t.spots + owedCover(f, t.owed) + payCover(f, t.pay);
export const hasCover = (f: CoverFacts) => f.spots > 0 || f.owed > 0 || !!f.pay;
/** The week as saved. */
export const savedCover = (f: CoverFacts): CoverTarget => ({ spots: f.spots, owed: f.owed, pay: "keep" });
/**
 * What stays whatever is chosen: paid spots and owed nights once the week has started, nights made up, and a payment
 * that can't stop. Everything else saved gives way to the way chosen, only once it's saved.
 */
export function coverFloor(f: CoverFacts): CoverTarget {
  return { spots: f.started ? f.spots : 0, owed: f.started ? f.owed : Math.min(f.owed, f.fulfilled), pay: f.pay?.fixed ? "keep" : "stop" };
}
/** Diners a way can cover: everyone cooking and what stays leave. */
export const coverRest = (f: CoverFacts) => Math.max(0, f.n - coverCount(f, coverFloor(f)));

/** Whether `t` is the week exactly as saved: saving it would change nothing. */
export const coverSame = (f: CoverFacts, t: CoverTarget) => t.spots === f.spots && t.owed === f.owed && (t.pay === "keep" || !f.pay);
/** The `weekPay` to send for `p`: left out to keep the payment saved, or null to stop it. Never a new one (see WeekPay). */
export const coverWeekPay = (f: CoverFacts, p: CoverPay) => (p === "stop" && f.pay ? null : undefined);
/**
 * What saving `t` sends with "week.cover": the spots and owed nights picked, the cook any new night is owed to, and the
 * payment saved before stopped, as it was shown (`was`), so the server refuses it if it moved.
 */
export function coverFields(f: CoverFacts, t: CoverTarget, week: string, oweTo: string) {
  const weekPay = coverWeekPay(f, t.pay);
  return {
    week, spots: t.spots, owed: t.owed, ...(t.owed > f.owed ? { owedTo: oweTo } : {}),
    ...(t.spots > f.spots && f.termsRevision !== undefined ? { termsRevision: f.termsRevision } : {}),
    ...(weekPay === undefined ? {} : { weekPay, ...(f.pay ? { was: { toUserId: f.pay.to, cents: f.pay.cents } } : {}) }),
  };
}

const upTo = (r: number) => Array.from({ length: r }, (_, i) => i + 1);
/**
 * Every way this household can pick, in order: what's saved first, owing a night, a couple's two ways, then shared paid
 * spots and dropping what can be. None covers anyone twice beside cooking and what stays. Taking part as a cook, there's
 * nothing to owe or add, as a cook is in for every dinner: only keeping fewer of the spots saved, or dropping what can be.
 */
export function coverOptions(f: CoverFacts): CoverOption[] {
  const floor = coverFloor(f), r = coverRest(f), cooks = f.cooks.length > 0, saved = hasCover(f);
  const out: CoverOption[] = [];
  const offer = (way: CoverWay, ks: number[] = [], off: CoverOption["off"] = "", mixes: CoverMix[] = []) => { out.push({ way, ks, mixes, off }); };
  if (saved) offer("now");
  if (r > 0 && !f.asCook) {
    // Nights already owed need nobody new; any more need a cook to owe.
    const all = f.household ? [1] : upTo(r), ks = all.filter((k) => cooks || floor.owed + k <= f.owed);
    offer("owe", ks.length ? ks : all, f.household && r < f.n ? "household" : !ks.length ? "cooks" : "");
  }
  if (f.n === 2 && !f.household && r === 2 && !f.asCook) {
    const mixes = MIXES.filter((m) => !m.includes("owe") || cooks || f.owed >= 1);
    if (mixes.length) offer("mix", [], "", mixes);
  }
  if (r > 0) {
    // A cook only keeps spots already saved: fewer of them, or them without the rest. Keeping everything is "now".
    const ks = upTo(r).filter((k) => !f.asCook || (floor.spots + k <= f.spots && !coverSame(f, { spots: floor.spots + k, owed: floor.owed, pay: floor.pay })));
    if (ks.length) offer("spots", ks);
  }
  if (saved && !coverSame(f, floor)) offer("none");
  return out;
}

/**
 * The week `d` would save, and what it still needs first. With no way picked it's the week as saved, changing nothing;
 * a way no longer on offer falls back the same way. `target` is null until how many, or which mix, is known.
 */
export function coverChoice(f: CoverFacts, d: CoverDraft): { way: CoverWay | null; target: CoverTarget | null; missing: CoverMissing } {
  const options = coverOptions(f);
  const live = (w: CoverWay | null) => options.find((o) => o.way === w && !o.off);
  const opt = live(d.way) ?? live("now");
  if (!opt) return { way: null, target: null, missing: "way" };
  const way = opt.way, floor = coverFloor(f);
  if (way === "now") return { way, target: savedCover(f), missing: "" };
  if (way === "none") return { way, target: floor, missing: "" };
  const named = (owed: number) => owed <= f.owed || f.cooks.includes(d.oweTo);
  if (way === "mix") {
    const m = opt.mixes.length === 1 ? opt.mixes[0] : d.mix && opt.mixes.includes(d.mix) ? d.mix : null;
    if (!m) return { way, target: null, missing: "mix" };
    const target: CoverTarget = { spots: m.includes("spot") ? 1 : 0, owed: m.includes("owe") ? 1 : 0, pay: floor.pay };
    return { way, target, missing: named(target.owed) ? "" : "oweTo" };
  }
  const k = opt.ks.length === 1 ? opt.ks[0] : d.k !== null && opt.ks.includes(d.k) ? d.k : null;
  if (k === null) return { way, target: null, missing: "k" };
  if (way === "owe") {
    const target: CoverTarget = { spots: floor.spots, owed: floor.owed + k, pay: floor.pay };
    return { way, target, missing: named(target.owed) ? "" : "oweTo" };
  }
  return { way, target: { spots: floor.spots + k, owed: floor.owed, pay: floor.pay }, missing: "" };
}

/** Picking another way starts it afresh: unsaved picks it doesn't use go, and nothing saved changes until Save. */
export function pickWay(d: CoverDraft, way: CoverWay): CoverDraft {
  if (d.way === way) return d;
  return { way, k: null, mix: null, oweTo: way === "owe" || way === "mix" ? d.oweTo : "" };
}
/** Picking a couple's mix keeps only the cook it uses. */
export const pickMix = (d: CoverDraft, mix: CoverMix): CoverDraft => ({ ...d, mix, oweTo: mix.includes("owe") ? d.oweTo : "" });
