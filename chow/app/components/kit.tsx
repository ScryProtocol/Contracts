"use client";

// Shared helpers for the chow screens: dates, people, dinner tallies, rule copy, clipboard, calendar.
// Pure presentation logic. The server stays the authority for every rule.

import { withBase } from "../lib/base-path";
import { useSyncExternalStore, type CSSProperties } from "react";
import type { Color, ContributionRule, Diner, Dinner, DinnerRequest, Eligibility, FoodStyle, GroupState, MascotId, Member, OwedTurn, SpotTerms, Venue } from "../lib/types";
import { FOOD_STYLES, cookCredit, coverage, dinnerRequests, monday, owedTurns, returnMeals, settleProblem, spotTotal } from "../lib/calculations";
import { needsCover } from "../lib/joining";
import { mascotId } from "../lib/mascots";
import { datePlus } from "../lib/client";
import { isDemoGroup } from "../lib/demo-groups";
import { money } from "./ui";

export const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DAY_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAY_WORLD: Color[] = ["salmon", "matcha", "yolk", "sakura", "ube", "soda", "salmon"];
export const COLORS: Color[] = ["yolk", "salmon", "matcha", "sakura", "ube", "soda"];
export const COLOR_NAME: Record<Color, string> = { yolk: "Yolk", salmon: "Salmon", matcha: "Matcha", sakura: "Sakura", ube: "Ube", soda: "Soda" };
export const ALLERGENS = ["Gluten", "Dairy", "Eggs", "Tree nuts", "Peanuts", "Soy", "Fish", "Shellfish", "Sesame"];

/* ---------- dates ---------- */

/** Today in London, matching the server's idea of "past". */
export function londonToday(): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
export const thisMonday = () => monday(londonToday());
const asDate = (day: string) => new Date(day + "T12:00:00Z");
/** Monday = 0 through Sunday = 6, matching group.nights. */
export const weekday = (day: string) => (asDate(day).getUTCDay() + 6) % 7;
export function fmtDay(day: string, o: Intl.DateTimeFormatOptions): string {
  const d = asDate(day);
  return isNaN(d.getTime()) ? day : new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(d);
}
export const shortDate = (day: string) => fmtDay(day, { day: "numeric", month: "short" });
export const dayShort = (day: string) => DAY_SHORT[weekday(day)] ?? "";
export const dayName = (day: string) => DAY_LONG[weekday(day)] ?? "";
export const dayLabel = (day: string) => `${dayShort(day)} ${shortDate(day)}`;
export const longDate = (day: string) => fmtDay(day, { weekday: "long", day: "numeric", month: "long" });
export const dayOfMonth = (day: string) => Number(day.slice(8, 10)) || 0;
export const worldOf = (day: string): Color => DAY_WORLD[weekday(day)] ?? "yolk";
export function dayVars(day: string): CSSProperties {
  const w = worldOf(day);
  return { "--d": `var(--${w})`, "--ds": `var(--${w}-soft)`, "--de": `var(--${w}-edge)`, "--w-soft": `var(--${w}-soft)` } as CSSProperties;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "18:30" -> "6:30 pm", "19:00" -> "7 pm". */
export function fmtTime(t: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t || "");
  if (!m) return t || "";
  const h0 = Number(m[1]);
  const min = Number(m[2]);
  const h = h0 % 12 || 12;
  return (min ? `${h}:${pad(min)}` : String(h)) + (h0 >= 12 ? " pm" : " am");
}
export function clockOf(at: number): string {
  const d = new Date(at);
  return fmtTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
}
export function addMinutes(t: string, minutes: number): string {
  const [h, mi] = (t || "19:00").split(":").map(Number);
  const x = Math.max(0, Math.min(23 * 60 + 59, (h ?? 0) * 60 + (mi ?? 0) + minutes));
  return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
}

export const weekDays = (week: string) => Array.from({ length: 7 }, (_, i) => datePlus(week, i));
/**
 * The configured dinner nights of a week, plus any day that already has a dinner or someone waiting for a cook, as a
 * night the group stopped having keeps those.
 */
