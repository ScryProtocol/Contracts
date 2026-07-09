const { ethers } = require("ethers");
const fs = require("fs");

const wallet = ethers.Wallet.createRandom();
console.log("New Wallet Address:", wallet.address);
console.log("New Wallet Private Key:", wallet.privateKey);

const OUT = "new_wallet.json";
// 0600: the file holds a raw private key. Owner-only, and new_wallet.json is
// git-ignored so a generated key can never be accidentally committed.
fs.writeFileSync(
  OUT,
  JSON.stringify({ address: wallet.address, privateKey: wallet.privateKey }, null, 2),
  { mode: 0o600 }
);
try { fs.chmodSync(OUT, 0o600); } catch (_e) { /* best-effort where chmod is unavailable */ }
console.log(`Saved to ${OUT} (mode 0600, git-ignored). Keep this file secret.`);
