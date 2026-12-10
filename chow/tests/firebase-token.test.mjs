import test from "node:test";
import assert from "node:assert/strict";
import { importSigningKeys, TokenError, verifyFirebaseToken } from "../app/lib/firebase-token.ts";

// A Firebase ID token is believed only when it is for this project, unexpired, and signed by a key Google publishes
// under the id its header names. Keys made here stand in for Google's; nothing touches the network.

const PROJECT = "chow-test";
const NOW = Date.parse("2030-01-01T12:00:00Z");
const b64 = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const pair = () => crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const google = await pair(), stranger = await pair();
const published = await importSigningKeys({ keys: [{ ...(await crypto.subtle.exportKey("jwk", google.publicKey)), kid: "key-1", use: "sig" }, { kty: "EC", kid: "not-rsa" }, null] });
const keyFor = async (kid) => published.get(kid) ?? null;
const claims = (over = {}) => ({
  iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: "uid-123", user_id: "uid-123",
  iat: NOW / 1000 - 60, auth_time: NOW / 1000 - 60, exp: NOW / 1000 + 3540, email: "ada@example.test", email_verified: true, ...over,
});
async function signed(body, { key = google.privateKey, header = { alg: "RS256", kid: "key-1", typ: "JWT" } } = {}) {
  const head = `${b64(header)}.${b64(body)}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head));
  return `${head}.${Buffer.from(signature).toString("base64url")}`;
}
const check = (token, over = {}) => verifyFirebaseToken(token, { projectId: PROJECT, keyFor, now: NOW, ...over });
const refused = (token, over) => assert.rejects(check(token, over), TokenError);

test("a token Google signed for this project says who it is for", async () => {
  assert.deepEqual(await check(await signed(claims())), { uid: "uid-123", email: "ada@example.test", emailVerified: true, authTime: NOW / 1000 - 60, issuedAt: NOW / 1000 - 60, expires: NOW / 1000 + 3540 });
  assert.equal((await check(await signed(claims({ email_verified: false })))).emailVerified, false);
  assert.equal((await check(await signed(claims({ email_verified: "true" })))).emailVerified, false, "only a real true confirms an email");
  assert.equal(published.size, 1, "keys that aren't RSA are left out");
});

test("a token signed by anyone else, or changed after signing, proves nothing", async () => {
  await refused(await signed(claims(), { key: stranger.privateKey }));
  const good = await signed(claims());
  const [head, , signature] = good.split(".");
  await refused(`${head}.${b64(claims({ sub: "someone-else", user_id: "someone-else" }))}.${signature}`);
  await refused(await signed(claims(), { header: { alg: "RS256", kid: "unknown-key", typ: "JWT" } }));
  await refused(await signed(claims(), { header: { alg: "RS256", typ: "JWT" } }));
  await refused(`${head}.${good.split(".")[1]}.`);
  await refused(good.slice(0, -4) + "AAAA");
});

test("the algorithm is the one Firebase uses, never the token's own choice", async () => {
  // "none" is how an unsigned token asks to be believed; a symmetric one asks for the public key to be used as a secret.
  await refused(`${b64({ alg: "none", typ: "JWT" })}.${b64(claims())}.`);
  await refused(`${b64({ alg: "HS256", kid: "key-1", typ: "JWT" })}.${b64(claims())}.${b64("x".repeat(32))}`);
  await refused(await signed(claims(), { header: { alg: "RS512", kid: "key-1", typ: "JWT" } }));
});

test("a token for another project, expired, from the future, or without what chow needs is refused", async () => {
  await refused(await signed(claims({ aud: "another-project" })));
  await refused(await signed(claims({ iss: "https://securetoken.google.com/another-project" })));
  await refused(await signed(claims({ iss: "https://evil.example/chow-test" })));
  await refused(await signed(claims({ exp: NOW / 1000 })), undefined);
  await refused(await signed(claims({ exp: NOW / 1000 - 1 })));
  await refused(await signed(claims({ iat: NOW / 1000 + 301 })));
  await refused(await signed(claims({ auth_time: NOW / 1000 + 301 })));
  assert.ok(await check(await signed(claims({ iat: NOW / 1000 + 120, auth_time: NOW / 1000 + 120 }))), "a couple of minutes between clocks is allowed");
  await refused(await signed(claims({ sub: "" })));
  await refused(await signed(claims({ sub: "x".repeat(129) })));
  await refused(await signed(claims({ email: undefined })));
  await refused(await signed(claims({ exp: "soon" })));
  for (const nonsense of ["", "a.b", "a.b.c.d", "!!!.###.$$$", `${b64("[]")}.${b64("[]")}.x`, "x".repeat(5000)]) await refused(nonsense);
});

test("the emulator's unsigned tokens are accepted only where the emulator is, and signed ones are not accepted there", async () => {
  const unsigned = `${b64({ alg: "none", typ: "JWT" })}.${b64(claims())}.`;
  assert.equal((await check(unsigned, { unsigned: true })).uid, "uid-123");
  await refused(unsigned);
  await refused(await signed(claims()), { unsigned: true });
  await refused(`${b64({ alg: "none", typ: "JWT" })}.${b64(claims({ aud: "another-project" }))}.`, { unsigned: true });
  await refused(`${b64({ alg: "none", typ: "JWT" })}.${b64(claims())}.c2lnbmF0dXJl`, { unsigned: true });
});
