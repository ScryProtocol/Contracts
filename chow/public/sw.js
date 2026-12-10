// chow's service worker: notifications on this device (Web Push). app/lib/push-client.ts registers it, only when
// someone turns notifications on, with the app's own address as its scope. Push and nothing else: there is no fetch
// handler, so nothing is cached and every page and answer comes from the server as before. (Working offline, when it
// comes, goes in this same file: a scope has one worker.) Plain script, no imports: it is served as it is.

const scope = () => self.registration.scope;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Every push shows a notification, whatever it carries: a browser takes the permission back from a site whose pushes
// show nothing. The words are chow's (see renderPush in app/lib/notify-text.ts); `url` is where in the app it opens.
self.addEventListener("push", (event) => {
  let data = null;
  try { data = event.data ? event.data.json() : null; } catch { data = null; }
  const text = (value, fallback) => (typeof value === "string" ? value : fallback);
  const title = text(data && data.title, "") || "chow";
  const body = text(data && data.body, "Something new in your group.");
  const tag = text(data && data.tag, "") || undefined;
  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag,
    // A newer one about the same thing (a group's chat) replaces the last, and still says so.
    renotify: !!tag,
    icon: scope() + "icons/icon-192.png",
    badge: scope() + "icons/badge-96.png",
    data: { url: text(data && data.url, "") },
  }));
});

// Tapped: to the group, tab and dinner it's about. A chow window already open is brought forward and told where to
// go, so nothing reloads and it keeps its place; with none open, one opens there. Only ever somewhere in the app.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const base = scope();
  let target = base;
  try {
    const url = new URL((event.notification.data && event.notification.data.url) || "", base);
    if (url.href.startsWith(base)) target = url.href;
  } catch { /* the app as it opens */ }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    // The app itself, not one of its other pages (a group's shared page).
    const app = windows.find((w) => new URL(w.url).pathname === new URL(base).pathname);
    if (app) {
      await app.focus().catch(() => {});
      app.postMessage({ type: "chow:open", url: target });
      return;
    }
    await self.clients.openWindow(target);
  })());
});

// The push service replaced the subscription (it expired, or keys were renewed): chow is told the new one, with this
// browser's own sign-in, as the page would. Without the old one's options there is nothing to renew with here, and
// the page does it the next time it opens (keepPush).
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil((async () => {
    const options = event.oldSubscription && event.oldSubscription.options;
    const subscription = event.newSubscription || (options && options.applicationServerKey
      ? await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: options.applicationServerKey })
      : null);
    if (!subscription) return;
    await fetch(scope() + "api/push", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "subscribe", subscription: subscription.toJSON() }),
    });
  })().catch(() => {}));
});
