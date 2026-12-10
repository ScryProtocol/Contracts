import type { NoticePayload } from "./notices";
import type { Message } from "./types";

/**
 * What one person says to a group, and the cook's nudge about a dinner: each written with the check that allows it in
 * the same statement, so nothing landing at the same moment (a removal, a close, a second nudge) slips past a check
 * that has already been made. Plain module (no Cloudflare imports) so the statements run under node:test.
 */

/** How many messages a group keeps: the oldest go as new ones arrive. */
export const CHAT_KEEP = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Says `message` in group `groupId` (see db/schema.ts, messages): a row of its own, so no group's version moves. It
 * goes in only while its sender is a member and the group is still open, which the insert itself asks. With it,
 * everyone else in the group hears of it (gathered up with the rest of the conversation when it's sent, see
 * app/lib/notify.ts), the oldest past CHAT_KEEP go, and it counts as read by whoever said it; each of those lands
 * only beside the message. "member" when the sender isn't one now, "closed" when the group has closed: nothing is
 * written then.
 */
export async function sendChat(db: D1Database, groupId: string, message: Message): Promise<"sent" | "member" | "closed"> {
  const [said] = await db.batch([
    db.prepare(`INSERT INTO messages (id,group_id,account_id,name,text,at) SELECT ?1,?2,?3,?4,?5,?6
      WHERE EXISTS (SELECT 1 FROM group_people p JOIN groups g ON g.id=p.group_id
        WHERE p.group_id=?2 AND p.account_id=?3 AND p.kind='member' AND json_extract(g.data, '$.closed') IS NULL)`)
      .bind(message.id, groupId, message.userId, message.name, message.text, message.at),
    db.prepare(`INSERT INTO notices (id,account_id,kind,group_id,payload,created)
      SELECT lower(hex(randomblob(16))), p.account_id, 'chat', ?1, json_object('name', ?2, 'text', ?3), ?4 FROM group_people p
      WHERE p.group_id=?1 AND p.kind='member' AND p.account_id<>?5 AND EXISTS (SELECT 1 FROM messages WHERE id=?6)`)
      .bind(groupId, message.name, message.text, message.at, message.userId, message.id),
    db.prepare("DELETE FROM messages WHERE group_id=?1 AND id IN (SELECT id FROM messages WHERE group_id=?1 ORDER BY at DESC, id DESC LIMIT -1 OFFSET ?2)")
      .bind(groupId, CHAT_KEEP),
    db.prepare(`INSERT INTO chat_seen (group_id,account_id,at) SELECT ?1,?2,?3 WHERE EXISTS (SELECT 1 FROM messages WHERE id=?4)
      ON CONFLICT(group_id,account_id) DO UPDATE SET at=MAX(at, excluded.at)`)
      .bind(groupId, message.userId, message.at, message.id),
  ]);
  if (said!.meta.changes === 1) return "sent";
  const member = await db.prepare("SELECT json_extract(g.data, '$.closed') AS closed FROM groups g JOIN group_people p ON p.group_id=g.id WHERE g.id=? AND p.account_id=? AND p.kind='member'")
    .bind(groupId, message.userId).first<{ closed: string | null }>();
  return member?.closed ? "closed" : "member";
}

/**
 * The cook's nudge about dinner `mealId` to each of `to` (none of them yet answered): a "remind" notice each, at most
 * once a day a dinner. Whether one went in the last day and the notices themselves are one statement, so nudges sent
 * at once land as one. False when one already went (nothing is written then).
 */
export async function sendReminder(db: D1Database, groupId: string, mealId: string, to: string[], payload: NoticePayload, at: number): Promise<boolean> {
  const { meta } = await db.prepare(`INSERT INTO notices (id,account_id,kind,group_id,payload,created)
    SELECT lower(hex(randomblob(16))), r.value, 'remind', ?1, ?2, ?3 FROM json_each(?4) r
    WHERE NOT EXISTS (SELECT 1 FROM notices WHERE kind='remind' AND group_id=?1 AND json_extract(payload, '$.mealId')=?5 AND created>?6)`)
    .bind(groupId, JSON.stringify({ ...payload, mealId }), at, JSON.stringify(to), mealId, at - DAY_MS).run();
  return meta.changes > 0;
}
