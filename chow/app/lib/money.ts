import type { GroupState, Payment } from "./types";
import { ledger, ledgerWeeks, pendingTurns, weekEnd } from "./calculations.ts";

// Money as the tab says it: what's due now, what's coming, whom each is with, and whether the dot shows. A week still
// running can change as its nights are claimed, so only a week that's over is due (the rule the To do list uses too).

/** Whether `week`'s last day has passed by `today`. */
export const weekOver = (week: string, today: string) => weekEnd(week) < today;

export type OpenLines = {
  /** Lines of weeks that are over, not yet marked paid, newest week first: what to pay, or to expect, now. */
  due: Payment[];
  /** Lines of weeks still running or ahead, not yet marked paid, soonest first: coming up, and still able to change. */
  coming: Payment[];
};
/** Every line with `userId` on it not yet marked paid, as due or coming. */
export function openLines(g: GroupState, userId: string, today: string): OpenLines {
  const mine = ledgerWeeks(g).flatMap((w) => ledger(g, w)).filter((l) => (l.from === userId || l.to === userId) && !l.received);
  return {
    due: mine.filter((l) => weekOver(l.week, today)).sort((a, b) => b.week.localeCompare(a.week) || a.key.localeCompare(b.key)),
    coming: mine.filter((l) => !weekOver(l.week, today)).sort((a, b) => a.week.localeCompare(b.week) || a.key.localeCompare(b.key)),
  };
}

/** One person `userId` has due lines with: what `userId` still owes them, has sent them unconfirmed, and is owed by them. */
export type PersonDue = { userId: string; owe: number; sent: number; owed: number; lines: Payment[] };
/** `lines` by the other person on each, most money first: one total each way, with the lines underneath. */
export function perPerson(lines: Payment[], userId: string): PersonDue[] {
  const by = new Map<string, PersonDue>();
  for (const l of lines) {
    const other = l.from === userId ? l.to : l.from;
    const p = by.get(other) ?? { userId: other, owe: 0, sent: 0, owed: 0, lines: [] };
    if (l.from !== userId) p.owed += l.cents;
    else if (l.sent) p.sent += l.cents;
    else p.owe += l.cents;
    p.lines.push(l);
    by.set(other, p);
  }
  return [...by.values()].sort((a, b) => (b.owe + b.sent + b.owed) - (a.owe + a.sent + a.owed) || a.userId.localeCompare(b.userId));
}

/** The hero's numbers: due to you, due from you not yet sent, sent by you awaiting confirmation, and what's coming each way. */
export function moneyTotals(open: OpenLines, userId: string) {
  const sum = (ls: Payment[]) => ls.reduce((s, l) => s + l.cents, 0);
  return {
    owedToYou: sum(open.due.filter((l) => l.to === userId)),
    youOwe: sum(open.due.filter((l) => l.from === userId && !l.sent)),
    sentByYou: sum(open.due.filter((l) => l.from === userId && l.sent)),
    comingToYou: sum(open.coming.filter((l) => l.to === userId)),
    comingFromYou: sum(open.coming.filter((l) => l.from === userId)),
  };
}

/**
 * Whether the Money dot shows for `userId`: something to do there now, never what's merely coming. A due line of theirs
 * not yet sent, a line sent to them to confirm, or a cooking night they owe.
 */
export function moneyDue(g: GroupState, userId: string, today: string): boolean {
  if (pendingTurns(g, userId).length) return true;
  return openLines(g, userId, today).due.some((l) => (l.from === userId && !l.sent) || (l.to === userId && l.sent));
}
