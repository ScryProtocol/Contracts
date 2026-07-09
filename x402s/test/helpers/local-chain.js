const path = require("path");
const os = require("os");
const fs = require("fs");
const http = require("http");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { ethers } = require("ethers");

// The deep/integration suites need a *standalone* JSON-RPC endpoint (the hub
// runs as its own HTTP server and talks to it over RPC_URL), at a caller-chosen
// chainId, with specific private keys funded.
//
// Historically this used `ganache-core` (2.13.x). That package predates PUSH0
// (Solidity's shanghai/cancun target) and rejects every deploy with "invalid
// opcode"; the modern `ganache` v7 ships a native µWS binary with no build for
// current Node ABIs and hangs. Hardhat's bundled node supports cancun and runs
// on any Node, so we drive it here — funding exactly the requested accounts at
// the requested chainId via a throwaway config.

const X402_ARTIFACT = require(path.resolve(
  __dirname,
  "../../artifacts/contracts/X402StateChannel.sol/X402StateChannel.json"
));

const HARDHAT_BIN = path.resolve(__dirname, "../../node_modules/.bin/hardhat");

function localAccount(label, secretKey, balanceEth = "100") {
  return {
    label,
    secretKey,
    balance: ethers.utils.parseEther(String(balanceEth)).toString() // wei, decimal
  };
}

function pickPort() {
  // Ephemeral-ish range; readiness poll + spawn error handling covers collisions.
  return 20000 + Math.floor(Math.random() * 20000);
}

async function rpcReady(rpcUrl, timeoutMs = 30000) {
  const started = Date.now();
  const body = JSON.stringify({ jsonrpc: "2.0", method: "eth_chainId", params: [], id: 1 });
  while (Date.now() - started < timeoutMs) {
    const ok = await new Promise((resolve) => {
      const u = new URL(rpcUrl);
      const req = http.request(
        { method: "POST", hostname: u.hostname, port: u.port, path: "/", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } },
        (res) => { res.resume(); resolve(res.statusCode === 200); }
      );
      req.on("error", () => resolve(false));
      req.write(body);
      req.end();
    });
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function startLocalChain({ port = 0, chainId = 8453, accounts = [] } = {}) {
  const rpcPort = port && port > 0 ? port : pickPort();

  const configPath = path.join(
    os.tmpdir(),
    `x402s-testnode-${process.pid}-${crypto.randomBytes(4).toString("hex")}.config.js`
  );
  const hhAccounts = accounts.map((a) => ({ privateKey: a.secretKey, balance: a.balance }));
  const configSrc =
    "module.exports = " +
    JSON.stringify({
      solidity: "0.8.28",
      networks: {
        hardhat: {
          chainId,
          hardfork: "cancun",
          initialBaseFeePerGas: 0,
          accounts: hhAccounts,
          loggingEnabled: false
        }
      }
    }) +
    ";\n";
  fs.writeFileSync(configPath, configSrc, "utf8");

  const child = spawn(
    process.execPath,
    [HARDHAT_BIN, "node", "--hostname", "127.0.0.1", "--port", String(rpcPort), "--config", configPath],
    { cwd: path.resolve(__dirname, "../.."), stdio: ["ignore", "ignore", "pipe"], env: { ...process.env } }
  );
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d.toString(); });

  const rpcUrl = `http://127.0.0.1:${rpcPort}`;
  const ready = await rpcReady(rpcUrl);
  if (!ready) {
    try { child.kill("SIGKILL"); } catch (_e) { /* ignore */ }
    try { fs.rmSync(configPath, { force: true }); } catch (_e) { /* ignore */ }
    throw new Error(`local hardhat node failed to start on ${rpcUrl}. stderr:\n${stderr.slice(0, 2000)}`);
  }

  const provider = new ethers.providers.JsonRpcProvider(rpcUrl);
  const network = await provider.getNetwork();
  const actualChainId = Number(network.chainId);
  const wallets = {};
  for (const account of accounts) {
    wallets[account.label] = new ethers.Wallet(account.secretKey, provider);
  }

  return {
    chainId: actualChainId,
    rpcUrl,
    provider,
    wallets,
    async deploy(deployer) {
      const factory = new ethers.ContractFactory(X402_ARTIFACT.abi, X402_ARTIFACT.bytecode, deployer);
      const contract = await factory.deploy();
      await contract.deployTransaction.wait(1);
      return contract;
    },
    async close() {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        child.on("exit", finish);
        try { child.kill("SIGKILL"); } catch (_e) { finish(); }
        setTimeout(finish, 3000);
      });
      try { fs.rmSync(configPath, { force: true }); } catch (_e) { /* ignore */ }
    }
  };
}

module.exports = {
  localAccount,
  startLocalChain
};
