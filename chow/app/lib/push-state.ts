// Notifications on this device, as the screens see them (see app/components/push.tsx): which of a few states the
// device is in, from what the browser can do and has been told. Pure, so every state is tested without a browser
// (tests/push-state.test.mjs); app/lib/push-client.ts reads the facts.

/**
 * - "hidden": this deployment sends no notifications, so nothing about them shows;
 * - "unsupported": this browser can't show them;
 * - "ios-install": an iPhone or iPad outside the home screen, where Safari has no push: chow must be added there first;
 * - "blocked": the browser was told no, and only its own site settings can undo that;
 * - "off" and "on": this device's own choice, which turning on or off changes.
 */
export type PushState = "hidden" | "unsupported" | "ios-install" | "blocked" | "off" | "on";
export type PushFacts = {
  /** This deployment sends them (the bootstrap has a key, see Bootstrap.push). */
  configured: boolean;
  serviceWorker: boolean;
  pushManager: boolean;
  notification: boolean;
  /** Notification.permission, or null without it. */
  permission: "default" | "granted" | "denied" | null;
  ios: boolean;
  /** Opened from the home screen, in a window of its own. */
  standalone: boolean;
  /** This device asked for them, and the browser still holds the subscription. */
  subscribed: boolean;
};

export function pushState(f: PushFacts): PushState {
  if (!f.configured) return "hidden";
  if (f.ios && !f.standalone) return "ios-install";
  if (!f.serviceWorker || !f.pushManager || !f.notification) return "unsupported";
  if (f.permission === "denied") return "blocked";
  return f.subscribed && f.permission === "granted" ? "on" : "off";
}

/** An iPhone or iPad: by name, or an iPad asking for the desktop site, which says it's a Mac with a touch screen. */
export const isIos = (userAgent: string, platform: string, touchPoints: number) =>
  /iPhone|iPad|iPod/.test(userAgent) || (platform === "MacIntel" && touchPoints > 1);
