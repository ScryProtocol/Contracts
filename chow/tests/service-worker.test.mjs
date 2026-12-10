import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// The service worker (public/sw.js), run as a browser would load it, against a stand-in for its global scope: what a
// push shows, where a tap goes, and how a renewed subscription reaches chow.

const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

/** A value the worker made, copied into this realm (the worker's objects have its own prototypes). */
const here = (value) => JSON.parse(JSON.stringify(value));
/** The worker loaded with `scope` as its registration's, and `windows` as the open windows its clients would find. */
function load({ scope = "https://chow.example/", windows = [] } = {}) {
  const listeners = {}, shown = [], opened = [], fetched = [], subscribed = [];
  const self = {
    registration: {
      scope,
      showNotification: async (title, options) => { shown.push(here({ title, options })); },
      pushManager: { subscribe: async (options) => { subscribed.push(options); return { toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/renewed", keys: { p256dh: "p", auth: "a" } }) }; } },
    },
    clients: { claim: async () => {}, matchAll: async () => windows, openWindow: async (url) => { opened.push(url); } },
    skipWaiting: () => {},
    addEventListener: (type, listener) => { listeners[type] = listener; },
  };
  const fetch = async (url, init) => { fetched.push({ url, init }); return new Response(null, { status: 200 }); };
  vm.runInContext(source, vm.createContext({ self, URL, JSON, fetch }));
  const fire = async (type, event = {}) => {
    const waits = [];
    listeners[type]({ ...event, waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
  };
  return { listeners, fire, shown, opened, fetched, subscribed };
}
/** A window of the app (or another page) its clients would find. */
const win = (url) => {
  const w = { url, focused: 0, posted: [] };
  w.focus = async () => { w.focused++; return w; };
  w.postMessage = (message) => w.posted.push(here(message));
  return w;
};
const pushed = (data) => ({ data: { json: () => data } });
const tapped = (url) => ({ notification: { data: { url }, closed: 0, close() { this.closed++; } } });

test("it handles push, taps and renewed subscriptions, and has no fetch handler: nothing is cached", () => {
  const sw = load();
  assert.deepEqual(Object.keys(sw.listeners).sort(), ["activate", "install", "notificationclick", "push", "pushsubscriptionchange"]);
});

test("a push shows chow's words, with the app's icon and badge, the tag, and where it opens", async () => {
  const sw = load({ scope: "https://example.com/chow/" });
  await sw.fire("push", pushed({ title: "Bo booked for Tuesday 15 January", body: "Bo booked 1 plate at the table.", url: "?g=g1&meal=m1#week", tag: "n1" }));
  assert.deepEqual(sw.shown, [{ title: "Bo booked for Tuesday 15 January", options: {
    body: "Bo booked 1 plate at the table.", tag: "n1", renotify: true,
    icon: "https://example.com/chow/icons/icon-192.png", badge: "https://example.com/chow/icons/badge-96.png", data: { url: "?g=g1&meal=m1#week" },
  } }]);
});

test("a push it can't read still shows something: a browser takes the permission back from silent ones", async () => {
  for (const event of [{}, { data: { json: () => { throw new SyntaxError("not JSON"); } } }, pushed(null), pushed({ title: 5, body: null })]) {
    const sw = load();
    await sw.fire("push", event);
    assert.equal(sw.shown.length, 1);
    assert.equal(sw.shown[0].title, "chow");
    assert.equal(sw.shown[0].options.body, "Something new in your group.");
    assert.equal(sw.shown[0].options.tag, undefined);
    assert.equal(sw.shown[0].options.renotify, false);
    assert.deepEqual(sw.shown[0].options.data, { url: "" });
  }
});

test("a tap with the app open brings it forward and tells it where to go: no reload", async () => {
  const app = win("https://chow.example/?g=old#chat"), share = win("https://chow.example/g/abc");
  const sw = load({ windows: [share, app] });
  const event = tapped("?g=g1&meal=m1#week");
  await sw.fire("notificationclick", event);
  assert.equal(event.notification.closed, 1);
  assert.equal(app.focused, 1);
  assert.deepEqual(app.posted, [{ type: "chow:open", url: "https://chow.example/?g=g1&meal=m1#week" }]);
  assert.equal(share.focused, 0, "a group's shared page isn't the app");
  assert.deepEqual(sw.opened, []);
});

test("a tap with no app window opens one there; only ever somewhere in the app", async () => {
  let sw = load({ windows: [win("https://chow.example/g/abc")] });
  await sw.fire("notificationclick", tapped("?g=g1#money"));
  assert.deepEqual(sw.opened, ["https://chow.example/?g=g1#money"]);
  sw = load({ scope: "https://example.com/chow/" });
  await sw.fire("notificationclick", tapped("?g=g1#chat"));
  assert.deepEqual(sw.opened, ["https://example.com/chow/?g=g1#chat"], "under a base path");
  for (const elsewhere of ["https://evil.example/", "//evil.example/x", "/elsewhere", "javascript:alert(1)"]) {
    sw = load({ scope: "https://example.com/chow/" });
    await sw.fire("notificationclick", tapped(elsewhere));
    assert.deepEqual(sw.opened, ["https://example.com/chow/"], elsewhere);
  }
  sw = load();
  await sw.fire("notificationclick", { notification: { data: null, close() {} } });
  assert.deepEqual(sw.opened, ["https://chow.example/"], "no address: the app as it opens");
});

test("a renewed subscription is handed to chow as the page would; without the old one's key, the page does it later", async () => {
  const key = new Uint8Array([4, 1, 2]).buffer;
  let sw = load({ scope: "https://example.com/chow/" });
  await sw.fire("pushsubscriptionchange", { oldSubscription: { options: { applicationServerKey: key } } });
  assert.equal(sw.subscribed.length, 1);
  assert.equal(sw.subscribed[0].userVisibleOnly, true);
  assert.equal(sw.subscribed[0].applicationServerKey, key, "the same key as before");
  assert.equal(sw.fetched.length, 1);
  assert.equal(sw.fetched[0].url, "https://example.com/chow/api/push");
  assert.equal(sw.fetched[0].init.method, "POST");
  assert.equal(sw.fetched[0].init.credentials, "same-origin");
  assert.equal(sw.fetched[0].init.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(sw.fetched[0].init.body), { action: "subscribe", subscription: { endpoint: "https://fcm.googleapis.com/fcm/send/renewed", keys: { p256dh: "p", auth: "a" } } });
  // The browser already made the new one.
  sw = load();
  await sw.fire("pushsubscriptionchange", { newSubscription: { toJSON: () => ({ endpoint: "https://fcm.googleapis.com/x" }) } });
  assert.equal(sw.subscribed.length, 0);
  assert.equal(JSON.parse(sw.fetched[0].init.body).subscription.endpoint, "https://fcm.googleapis.com/x");
  sw = load();
  await sw.fire("pushsubscriptionchange", {});
  assert.equal(sw.subscribed.length + sw.fetched.length, 0);
});
