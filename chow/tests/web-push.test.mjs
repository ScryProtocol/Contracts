import test from "node:test";
import assert from "node:assert/strict";
import { b64url, encryptPayload, isLoopbackOrigin, MAX_PLAIN, pushBytes, pushDone, pushEndpointOk, sendPush, unb64url, vapidAuthorization, vapidSettings, vapidUsable } from "../app/lib/web-push.ts";
import { browser, decrypt, readVapid } from "./push-browser.mjs";

// Web Push from the server's side (app/lib/web-push.ts): the payload encrypted as RFC 8291 says, checked against the
// RFC's own example byte for byte; the VAPID signature (RFC 8292); which addresses chow will post to; and one push
// against a stand-in for the push service.

// RFC 8291, Section 5 and Appendix A, as printed there (each wrapped value joined back into one line).
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcx" + "aOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIg" + "Dll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  header: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z" + "9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" + "mlMoZIIgDll6e3vCYLocInmYWAmS6Tlz" + "AC8wEqKK6PBru3jl7A8",
  ciphertext: "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrd" + "irN6GcG7sFz1y1sqLgVi1VhjVkHsUoEs" + "bI_0LpXMuGvnzQ",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" + "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" + "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};
const subtle = crypto.subtle;
const text = (bytes) => new TextDecoder().decode(bytes);
const ecdhPair = async (publicB64, privateB64) => {
  const point = unb64url(publicB64);
  const jwk = { kty: "EC", crv: "P-256", x: b64url(point.slice(1, 33)), y: b64url(point.slice(33)), d: privateB64 };
  return {
    privateKey: await subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]),
    publicKey: await subtle.importKey("raw", point, { name: "ECDH", namedCurve: "P-256" }, true, []),
  };
};
const DEVICE = "https://fcm.googleapis.com/fcm/send/test-device";
/** A VAPID key pair of a deployment's own, as scripts/vapid-keys.mjs makes one. */
async function vapidPair(subject = "mailto:ops@chow.example") {
  const keys = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = b64url(new Uint8Array(await subtle.exportKey("raw", keys.publicKey)));
  const { d } = await subtle.exportKey("jwk", keys.privateKey);
  return { vapid: { publicKey, privateKey: d, subject }, verifyKey: keys.publicKey };
}

