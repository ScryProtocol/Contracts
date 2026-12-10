import test from "node:test";
import assert from "node:assert/strict";
import { adoptAccount, keepInStep, revoked } from "../app/lib/firebase-accounts.ts";
import { migrated } from "./d1-sqlite.mjs";

// An account from before Firebase, moved across as it signs in (adoptAccount, from "login" or "recover" in
// app/api/auth), then kept in step with its Firebase user at each Firebase sign-in (keepInStep). A reset or new
// password at Firebase must end every chow session from before it, the very first one after moving across included:
// once, nothing was noted at the move, the first comparison was skipped, and the old sessions lived on.

const NOW = Date.parse("2030-01-01T12:00:00Z");
const MADE = 1_893_499_000; // when Firebase made the user (s)
const OLD = { id: "email:old", email: "old@example.test", password_hash: "scrypt$16384$8$5$salt$hash", recovery_hash: "recovery", version: 1, verified: NOW };

function setUp() {
  const { sqlite, db } = migrated();
  sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version,verified) VALUES (?,?,?,?,?,?)")
    .run(OLD.id, OLD.email, OLD.password_hash, OLD.recovery_hash, OLD.version, OLD.verified);
  const account = () => sqlite.prepare("SELECT * FROM chow_accounts WHERE id=?").get(OLD.id);
  /** A session made now, as newSession in app/api/auth makes one: at the account's version, for its stored hash. */
  const session = (id) => sqlite.prepare("INSERT INTO chow_sessions (id,account_id,version,expires) SELECT ?,id,version,? FROM chow_accounts WHERE id=?").run(id, NOW + 86400000, OLD.id);
  /** Whether a session still signs in, as getChowUser (app/lib/chow-auth.ts) asks: unexpired, at the account's version. */
  const signedIn = (id) => !!sqlite.prepare("SELECT 1 AS x FROM chow_sessions s JOIN chow_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND s.version=a.version").get(id, NOW);
  return { sqlite, db, account, session, signedIn };
}
/** What Firebase says of the user at a sign-in: `validSince` moves on at a reset or new password. */
const firebase = (validSince, more = {}) => ({ validSince, createdAt: MADE, ...more });

test("moved across, then a password reset: the first Firebase sign-in after it ends every session from before", async () => {
  const { db, account, session, signedIn } = setUp();
  session("before");                                         // signed in the old way, on another device
  // "login" with the password chow kept: a session, then the move, which notes where Firebase stood.
  session("at-move");
  const marker = await adoptAccount(db, account(), "fb-old", 1, MADE);
  assert.ok(marker?.startsWith("firebase$"));
  assert.deepEqual({ uid: account().firebase_uid, made: account().firebase_made, since: account().firebase_since }, { uid: "fb-old", made: 1, since: MADE });
  assert.ok(signedIn("before") && signedIn("at-move"), "moving across signs nobody out");

  // The password is reset at Firebase (validSince moves on), and the next sign-in is by Firebase.
  const hash = account().password_hash;
  const now = await keepInStep(db, account(), firebase(MADE + 7), OLD.email, NOW);
  assert.equal(now.version, 2);
  assert.equal(now.firebase_since, MADE + 7);
  assert.notEqual(now.password_hash, hash, "the links keyed to the stored hash go too, as a changed password always made them");
  assert.ok(!signedIn("before"), "the session from before the move is over");
  assert.ok(!signedIn("at-move"), "and so is the one the move made");
  session("after");
  assert.ok(signedIn("after"), "the sign-in that saw the reset is good");

  // Signing in again with nothing new at Firebase ends nothing.
  const again = await keepInStep(db, account(), firebase(MADE + 7), OLD.email, NOW);
  assert.equal(again.version, 2);
  assert.ok(signedIn("after"));
});

test("moved across with nothing noted (before the fix, or Firebase not answering then): a reset since the user was made still counts", async () => {
  const { db, account, session, signedIn } = setUp();
  await adoptAccount(db, account(), "fb-old", 1, null);
  session("moved");
  assert.equal(account().firebase_since, null);
  assert.ok(revoked(account(), firebase(MADE + 3)), "revoked after the user was made");
  await keepInStep(db, account(), firebase(MADE + 3), OLD.email, NOW);
  assert.equal(account().version, 2);
  assert.ok(!signedIn("moved"));
});

test("moved across with nothing noted, and no reset since: nothing ends, and where Firebase stands is noted for next time", async () => {
  const { db, account, session, signedIn } = setUp();
  await adoptAccount(db, account(), "fb-old", 0, null);
  session("moved");
  const hash = account().password_hash;
  await keepInStep(db, account(), firebase(MADE), OLD.email, NOW);
  assert.deepEqual({ version: account().version, since: account().firebase_since, same: account().password_hash === hash }, { version: 1, since: MADE, same: true });
  assert.ok(signedIn("moved"));
  // A reset later is then measured from there.
  await keepInStep(db, account(), firebase(MADE + 60), OLD.email, NOW);
  assert.equal(account().version, 2);
  assert.ok(!signedIn("moved"));
});

test("Firebase not saying when it made the user counts as a revocation: never skipped for want of a mark", () => {
  assert.equal(revoked({ firebase_since: null }, { validSince: MADE, createdAt: 0 }), true);
  assert.equal(revoked({ firebase_since: MADE }, { validSince: MADE, createdAt: 0 }), false);
  assert.equal(revoked({ firebase_since: MADE }, { validSince: MADE - 1, createdAt: 0 }), false);
});

test("a move is refused when the password changed meanwhile, or that Firebase user is already another account's", async () => {
  const { sqlite, db, account } = setUp();
  assert.equal(await adoptAccount(db, { ...account(), password_hash: "scrypt$stale" }, "fb-old", 1, MADE), null);
  sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version,firebase_uid) VALUES ('email:other','other@example.test','x','y',1,'fb-taken')").run();
  assert.equal(await adoptAccount(db, account(), "fb-taken", 0, MADE), null);
  assert.deepEqual({ uid: account().firebase_uid, hash: account().password_hash }, { uid: null, hash: OLD.password_hash });
  // Once moved, it isn't moved again.
  assert.ok(await adoptAccount(db, account(), "fb-old", 1, MADE));
  assert.equal(await adoptAccount(db, account(), "fb-new", 1, MADE), null);
  assert.equal(account().firebase_uid, "fb-old");
});

test("an email changed at Firebase is followed when no other account has it, and a confirmation is noted", async () => {
  const { sqlite, db, account } = setUp();
  sqlite.prepare("UPDATE chow_accounts SET verified=NULL WHERE id=?").run(OLD.id);
  await adoptAccount(db, account(), "fb-old", 1, MADE);
  sqlite.prepare("INSERT INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES ('email:other','taken@example.test','x','y',1)").run();
  let now = await keepInStep(db, account(), firebase(MADE), "taken@example.test", NOW);
  assert.deepEqual({ email: now.email, verified: now.verified }, { email: OLD.email, verified: NOW }, "someone else's address isn't taken, but the confirmation is noted");
  now = await keepInStep(db, account(), firebase(MADE), "new@example.test", NOW + 1);
  assert.deepEqual({ email: now.email, verified: now.verified, version: now.version }, { email: "new@example.test", verified: NOW + 1, version: 1 });
});
