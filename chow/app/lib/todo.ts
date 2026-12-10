import type { Diner, GroupState, JoiningRole, Payment } from "./types";
import { addDays, callIns, coverage, dateIn, daysBetween, ledger, ledgerWeeks, monday, needsCook, nightPays, owedTurns, repayMeal, settleProblem, turnFixed, weekEnd, weekdayOf } from "./calculations.ts";
import { needsCover } from "./joining.ts";
import { canRate } from "./ratings.ts";

// Everything waiting on one household in a group, as one list for the Week tab: requests to approve, nights to cover
// or cook for someone, owed nights to mark made up, money to confirm or pay, menus to add, dinners to answer, dinners
// just eaten to score, the first steps of a new group, and a usual week to set up. In the order it's worth looking at
// them. Words and buttons are the screen's (see components/todo.tsx); this just says what's there. Any row can be put
// away with its ✕ (see "todo.hide" in domain.ts): `todos` is everything waiting all the same, and `shownTodos` is the
// list as the tab shows it, by `todoKey`.

export type Todo =
  /** `waited`: whole days since they asked, so the row can say how long they've waited. */
  | { kind: "approve"; userId: string; name: string; diners: Diner[]; role?: JoiningRole; waited: number }
  /** More households asked to join than are listed one by one. */
  | { kind: "requests"; count: number }
  /** Someone you owe a night asked you to cover one of their cooking nights. */
  | { kind: "cover"; callId: string; mealId: string; byUserId: string; date: string }
  /** Someone would have you cook their night in their place, for pay or a night they'd owe: asked of you, or offered to anyone. */
  | { kind: "offer"; payId: string; mealId: string; byUserId: string; date: string; cents: number; owe: boolean; asked: boolean }
  /** An owed night that's been repaid and can be marked made up: `mine`, one you owe; else one owed to you. */
  | { kind: "madeUp"; turnId: string; userId: string; toUserId: string; mine: boolean; date?: string }
  /** Money marked sent to you, for you to confirm. */
  | { kind: "confirm"; line: Payment }
  /** Money you owe for a week that's over, not marked sent yet. */
  | { kind: "pay"; line: Payment }
  | { kind: "menu"; mealId: string; date: string; planned: boolean }
  | { kind: "answer"; mealId: string; date: string; cookId: string; menu: string }
  /** A dinner you were booked for in the last few days, not scored yet (see lib/ratings.ts). */
  | { kind: "rate"; mealId: string; date: string; cookId: string; menu: string }
  | { kind: "invite" }
  | { kind: "claim"; date: string }
  | { kind: "notes" }
  /** No usual week saved yet: the night you cook every week, and how you join everyone else's dinners. */
  | { kind: "usual" };

const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
/** The first of the group's dinner nights from `from` nobody has claimed, within two weeks. */
function nextOpen(g: GroupState, from: string): string | null {
  for (let i = 0; i < 14; i++) {
    const day = addDays(from, i);
    if (g.nights.includes(weekdayOf(day)) && !g.dinners.some((d) => d.date === day)) return day;
  }
  return null;
}
/** How many dinners to answer for, menus to add and the like are listed before the rest fold away. */
const EACH = 3;
/** How many days after a dinner its score is asked for here. After that it's still there to give, on the dinner itself. */
const RATE_DAYS = 3;

