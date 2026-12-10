import { env } from "cloudflare:workers";
import { isLoopback } from "./auth-crypto";
import { importSigningKeys, TokenError, verifyFirebaseToken } from "./firebase-token";

// Sign-in by Firebase Authentication, when the deployment is set up for it (FIREBASE_API_KEY and FIREBASE_PROJECT_ID,
// see cloudflare-env.d.ts). Firebase keeps the passwords, sends the "reset your password" and "your new email" mail,
// and hands the browser an ID token; chow checks that token here, finds or makes its own account for that person,
// and from then on its own session cookie is what counts (see POST /api/auth "firebase"). Nobody is asked to confirm
// their email to use chow.
//
// A token is believed only when both hold: its signature and claims check out against Google's published keys for
// this project (app/lib/firebase-token.ts), and Firebase itself, asked just then, still knows the user and the token
// (accounts:lookup), which also says whether the email is confirmed and whether older sign-ins were revoked.
//
// Without those two settings none of this is used: accounts are chow's own, as before.

export type FirebaseSettings = { apiKey: string; projectId: string; authDomain: string; appId?: string; emulator?: string };
/** What the browser needs to start Firebase's SDK: the web config, which is public by design, and the emulator's address under test. */
export type FirebaseClientConfig = FirebaseSettings;
/** A refusal to show the person as it is: a sign-in that doesn't hold (401), or Firebase out of reach (503). */
export class FirebaseAuthError extends Error {
  readonly status: number;
  constructor(message: string, status = 401) { super(message); this.status = status; }
}

const UNREACHABLE = "The sign-in service isn’t answering right now. Please try again in a minute.";
const STALE = "That sign-in is no longer good. Please sign in again.";

/** Whether this deployment signs people in with Firebase. */
export const usesFirebase = () => !!(env.FIREBASE_API_KEY && env.FIREBASE_PROJECT_ID);

function loopbackUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ? url.origin : null;
  } catch { return null; }
}

/**
 * This deployment's Firebase settings, or null when it has none. FIREBASE_AUTH_EMULATOR points the tests at a stand-in
 * for Firebase whose tokens are unsigned, so it is honoured only when it names this machine and the request itself
 * came over loopback: set anywhere a visitor can reach, sign-in is refused outright rather than opened to anyone.
 */