export function nightDates(group: GroupState, week: string): string[] {
  return weekDays(week).filter((day) => group.nights.includes(weekday(day)) || group.dinners.some((d) => d.date === day) || dinnerRequests(group).some((r) => r.date === day));
}
/** This week, unless every dinner night of it has already passed. */
export function defaultWeek(group: GroupState): string {
  const cur = thisMonday();
  const today = londonToday();
  const nights = nightDates(group, cur);
  return nights.length > 0 && nights.every((d) => d < today) ? datePlus(cur, 7) : cur;
}
export function relWeek(week: string): string {
  const diff = Math.round((asDate(week).getTime() - asDate(thisMonday()).getTime()) / 864e5 / 7);
  if (diff === 0) return "this week";
  if (diff === 1) return "next week";
  if (diff === -1) return "last week";
  return diff > 0 ? `in ${diff} weeks` : `${-diff} weeks ago`;
}
export function weekPhrase(week: string): string {
  const r = relWeek(week);
  return r === "this week" || r === "next week" || r === "last week" ? r : `the week of ${shortDate(week)}`;
}
export function nextOpenNight(group: GroupState, from: string, span = 14): string | null {
  for (let i = 0; i < span; i++) {
    const day = datePlus(from, i);
    if (group.nights.includes(weekday(day)) && !group.dinners.some((d) => d.date === day)) return day;
  }
  return null;
}
export function greet(): string {
  const h = new Date().getHours();
  return h < 5 ? "Up late" : h < 12 ? "Morning" : h < 18 ? "Afternoon" : "Evening";
}
export function ago(at: number): string {
  const s = Math.max(0, (Date.now() - at) / 1000);
  if (s < 90) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${plural(h, "hour")} ago`;
  const d = Math.round(h / 24);
  if (d < 14) return `${plural(d, "day")} ago`;
  return new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/* ---------- words ---------- */

export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export function joinAnd(items: string[]): string {
  if (items.length < 2) return items.join("");
  return items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
}
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const firstName = (name: string) => (name || "").trim().split(/\s+/)[0] || name || "Someone";
/** "Mia and Jo" for a couple, "Sam" for one. */
export const householdNames = (diners: { name: string }[]) => joinAnd(diners.map((d) => firstName(d.name)));
/**
 * What an error has to say to people, else `fallback`. Only a plain Error carries that (../lib/client and the rules
 * throw them with their copy; see messageOf in ../lib/use-chow.ts): a network, parse or abort failure (TypeError,
 * SyntaxError, AbortError) has only a browser's words, so gets the fallback.
 */
export const failure = (e: unknown, fallback: string) => (e instanceof Error && e.name === "Error" && e.message ? e.message : fallback);
export function allergenList(text: string): string[] {
  return (text || "").split(/[,;\n]+|\s+and\s+/i).map((s) => s.trim()).filter(Boolean).slice(0, 12);
}
export const nightNames = (nights: number[]) => [...nights].sort((a, b) => a - b).map((n) => DAY_SHORT[n] ?? "").filter(Boolean);
export const nightLongNames = (nights: number[]) => [...nights].sort((a, b) => a - b).map((n) => DAY_LONG[n] ?? "").filter(Boolean);

/* ---------- groups, rules ---------- */

export const ELIGIBILITY_LABEL: Record<Eligibility, string> = { singles: "Singles only", couples: "Couples only", mixed: "Singles & couples" };
export const ELIGIBILITY_SHORT: Record<Eligibility, string> = { singles: "Singles", couples: "Couples", mixed: "Mixed" };
export function eligibilityText(e: Eligibility): string {
  if (e === "singles") return "Everyone joins on their own and books one plate.";
  if (e === "couples") return "Every household is two people, and one account books for both.";
  return "Solo diners and couples at the same table. Couples book for two.";
}
export const peopleFor = (e: Eligibility): 1 | 2 | 3 => (e === "singles" ? 1 : e === "couples" ? 2 : 3);
export const RULE_LABEL: Record<ContributionRule, string> = { household: "Cooking counts per household", individual: "Cooking counts per diner" };
/** `rest`: what covers the other one of a couple cooking once, as their way of taking part allows (see COOK_REST). */
export function ruleText(rule: ContributionRule, party?: number | null, rest = "a paid spot or an owed night"): string {
  if (rule === "household") {
    if (party === 2) return "Cook one night and both of you eat all week.";
    if (party === 1) return "Cook one night and you eat all week.";
    return "Cook one night and your whole household eats all week.";
  }
  if (party === 2) return `Each night you cook covers one of you. Cook twice, or cook once and add ${rest}.`;
  if (party === 1) return "Cook one night and you eat all week.";
  return `Each night you cook covers one person. A couple cooks twice, or once plus ${rest}.`;
}
/** What a cook adds beside cooking once: an owed night, never a shared spot (see canAddSpots). */
export const COOK_REST = "an owed night";
/** A cook's way of taking part, in a line: in for every dinner, whether or not they cook (see needsCover). */
export const COOK_IN = "Cooks are in for every dinner, whether or not they cook that week, and never pay or owe to book one.";
export const fits = (e: Eligibility, size: number) => e === "mixed" || size === (e === "singles" ? 1 : 2);

/* ---------- food style: the group's cooking, never anyone's allergies ---------- */

export const FOOD_STYLE_LABEL: Record<FoodStyle, string> = { meat: "Meat", vegetarian: "Vegetarian", vegan: "Vegan", pescatarian: "Pescatarian" };
export const FOOD_STYLE_UNSET = "Food style not set";
export const FOOD_STYLE_LIST: FoodStyle[] = [...FOOD_STYLES];
export const isFoodStyle = (v: unknown): v is FoodStyle => typeof v === "string" && (FOOD_STYLES as readonly string[]).includes(v);
/** Older groups have no style: say so plainly rather than guessing one. */
export const foodStyleLabel = (s?: string) => (isFoodStyle(s) ? FOOD_STYLE_LABEL[s] : FOOD_STYLE_UNSET);
export function foodStyleText(s?: string): string {
  if (s === "meat") return "Dinners can include meat and fish, alongside veg.";
  if (s === "vegetarian") return "No meat or fish. Eggs and dairy can be used.";
  if (s === "vegan") return "Nothing from animals: no meat, fish, eggs, dairy or honey.";
  if (s === "pescatarian") return "Fish and veg, but no meat.";
  return "The hosts haven’t said what the group cooks yet. Ask them before you join.";
}

export const memberOf = (group: GroupState, uid: string): Member | undefined => group.members.find((m) => m.userId === uid);
export function isHostIn(group: GroupState, uid: string): boolean {
  const m = memberOf(group, uid);
  return group.ownerId === uid || m?.role === "owner" || m?.role === "host";
}
export const dinerCount = (group: GroupState) => group.members.reduce((n, m) => n + m.diners.length, 0);
export function dinerLookup(group: GroupState): Map<string, Diner> {
  const map = new Map<string, Diner>();
  for (const m of group.members) for (const d of m.diners) map.set(d.id, d);
  return map;
}
export function namesFor(group: GroupState, ids: string[]): string {
  const map = dinerLookup(group);
  return joinAnd(ids.map((id) => firstName(map.get(id)?.name ?? "someone")));
}
export const nameOf = (group: GroupState, uid: string) => memberOf(group, uid)?.name ?? "A former member";
/** "Mo and Eli", "Ada", or "a former member". */
export function householdOf(group: GroupState, uid: string): string {
  const m = memberOf(group, uid);
  return m ? householdNames(m.diners) : "a former member";
}
/** "owes" for one person, "owe" for a couple or "you". */
export const owesWord = (who: string) => (who === "you" || who === "You" || who.includes(" and ") ? "owe" : "owes");
export const colorOf = (group: GroupState, uid: string): Color => memberOf(group, uid)?.color ?? "ube";
export const mascotOf = (group: GroupState, uid: string): MascotId => mascotId(memberOf(group, uid)?.mascot);

/**
 * Diners a household's cooking covers in a week under the group's rule.
 * A dinner used to make up an owed night counts for that earlier week instead, never twice.
 */
export const cookCredits = (group: GroupState, uid: string, week: string): number => cookCredit(group, uid, week);
/**
 * Diners still free for other cover once cooking counts: what paid spots and owed nights can fill. None for a household
 * taking part as a cook, which needs no cover (see needsCover).
 */
export function coverRoom(group: GroupState, uid: string, week: string): number {
  const m = memberOf(group, uid);
  return m && needsCover(m) ? Math.max(0, m.diners.length - cookCredits(group, uid, week)) : 0;
}

/* ---------- owed cooking nights ---------- */

/** The nights `uid` owes as cover for `week`: never one owed for a night someone cooked in their place (see OwedTurn.night). */
export const owedFor = (group: GroupState, uid: string, week: string) => owedTurns(group).filter((t) => t.userId === uid && t.week === week && !t.night);
export const pendingOwed = (group: GroupState, uid: string) =>
  owedTurns(group).filter((t) => t.userId === uid && t.status === "pending").sort((a, b) => a.week.localeCompare(b.week));
/** The group's rule for owing, for a household of `party`. */
export function owedRuleText(rule: ContributionRule, party?: number | null): string {
  if (rule === "household") {
    return party === 2 ? "Cooking counts per household here, so one owed night covers both of you."
      : party === 1 ? "One owed night covers you for the week."
      : "Cooking counts per household here, so one owed night covers a whole household, couples included.";
  }
  return party === 2 ? "Cooking counts per diner here, so each owed night covers one of you. Covering both of you means owing two nights."
    : party === 1 ? "One owed night covers you for the week."
    : "Cooking counts per diner here, so each owed night covers one person. A couple owes two nights to cover both.";
}
/**
 * Past dinners that can make up `turn` now, newest first: the cooking night its debtor covered for the cook they owe
 * (or an earlier return dinner bound to it), or, with nobody to cover for, any extra later night they cooked.
 */
export function settleChoices(group: GroupState, turn: OwedTurn, today = londonToday()): Dinner[] {
  return group.dinners.filter((d) => !settleProblem(group, turn, d, today)).sort((a, b) => b.date.localeCompare(a.date));
}
/** Who `turn` is owed to: "you", a household's names, or "" for an older night or one with no cook named. */
export function owedToName(group: GroupState, turn: OwedTurn, userId: string): string {
  if (!turn.toUserId) return "";
  return turn.toUserId === userId ? "you" : householdOf(group, turn.toUserId);
}
/**
 * The owed night `meal` was booked free with for `userId`, saved before covering a cooking night was the only way to
 * repay one. It stays free while it's booked; no new one is ever made.
 */
export function savedReturn(group: GroupState, userId: string, meal: Dinner): OwedTurn | undefined {
  const bound = returnMeals(group).get(meal.id);
  return bound?.toUserId === userId ? bound : undefined;
}
/** The owed-night rule in one line, as everyone sees it. */
export const COVER_RULE = "The cook you owe can ask you to cover one of their cooking nights: you take over cooking that dinner, at a place you choose. You can accept or decline.";
/* ---------- asking for a day nobody has claimed ---------- */

export const requestOf = (group: GroupState, uid: string, date: string): DinnerRequest | undefined =>
  dinnerRequests(group).find((r) => r.userId === uid && r.date === date);
/** "Mo and Eli at the table and you picking up". */
export function waitingWords(group: GroupState, list: DinnerRequest[], userId: string): string {
  return joinAnd(list.map((r) => {
    const who = r.userId === userId ? (r.dinerIds.length === 2 ? "you two" : "you") : namesFor(group, r.dinerIds);
    return `${who} ${r.mode === "table" ? "at the table" : "picking up"}`;
  }));
}

/** Which option led to the "Can't cook?" sheet. It opens on what's saved either way, with nothing new picked. */
export type CoverPrefer = "pay" | "owe";
export const perNight = (group: Pick<GroupState, "weeklyPrice" | "nights">) => (group.nights.length ? group.weeklyPrice / group.nights.length : 0);
/**
 * "swap with someone from Can’t make it?: they cook it in your place for £25 or a night you’ll owe them": having a night
 * you cook but can't make cooked in your place, as help text says it, in the group's price and currency. Paying only
 * where spots cost something. It stays your cooking for its week (see NightPay).
 */
export const nightPayHelp = (group: Pick<GroupState, "currency" | "weeklyPrice">) =>
  `swap with someone from Can’t make it?: they cook it in your place for ${group.weeklyPrice ? `${money(group.weeklyPrice, group.currency)} or ` : ""}a night you’ll owe them, and it still counts as your night`;
/** Diners `uid` can book in `week`: their whole household as a cook (see needsCover), else as many as their cover takes in. */
export const covered = (group: GroupState, uid: string, week: string) => {
  const m = memberOf(group, uid);
  return m && !needsCover(m) ? m.diners.length : coverage(group, uid, week);
};

/* ---------- an ongoing paid spot, in words ---------- */

/** "£25 a week" for one, "£25 a week per person, £50 a week for both of you" for a couple, or free spots. */
export function spotPrice(terms: SpotTerms): string {
  if (!terms.cents) return terms.diners === 2 ? "Free spots for both of you, every week" : "A free spot, every week";
  const each = money(terms.cents, terms.currency);
  return terms.diners === 2 ? `Up to ${each} a week per person, ${money(spotTotal(terms), terms.currency)} a week for both of you` : `Up to ${each} a week`;
}
/** How a week's paid spots are shared, in the group's own numbers: never one cook's, always that week's cooks'. */
export function spotSplit(group: Pick<GroupState, "weeklyPrice" | "currency" | "nights">): string {
  if (!group.weeklyPrice) return "Spots cost nothing in this group.";
  return `Split among that week’s cooks, night by night: whoever cooks a night gets its share, ${money(perNight(group), group.currency)} a person. Nights nobody cooks cost nothing.`;
}
/** When an ongoing spot starts, and that it carries on. */
export const spotStart = (from: string, spotWord = "paid spot") => `Your ${spotWord} starts the week of ${longDate(from)}, then repeats every week until you pause it.`;
/* ---------- dinners ---------- */

export type Tally = {
  cook: Member | undefined;
  cookDiners: number;
  table: [string, string[]][];
  pickup: [string, string[]][];
  skip: string[];
  deciding: Member[];
  portions: number;
  atTable: number;
};
export function tally(group: GroupState, meal: Dinner): Tally {
  const cook = memberOf(group, meal.cookId);
  const cookDiners = cook?.diners.length ?? 0;
  const table: [string, string[]][] = [];
  const pickup: [string, string[]][] = [];
  const skip: string[] = [];
  for (const [uid, r] of Object.entries(meal.rsvps || {})) {
    if (uid === meal.cookId) continue;
    if (r.mode === "table") table.push([uid, r.dinerIds]);
    else if (r.mode === "pickup") pickup.push([uid, r.dinerIds]);
    else skip.push(uid);
  }
  const week = monday(meal.date);
  // Anyone who could come and hasn't said: covered that week, or a cook, who always can.
  const deciding = group.members.filter((m) => m.userId !== meal.cookId && !(meal.rsvps || {})[m.userId] && (!needsCover(m) || coverage(group, m.userId, week) > 0));
  const count = (list: [string, string[]][]) => list.reduce((n, [, ids]) => n + ids.length, 0);
  return { cook, cookDiners, table, pickup, skip, deciding, portions: cookDiners + count(table) + count(pickup), atTable: cookDiners + count(table) };
}
/** Seats at the table still free for this household, not counting its own current table booking. */
export function seatsFor(group: GroupState, meal: Dinner, uid: string): number {
  const t = tally(group, meal);
  const mine = (meal.rsvps || {})[uid];
  const own = mine && mine.mode === "table" ? mine.dinerIds.length : 0;
  return meal.seats - (t.atTable - own);
}
export const dinnerOn = (group: GroupState, day: string) => group.dinners.find((d) => d.date === day);
/**
 * A dinner waiting for a replacement cook, in words for `userId`: who gave it up, that nobody cooks it yet, that anyone in
 * the group can take it over, and that every booking stays for whoever does.
 */
export function replacementWords(group: GroupState, meal: Dinner, userId: string): string {
  const from = meal.replacing?.from ?? "";
  const plates = tally(group, meal).portions;
  const mine = (meal.rsvps || {})[userId];
  const who = from === userId ? "You gave it up, so you’re not cooking it." : `${cap(householdOf(group, from))} gave it up, so nobody’s cooking it yet.`;
  return `${who} Anyone in the group can take it over${plates ? `, for the ${plural(plates, "plate")} already booked: every booking stays as it is` : "; nobody’s booked yet"}.`
    + (mine && mine.mode !== "skip" ? " Your plate stays booked for whoever cooks it." : "");
}

/* ---------- browser bits ---------- */

const noSubscribe = () => () => {};
export function useOrigin(): string {
  return useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
}
export const inviteUrl = (origin: string, code: string) => (origin && code ? `${origin}${withBase("/")}?invite=${encodeURIComponent(code)}` : "");
/** A place's private address in Google Maps, for members to open themselves. Practice places have no real address. */
export function mapsUrl(group: GroupState, venue: Venue | undefined): string {
  const address = (venue?.address || "").trim();
  return address && !isDemoGroup(group.id) ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : "";
}

function timeout(ms: number): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
}
/** Clipboard can be blocked or never answer in embedded pages: give up quickly, then try the old way. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await Promise.race([navigator.clipboard.writeText(text), timeout(1200)]);
    return true;
  } catch {
    // fall through to the legacy copy command
  }
  try {
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const t = document.createElement("textarea");
    t.value = text;
    t.setAttribute("readonly", "");
    t.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand("copy");
    t.remove();
    back?.focus();
    return ok;
  } catch {
    return false;
  }
}

/** A calendar file made on this device; nothing leaves it. */
export function downloadIcs(o: { title: string; date: string; start: string; minutes: number; location?: string; details?: string }) {
  const stamp = (t: string) => o.date.replace(/-/g, "") + "T" + t.replace(":", "") + "00";
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const now = new Date();
  const utc = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  let end = addMinutes(o.start, o.minutes);
  if (end <= o.start) end = addMinutes(o.start, 30);
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//chow//dinner//EN", "BEGIN:VEVENT",
    `UID:${o.date}-${o.start.replace(":", "")}-${Math.random().toString(36).slice(2, 10)}@chow`,
    `DTSTAMP:${utc}`, `DTSTART:${stamp(o.start)}`, `DTEND:${stamp(end)}`, `SUMMARY:${esc(o.title)}`,
  ];
  if (o.location) lines.push(`LOCATION:${esc(o.location)}`);
  if (o.details) lines.push(`DESCRIPTION:${esc(o.details)}`);
  lines.push("END:VEVENT", "END:VCALENDAR");
  const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "chow-dinner.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Calendar entry for the cook, a table guest or a pickup. */
export function addDinnerToCalendar(group: GroupState, meal: Dinner, role: "cook" | "table" | "pickup") {
  const venue = group.venues.find((v) => v.id === meal.venueId);
  const cook = memberOf(group, meal.cookId);
  const where = venue ? [venue.name, venue.address].filter(Boolean).join(", ") : "";
  const dish = meal.menu || "dinner";
  if (role === "cook") {
    const serve = meal.allowTable ? meal.time : meal.pickupTime;
    downloadIcs({ title: `Cook ${dish} for ${group.name}`, date: meal.date, start: addMinutes(serve, -90), minutes: 90, location: where, details: `From chow, ${group.name}.` });
  } else if (role === "table") {
    downloadIcs({ title: `Dinner at ${firstName(cook?.name ?? "the cook")}’s: ${dish}`, date: meal.date, start: meal.time, minutes: 90, location: where, details: `From chow, ${group.name}.${meal.note ? " " + meal.note : ""}` });
  } else {
    downloadIcs({ title: `Pick up ${dish} from ${firstName(cook?.name ?? "the cook")}`, date: meal.date, start: meal.pickupTime, minutes: 30, location: where, details: `From chow, ${group.name}.${meal.note ? " " + meal.note : ""}` });
  }
}
