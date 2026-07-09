const { ethers } = require("ethers");

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return value;
}

function hashAuthBody(body) {
  const canonical = JSON.stringify(canonicalize(body || {}));
  return ethers.utils.keccak256(ethers.utils.toUtf8Bytes(canonical));
}

function buildPayeeAuthMessage({ method, path, payee, timestamp, nonce, body }) {
  const normMethod = String(method || "").toUpperCase();
  const normPath = String(path || "");
  const normPayee = String(payee || "").toLowerCase();
  const ts = String(timestamp || "");
  // v2 binds a per-request nonce into the signed message. Mutating endpoints
  // require a non-empty nonce and consume it once, closing the replay window
  // that previously existed for any payee-signed write within the clock-skew
  // tolerance. Read endpoints sign with an empty nonce (replaying a read is
  // harmless) — keep the field present so both sides hash identically.
  const nonceStr = String(nonce || "");
  const bodyHash = hashAuthBody(body);
  return `x402-scp-payee-auth-v2\n${normMethod}\n${normPath}\n${normPayee}\n${ts}\n${nonceStr}\n${bodyHash}`;
}

async function signPayeeAuth(params, signer) {
  const msg = buildPayeeAuthMessage(params);
  return signer.signMessage(msg);
}

function recoverPayeeAuthSigner({ signature, ...rest }) {
  const msg = buildPayeeAuthMessage(rest);
  return ethers.utils.verifyMessage(msg, signature);
}

module.exports = {
  buildPayeeAuthMessage,
  signPayeeAuth,
  recoverPayeeAuthSigner,
  hashAuthBody
};
