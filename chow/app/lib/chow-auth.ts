import { env } from "cloudflare:workers";
import { readSession, secretHash } from "./auth-crypto";

export type ChowUser = { userId: string; email: string; fullName: string | null };
export async function getChowUser(request: Request): Promise<ChowUser | null> {
  const token = readSession(request);
  if (!token) return null;
  const row = await (env.DB as D1Database).prepare(`
    SELECT a.id,a.email FROM chow_sessions s JOIN chow_accounts a ON a.id=s.account_id
    WHERE s.id=? AND s.expires>? AND s.version=a.version
  `).bind(secretHash("session", token), Date.now()).first<{ id: string; email: string }>();
  return row ? { userId: row.id, email: row.email, fullName: null } : null;
}
/**
 * The key to `userId`'s own calendar feed (see app/lib/calendar.ts): made from their password hash, so it's never
 * stored, changing the password makes a new link, and the old one stops working. Null for an account that's gone.
 */
export async function calendarKey(userId: string): Promise<string | null> {
  const row = await (env.DB as D1Database).prepare("SELECT password_hash FROM chow_accounts WHERE id=?").bind(userId).first<{ password_hash: string }>();
  return row ? secretHash("calendar", `${userId}:${row.password_hash}`) : null;
}
