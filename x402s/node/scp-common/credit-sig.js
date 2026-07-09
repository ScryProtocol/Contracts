const { ethers } = require("ethers");

// Credit-authorization signature scheme (v2).
//
// A credit-pay / credit-withdraw request is a message the credit holder signs to
// authorize a *specific hub* to move their off-chain credit. v1 signed only the
// financial fields (payer/payee/asset/amount/nonce), so a signature captured on
// one hub instance could be replayed against another hub — a different signing
// address, or the same address on another chain — where the signer also holds
// credit, draining it. v2 binds the hub's own chainId + signing address into the
// message: a hub reconstructs the digest from ITS identity, so a signature only
// verifies at the hub it was minted for.
//
// scp-pay/index.html inlines the identical construction (it cannot require this
// module in the browser). Keep the domain tags, field order, and ABI types in
// lockstep across this module, the hub verifier, and scp-pay.
const CREDIT_PAY_DOMAIN = "x402-credit-pay-v2";
const CREDIT_WITHDRAW_DOMAIN = "x402-credit-withdraw-v2";

// Solidity `address` packing is case-insensitive on the 20 encoded bytes, but
// ethers throws on a mixed-case string whose EIP-55 checksum is wrong. Callers
// hand us addresses in every casing (the hub lowercases via normalizeAssetKey,
// the browser passes checksummed values, tests pass raw literals). Lowercasing
// here yields one canonical digest for a given address regardless of caller
// casing, and never trips the checksum validator.
function addr(v) {
  return String(v || "").toLowerCase();
}

function buildCreditPayMessage({ chainId, hubAddress, payer, payee, asset, amount, invoiceId, nonce }) {
  return ethers.utils.solidityKeccak256(
    ["string", "uint256", "address", "address", "address", "address", "uint256", "string", "string"],
    [
      CREDIT_PAY_DOMAIN,
      ethers.BigNumber.from(chainId),
      addr(hubAddress),
      addr(payer),
      addr(payee),
      addr(asset),
      ethers.BigNumber.from(amount),
      invoiceId || "",
      String(nonce)
    ]
  );
}

function buildWithdrawMessage({ chainId, hubAddress, address, asset, amount, nonce }) {
  return ethers.utils.solidityKeccak256(
    ["string", "uint256", "address", "address", "address", "uint256", "string"],
    [
      CREDIT_WITHDRAW_DOMAIN,
      ethers.BigNumber.from(chainId),
      addr(hubAddress),
      addr(address),
      addr(asset),
      ethers.BigNumber.from(amount),
      String(nonce)
    ]
  );
}

module.exports = {
  buildCreditPayMessage,
  buildWithdrawMessage,
  CREDIT_PAY_DOMAIN,
  CREDIT_WITHDRAW_DOMAIN
};
