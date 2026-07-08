import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, validateUsername, validatePassword } from "./auth.js";

test("hash/verify roundtrip", () => {
  const stored = hashPassword("hunter22");
  assert.match(stored, /^[0-9a-f]{32}:[0-9a-f]{128}$/);
  assert.equal(verifyPassword("hunter22", stored), true);
  assert.equal(verifyPassword("wrong", stored), false);
});

test("same password hashes differently (salted)", () => {
  assert.notEqual(hashPassword("abcd"), hashPassword("abcd"));
});

test("verify tolerates garbage stored values", () => {
  assert.equal(verifyPassword("x", "not-a-hash"), false);
  assert.equal(verifyPassword("x", ""), false);
});

test("username rules", () => {
  assert.equal(validateUsername("bob_42").ok, true);
  assert.equal(validateUsername("ab").ok, false);
  assert.equal(validateUsername("a".repeat(21)).ok, false);
  assert.equal(validateUsername("has space").ok, false);
  assert.equal(validateUsername("émoji").ok, false);
  assert.equal(validateUsername(42).ok, false);
});

test("password rules", () => {
  assert.equal(validatePassword("abcd").ok, true);
  assert.equal(validatePassword("abc").ok, false);
  assert.equal(validatePassword("a".repeat(101)).ok, false);
  assert.equal(validatePassword(null).ok, false);
});
