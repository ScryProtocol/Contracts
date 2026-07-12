import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/* Zero-dep auth primitives (pattern: dojo auth/sessions).
   Stateful opaque tokens in an HttpOnly cookie; scrypt for optional PINs.
   No Secure flag: fusen binds plain-http 127.0.0.1 by design. */

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
export const COOKIE = 'fusen_sid';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

export function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pin), salt, SCRYPT.keylen, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export function verifyPin(pin, stored) {
  try {
    const [scheme, N, r, p, saltHex, keyHex] = String(stored).split('$');
    if (scheme !== 'scrypt') return false;
    const want = Buffer.from(keyHex, 'hex');
    const got = crypto.scryptSync(String(pin), Buffer.from(saltHex, 'hex'), want.length,
      { N: Number(N), r: Number(r), p: Number(p) });
    return crypto.timingSafeEqual(want, got);
  } catch {
    return false;
  }
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export const sessionCookie = token => token
  ? `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  : `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;

export function createSessions(dataDir) {
  const file = path.join(dataDir, 'sessions.json');
  let map = {};
  try { map = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* fresh */ }

  const save = () => {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(map));
    fs.renameSync(tmp, file);
  };

  const sweep = () => {
    const now = Date.now();
    let dirty = false;
    for (const [token, s] of Object.entries(map)) {
      if (s.expiresAt <= now) { delete map[token]; dirty = true; }
    }
    if (dirty) save();
  };
  sweep();

  return {
    create(userId) {
      const token = crypto.randomBytes(32).toString('hex');
      map[token] = { userId, createdAt: Date.now(), expiresAt: Date.now() + SESSION_TTL_MS };
      save();
      return token;
    },
    userIdFor(token) {
      const s = token && map[token];
      if (!s) return null;
      if (s.expiresAt <= Date.now()) { delete map[token]; save(); return null; }
      return s.userId;
    },
    destroy(token) {
      if (token && map[token]) { delete map[token]; save(); }
    },
  };
}