export function todos(g: GroupState, userId: string, today: string): Todo[] {
  const me = g.members.find((m) => m.userId === userId);
  if (!me) return [];
  const out: Todo[] = [];
  const host = g.ownerId === userId || me.role === "owner" || me.role === "host";
  const dinner = (id: string) => g.dinners.find((d) => d.id === id);

  if (host) {
    const pending = g.requests.filter((r) => r.status === "pending").sort((a, b) => a.at - b.at);
    for (const r of pending.slice(0, EACH)) out.push({ kind: "approve", userId: r.userId, name: r.name, diners: r.diners, waited: Math.max(0, daysBetween(dateIn(r.at), today)), ...(r.joiningRole ? { role: r.joiningRole } : {}) });
    if (pending.length > EACH) out.push({ kind: "requests", count: pending.length - EACH });
  }
  for (const c of callIns(g).filter((c) => c.status === "pending" && c.toUserId === userId && c.date >= today).sort(byDate)) {
    if (dinner(c.mealId)) out.push({ kind: "cover", callId: c.id, mealId: c.mealId, byUserId: c.byUserId, date: c.date });
  }
  const offers = nightPays(g).filter((p) => p.status === "pending" && p.byUserId !== userId && (p.toUserId === null || p.toUserId === userId) && p.date >= today)
    .sort((a, b) => Number(b.toUserId === userId) - Number(a.toUserId === userId) || byDate(a, b));
  for (const p of offers.slice(0, EACH)) {
    if (dinner(p.mealId)) out.push({ kind: "offer", payId: p.id, mealId: p.mealId, byUserId: p.byUserId, date: p.date, cents: p.cents, owe: !!p.owe, asked: p.toUserId === userId });
  }
  for (const t of owedTurns(g).filter((t) => t.status === "pending")) {
    if (t.userId === userId) {
      // Repaid, by the choices Money offers: covering the cook's night, a return dinner, or an extra later night.
      if (g.dinners.some((d) => !settleProblem(g, t, d, today))) out.push({ kind: "madeUp", turnId: t.id, userId: t.userId, toUserId: t.toUserId ?? "", mine: true, date: repayMeal(g, t)?.date });
    } else if (t.toUserId === userId && turnFixed(g, t, today)) {
      const repay = repayMeal(g, t);
      if (repay && repay.date < today) out.push({ kind: "madeUp", turnId: t.id, userId: t.userId, toUserId: userId, mine: false, date: repay.date });
    }
  }
  const confirm: Todo[] = [], pay: Todo[] = [];
  for (const w of ledgerWeeks(g)) for (const l of ledger(g, w)) {
    if (l.to === userId && l.sent && !l.received) confirm.push({ kind: "confirm", line: l });
    // What's owed for a week still running can change as its nights are cooked, so only a week that's over is asked for.
    else if (l.from === userId && !l.sent && !l.received && weekEnd(w) < today) pay.push({ kind: "pay", line: l });
  }
  out.push(...confirm.slice(0, EACH), ...pay.slice(0, EACH));
  // Menus for the coming week: a usual night claimed weeks ahead isn't nagged about until its week comes round.
  const soon = addDays(today, 7);
  for (const d of g.dinners.filter((d) => d.cookId === userId && d.date >= today && d.date <= soon && !d.menu && !needsCook(d)).sort(byDate).slice(0, EACH)) {
    out.push({ kind: "menu", mealId: d.id, date: d.date, planned: !!d.planned });
  }
  // Dinners in the next two weeks with no answer from you, where you could come: as a cook, or covered that week.
  const until = addDays(today, 13);
  const open = g.dinners.filter((d) => d.cookId !== userId && !needsCook(d) && d.date >= today && d.date <= until && !d.rsvps?.[userId]
    && (!needsCover(me) || coverage(g, userId, monday(d.date)) > 0)).sort(byDate);
  for (const d of open.slice(0, EACH)) out.push({ kind: "answer", mealId: d.id, date: d.date, cookId: d.cookId, menu: d.menu });
  // Dinners of the last few days you were booked for and haven't scored, newest first: one a day at most, so never
  // more than RATE_DAYS. Scores are kept out of the group (see lib/ratings.ts), so only what a screen was sent says
  // which you've given (`ratings`); the server, asking which rows can be put away, lists every one of these dinners.
  const since = addDays(today, -RATE_DAYS);
  const eaten = g.dinners.filter((d) => d.date >= since && d.date < today && canRate(g, d.id, userId, today) && g.ratings?.[d.id]?.mine == null);
  for (const d of eaten.sort(byDate).reverse()) out.push({ kind: "rate", mealId: d.id, date: d.date, cookId: d.cookId, menu: d.menu });
  // A new group's first steps, until people are in and a night is claimed.
  const many = g.members.length > 1, claimed = g.dinners.length > 0;
  if (!(many && claimed)) {
    if (host && !many) out.push({ kind: "invite" });
    if (!claimed) {
      const day = nextOpen(g, today);
      if (day) out.push({ kind: "claim", date: day });
    }
    if (!me.diners.some((d) => d.diet.trim())) out.push({ kind: "notes" });
  }
  // Your usual week, until you save one: the night you cook every week, and how you join everyone else's dinners.
  if (!me.plan?.cook && !me.plan?.join && g.nights.length) out.push({ kind: "usual" });
  return out;
}

/** One row's name, the same on every screen and every device: what "todo.hide" puts away, and what's listed is checked by. */
export function todoKey(t: Todo): string {
  switch (t.kind) {
    case "approve": return `approve:${t.userId}`;
    case "cover": return `cover:${t.callId}`;
    case "offer": return `offer:${t.payId}`;
    case "madeUp": return `madeUp:${t.turnId}`;
    case "confirm": case "pay": return `${t.kind}:${t.line.key}`;
    case "menu": return `menu:${t.mealId}`;
    case "answer": return `answer:${t.mealId}`;
    case "rate": return `rate:${t.mealId}`;
    default: return t.kind;
  }
}
/** The list as the Week tab shows it: everything waiting, less the rows this household has put away (see Member.hidden). */
export function shownTodos(g: GroupState, userId: string, today: string): Todo[] {
  const hidden = new Set(g.members.find((m) => m.userId === userId)?.hidden ?? []);
  return todos(g, userId, today).filter((t) => !hidden.has(todoKey(t)));
}
