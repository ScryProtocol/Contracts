import { env } from "cloudflare:workers";
import { linkKey, readSession, secretHash } from "./auth-crypto";

import type { NotifyLevel } from "./types";

/**
 * `notify`: what the account wants email about (see app/lib/notify.ts); `signIn`: who keeps its password, Firebase or
 * chow itself. An account is good for everything from the moment it is made: nothing waits for its email to be
 * confirmed.
 */
export type ChowUser = { userId: string; email: string; fullName: string | null; notify: NotifyLevel; signIn: "firebase" | "password" };
export async function getChowUser(request: Request): Promise<ChowUser | null> {
  const token = readSession(request);
  if (!token) return null;
  const row = await (env.DB as D1Database).prepare(`
    SELECT a.id,a.email,a.notify,a.firebase_uid FROM chow_sessions s JOIN chow_accounts a ON a.id=s.account_id
    WHERE s.id=? AND s.expires>? AND s.version=a.version
  `).bind(secretHash("session", token), Date.now()).first<{ id: string; email: string; notify: string | null; firebase_uid: string | null }>();
  return row ? { userId: row.id, email: row.email, fullName: null, notify: row.notify === "some" || row.notify === "none" ? row.notify : "all", signIn: row.firebase_uid ? "firebase" : "password" } : null;
}
/**
 * The key to `userId`'s own calendar feed (see app/lib/calendar.ts): made from their password hash and the
 * deployment's secret (see linkKey), so it's never stored, changing the password makes a new link, and the old one
 * stops working. Null for an account that's gone.
 */
export async function calendarKey(userId: string): Promise<string | null> {
  const row = await (env.DB as D1Database).prepare("SELECT password_hash FROM chow_accounts WHERE id=?").bind(userId).first<{ password_hash: string }>();
  return row ? linkKey(env.KEY_SECRET, "calendar", `${userId}:${row.password_hash}`) : null;
}
