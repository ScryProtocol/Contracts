import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, randomSecret, secretHash, recoveryText,
  validRecovery, readSession, sessionCookie, RESET_MINUTES, parseResetToken, resetToken, validReset } from "../app/lib/auth-crypto.ts";

test("a reset link's token names its account and hour, and holds only for the password as it stood", () => {
  const now = Date.parse("2030-01-01T12:00:00Z"), expires = now + RESET_MINUTES * 60 * 1000;
  const token = resetToken("email:abc-123", "scrypt$16384$8$5$salt$hash", expires);
  const parsed = parseResetToken(token);
  assert.deepEqual({ userId: parsed.userId, expires: parsed.expires }, { userId: "email:abc-123", expires });
  assert.ok(validReset(parsed, "scrypt$16384$8$5$salt$hash", now), "within the hour, for that password");
  assert.ok(validReset(parsed, "scrypt$16384$8$5$salt$hash", expires), "up to the minute");
  assert.ok(!validReset(parsed, "scrypt$16384$8$5$salt$hash", expires + 1), "and not after");
  assert.ok(!validReset(parsed, "scrypt$16384$8$5$salt$other", now), "a changed password is a used link");
  assert.ok(!validReset({ ...parsed, expires: parsed.expires + 60000 }, "scrypt$16384$8$5$salt$hash", now), "the hour can't be stretched");
  assert.equal(parseResetToken("nonsense"), null);
  assert.equal(parseResetToken(token.slice(0, -1)), null);
  assert.equal(parseResetToken(token + "0"), null);
});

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
