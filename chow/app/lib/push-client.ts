import { withBase } from "./base-path";
import { oneAtATime } from "./one-at-a-time";
import { isIos, pushState, type PushState } from "./push-state";
import { b64url, unb64url } from "./web-push";

// Notifications on this device, from the browser's side (see app/api/push and public/sw.js): turning them on asks the
// browser's own question, registers the service worker that shows them, subscribes with the deployment's key and
// hands chow the subscription; turning them off undoes that. What this device wants is kept here, beside the light or
// dark choice, never on the account: every device decides for itself.
//   chow.push        "on" or "off": this device's own choice
//   chow.push.asked  "", "install" (told to add chow to the home screen first) or "done": the offer is made once
//   chow.push.kept   when chow was last told this device still wants them

const WISH = "chow.push", ASKED = "chow.push.asked", KEPT = "chow.push.kept";
/** How often a device that wants them says so again, so chow knows it's still there. */
const WEEK = 7 * 24 * 60 * 60 * 1000;
function stored(key: string): string {
  try { return localStorage.getItem(key) ?? ""; } catch { return ""; }
}
function store(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}

export type PushAsked = "" | "install" | "done";
/** How far the offer of notifications has got on this device (see PushOffer). */
export function pushAsked(): PushAsked {
  const value = stored(ASKED);
  return value === "install" || value === "done" ? value : "";
}
export const setPushAsked = (value: PushAsked) => store(ASKED, value);

type PushAnswer = { ok: true };
/** One of POST /api/push's actions. A refusal throws an Error with the server's words, its `status`, and `gone` when the device's subscription has lapsed. */
export async function pushRequest(action: "subscribe" | "unsubscribe" | "test", fields: { subscription?: PushSubscriptionJSON; endpoint?: string }): Promise<PushAnswer> {
  const res = await fetch(withBase("/api/push"), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...fields }),
  });
  const data = await res.json().catch(() => ({})) as Partial<PushAnswer> & { error?: string; gone?: boolean };
  if (!res.ok) throw Object.assign(new Error(data.error || "That didn’t work. Please try again."), { status: res.status, gone: !!data.gone });
  return { ok: true };
}
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;

const scope = () => withBase("/");
async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  return "serviceWorker" in navigator ? navigator.serviceWorker.getRegistration(scope()) : undefined;
}
async function subscription(): Promise<PushSubscription | null> {
  return (await registration())?.pushManager?.getSubscription() ?? null;
}
const standalone = () => window.matchMedia?.("(display-mode: standalone)").matches === true || (navigator as { standalone?: boolean }).standalone === true;
/** chow opened from an iPhone's or iPad's home screen. */
export const iosHomeScreen = () => isIos(navigator.userAgent, navigator.platform, navigator.maxTouchPoints ?? 0) && standalone();
/** Whether `sub` was made with `key`: a deployment's new key pair needs a new subscription. */
const madeWith = (sub: PushSubscription, key: string) => {
  const used = sub.options?.applicationServerKey;
  return !!used && b64url(new Uint8Array(used)) === key;
};

/** Where this device stands (see pushState). `key`: the deployment's, from the bootstrap; none means it sends no notifications. */
export async function readPush(key: string | undefined): Promise<PushState> {
  const hasNotification = typeof Notification !== "undefined";
  const facts = {
    configured: !!key,
    serviceWorker: "serviceWorker" in navigator,
    pushManager: "PushManager" in window,
    notification: hasNotification,
    permission: hasNotification ? Notification.permission : null,
    ios: isIos(navigator.userAgent, navigator.platform, navigator.maxTouchPoints ?? 0),
    standalone: standalone(),
    subscribed: false,
  };
  if (pushState(facts) === "off" && stored(WISH) === "on") {
    try { facts.subscribed = !!(await subscription()); } catch { /* nothing to read: off */ }
  }
  return pushState(facts);
}

/** The service worker that shows notifications (public/sw.js), registered now that someone wants them, once it's running. */
async function activeWorker(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.register(withBase("/sw.js"), { scope: scope(), updateViaCache: "none" });
  if (!reg.active) {
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error("This browser didn’t start chow’s notifications. Please try again.")), 15000)),
    ]);
  }
  return reg;
}

