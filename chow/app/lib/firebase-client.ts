import type { Bootstrap } from "./types";

// Firebase Authentication in the browser, for a deployment that signs in with it (see app/lib/firebase-auth.ts for
// the server's half). Firebase's SDK is fetched only when someone is about to sign in, or to change their password or
// email, so nobody else pays for it. It is used for one thing: to get an ID token, which POST /api/auth "firebase"
// swaps for chow's own session cookie. chow never relies on the SDK to say who is signed in.
//
// Nobody is asked to confirm their email, so nothing here needs the SDK's own sign-in to last: once its token has
// been handed to chow it is signed out of Firebase again (see exchange in app/lib/auth-client.ts), and the one thing
// that says who you are is the HttpOnly cookie.

export type FirebaseConfig = NonNullable<Bootstrap["auth"]["firebase"]>;
type Sdk = typeof import("firebase/auth");
type Loaded = { sdk: Sdk; auth: import("firebase/auth").Auth };

let loading: Promise<Loaded> | null = null;
function load(config: FirebaseConfig): Promise<Loaded> {
  loading ??= (async () => {
    const [{ initializeApp, getApps }, sdk] = await Promise.all([import("firebase/app"), import("firebase/auth")]);
    const app = getApps()[0] ?? initializeApp({ apiKey: config.apiKey, authDomain: config.authDomain, projectId: config.projectId, ...(config.appId ? { appId: config.appId } : {}) });
    let auth: import("firebase/auth").Auth;
    // Email and password only: no pop-up or redirect machinery to load.
    try { auth = sdk.initializeAuth(app, { persistence: [sdk.indexedDBLocalPersistence, sdk.browserLocalPersistence, sdk.inMemoryPersistence] }); }
    catch { auth = sdk.getAuth(app); }
    if (config.emulator) sdk.connectAuthEmulator(auth, config.emulator, { disableWarnings: true });
    await auth.authStateReady();
    return { sdk, auth };
  })().catch((error: unknown) => { loading = null; throw error; });
  return loading;
}

const WORDS: Record<string, string> = {
  "auth/invalid-credential": "Email or password isn’t right.",
  "auth/invalid-login-credentials": "Email or password isn’t right.",
  "auth/wrong-password": "Email or password isn’t right.",
  "auth/user-not-found": "Email or password isn’t right.",
  "auth/invalid-email": "That email doesn’t look right.",
  "auth/missing-email": "Enter your email.",
  "auth/email-already-in-use": "That email already has an account. Sign in instead, or reset your password if you’ve forgotten it.",
  "auth/weak-password": "Use at least 8 characters for your password.",
  "auth/password-does-not-meet-requirements": "That password isn’t strong enough. Try a longer one.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes and try again, or reset your password.",
  "auth/network-request-failed": "Couldn’t reach the sign-in service. Check your connection and try again.",
  "auth/user-disabled": "This account has been switched off. Get in touch if that’s a surprise.",
  "auth/user-token-expired": "Please sign in again.",
  "auth/requires-recent-login": "Please sign in again, then try that once more.",
  "auth/operation-not-allowed": "Email sign-in is switched off for now. Please try again later.",
  "auth/quota-exceeded": "Too many emails have gone out today. Please try again tomorrow.",
  "auth/expired-action-code": "That link has expired. Ask for a new one from chow and try again.",
  "auth/invalid-action-code": "That link has already been used, or part of it is missing. Ask for a new one from chow and try again.",
};
/** Firebase's own error code on a failure from here ("auth/user-not-found", …), or "". */
export const firebaseCode = (error: unknown): string => (error as { code?: unknown } | null)?.code && typeof (error as { code: unknown }).code === "string" ? (error as { code: string }).code : "";
/** A failure as a plain Error with words for the person (the screens show those, see failure in components/kit.tsx), keeping Firebase's code. */
function worded(error: unknown): Error {
  const code = firebaseCode(error);
  return Object.assign(new Error(WORDS[code] ?? "The sign-in service had a problem. Please try again."), { code });
}
async function run<T>(config: FirebaseConfig, work: (f: Loaded) => Promise<T>): Promise<T> {
  let f: Loaded;
  try { f = await load(config); } catch { throw new Error("Couldn’t load the sign-in service. Check your connection and try again."); }
  try { return await work(f); } catch (error) { throw worded(error); }
}

