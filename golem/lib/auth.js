import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;

const SCRYPT_OPTS = { N: 16384, r: 8, p: 1 };

export function hashPass(pass) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(pass, salt, 32, SCRYPT_OPTS).toString('hex');
  return { salt, hash };
}

export function verifyPass(pass, salt, hash) {
  const candidate = scryptSync(pass, salt, 32, SCRYPT_OPTS);
  const stored = Buffer.from(hash, 'hex');
  return candidate.length === stored.length && timingSafeEqual(candidate, stored);
}

export function newToken() {
  return randomBytes(32).toString('hex');
}

export function tokenKey(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

export function sessionCookie(token, maxAgeSec) {
  return `golem_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
}
