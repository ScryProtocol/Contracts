import { env } from "cloudflare:workers";
import { timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import { withBase } from "../../lib/base-path";
import { calendarFeed } from "../../lib/calendar";
import { calendarKey } from "../../lib/chow-auth";
import { currentGroup, today } from "../../lib/domain";
import { keepUp } from "../../lib/group-store";
import { plusSettings } from "../../lib/plus";
import { requestOrigin } from "../../lib/origin";
import { reportFailure, withRef } from "../../lib/report";
import type { GroupState, Profile } from "../../lib/types";

// A household's calendar feed: every dinner they cook or are booked into, in every group they're in, for a calendar
// app to subscribe to once (see app/lib/calendar.ts). Calendar apps send no cookie, so the link carries its own key,
// made from the account's password hash (see calendarKey): the link is the household's alone, and a new password makes
// a new one. A wrong or missing key gets the same answer as a feed that doesn't exist.

type Row = { id: string; data: string; version: number };
const db = () => env.DB as D1Database;
const KEY = /^[a-f0-9]{64}$/;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const gone = () => new Response("Not found", { status: 404, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const userId = url.searchParams.get("u") || "", key = url.searchParams.get("k") || "";
    if (!userId || userId.length > 200 || !KEY.test(key)) return gone();
    const expected = await calendarKey(userId);
    if (!expected || !timingSafeEqual(Buffer.from(key, "hex"), Buffer.from(expected, "hex"))) return gone();
    // Only the groups they're an accepted member of, as they stand today: usual weeks and all (see currentGroup), saved
    // so where that's due, as the app's own read does (see keepUp), so a dinner the feed shows stays on its night. And
    // as that read does where paid spots need chow host: this one may be the day's first, and its save the day's roll.
    const rows = (await db().prepare("SELECT g.id, g.data, g.version FROM groups g JOIN group_people p ON p.group_id=g.id WHERE p.account_id=? AND p.kind='member'").bind(userId).all<Row>()).results;
    const open = rows.map(r => ({ group: JSON.parse(r.data) as GroupState, version: r.version })).filter(s => !s.group.closed && s.group.members.some(m => m.userId === userId));
    const groups = (await keepUp(db(), open, undefined, !!plusSettings(env))).map(currentGroup).filter(g => g.members.some(m => m.userId === userId));
    // Names as households have them now, as the app shows them.
    const people = [...new Set(groups.flatMap(g => g.members.map(m => m.userId)))];
    const profiles = new Map<string, Profile>();
    for (let i = 0; i < people.length; i += 80) {
      const ids = people.slice(i, i + 80);
      const result = await db().prepare(`SELECT id,data FROM profiles WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<Row>();
      for (const r of result.results) profiles.set(r.id, JSON.parse(r.data));
    }
    for (const g of groups) {
      g.members = g.members.map(m => {
        const p = profiles.get(m.userId);
        return p ? { ...m, name: p.name, diners: m.diners.map(d => p.diners.find(x => x.id === d.id) || d) } : m;
      });
    }
    const body = calendarFeed(groups, userId, today(), requestOrigin(request) + withBase("/"));
    return new Response(body, { status: 200, headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": "inline; filename=\"chow.ics\"" } });
  } catch (e) {
    const ref = reportFailure("api/calendar", e);
    return new Response(withRef("Chow couldn't make your calendar right now. Please try again.", ref), { status: 500, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  }
}