test("base64url both ways, and anything else refused", () => {
  const bytes = Uint8Array.from([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  assert.equal(b64url(bytes), "AAEC-vv8_f7_");
  assert.deepEqual(unb64url("AAEC-vv8_f7_"), bytes);
  assert.deepEqual(unb64url(RFC.auth), unb64url(RFC.auth + "=="), "padding is optional");
  for (const bad of ["AAEC+vv8/f7/", "a", "abc$", "ab cd"]) assert.throws(() => unb64url(bad), /base64url/, bad);
});

test("the RFC 8291 example, encrypted with its own salt and key pair, is the RFC's body byte for byte", async () => {
  const keys = await ecdhPair(RFC.asPublic, RFC.asPrivate);
  const body = await encryptPayload(new TextEncoder().encode(RFC.plaintext), { endpoint: "https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV", p256dh: RFC.uaPublic, auth: RFC.auth },
    { salt: unb64url(RFC.salt), keys });
  assert.equal(b64url(body), RFC.body);
  assert.deepEqual(body.slice(0, 86), unb64url(RFC.header), "the 86-byte header of Appendix A");
  assert.deepEqual(body.slice(86), unb64url(RFC.ciphertext), "and its ciphertext");
  // And the browser's side of the same example opens it.
  const ua = await ecdhPair(RFC.uaPublic, RFC.uaPrivate);
  const opened = await decrypt(unb64url(RFC.body), unb64url(RFC.uaPublic), ua.privateKey, unb64url(RFC.auth));
  assert.equal(text(opened.plain), RFC.plaintext);
});

test("a round trip: a browser of the test's own reads the text back, after the 0x02 delimiter, from a header of salt, 4096 and 65", async () => {
  const device = await browser(DEVICE);
  const message = JSON.stringify({ title: "Bo booked for Tuesday 15 January", body: "Bo booked 1 plate at the table.", url: "?g=1#week", tag: "n" });
  const one = await encryptPayload(new TextEncoder().encode(message), device.target);
  const two = await encryptPayload(new TextEncoder().encode(message), device.target);
  const opened = await device.read(one);
  assert.equal(text(opened.plain), message);
  assert.equal(opened.delimiter, 2);
  assert.equal(opened.rs, 4096);
  assert.equal(opened.idlen, 65);
  assert.equal(opened.as[0], 4, "the sender's key, uncompressed");
  assert.notDeepEqual(one.slice(0, 16), two.slice(0, 16), "a fresh salt each time");
  assert.notDeepEqual(one.slice(21, 86), two.slice(21, 86), "and a fresh key pair");
  await assert.rejects(encryptPayload(new Uint8Array(MAX_PLAIN + 1), device.target), /at most/);
  await assert.rejects(encryptPayload(new Uint8Array(4), { ...device.target, auth: b64url(new Uint8Array(15)) }), /keys aren't right/);
  await assert.rejects(encryptPayload(new Uint8Array(4), { ...device.target, p256dh: b64url(new Uint8Array(65)) }), /keys aren't right/);
});

test("VAPID: a JWT for the push service's origin, signed with the deployment's key, and reused for that origin", async () => {
  const { vapid, verifyKey } = await vapidPair();
  const now = Date.parse("2030-01-15T12:00:00Z");
  const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc:def", vapid, now);
  const jwt = readVapid(header);
  assert.ok(jwt, header);
  assert.equal(jwt.key, vapid.publicKey);
  assert.deepEqual(jwt.head, { typ: "JWT", alg: "ES256" });
  assert.equal(jwt.claims.aud, "https://fcm.googleapis.com");
  assert.equal(jwt.claims.sub, "mailto:ops@chow.example");
  assert.ok(jwt.claims.exp > now / 1000 && jwt.claims.exp <= now / 1000 + 24 * 3600, "expires within the day the services allow");
  assert.equal(jwt.signature.length, 64, "r‖s, not DER");
  assert.ok(await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifyKey, jwt.signature, jwt.signed));
  assert.equal(await vapidAuthorization("https://fcm.googleapis.com/fcm/send/another", vapid, now + 60000), header, "the same origin's token is reused");
  assert.notEqual(await vapidAuthorization("https://updates.push.services.mozilla.com/wpush/v2/x", vapid, now), header, "another origin gets its own");
  assert.notEqual(await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", vapid, now + 11.5 * 3600 * 1000), header, "and a fresh one before the old expires");
});

test("VAPID settings: off without all three, invalid when they couldn't sign, else the keys", async () => {
  const { vapid } = await vapidPair();
  assert.equal(vapidSettings(), "off");
  assert.equal(vapidSettings(vapid.publicKey, vapid.privateKey, undefined), "off");
  assert.equal(vapidSettings("", vapid.privateKey, vapid.subject), "off");
  assert.equal(vapidSettings(vapid.publicKey.slice(0, 40), vapid.privateKey, vapid.subject), "invalid", "a short public key");
  assert.equal(vapidSettings(vapid.publicKey, vapid.privateKey + "AAAA", vapid.subject), "invalid", "a private key the wrong size");
  assert.equal(vapidSettings(vapid.publicKey, "not base64url!", vapid.subject), "invalid");
  assert.equal(vapidSettings(vapid.publicKey, vapid.privateKey, "ops@chow.example"), "invalid", "a subject that is neither mailto: nor https:");
  assert.equal(vapidSettings(vapid.publicKey, vapid.privateKey, "http://chow.example"), "invalid");
  assert.deepEqual(vapidSettings(vapid.publicKey, vapid.privateKey, vapid.subject), vapid);
  assert.deepEqual(vapidSettings(vapid.publicKey, vapid.privateKey, "https://chow.example"), { ...vapid, subject: "https://chow.example" });
});

test("VAPID keys of the right sizes still have to be a P-256 pair before notifications are offered, and the answer is kept", async () => {
  const [{ vapid }, { vapid: other }] = await Promise.all([vapidPair(), vapidPair()]);
  assert.equal(await vapidUsable(vapid), true);
  // Each of these passes vapidSettings, by size, and would sign nothing a push service believes.
  const notOnCurve = b64url(Uint8Array.from({ length: 65 }, (_, i) => (i === 0 ? 4 : 7)));
  for (const [keys, why] of [
    [{ publicKey: vapid.publicKey, privateKey: other.privateKey }, "two halves of different pairs"],
    [{ publicKey: notOnCurve, privateKey: vapid.privateKey }, "a public key that isn't a point on the curve"],
    [{ publicKey: vapid.publicKey, privateKey: b64url(new Uint8Array(32)) }, "a private key of nothing"],
    [{ publicKey: vapid.publicKey, privateKey: b64url(new Uint8Array(32).fill(255)) }, "a private key past the curve's order"],
  ]) {
    assert.notEqual(vapidSettings(keys.publicKey, keys.privateKey, vapid.subject), "invalid", `${why}: the right sizes`);
    assert.equal(await vapidUsable(keys), false, why);
  }
  const asked = vapidUsable(other);
  assert.equal(vapidUsable(other), asked, "asked again about the same pair: the same answer, not a second check");
  assert.equal(await asked, true);
});

test("a notice is done with once a device took it, or no device is left to: a failure beside gone ones is tried again", () => {
  assert.equal(pushDone(["sent"]), true);
  assert.equal(pushDone(["sent", "failed"]), true, "one device took it");
  assert.equal(pushDone(["sent", "gone"]), true);
  assert.equal(pushDone(["gone", "gone"]), true, "nobody left to send it to");
  assert.equal(pushDone(["failed"]), false);
  assert.equal(pushDone(["gone", "failed"]), false, "a 410 and a 503 is no delivery: the 503's device is tried again");
  assert.equal(pushDone(["failed", "failed"]), false);
});

test("chow posts only to the browsers' push services, and to a stand-in on this machine only when it runs here itself", () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://wns2-bl2p.notify.windows.com/w/?token=abc", "https://web.push.apple.com/QGx"]) {
    assert.equal(pushEndpointOk(ok, false), true, ok);
  }
  for (const bad of ["http://fcm.googleapis.com/fcm/send/abc", "https://fcm.googleapis.com.evil.example/x", "https://evil.example/fcm.googleapis.com", "https://notfcm.googleapis.com.example/x",
    "https://fcm.googleapis.com:8443/x", "https://user:pw@fcm.googleapis.com/x", "ftp://fcm.googleapis.com/x", "not a url", ""]) {
    assert.equal(pushEndpointOk(bad, false), false, bad);
  }
  assert.equal(pushEndpointOk("http://127.0.0.1:9911/push/abc", false), false, "loopback, but the app isn't");
  assert.equal(pushEndpointOk("http://127.0.0.1:9911/push/abc", true), true);
  assert.equal(pushEndpointOk("http://localhost:9911/push/abc", true), true);
  assert.equal(pushEndpointOk("http://10.0.0.5/push/abc", true), false, "a private network is not this machine");
  assert.equal(isLoopbackOrigin("http://127.0.0.1:5174"), true);
  assert.equal(isLoopbackOrigin("http://[::1]:8787"), true);
  assert.equal(isLoopbackOrigin("https://chow.eat"), false);
  assert.equal(isLoopbackOrigin(undefined), false);
});

test("one push: the headers the services ask for, an answer read as sent, gone or failed, and a body cut to fit", async () => {
  const { vapid } = await vapidPair("https://chow.example");
  const device = await browser(DEVICE);
  const message = { title: "Bo booked for Tuesday 15 January", body: "Bo booked 1 plate at the table for your dinner.", url: "?g=g1&meal=m1#week", tag: "n1" };
  const seen = [];
  const answering = (status) => async (url, init) => { seen.push({ url, init }); return new Response(null, { status }); };
  const sent = await sendPush(device.target, message, vapid, { ttl: 43200, topic: "0123456789abcdef0123456789abcdef", now: Date.now(), fetcher: answering(201) });
  assert.deepEqual(sent, { outcome: "sent", status: 201 });
  const { url, init } = seen[0];
  assert.equal(url, device.target.endpoint);
  assert.equal(init.method, "POST");
  assert.match(init.headers.Authorization, new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${vapid.publicKey}$`));
  assert.equal(init.headers["Content-Encoding"], "aes128gcm");
  assert.equal(init.headers["Content-Type"], "application/octet-stream");
  assert.equal(init.headers.TTL, "43200");
  assert.equal(init.headers.Urgency, "normal");
  assert.equal(init.headers.Topic, "0123456789abcdef0123456789abcdef");
  assert.ok(init.signal instanceof AbortSignal, "it gives up after a while");
  assert.deepEqual(JSON.parse(text((await device.read(init.body)).plain)), message);

  for (const [status, outcome] of [[200, "sent"], [202, "sent"], [404, "gone"], [410, "gone"], [400, "failed"], [413, "failed"], [429, "failed"], [500, "failed"]]) {
    assert.deepEqual(await sendPush(device.target, message, vapid, { ttl: 60, now: Date.now(), fetcher: answering(status) }), { outcome, status }, String(status));
  }
  const thrown = await sendPush(device.target, message, vapid, { ttl: 60, now: Date.now(), fetcher: async () => { throw new TypeError("fetch failed"); } });
  assert.equal(thrown.outcome, "failed");
  assert.match(String(thrown.error), /fetch failed/);
  const badKeys = await sendPush({ ...device.target, auth: "short" }, message, vapid, { ttl: 60, now: Date.now(), fetcher: answering(201) });
  assert.equal(badKeys.outcome, "failed", "keys that can't be used are a failure, not a throw");

  // A topic that isn't one is left off; an over-long body is shortened, by whole characters, to fit.
  seen.length = 0;
  const long = { ...message, body: "Soup 🍲 ".repeat(800) };
  assert.equal((await sendPush(device.target, long, vapid, { ttl: 60, topic: "has spaces in it", now: Date.now(), fetcher: answering(201) })).outcome, "sent");
  assert.equal(seen[0].init.headers.Topic, undefined);
  const plain = (await device.read(seen[0].init.body)).plain;
  assert.ok(plain.length <= MAX_PLAIN, `${plain.length} bytes`);
  const got = JSON.parse(text(plain));
  assert.ok(got.body.endsWith("…") && long.body.startsWith(got.body.slice(0, -1)), "a cut, not garbage");
  assert.equal(got.title, message.title);
  assert.ok(MAX_PLAIN - plain.length < 8, "and no shorter than it needs to be");
  assert.throws(() => pushBytes({ ...message, title: "x".repeat(MAX_PLAIN) }), /at most/);
});
