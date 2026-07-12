import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPass, verifyPass, newToken, tokenKey,
  parseCookies, sessionCookie, SESSION_TTL_MS,
} from '../lib/auth.js';

test('hashPass/verifyPass round-trip', () => {
  const { salt, hash } = hashPass('open sesame');
  assert.equal(verifyPass('open sesame', salt, hash), true);
  assert.equal(verifyPass('open sesam', salt, hash), false);
  const again = hashPass('open sesame');
  assert.notEqual(again.salt, salt); // fresh salt each time
});

test('tokens are long, random, and hashed for storage', () => {
  const t = newToken();
  assert.equal(t.length, 64);
  assert.notEqual(newToken(), t);
  const k = tokenKey(t);
  assert.equal(k, tokenKey(t));
  assert.notEqual(k, t);
  assert.equal(k.length, 64);
});

test('parseCookies handles headers, empties, and absence', () => {
  assert.deepEqual(parseCookies('a=1; golem_session=xyz'), { a: '1', golem_session: 'xyz' });
  assert.deepEqual(parseCookies(''), {});
  assert.deepEqual(parseCookies(undefined), {});
  assert.deepEqual(parseCookies('weird'), {});
});

test('sessionCookie sets the guard rails', () => {
  const c = sessionCookie('abc', 60);
  assert.match(c, /^golem_session=abc/);
  assert.match(c, /HttpOnly/);
  assert.match(c, /SameSite=Lax/);
  assert.match(c, /Path=\//);
  assert.match(c, /Max-Age=60/);
  assert.match(sessionCookie('', 0), /Max-Age=0/);
});

test('session TTL is 30 days', () => {
  assert.equal(SESSION_TTL_MS, 30 * 24 * 3600 * 1000);
});
