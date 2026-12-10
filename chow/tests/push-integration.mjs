// Deliberately local-only: disposable accounts exercise the real Worker and D1 database.
import assert from "node:assert/strict";
import http from "node:http";
import { call, origin, appUrl } from "./local-http.mjs";
import { browser, readVapid } from "./push-browser.mjs";

// Notifications on a device (Web Push, app/api/push and app/lib/notify-push.ts), against the built Worker with the
// key pair npm run start:test made for it. This test is the push service (a stand-in on this machine, which the Worker
// may post to only because it runs here itself) and the browser (keys of its own, reading what arrives): subscribing,
// a test, a booking pushed to the cook by the sender, a lapsed subscription, signing out, and deleting the account.

const tag = crypto.randomUUID();
const password = "A local QA password " + tag;
const secret = process.env.CHOW_NOTIFY_SECRET || "ci-notify-secret";

// The stand-in push service: keeps what it's sent, and answers 201 unless told otherwise for an address.
const received = [];
const answers = new Map();
const service = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    received.push({ path: req.url, method: req.method, headers: req.headers, body: new Uint8Array(Buffer.concat(chunks)) });
    res.writeHead(answers.get(req.url) ?? 201, { Connection: "close" });
    res.end();
  });
});
await new Promise((resolve) => service.listen(0, "127.0.0.1", resolve));
const pushOrigin = `http://127.0.0.1:${service.address().port}`;
const device = (name) => browser(`${pushOrigin}/push/${name}-${tag}`);
const sentTo = (d) => received.filter((r) => r.path === new URL(d.target.endpoint).pathname);

