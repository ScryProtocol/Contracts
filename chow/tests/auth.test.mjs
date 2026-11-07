import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, randomSecret, secretHash, recoveryText,
  validRecovery, readSession, sessionCookie } from "../app/lib/auth-crypto.ts";

test("salted scrypt accepts only the original password, including spaces", async () => {
  const password = " a long passphrase with spaces ";
  const a = await hashPassword(password), b = await hashPassword(password);
  assert.notEqual(a, b);
  assert.ok(!a.includes(password));
  assert.equal(await verifyPassword(password, a), true);
  assert.equal(await verifyPassword(password.trim(), a), false);
  assert.equal(await verifyPassword(password, null), false);
  assert.equal(await verifyPassword(password, "scrypt$999999$8$5$bad"), false);
});
test("recovery codes have independent entropy and accept displayed formatting", () => {
  const code = randomSecret(), next = randomSecret();
  assert.notEqual(code, next);
  const hash = secretHash("recovery", code);
  assert.equal(validRecovery(recoveryText(code).toUpperCase(), hash), true);
  assert.equal(validRecovery(next, hash), false);
  assert.equal(validRecovery("", hash), false);
  assert.equal(validRecovery(code, null), false);
  assert.notEqual(hash, secretHash("session", code));
});
test("production uses a secure host-only HttpOnly session cookie", () => {
  const request = new Request("https://chow.example/api/chow");
  const token = randomSecret();
  const cookie = sessionCookie(request, token);
  assert.match(cookie, /^__Host-chow_session=/);
  assert.match(cookie, /; Secure/); assert.match(cookie, /; HttpOnly/);
  assert.match(cookie, /; SameSite=Lax/); assert.ok(!cookie.includes("Domain="));
  assert.match(sessionCookie(request, "", true), /Max-Age=0/);
  assert.equal(readSession(new Request(request, { headers: { Cookie: "chow_session=" + token } })), null);
  assert.equal(readSession(new Request(request, { headers: { Cookie: "__Host-chow_session=" + token } })), token);
  assert.equal(readSession(new Request(request, { headers: { Cookie: `__Host-chow_session=${token}; __Host-chow_session=${token}` } })), null);
});
test("only loopback HTTP accepts the development cookie", () => {
  const token = randomSecret();
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    const request = new Request(`http://${host}/api/chow`, { headers: { Cookie: "chow_session=" + token } });
    assert.equal(readSession(request), token);
  }
  assert.match(sessionCookie(new Request("http://public.example/"), token), /^__Host-chow_session=/);
});
