/*
 * wallet-crypto.js — passphrase encryption for the scp-pay wallet key at rest.
 *
 * Zero dependencies: uses the platform WebCrypto (SubtleCrypto), so the exact
 * same file runs in the browser and under Node ≥ 20 (which is how it is
 * unit-tested). PBKDF2-SHA256 (600k iterations, per current OWASP guidance)
 * derives an AES-256-GCM key from the user passphrase; GCM's auth tag makes a
 * wrong passphrase or a tampered blob fail closed on decrypt. The iteration
 * count is stored in the blob, so older blobs still decrypt with their count.
 *
 * Stored blob shape (v2):
 *   { v:2, kdf:"PBKDF2-SHA256", iters, salt:<b64>, iv:<b64>, ct:<b64> }
 * The legacy plaintext shape { pk, t } is left untouched — isEncrypted() tells
 * the two apart so migration is opt-in and backward compatible.
 */
(function (global, factory) {
  const api = factory(global);
  global.walletCrypto = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (global) {
  "use strict";

  const PBKDF2_ITERS = 600000;
  const subtle = global.crypto && global.crypto.subtle;
  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder();

  function bytesToB64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deriveKey(passphrase, salt, iters) {
    if (!subtle) throw new Error("WebCrypto unavailable");
    const baseKey = await subtle.importKey(
      "raw",
      textEncoder.encode(String(passphrase)),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: iters, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptSecret(plaintext, passphrase) {
    if (!plaintext) throw new Error("nothing to encrypt");
    if (!passphrase) throw new Error("passphrase required");
    const salt = global.crypto.getRandomValues(new Uint8Array(16));
    const iv = global.crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(passphrase, salt, PBKDF2_ITERS);
    const ct = new Uint8Array(
      await subtle.encrypt({ name: "AES-GCM", iv }, key, textEncoder.encode(String(plaintext)))
    );
    return {
      v: 2,
      kdf: "PBKDF2-SHA256",
      iters: PBKDF2_ITERS,
      salt: bytesToB64(salt),
      iv: bytesToB64(iv),
      ct: bytesToB64(ct)
    };
  }

  async function decryptSecret(blob, passphrase) {
    if (!isEncrypted(blob)) throw new Error("not an encrypted wallet");
    if (!passphrase) throw new Error("passphrase required");
    const salt = b64ToBytes(blob.salt);
    const iv = b64ToBytes(blob.iv);
    const ct = b64ToBytes(blob.ct);
    const key = await deriveKey(passphrase, salt, Number(blob.iters) || PBKDF2_ITERS);
    let plainBuf;
    try {
      plainBuf = await subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    } catch (_e) {
      // GCM auth failure — wrong passphrase or tampered ciphertext.
      throw new Error("wrong password");
    }
    return textDecoder.decode(plainBuf);
  }

  function isEncrypted(blob) {
    return !!(blob && blob.v === 2 && blob.ct && blob.salt && blob.iv);
  }

  return { encryptSecret, decryptSecret, isEncrypted, PBKDF2_ITERS };
});
