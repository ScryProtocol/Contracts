import type { GroupState } from "./types";
import { dinnerRequests, inPlanReach, weekdayOf } from "./calculations.ts";

// A night nobody's cooking, on its card in the Week tab (and in Up next, while no dinner is coming): both ways in sit
// side by side on its lid, "I'll cook" with "Ask for dinner", or "Change" once this household has asked there (see
// "day.request" in domain.ts), as requested by the owner. Beneath the lid is only what else there is to say; with
// nothing, the lid is the whole card. Words and buttons are the screen's (see components/week-view.tsx); this says
// what's there.

export type OpenNight = {
  /** "I'll cook": anyone can claim a coming night with the cooking form, one the group stopped having included, while someone waits on it. */
  cook: boolean;
  /** Beside it: "ask" for dinner there, or "change" the request already made. Nothing on a night the group stopped having, unless already asked. */
  ask: "ask" | "change" | null;
  /** More beneath the lid: what asking there owes, a night the group stopped having, or the usual week's note. */
  more: boolean;
};

/** A night that's passed, or one with a dinner on it, whose own card says what's what. */
const NONE: OpenNight = { cook: false, ask: null, more: false };

export function openNight(g: GroupState, userId: string, date: string, today: string): OpenNight {
  if (date < today || g.dinners.some((d) => d.date === date)) return NONE;
  const asked = dinnerRequests(g).some((r) => r.userId === userId && r.date === date);
  const night = g.nights.includes(weekdayOf(date));
  // The usual week's note: booked in automatically when someone cooks, within the plan's reach, until you ask instead
  // (see AutoNote in components/usual-week.tsx).
  const me = g.members.find((m) => m.userId === userId);
  const auto = !!me?.plan?.join && !asked && inPlanReach(date, today);
  return { cook: true, ask: asked ? "change" : night ? "ask" : null, more: asked || !night || auto };
}
