import { withBase } from "./base-path";
import { fbChangePassword, fbSignIn, fbSignOut, fbSignUp, firebaseCode, type FirebaseConfig } from "./firebase-client";
import type { NotifyLevel } from "./types";

/** The sign-in sheet's ways in: "forgot" asks for a reset link by email, "reset" uses one (see POST /api/auth). */
export type AuthMode = "login" | "signup" | "recover" | "forgot" | "reset";
type AuthAnswer = { ok: true; recoveryCode?: string; email?: string; created?: boolean };
/**
 * "notify": what the signed-in account wants email about; "password" and "email": change them, with the password;
 * "firebase": swap a Firebase ID token for chow's session (see POST /api/auth). A refusal throws an Error with the
 * server's words and its `status`.
 */
export async function authRequest(action: AuthMode | "logout" | "notify" | "password" | "email" | "firebase", fields: {
  email?: string; password?: string; recoveryCode?: string; linkLegacy?: boolean; notify?: NotifyLevel; token?: string; current?: string;
  idToken?: string; made?: boolean;
} = {}): Promise<AuthAnswer> {
  const res = await fetch(withBase("/api/auth"), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...fields }),
  });
  const data = await res.json() as AuthAnswer & { error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error || "That didn't work. Please try again."), { status: res.status });
  return data;
}
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;

/**
 * Hands chow a Firebase ID token and comes back signed in to chow. `made`: this sign-up just made the Firebase user.
 * Nothing more is needed of Firebase on this device after that, whether chow took the token or refused it, so its own
 * sign-in is let go: chow's cookie is the one thing that says who you are (see app/lib/firebase-client.ts).
 */
async function exchange(config: FirebaseConfig, idToken: string, made = false): Promise<AuthAnswer> {
  try { return await authRequest("firebase", { idToken, ...(made ? { made: true } : {}) }); }
  finally { await fbSignOut(config); }
}

/**
 * Signs in where Firebase keeps the passwords. An email Firebase doesn't know, or not by that password, may be an
 * account from before Firebase: chow still holds its password, checks it, and moves the account across as it signs in
 * (see "login" in POST /api/auth).
 */
export async function firebaseSignIn(config: FirebaseConfig, email: string, password: string): Promise<void> {
  let idToken: string;
  try { idToken = await fbSignIn(config, email, password); }
  catch (error) {
    // "too-many-requests" too: Firebase stops listening for a while after wrong guesses at an email it has under
    // another password, and an account from before must still get in with the password chow kept.
    if (!["auth/user-not-found", "auth/invalid-credential", "auth/invalid-login-credentials", "auth/wrong-password", "auth/too-many-requests"].includes(firebaseCode(error))) throw error;
    try { await authRequest("login", { email, password }); return; }
    catch (older) { throw statusOf(older) === 429 ? older : error; }
  }
  await exchange(config, idToken);
}

/** Signs up where Firebase keeps the passwords: Firebase makes the sign-in, chow the account, and that is all. No email to confirm. */
export async function firebaseSignUp(config: FirebaseConfig, email: string, password: string): Promise<void> {
  await exchange(config, await fbSignUp(config, email, password), true);
}

/** Changes the password where Firebase keeps it: Firebase ends every other sign-in, and chow, given the fresh token, ends every other session. */
export async function firebaseChangePassword(config: FirebaseConfig, email: string, current: string, next: string): Promise<void> {
  await exchange(config, await fbChangePassword(config, email, current, next));
}

/** Signs out of chow, and of Firebase on this device where it is used. */
export async function signOut(config: FirebaseConfig | undefined): Promise<void> {
  await authRequest("logout");
  await fbSignOut(config);
}

/** Everything Chow holds about the signed-in account, as one JSON file (see GET /api/auth?export=1). */
export const exportUrl = () => withBase("/api/auth?export=1");

/**
 * Deletes the signed-in account: sessions, household and saved recipes go, after leaving every group by the usual
 * rules (see DELETE /api/auth). Proven with the password, which Firebase checks where it keeps it. Throws with the
 * server's reason when something holds it. `signIn`: where Firebase is used, whether the Firebase sign-in went too
 * ("deleted") or was someone's before chow and stays ("kept").
 */
export async function deleteAccount(password: string, firebase?: { config: FirebaseConfig; email: string }): Promise<{ signIn?: "deleted" | "kept" }> {
  const proof = firebase ? { idToken: await fbSignIn(firebase.config, firebase.email, password) } : { password };
  const res = await fetch(withBase("/api/auth"), {
    method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(proof),
  });
  const data = await res.json().catch(() => ({})) as { ok?: true; error?: string; signIn?: "deleted" | "kept" };
  if (!res.ok) throw new Error(data.error || "Couldn’t delete your account. Please try again.");
  await fbSignOut(firebase?.config);
  return { signIn: data.signIn };
}
