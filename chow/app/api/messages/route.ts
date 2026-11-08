import { env } from "cloudflare:workers";
import { z } from "zod";
import { getChowUser } from "../../lib/chow-auth";
import { ChowError, need } from "../../lib/domain";
import { requestOrigin } from "../../lib/origin";
import { readBody } from "../../lib/request-body";
import { reportFailure, withRef } from "../../lib/report";
import type { Message } from "../../lib/types";

// A group's chat beyond what the bootstrap carries (its last 50 messages, see app/api/chow): GET pages older ones,
// newest first from a cursor, for members only; POST records how far the signed-in account has read, so the dock's
// dot is the same on every device (chat_seen, see db/schema.ts).

type Row = { id: string; account_id: string; name: string; text: string; at: number; closed: string | null };
const db = () => env.DB as D1Database;
const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
/** How many older messages one page brings. */
export const CHAT_PAGE = 50;

/** Whether `userId` is in `groupId` (by index, see group_people), and whether the group has closed. Null when not a member. */
async function membership(groupId: string, userId: string) {
  return db().prepare("SELECT json_extract(g.data, '$.closed') AS closed FROM groups g JOIN group_people p ON p.group_id=g.id WHERE g.id=? AND p.account_id=? AND p.kind='member'")
    .bind(groupId, userId).first<{ closed: string | null }>();
}

export async function GET(request: Request) {
  try {
    const user = await getChowUser(request);
    need(user, "Sign in to continue.", 401);
    const q = new URL(request.url).searchParams;
    const groupId = z.string().uuid().parse(q.get("groupId"));
    const beforeAt = z.coerce.number().int().positive().parse(q.get("beforeAt"));
    const beforeId = z.string().max(100).parse(q.get("beforeId") ?? "");
    need(await membership(groupId, user.userId), "Join this group first.", 403);
    // One more than a page says whether there's a page after it, without counting.
    const rows = (await db().prepare("SELECT id, account_id, name, text, at FROM messages WHERE group_id=? AND (at<? OR (at=? AND id<?)) ORDER BY at DESC, id DESC LIMIT ?")
      .bind(groupId, beforeAt, beforeAt, beforeId, CHAT_PAGE + 1).all<Row>()).results;
    const page = rows.slice(0, CHAT_PAGE).reverse();
    const messages: Message[] = page.map(r => ({ id: r.id, userId: r.account_id, name: r.name, text: r.text, at: r.at }));
    return json({ messages, more: rows.length > CHAT_PAGE });
  } catch (e) { return failure(e, "GET"); }
}

/** Marks the signed-in account as having read `groupId`'s chat up to `at`: never backwards. */
export async function POST(request: Request) {
  try {
    need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
    need(request.headers.get("Origin") === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
    const raw = await readBody(request, 2000, () => new ChowError("This update is too large.", 413));
    need(raw !== null, "Send an update.", 400);
    const user = await getChowUser(request);
    need(user, "Sign in to continue.", 401);
    let input: unknown;
    try { input = JSON.parse(raw); } catch { throw new ChowError("Invalid JSON.", 400); }
    const { groupId, at } = z.object({ groupId: z.string().uuid(), at: z.number().int().positive() }).parse(input);
    need(await membership(groupId, user.userId), "Join this group first.", 403);
    await db().prepare("INSERT INTO chat_seen (group_id,account_id,at) VALUES (?,?,?) ON CONFLICT(group_id,account_id) DO UPDATE SET at=MAX(at, excluded.at)")
      .bind(groupId, user.userId, at).run();
    return json({ ok: true });
  } catch (e) { return failure(e, "POST"); }
}

function failure(e: unknown, method: string) {
  if (e instanceof ChowError) return json({ error: e.message }, e.status);
  if (e instanceof z.ZodError) return json({ error: e.issues.map(i => `${i.path.join(".")}: ${i.message}`).slice(0, 3).join(" · ") }, 422);
  const ref = reportFailure("api/messages", e, { method });
  return json({ error: withRef("Chow couldn't load the chat. Please try again.", ref), ref }, 500);
}
