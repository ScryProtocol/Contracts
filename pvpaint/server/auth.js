import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export function hashPassword(password) {
  const salt = randomBytes(16);
  const key = scryptSync(String(password), salt, 64);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== "string") return false;
  const [saltHex, keyHex] = stored.split(":");
  if (!saltHex || !keyHex || keyHex.length !== 128) return false;
  try {
    const key = scryptSync(String(password), Buffer.from(saltHex, "hex"), 64);
    return timingSafeEqual(key, Buffer.from(keyHex, "hex"));
  } catch {
    return false;
  }
}

export function validateUsername(name) {
  if (typeof name !== "string") return { ok: false, error: "Username required" };
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(name))
    return { ok: false, error: "Username: 3-20 letters, numbers or _" };
  return { ok: true };
}

export function validatePassword(pw) {
  if (typeof pw !== "string" || pw.length < 4 || pw.length > 100)
    return { ok: false, error: "Password: 4-100 characters" };
  return { ok: true };
}