/** Subscribes this browser with `key` (afresh when it holds one made with another) and hands chow the subscription. Needs the permission already. */
async function subscribe(key: string): Promise<void> {
  const reg = await activeWorker();
  let sub = await reg.pushManager.getSubscription();
  if (sub && !madeWith(sub, key)) { await sub.unsubscribe().catch(() => false); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64url(key) });
  try { await pushRequest("subscribe", { subscription: sub.toJSON() }); }
  catch (error) {
    // A browser whose push service chow doesn't post to: nothing is kept, here either.
    if (statusOf(error) === 422) { store(WISH, "off"); await sub.unsubscribe().catch(() => false); }
    throw error;
  }
  store(WISH, "on");
  store(KEPT, String(Date.now()));
}

/**
 * Turns notifications on for this device, from a press: the browser's own question first (some only show it in
 * answer to one), then the subscription. "refused" when the question was answered no, or put away. Throws when
 * something on the way failed, with chow's words where chow refused.
 */
export async function turnOnPush(key: string): Promise<"on" | "refused"> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") { store(WISH, "off"); return "refused"; }
  await subscribe(key);
  return "on";
}

/**
 * Turns them off for this device, from the switch: chow forgets the subscription while the browser can still say
 * which it was, then the browser lets it go. Throws when chow couldn't be told, or the browser couldn't say which it
 * holds: notifications would still come, so nothing here changes, and the switch stays on to be pressed again. Once
 * chow has let go it's off, even if the browser then fails to: nothing more is sent to it.
 */
export async function turnOffPush(): Promise<void> {
  const sub = await subscription();
  if (sub) await pushRequest("unsubscribe", { endpoint: sub.endpoint });
  store(WISH, "off");
  await sub?.unsubscribe().catch(() => false);
}

/**
 * Lets this device's notifications go as it signs out, so whoever signs in next isn't subscribed by this device's
 * wish: chow is told if it can be (it drops them with the session anyway, see "logout" in app/api/auth), and the
 * browser lets go whatever chow says. Never throws.
 */
export async function forgetPush(): Promise<void> {
  store(WISH, "off");
  const sub = await subscription().catch(() => null);
  if (!sub) return;
  await pushRequest("unsubscribe", { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe().catch(() => false);
}

/** One notification to this device, now. Throws with `gone` when chow no longer has it (it is off here then too). */
export async function testPush(): Promise<void> {
  const sub = await subscription();
  if (!sub) { store(WISH, "off"); throw Object.assign(new Error("Turn notifications on first."), { gone: true }); }
  try { await pushRequest("test", { endpoint: sub.endpoint }); }
  catch (error) {
    const lapsed = (error as { gone?: boolean }).gone === true;
    if (lapsed || statusOf(error) === 404) {
      store(WISH, "off");
      if (lapsed) await sub.unsubscribe().catch(() => false);
      throw Object.assign(error as Error, { gone: true });
    }
    throw error;
  }
}

/**
 * Keeps a device that wants notifications getting them, quietly, as the app loads: the browser's permission taken
 * away, and it's off; its subscription gone or made with a key the deployment no longer uses, or chow holding none
 * for this sign-in (`here` false: signed in again, a new password), and it subscribes afresh, which needs no question
 * once the permission is there; otherwise it says it's still there, once a week. One at a time. Resolves false when
 * that couldn't be done just now (offline, chow not answering), for another try later (see keepPushing).
 */
export const keepPush = oneAtATime((key: string, here: boolean) => keep(key, here).then(() => true, () => false));

/**
 * keepPush, for as long as the app shows: once now, and after a try that failed, again whenever the app comes back
 * into view, into focus or online, until one works. Returns what stops it.
 */
export function keepPushing(key: string, here: boolean): () => void {
  let failed = false, live = true;
  const attempt = () => { void keepPush(key, here).then((ok) => { if (live) failed = !ok; }); };
  const again = () => { if (live && failed && document.visibilityState === "visible") attempt(); };
  attempt();
  document.addEventListener("visibilitychange", again);
  window.addEventListener("focus", again);
  window.addEventListener("online", again);
  return () => {
    live = false;
    document.removeEventListener("visibilitychange", again);
    window.removeEventListener("focus", again);
    window.removeEventListener("online", again);
  };
}
async function keep(key: string, here: boolean) {
  if (stored(WISH) !== "on" || !("serviceWorker" in navigator) || typeof Notification === "undefined") return;
  if (Notification.permission !== "granted") { store(WISH, "off"); return; }
  const sub = await subscription();
  if (!sub || !madeWith(sub, key) || !here) return subscribe(key);
  if (Date.now() - (Number(stored(KEPT)) || 0) < WEEK) return;
  await pushRequest("subscribe", { subscription: sub.toJSON() });
  store(KEPT, String(Date.now()));
}