export function firebaseSettings(request: Request): FirebaseSettings | null {
  const apiKey = env.FIREBASE_API_KEY, projectId = env.FIREBASE_PROJECT_ID;
  if (!apiKey || !projectId) return null;
  const settings: FirebaseSettings = { apiKey, projectId, authDomain: env.FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`, ...(env.FIREBASE_APP_ID ? { appId: env.FIREBASE_APP_ID } : {}) };
  if (!env.FIREBASE_AUTH_EMULATOR) return settings;
  const emulator = loopbackUrl(env.FIREBASE_AUTH_EMULATOR);
  if (!emulator || !isLoopback(request)) throw new FirebaseAuthError("Sign-in is switched off here: this server is set up for testing.", 503);
  return { ...settings, emulator };
}

type Rest = { ok: true; data: Record<string, unknown> } | { ok: false; code: string; status: number };
/** One call to the Identity Toolkit REST API (or the emulator's copy of it). Never throws for an answer, only for no answer. */
async function rest(fb: FirebaseSettings, method: string, body: Record<string, unknown>): Promise<Rest> {
  const base = fb.emulator ? `${fb.emulator}/identitytoolkit.googleapis.com/v1` : "https://identitytoolkit.googleapis.com/v1";
  let res: Response;
  try {
    res = await fetch(`${base}/accounts:${method}?key=${encodeURIComponent(fb.apiKey)}`, {
      method: "POST",
      // The Referer is for an API key restricted to this site's address in the Google Cloud console.
      headers: { "Content-Type": "application/json", ...(env.APP_ORIGIN ? { Referer: `${env.APP_ORIGIN}/` } : {}) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new FirebaseAuthError(UNREACHABLE, 503);
  }
  const data = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (res.ok && data) return { ok: true, data };
  const message = (data?.error as { message?: unknown } | undefined)?.message;
  // "EMAIL_EXISTS", or "WEAK_PASSWORD : Password should be at least 6 characters": the code is the first word.
  return { ok: false, code: typeof message === "string" ? message.split(/[\s:]/)[0]! : `HTTP_${res.status}`, status: res.status };
}
/** One line in the log for a Firebase call that was refused: which call and Firebase's code, never who or what with. */
const note = (method: string, code: string) => console.log(JSON.stringify({ level: "warn", where: "firebase", method, code }));

// Google's signing keys, kept for as long as Google says they hold (Cache-Control: max-age, a few hours).
const KEYS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let keyCache: { keys: Map<string, CryptoKey>; freshUntil: number; fetchedAt: number } | null = null;
async function keyFor(kid: string): Promise<CryptoKey | null> {
  const now = Date.now();
  if (keyCache && now < keyCache.freshUntil && keyCache.keys.has(kid)) return keyCache.keys.get(kid)!;
  // A key id nobody has heard of is asked about at most once a minute: a made-up one can't make chow hammer Google.
  if (keyCache && now < keyCache.freshUntil && now - keyCache.fetchedAt < 60_000) return null;
  try {
    const res = await fetch(KEYS_URL, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`keys: ${res.status}`);
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("Cache-Control") ?? "")?.[1] ?? 3600);
    const keys = await importSigningKeys(await res.json());
    if (!keys.size) throw new Error("keys: none");
    keyCache = { keys, freshUntil: now + Math.min(Math.max(maxAge, 300), 86400) * 1000, fetchedAt: now };
  } catch {
    // Keys change every few days, not minutes: the last set still vouches for a token signed with one of them.
    if (keyCache?.keys.has(kid)) return keyCache.keys.get(kid)!;
    throw new FirebaseAuthError(UNREACHABLE, 503);
  }
  return keyCache.keys.get(kid) ?? null;
}

/**
 * Who an ID token is for, as Firebase knows them at this moment. `validSince` (sign-ins before it are revoked),
 * `authTime`, `createdAt` (when Firebase made the user; 0 when it didn't say): seconds.
 */
export type FirebaseUser = { uid: string; email: string; emailVerified: boolean; validSince: number; authTime: number; createdAt: number };

/** Checks `idToken` (see the top of this file) and answers who it is for, or throws FirebaseAuthError. */
export async function firebaseUser(fb: FirebaseSettings, idToken: string): Promise<FirebaseUser> {
  let claims;
  try { claims = await verifyFirebaseToken(idToken, { projectId: fb.projectId, keyFor, unsigned: !!fb.emulator }); }
  catch (error) { throw error instanceof TokenError ? new FirebaseAuthError(error.message) : error; }
  const looked = await rest(fb, "lookup", { idToken });
  if (!looked.ok) {
    note("lookup", looked.code);
    // The token was revoked (a password reset), or the user is gone or switched off.
    if (["INVALID_ID_TOKEN", "USER_NOT_FOUND", "TOKEN_EXPIRED", "USER_DISABLED", "CREDENTIAL_TOO_OLD_LOGIN_AGAIN"].includes(looked.code)) throw new FirebaseAuthError(STALE);
    throw new FirebaseAuthError(UNREACHABLE, 503);
  }
  const user = (looked.data.users as Record<string, unknown>[] | undefined)?.[0];
  if (!user || user.localId !== claims.uid || user.disabled === true) throw new FirebaseAuthError(STALE);
  const email = typeof user.email === "string" && user.email ? user.email : claims.email;
  return {
    uid: claims.uid, email: email.trim().toLowerCase(), emailVerified: user.emailVerified === true, validSince: Number(user.validSince) || 0, authTime: claims.authTime,
    createdAt: Math.floor(Number(user.createdAt) / 1000) || 0,
  };
}

/**
 * Makes a Firebase user for `email` with `password`, for an account from before Firebase as it signs in (see "login"
 * in POST /api/auth). "exists" when Firebase already has that email; null when it couldn't be done just now.
 */
export async function firebaseSignUp(fb: FirebaseSettings, email: string, password: string): Promise<{ uid: string; idToken: string } | "exists" | null> {
  const made = await rest(fb, "signUp", { email, password, returnSecureToken: true }).catch(() => null);
  if (!made) return null;
  if (!made.ok) { if (made.code === "EMAIL_EXISTS") return "exists"; note("signUp", made.code); return null; }
  const { localId, idToken } = made.data;
  return typeof localId === "string" && typeof idToken === "string" ? { uid: localId, idToken } : null;
}
/** Signs in to Firebase with `email` and `password`: who that is, or null when it doesn't hold (or couldn't be asked). */
export async function firebaseSignIn(fb: FirebaseSettings, email: string, password: string): Promise<{ uid: string; idToken: string } | null> {
  const got = await rest(fb, "signInWithPassword", { email, password, returnSecureToken: true }).catch(() => null);
  if (!got?.ok) return null;
  const { localId, idToken } = got.data;
  return typeof localId === "string" && typeof idToken === "string" ? { uid: localId, idToken } : null;
}
/** Deletes the Firebase user `idToken` is for. False when Firebase refused or couldn't be reached: the caller says so. */
export async function firebaseDelete(fb: FirebaseSettings, idToken: string): Promise<boolean> {
  const gone = await rest(fb, "delete", { idToken }).catch(() => null);
  if (gone && !gone.ok) note("delete", gone.code);
  return !!gone?.ok;
}
