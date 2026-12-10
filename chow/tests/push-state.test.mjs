import test from "node:test";
import assert from "node:assert/strict";
import { isIos, pushState } from "../app/lib/push-state.ts";

// Notifications on this device as the screens see them (app/lib/push-state.ts): every state, from what the browser
// can do and has been told.

const able = { configured: true, serviceWorker: true, pushManager: true, notification: true, permission: "default", ios: false, standalone: false, subscribed: false };

test("every state: hidden, unsupported, home screen first, blocked, off and on", () => {
  assert.equal(pushState({ ...able, configured: false }), "hidden", "the deployment sends none");
  assert.equal(pushState({ ...able, configured: false, ios: true }), "hidden", "whatever the device");
  for (const missing of ["serviceWorker", "pushManager", "notification"]) assert.equal(pushState({ ...able, [missing]: false }), "unsupported", missing);
  assert.equal(pushState({ ...able, ios: true, pushManager: false, notification: false }), "ios-install", "an iPhone in Safari");
  assert.equal(pushState({ ...able, ios: true }), "ios-install", "outside the home screen, whatever it claims");
  assert.equal(pushState({ ...able, ios: true, standalone: true }), "off", "from the home screen it's like anywhere else");
  assert.equal(pushState({ ...able, ios: true, standalone: true, pushManager: false }), "unsupported", "an iOS too old for it");
  assert.equal(pushState({ ...able, permission: "denied" }), "blocked");
  assert.equal(pushState({ ...able, permission: "denied", subscribed: true }), "blocked", "the browser's no wins");
  assert.equal(pushState(able), "off");
  assert.equal(pushState({ ...able, permission: "granted" }), "off", "allowed, but not asked for here");
  assert.equal(pushState({ ...able, subscribed: true }), "off", "subscribed once, but the permission's gone back to asking");
  assert.equal(pushState({ ...able, permission: "granted", subscribed: true }), "on");
});

test("an iPhone or iPad, including an iPad asking for the desktop site", () => {
  assert.equal(isIos("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15", "iPhone", 5), true);
  assert.equal(isIos("Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X)", "iPad", 5), true);
  assert.equal(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15", "MacIntel", 5), true, "iPadOS on the desktop site");
  assert.equal(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15", "MacIntel", 0), false, "a Mac");
  assert.equal(isIos("Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126.0", "Linux armv81", 5), false);
});
