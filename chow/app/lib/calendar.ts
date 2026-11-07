import type { Dinner, GroupState } from "./types";
import { addDays, needsCook } from "./calculations.ts";

// A calendar feed people subscribe to once: every dinner they cook or are booked into, in every group, as a calendar
// file (RFC 5545) a calendar app fetches again and again. Dinners given up, taken over, moved or removed follow on the
// next fetch. Times are the group's own, written as local times, as "Add to calendar" writes them.

/** How `userId` takes part in `d`: cooking it, at the table or picking up. Null when skipping, not answered, or not in it. */
export type FeedRole = "cook" | "table" | "pickup";
export function feedRole(d: Dinner, userId: string): FeedRole | null {
  if (d.cookId === userId && !needsCook(d)) return "cook";
  const r = d.rsvps?.[userId];
  return r && r.mode !== "skip" ? r.mode : null;
}

/** How far back the feed reaches, so a calendar keeps recent dinners: eight weeks. */
export const FEED_WEEKS_BACK = 8;

const pad = (n: number) => String(n).padStart(2, "0");
function addMinutes(t: string, minutes: number): string {
  const [h, mi] = (t || "19:00").split(":").map(Number);
  const x = Math.max(0, Math.min(23 * 60 + 59, (h ?? 0) * 60 + (mi ?? 0) + minutes));
  return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
}
/** "18:30" -> "6:30 pm", "19:00" -> "7 pm". */
function fmtTime(t: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t || "");
  if (!m) return t || "";
  const h0 = Number(m[1]), min = Number(m[2]), h = h0 % 12 || 12;
  return (min ? `${h}:${pad(min)}` : String(h)) + (h0 >= 12 ? " pm" : " am");
}
const firstName = (name: string) => (name || "").trim().split(/\s+/)[0] || "the cook";
function joinAnd(items: string[]): string {
  if (items.length < 2) return items.join("");
  return items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
}
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : one + "s"}`;
/** A local date and time as a calendar file writes them: no zone, so it reads in the calendar's own. */
const stamp = (date: string, time: string) => `${date.replace(/-/g, "")}T${time.replace(":", "")}00`;
/** Text in a calendar file: backslashes, line breaks, commas and semicolons escaped as RFC 5545 asks. */
export const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
/** A line of a calendar file folded at 75 octets, never inside a character, as RFC 5545 asks. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "", len = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (len + b > 73) { out.push(cur); cur = ""; len = 0; }
    cur += ch;
    len += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export type FeedEvent = {
  uid: string; date: string; start: string; end: string; summary: string; description: string; location: string;
  /** Tentative while nobody's cooking it yet. */
  tentative: boolean;
};

/**
 * `userId`'s dinners across `groups` as calendar events, soonest first: the ones they cook, eat at the table or pick up,
 * from FEED_WEEKS_BACK weeks before `today` on. A dinner they're booked into that waits for a replacement cook is in,
 * as tentative. `link`: the app, for each event to point back to.
 */
export function feedEvents(groups: GroupState[], userId: string, today: string, link: string): FeedEvent[] {
  const since = addDays(today, -7 * FEED_WEEKS_BACK);
  const events: FeedEvent[] = [];
  for (const g of groups) {
    const member = (uid: string) => g.members.find((m) => m.userId === uid);
    const me = member(userId);
    if (!me) continue;
    for (const d of g.dinners) {
      if (d.date < since) continue;
      const role = feedRole(d, userId);
      if (!role) continue;
      const waits = needsCook(d);
      const cook = member(d.cookId);
      const cookName = cook ? joinAnd(cook.diners.map((x) => firstName(x.name))) : "a former member";
      const cookFirst = cook ? firstName(cook.name) : "the cook";
      const dish = d.menu || "dinner";
      const venue = g.venues.find((v) => v.id === d.venueId);
      const mine = d.rsvps?.[userId];
      const both = me.diners.length === 2 && mine && mine.mode !== "skip" ? (mine.dinerIds.length === 2 ? " (both of you)" : " (one of you)") : "";
      const booked = Object.entries(d.rsvps ?? {}).filter(([uid, r]) => uid !== d.cookId && r.mode !== "skip").reduce((n, [, r]) => n + r.dinerIds.length, 0);
      const serve = d.allowTable ? d.time : d.pickupTime;
      let start: string, end: string, summary: string, who: string;
      if (role === "cook") {
        const earliest = [d.allowTable ? d.time : "", d.allowPickup ? d.pickupTime : ""].filter(Boolean).sort()[0] ?? serve;
        start = addMinutes(earliest, -90);
        end = addMinutes(serve, 90);
        summary = `Cook ${dish} for ${g.name}`;
        who = `You’re cooking for ${plural((cook?.diners.length ?? 0) + booked, "plate")}.`;
      } else if (role === "table") {
        start = d.time;
        end = addMinutes(d.time, 90);
        summary = waits ? `Dinner with ${g.name}: ${dish} (cook needed)` : `Dinner at ${cookFirst}’s: ${dish}`;
        who = waits ? `Nobody’s cooking it yet. You’re at the table${both}.` : `${cookName} cooking. You’re at the table${both}.`;
      } else {
        start = d.pickupTime;
        end = addMinutes(d.pickupTime, 30);
        summary = waits ? `Pick up ${dish} from ${g.name} (cook needed)` : `Pick up ${dish} from ${cookFirst}`;
        who = waits ? `Nobody’s cooking it yet. You’re picking up${both}.` : `${cookName} cooking. You’re picking up${both}.`;
      }
      if (end <= start) end = addMinutes(start, 30);
      const times = [d.allowTable ? `Table at ${fmtTime(d.time)}` : "", d.allowPickup ? `Pickup from ${fmtTime(d.pickupTime)}` : ""].filter(Boolean).join(" · ");
      const description = [
        who, d.menu ? `Menu: ${d.menu}` : "No menu yet.", d.allergens.trim() ? `Contains: ${d.allergens.trim()}` : "", d.note.trim(), times, `${g.name} · ${link}`,
      ].filter(Boolean).join("\n");
      events.push({
        uid: `${g.id}.${d.id}@chow`, date: d.date, start, end, summary, description, tentative: waits,
        location: venue ? [venue.name, venue.address].filter(Boolean).join(", ") : "",
      });
    }
  }
  return events.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start) || a.uid.localeCompare(b.uid));
}

/** The whole feed as a calendar file. `now` stamps when it was made. */
export function calendarFeed(groups: GroupState[], userId: string, today: string, link: string, now = new Date()): string {
  const utc = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//chow//dinners//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:chow", "X-WR-CALDESC:Every dinner you cook or book with chow.",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of feedEvents(groups, userId, today, link)) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}`, `DTSTAMP:${utc}`, `DTSTART:${stamp(e.date, e.start)}`, `DTEND:${stamp(e.date, e.end)}`, `SUMMARY:${icsText(e.summary)}`);
    if (e.location) lines.push(`LOCATION:${icsText(e.location)}`);
    lines.push(`DESCRIPTION:${icsText(e.description)}`, `URL:${link}`, `STATUS:${e.tentative ? "TENTATIVE" : "CONFIRMED"}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