/**
 * Where the link in an email from Firebase leads on to once it has done its work: this site (its domain must be among
 * the project's authorized ones). Nothing to say where there is no window.
 */
const comeBack = () => (typeof window === "undefined" ? undefined : { url: window.location.origin });

/** Signs in with Firebase and returns the ID token to hand to chow. Throws with `code` "auth/user-not-found" when Firebase has no such email: an account from before, perhaps (see EmailAuth). */
export const fbSignIn = (config: FirebaseConfig, email: string, password: string): Promise<string> =>
  run(config, async ({ sdk, auth }) => (await sdk.signInWithEmailAndPassword(auth, email, password)).user.getIdToken());

/** Makes the Firebase user and returns the ID token to hand to chow. No confirmation email is asked for: nothing waits for one. */
export const fbSignUp = (config: FirebaseConfig, email: string, password: string): Promise<string> =>
  run(config, async ({ sdk, auth }) => (await sdk.createUserWithEmailAndPassword(auth, email, password)).user.getIdToken());

/** Asks Firebase to email a password-reset link. Firebase answers the same whether or not the address has an account. */
export const fbForgot = (config: FirebaseConfig, email: string): Promise<void> =>
  run(config, async ({ sdk, auth }) => {
    try { await sdk.sendPasswordResetEmail(auth, email, comeBack()); }
    catch (error) { if (firebaseCode(error) !== "auth/user-not-found") throw error; }
  });

/** Changes the password, proving the current one first. Returns a fresh ID token: Firebase has just ended every other sign-in, and chow follows when given it. */
export const fbChangePassword = (config: FirebaseConfig, email: string, current: string, next: string): Promise<string> =>
  run(config, async ({ sdk, auth }) => {
    const { user } = await sdk.signInWithEmailAndPassword(auth, email, current);
    await sdk.updatePassword(user, next);
    return user.getIdToken(true);
  });

/** Starts an email change, proving the password first: Firebase emails `next` a link, and the change happens when it's opened. */
export const fbChangeEmail = (config: FirebaseConfig, email: string, password: string, next: string): Promise<void> =>
  run(config, async ({ sdk, auth }) => {
    const { user } = await sdk.signInWithEmailAndPassword(auth, email, password);
    await sdk.verifyBeforeUpdateEmail(user, next, comeBack());
  });

// The links in Firebase's emails (reset your password, your new email, undo that change) open chow's own page for them,
// app/auth/action, which finishes the job with the one-time code the link carries. Checking a code never uses it up;
// confirming a reset and applying a code do, once.

/** What a link's code is for, as Firebase knows it. `email`: the address it acts on; `previousEmail`: the other one, when an email is being changed or put back. */
export type ActionCode = { operation: string; email: string; previousEmail: string };

/** Checks a password-reset link's code, without using it up, and answers whose password it resets. */
export const fbVerifyPasswordResetCode = (config: FirebaseConfig, code: string): Promise<string> =>
  run(config, ({ sdk, auth }) => sdk.verifyPasswordResetCode(auth, code));

/** Sets the new password a reset link's code allows, using the code up. Firebase ends every sign-in from before. */
export const fbConfirmPasswordReset = (config: FirebaseConfig, code: string, password: string): Promise<void> =>
  run(config, ({ sdk, auth }) => sdk.confirmPasswordReset(auth, code, password));

/** Reads what a link's code would do, without doing it or using the code up. */
export const fbCheckActionCode = (config: FirebaseConfig, code: string): Promise<ActionCode> =>
  run(config, async ({ sdk, auth }) => {
    const { operation, data } = await sdk.checkActionCode(auth, code);
    return { operation, email: data.email ?? "", previousEmail: data.previousEmail ?? "" };
  });

/** Does what a link's code is for (confirm an email, change it, put it back), using the code up. */
export const fbApplyActionCode = (config: FirebaseConfig, code: string): Promise<void> =>
  run(config, ({ sdk, auth }) => sdk.applyActionCode(auth, code));

/** Forgets this device's Firebase sign-in. chow's own cookie is untouched. Never throws: there may be nothing to forget, or no SDK loaded. */
export async function fbSignOut(config: FirebaseConfig | undefined): Promise<void> {
  if (!config) return;
  try { const { sdk, auth } = await load(config); await sdk.signOut(auth); } catch { /* nothing held, or nothing loaded */ }
}
