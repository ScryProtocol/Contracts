import { noPassword } from "./auth-crypto.ts";
import type { FirebaseUser } from "./firebase-auth";

/**
 * chow's own account as it stands with Firebase (see "firebase" in app/api/auth): the statements that tie an account
 * to a Firebase user and keep it in step with one. Plain module (no Cloudflare imports) so they run under node:test;
 * the route asks Firebase, and these say what that means for the account.
 */

export type Account = {
  id: string; email: string; password_hash: string; recovery_hash: string; version: number; verified: number | null;
  /** The Firebase user this account signs in as, once it does (see db/schema.ts). */
  firebase_uid: string | null; firebase_made: number | null;
  /** Firebase's `validSince` for that user when chow last looked (s): a later one means older sign-ins were revoked. */
  firebase_since: number | null;
};

/**
 * Moves an account from before Firebase across to Firebase user `uid`: from then on Firebase keeps the password and
 * chow keeps none. `since`: the user's `validSince` as it was moved across, so a reset or new password after this is
 * seen as one (see `revoked`); null when Firebase couldn't say. Returns the account's new stored hash, or null when
 * it changed meanwhile, or that Firebase user is already another account's.
 */
export async function adoptAccount(db: D1Database, account: Pick<Account, "id" | "password_hash">, uid: string, made: 0 | 1, since: number | null): Promise<string | null> {
  const marker = noPassword();
  const moved = await db.prepare(`UPDATE chow_accounts SET firebase_uid=?,firebase_made=?,firebase_since=?,password_hash=?
    WHERE id=? AND password_hash=? AND firebase_uid IS NULL AND NOT EXISTS (SELECT 1 FROM chow_accounts WHERE firebase_uid=?)`)
    .bind(uid, made, since, marker, account.id, account.password_hash, uid).run();
  return moved.meta.changes === 1 ? marker : null;
}

/**
 * Whether Firebase has revoked `account`'s older sign-ins since chow last looked: a reset or a new password. An
 * account moved across before chow noted where Firebase stood (`firebase_since` null) is measured from when its
 * Firebase user was made: anything revoked since counts, and nothing is ever skipped for want of a mark.
 */
export const revoked = (account: Pick<Account, "firebase_since">, who: Pick<FirebaseUser, "validSince" | "createdAt">) =>
  who.validSince > (account.firebase_since ?? who.createdAt);

/**
 * Keeps `account` in step with its Firebase user `who`, as it signs in: revoked sign-ins end every chow session and
 * the links keyed to the stored hash (the calendar feed, "stop these emails"), as a changed password always made
 * them; Firebase's `validSince` is noted; an email changed with Firebase is followed (when no other account has it),
 * and a confirmed one noted. Returns the account as it now stands, or null when it has gone.
 */
export async function keepInStep(db: D1Database, account: Account, who: Pick<FirebaseUser, "validSince" | "createdAt">, email: string, verified: number | null): Promise<Account | null> {
  const sets: string[] = [], values: unknown[] = [];
  if (revoked(account, who)) { sets.push("version=version+1", "password_hash=?"); values.push(noPassword()); }
  if (account.firebase_since !== who.validSince) { sets.push("firebase_since=?"); values.push(who.validSince); }
  if (email !== account.email && !(await db.prepare("SELECT 1 AS x FROM chow_accounts WHERE email=?").bind(email).first())) {
    // The email was changed with Firebase (see "Change email" in the household sheet): chow's copy follows.
    sets.push("email=?", "verified=?"); values.push(email, verified);
  } else if (verified && account.verified === null) { sets.push("verified=?"); values.push(verified); }
  if (!sets.length) return account;
  await db.prepare(`UPDATE chow_accounts SET ${sets.join(",")} WHERE id=? AND version=?`).bind(...values, account.id, account.version).run();
  return db.prepare("SELECT * FROM chow_accounts WHERE id=?").bind(account.id).first<Account>();
}
