import type { Dinner, GroupState } from "./types";
import { needsCook } from "./calculations.ts";

// What a change to a group means to the people in it, as notices: read off the group before and after the change,
// never from the action's name, so every way of doing a thing tells the same people. The route saves them with the
// change (see app/api/chow) and a sender turns them into email later (see notify.ts). The actor is never told of
// their own doing. Pure, like the rest of the rules.

export type NoticeKind =
  | "request" | "approved" | "declined" | "removed"
  | "booked" | "givenUp" | "menu" | "remind"
  | "callAsked" | "callAnswered" | "offerMade" | "offerAnswered" | "owedFixed"
  | "chat" | "reset" | "emailChanged";
export type NoticePayload = Record<string, string | number | boolean | null>;
/** One thing to tell `to` about `groupId` (or the account itself, "" for a group), with the facts the words need. */
export type Notice = { kind: NoticeKind; groupId: string; to: string[]; at: number; payload: NoticePayload };

const hostsOf = (g: GroupState) => g.members.filter((m) => m.role === "owner" || m.role === "host").map((m) => m.userId);
const nameIn = (g: GroupState, uid: string | null | undefined) => (uid && g.members.find((m) => m.userId === uid)?.name) || "A former member";
/** Who has a plate at `d` and isn't cooking it. */
const eaters = (d: Dinner) => Object.entries(d.rsvps ?? {}).filter(([uid, r]) => r.mode !== "skip" && uid !== d.cookId).map(([uid]) => uid);

export function notices(before: GroupState, after: GroupState, actor: string, at: number): Notice[] {
  const out: Notice[] = [];
  const add = (kind: NoticeKind, to: (string | null | undefined)[], payload: NoticePayload = {}) => {
    const list = [...new Set(to.filter((u): u is string => !!u && u !== actor))];
    if (list.length) out.push({ kind, groupId: after.id, to: list, at, payload });
  };
  const group = after.name;

  // Requests: a new one to the hosts; an answer to whoever asked. One asked again while it still waits, to change it,
  // is the same request to the hosts: they heard of it when it was first made, and see it as it is now.
  for (const r of after.requests) {
    const was = before.requests.find((x) => x.userId === r.userId && x.at === r.at);
    const waiting = before.requests.some((x) => x.userId === r.userId && x.status === "pending");
    if (r.status === "pending" && !waiting) add("request", hostsOf(after), { group, name: r.name, diners: r.diners.length, role: r.joiningRole ?? null });
    if ((r.status === "accepted" || r.status === "declined") && was?.status === "pending") add(r.status === "accepted" ? "approved" : "declined", [r.userId], { group });
  }
  // Removed by a host (leaving is their own doing, so says nothing).
  for (const m of before.members) if (!after.members.some((x) => x.userId === m.userId)) add("removed", [m.userId], { group });

  for (const d of after.dinners) {
    const b = before.dinners.find((x) => x.id === d.id);
    // Given up with plates on it: everyone booked hears a cook is needed.
    if (d.replacing && !b?.replacing) add("givenUp", eaters(d), { group, date: d.date, by: nameIn(after, d.replacing.from) });
    if (needsCook(d)) continue;
    // A menu for a dinner people are booked into, or a night claimed for people who asked for it.
    if ((!b && eaters(d).length) || (b && !b.menu && d.menu)) add("menu", eaters(d), { group, date: d.date, menu: d.menu, cook: nameIn(after, d.cookId), mealId: d.id });
    // Someone booked themselves in (not a usual week doing it for them): the cook hears.
    for (const [uid, r] of Object.entries(d.rsvps ?? {})) {
      if (uid === d.cookId || r.mode === "skip" || r.auto) continue;
      const earlier = b?.rsvps?.[uid];
      if (!earlier || earlier.mode === "skip") add("booked", [d.cookId], { group, date: d.date, who: nameIn(after, uid), plates: r.dinerIds.length, mode: r.mode, mealId: d.id });
    }
  }
  // Asks to cover an owed night: the ask to whoever's asked, the answer to whoever asked.
  for (const c of after.callIns ?? []) {
    const was = before.callIns?.find((x) => x.id === c.id);
    if (!was && c.status === "pending") add("callAsked", [c.toUserId], { group, date: c.date, by: nameIn(after, c.byUserId) });
    if (was?.status === "pending" && c.status !== "pending") add("callAnswered", [c.byUserId], { group, date: c.date, by: nameIn(after, c.toUserId), status: c.status });
  }
  // Offers to cook a night in someone's place: to the one asked, or to everyone when offered to anyone; the answer back.
  for (const p of after.nightPays ?? []) {
    const was = before.nightPays?.find((x) => x.id === p.id);
    if (!was && p.status === "pending") {
      add("offerMade", p.toUserId ? [p.toUserId] : after.members.map((m) => m.userId), { group, date: p.date, by: nameIn(after, p.byUserId), cents: p.cents, currency: after.currency, owe: !!p.owe, asked: !!p.toUserId });
    }
    if (was?.status === "pending" && p.status !== "pending") add("offerAnswered", [p.byUserId], { group, date: p.date, by: nameIn(after, p.toUserId), status: p.status });
  }
  // An owed night made up: both sides hear, unless a host wrote it off (the removal says enough).
  for (const t of after.owedTurns ?? []) {
    const was = before.owedTurns?.find((x) => x.id === t.id);
    if (was?.status === "pending" && t.status === "fulfilled" && !t.writtenOff) add("owedFixed", [t.userId, t.toUserId], { group, by: nameIn(after, actor) });
  }
  return out;
}