try {
  const cookies = {};
  const chow = async (who, action, fields = {}) => {
    const r = await call("/api/chow", action ? { action, ...fields } : null, cookies[who]);
    assert.equal(r.status, 200, `${action ?? "load"}: ${JSON.stringify(r.data)}`);
    return r.data;
  };
  const push = (who, action, fields = {}) => call("/api/push", { action, ...fields }, cookies[who]);
  const send = async () => {
    const res = await fetch(appUrl("/api/notices"), { method: "POST", headers: { Connection: "close", Authorization: `Bearer ${secret}` } });
    assert.equal(res.status, 200, "the sender's door (CHOW_NOTIFY_SECRET when the server isn't start:test's own)");
    return res.json();
  };
  const exported = async (who) => (await call("/api/auth?export=1", null, cookies[who])).data;

  // The deployment says it sends them; the bootstrap hands a signed-in device the key, and nobody else.
  const health = await call("/api/health");
  assert.equal(health.data.settings.push, "vapid", "npm run start:test makes a key pair: is this server its own?");
  assert.ok(!health.data.database.missing.includes("push_subscriptions"));
  assert.ok(health.data.database.migration >= "0008_push", "push_subscriptions came with 0008_push");
  assert.equal(health.data.database.migration, health.data.database.expected, "and the database is at the build's own latest");
  assert.equal(typeof health.data.notices.unpushed, "number");
  assert.equal((await call("/api/chow")).data.push, undefined, "signed out: no key");

  for (const who of ["ann", "ben"]) {
    const signup = await call("/api/auth", { action: "signup", email: `${who}-${tag}@example.test`, password });
    assert.equal(signup.status, 200);
    cookies[who] = signup.cookie;
    await chow(who, "profile.save", { name: who, color: "yolk", diners: [{ name: who, diet: "" }] });
  }
  const boot = await chow("ann");
  assert.match(boot.push.key, /^B[\w-]{86}$/, "the deployment's public key");
  assert.equal(boot.push.here, false, "nothing subscribed for this sign-in yet");
  const key = boot.push.key;

  // The door: signed in, same origin, JSON; and only subscriptions chow can use.
  const annPhone = await device("ann-phone");
  assert.equal((await call("/api/push", { action: "subscribe", subscription: annPhone.subscription })).status, 401, "signed out");
  const noOrigin = await fetch(appUrl("/api/push"), { method: "POST", headers: { Connection: "close", Cookie: cookies.ann, "Content-Type": "application/json" }, body: JSON.stringify({ action: "subscribe", subscription: annPhone.subscription }) });
  assert.equal(noOrigin.status, 403, "without Origin");
  const notJson = await fetch(appUrl("/api/push"), { method: "POST", headers: { Connection: "close", Cookie: cookies.ann, Origin: origin, "Content-Type": "text/plain" }, body: "{}" });
  assert.equal(notJson.status, 415);
  assert.equal((await push("ann", "nonsense")).status, 422);
  const badKey = await push("ann", "subscribe", { subscription: { ...annPhone.subscription, keys: { ...annPhone.subscription.keys, p256dh: annPhone.subscription.keys.p256dh.slice(0, 40) } } });
  assert.equal(badKey.status, 422);
  assert.match(badKey.data.error, /keys aren’t right/);
  const offList = await push("ann", "subscribe", { subscription: { ...annPhone.subscription, endpoint: "https://push.evil.example/push/abc" } });
  assert.equal(offList.status, 422);
  assert.equal(offList.data.error, "That browser’s notifications aren’t ones chow can send to.");
  assert.equal((await push("ann", "subscribe", { subscription: { ...annPhone.subscription, endpoint: "https://fcm.googleapis.com.evil.example/x" } })).status, 422, "a look-alike host");

  // Subscribing twice is one device; a test reaches it, encrypted to its keys and signed with the deployment's.
  assert.equal((await push("ann", "subscribe", { subscription: annPhone.subscription })).status, 200);
  assert.equal((await push("ann", "subscribe", { subscription: annPhone.subscription })).status, 200);
  assert.equal((await exported("ann")).devices.length, 1, "one row per browser subscription");
  assert.deepEqual(Object.keys((await exported("ann")).devices[0]).sort(), ["created", "seen"], "the export says when, never where");
  assert.equal((await chow("ann")).push.here, true, "this sign-in has it now");
  assert.equal((await push("ann", "test", { endpoint: annPhone.target.endpoint })).status, 200);
  assert.equal(sentTo(annPhone).length, 1);
  const test = sentTo(annPhone)[0];
  assert.equal(test.method, "POST");
  assert.equal(test.headers["content-encoding"], "aes128gcm");
  assert.ok(Number(test.headers.ttl) > 0);
  const vapid = readVapid(test.headers.authorization);
  assert.ok(vapid, test.headers.authorization);
  assert.equal(vapid.key, key);
  assert.equal(vapid.claims.aud, pushOrigin, "signed for the push service's own origin");
  assert.match(vapid.claims.sub, /^(mailto:|https:\/\/)/);
  const verifyKey = await crypto.subtle.importKey("raw", Buffer.from(key, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifyKey, vapid.signature, vapid.signed), "signed with the key the bootstrap gave");
  assert.deepEqual(await annPhone.message(test.body), { title: "chow", body: "Notifications are on for this device. This is how they’ll look.", url: "", tag: "test" });
  // Only your own devices.
  assert.equal((await push("ben", "test", { endpoint: annPhone.target.endpoint })).status, 404, "Ben can't test Ann's phone");
  assert.equal((await push("ben", "unsubscribe", { endpoint: annPhone.target.endpoint })).status, 200);
  assert.equal((await exported("ann")).devices.length, 1, "nor turn it off");

  // A group, Ben in it as a cook, Ann cooking. Whatever was already waiting is sent first, so the booking stands alone.
  const { groupId } = await chow("ann", "group.create", {
    name: "Push supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
    listed: false, accepting: true, maxDiners: 4, weeklyPrice: 0, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
    venue: { name: "Kitchen", address: "Secret exact address", area: "Camden", lat: 51.54123, lng: -0.14123 },
  });
  const inviteCode = (await chow("ann")).groups[0].inviteCode;
  await chow("ben", "group.request", { groupId, inviteCode, message: "Hi", joiningRole: "cook" });
  const benId = (await chow("ben")).user.id;
  await chow("ann", "request.approve", { groupId, userId: benId });
  const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const venueId = (await chow("ann")).groups[0].venues[0].id;
  await chow("ann", "meal.save", { groupId, date, menu: "Soup", ingredients: "", allergens: "", note: "", venueId, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 });
  const mealId = (await chow("ann")).groups[0].dinners[0].id;
  await send();
  const before = received.length;

  // Ben books: the sender pushes it to Ann's phone, once, opening the group's week on that dinner.
  const benDiner = (await chow("ben")).profile.diners[0].id;
  await chow("ben", "rsvp.set", { groupId, mealId, mode: "table", dinerIds: [benDiner] });
  let report = await send();
  assert.equal(report.push.sent, 1, JSON.stringify(report.push));
  assert.equal(received.length, before + 1);
  const booked = await annPhone.message(received.at(-1).body);
  assert.match(booked.title, /^ben booked for \w+day \d+ \w+$/);
  assert.match(booked.body, /^ben booked 1 plate at the table for your dinner on /);
  assert.equal(booked.url, `?g=${groupId}&meal=${mealId}#week`);
  assert.match(received.at(-1).headers.topic, /^[0-9a-f]{32}$/, "one notice, one topic");
  report = await send();
  assert.equal(report.push.sent, 0, "a second run sends nothing");
  assert.equal(received.length, before + 1);

  // Chat to Ann's phone, as one notification for the group, and none for what she's already read.
  await chow("ben", "chat.send", { groupId, text: "Bringing bread" });
  await chow("ben", "chat.send", { groupId, text: "And butter" });
  report = await send();
  assert.equal(report.push.sent, 1, JSON.stringify(report.push));
  assert.deepEqual(await annPhone.message(received.at(-1).body), { title: "2 new messages in Push supper", body: "ben: Bringing bread\nben: And butter", url: `?g=${groupId}#chat`, tag: `chat:${groupId}` });
  await chow("ben", "chat.send", { groupId, text: "See you" });
  const last = (await chow("ann")).groups[0].chat.at(-1);
  assert.equal((await call("/api/messages", { groupId, at: last.at }, cookies.ann)).status, 200, "Ann reads it in the app first");
  report = await send();
  assert.equal(report.push.sent, 0, "already read: no buzz");

  // The push service says the subscription has gone: chow forgets it.
  answers.set(new URL(annPhone.target.endpoint).pathname, 410);
  const lapsed = await push("ann", "test", { endpoint: annPhone.target.endpoint });
  assert.equal(lapsed.status, 410);
  assert.equal(lapsed.data.gone, true);
  assert.equal((await push("ann", "test", { endpoint: annPhone.target.endpoint })).status, 404, "Turn notifications on first.");
  assert.equal((await exported("ann")).devices.length, 0);

  // Signing out ends notifications to that device, with nothing asked of it; signed in again, nothing until it asks.
  const annLaptop = await device("ann-laptop");
  assert.equal((await push("ann", "subscribe", { subscription: annLaptop.subscription })).status, 200);
  assert.equal((await call("/api/auth", { action: "logout" }, cookies.ann)).status, 200);
  const login = await call("/api/auth", { action: "login", email: `ann-${tag}@example.test`, password });
  assert.equal(login.status, 200);
  cookies.ann = login.cookie;
  assert.equal((await exported("ann")).devices.length, 0, "gone with the session");
  assert.equal((await chow("ann")).push.here, false, "so a device that still wants them subscribes afresh");
  const quiet = received.length;
  await chow("ben", "rsvp.set", { groupId, mealId, mode: "skip", dinerIds: [] });
  await chow("ben", "rsvp.set", { groupId, mealId, mode: "pickup", dinerIds: [benDiner] });
  report = await send();
  assert.equal(report.push.sent, 0);
  assert.equal(received.length, quiet, "a later notice reaches nothing");

  // Deleting the account takes its devices with it, and still works with one subscribed.
  const benPhone = await device("ben-phone");
  assert.equal((await push("ben", "subscribe", { subscription: benPhone.subscription })).status, 200);
  assert.equal((await exported("ben")).devices.length, 1);
  const deleted = await fetch(appUrl("/api/auth"), { method: "DELETE", headers: { Connection: "close", Cookie: cookies.ben, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
  assert.equal(deleted.status, 200, await deleted.text());
  assert.equal((await push("ben", "test", { endpoint: benPhone.target.endpoint })).status, 401);
  assert.equal(sentTo(benPhone).length, 0);

  console.log("Push integration passed: the door, one row per subscription, a test encrypted and signed, a booking and chat pushed once, read chat skipped, a lapsed subscription forgotten, signing out and deleting the account ending it.");
} finally {
  service.close();
}
