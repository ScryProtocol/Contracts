const fs = require("fs");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { expect } = require("chai");
const { ethers } = require("ethers");

const { startLocalChain, localAccount } = require("./helpers/local-chain");
const { signChannelState } = require("../node/scp-hub/state-signing");
const { signPayeeAuth } = require("../node/scp-common/payee-auth");

describe("SCP Hub Settlement", function () {
  const HUB_HOST = "127.0.0.1";
  const HUB_PORT = 4385;
  const HUB_URL = `http://${HUB_HOST}:${HUB_PORT}`;
  const STORE_PATH = path.resolve(__dirname, "../node/scp-hub/data/store.settlement-test.json");
  const ZERO32 = ethers.constants.HashZero;
  const ZERO_ADDR = ethers.constants.AddressZero;

  const HUB_KEY = "0x59c6995e998f97a5a0044976f5d81f39bcb8c4f7f2d1b6c2c9f6f2c7d4b6f001";
  const PAYEE_KEY = "0x8b3a350cf5c34c9194ca3a545d8048f270f09f626b0f7238f71d0f8f8f005555";

  let chain;
  let hubServer;
  let createHubServer;
  let hubWallet;
  let payeeWallet;

  function now() {
    return Math.floor(Date.now() / 1000);
  }

  function readStore() {
    return fs.existsSync(STORE_PATH) ? JSON.parse(fs.readFileSync(STORE_PATH, "utf8")) : {};
  }

  function writeStore(state) {
    fs.writeFileSync(STORE_PATH, JSON.stringify(state), "utf8");
  }

  function reqJson(method, endpoint, body, headers = {}) {
    const u = new URL(endpoint);
    const payload = body ? JSON.stringify(body) : "";
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          method,
          hostname: u.hostname,
          port: u.port,
          path: `${u.pathname}${u.search}`,
          headers: {
            "content-type": "application/json",
            ...(payload ? { "content-length": Buffer.byteLength(payload) } : {}),
            ...headers
          }
        },
        (res) => {
          let data = "";
          res.on("data", (chunk) => {
            data += chunk.toString("utf8");
          });
          res.on("end", () => {
            resolve({
              statusCode: res.statusCode,
              body: data ? JSON.parse(data) : {},
              headers: res.headers
            });
          });
        }
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  before(async function () {
    fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
    if (fs.existsSync(STORE_PATH)) fs.rmSync(STORE_PATH, { force: true });

    chain = await startLocalChain({
      chainId: 8453,
      accounts: [
        localAccount("hub", HUB_KEY, "100"),
        localAccount("payee", PAYEE_KEY, "100")
      ]
    });
    hubWallet = chain.wallets.hub;
    payeeWallet = chain.wallets.payee;

    process.env.HOST = HUB_HOST;
    process.env.PORT = String(HUB_PORT);
    process.env.STORE_PATH = STORE_PATH;
    process.env.NETWORK = "base";
    process.env.RPC_URL = chain.rpcUrl;
    process.env.HUB_PRIVATE_KEY = HUB_KEY;
    process.env.FEE_BASE = "0";
    process.env.FEE_BPS = "0";
    process.env.GAS_SURCHARGE = "0";
    process.env.HUB_ADMIN_TOKEN = "settlement-suite-admin-token";

    delete require.cache[require.resolve("../node/scp-hub/server")];
    ({ createServer: createHubServer } = require("../node/scp-hub/server"));

    hubServer = createHubServer();
    await new Promise((resolve) => hubServer.listen(HUB_PORT, HUB_HOST, resolve));
  });

  after(async function () {
    if (hubServer) await new Promise((resolve) => hubServer.close(resolve));
    if (chain) await chain.close();
    if (fs.existsSync(STORE_PATH)) fs.rmSync(STORE_PATH, { force: true });
  });

  it("rejects direct settlement while an open hub-payee channel still has collectible balB", async function () {
    const payee = payeeWallet.address.toLowerCase();
    const channelId = ethers.utils.hexlify(crypto.randomBytes(32));
    const latestState = {
      channelId,
      stateNonce: 1,
      balA: "9000",
      balB: "1000",
      locksRoot: ZERO32,
      stateExpiry: now() + 3600,
      contextHash: ZERO32
    };
    const sigA = await signChannelState(latestState, hubWallet);

    writeStore({
      quotes: {},
      payments: {},
      payeeLedger: {
        [payee]: [
          {
            seq: 1,
            createdAt: now(),
            paymentId: "pay_settle_guard_1",
            invoiceId: "inv_settle_guard_1",
            ticketId: "tkt_settle_guard_1",
            amount: "1000",
            asset: ZERO_ADDR,
            status: "issued"
          }
        ]
      },
      nextSeq: 2,
      hubChannels: {
        [payee]: {
          channelId,
          payee: payeeWallet.address,
          asset: ZERO_ADDR,
          totalDeposit: "10000",
          balA: "9000",
          balB: "1000",
          status: "open",
          nonce: 1,
          latestState,
          sigA
        }
      },
      payerCredits: {}
    });

    const body = {
      payee: payeeWallet.address,
      asset: ZERO_ADDR,
      mode: "direct"
    };
    const timestamp = now();
    const nonce = `pa_${Date.now().toString(36)}`;
    const sig = await signPayeeAuth({
      method: "POST",
      path: "/v1/payee/settle",
      payee: payeeWallet.address,
      timestamp,
      nonce,
      body
    }, payeeWallet);

    const res = await reqJson("POST", `${HUB_URL}/v1/payee/settle`, body, {
      "x-scp-payee-timestamp": String(timestamp),
      "x-scp-payee-nonce": nonce,
      "x-scp-payee-signature": sig
    });

    expect(res.statusCode).to.eq(409);
    expect(res.body.errorCode).to.eq("SCP_009_POLICY_VIOLATION");
    expect(String(res.body.message || "")).to.contain("collectible balB");

    const store = readStore();
    expect(store.payeeLedger[payee][0].status).to.eq("issued");
    expect(store.payeeLedger[payee][0].settleTx).to.eq(undefined);
  });

  const ADMIN_HDR = { "x-scp-admin-token": "settlement-suite-admin-token" };

  function strandedStore(payee, settlement, entryOverrides = {}) {
    return {
      quotes: {},
      payments: {},
      payeeLedger: {
        [payee]: [
          {
            seq: 1,
            createdAt: now() - 7200,
            paymentId: "pay_stranded_1",
            invoiceId: "inv_stranded_1",
            ticketId: "tkt_stranded_1",
            amount: "1000",
            asset: ZERO_ADDR,
            status: "settling",
            settlementId: settlement.settlementId,
            ...entryOverrides
          }
        ]
      },
      payerCredits: {},
      settlements: { [settlement.settlementId]: settlement },
      settlementsByIdempotency: {},
      nextSeq: 2,
      channels: {},
      hubChannels: {}
    };
  }

  it("recovery finalizes a stranded settlement whose tx actually mined", async function () {
    this.timeout(60000);
    const payee = payeeWallet.address.toLowerCase();
    // A real mined tx stands in for the settlement transfer that the crashed
    // process never got to confirm.
    const tx = await hubWallet.sendTransaction({ to: payeeWallet.address, value: 1000 });
    const receipt = await tx.wait(1);
    expect(Number(receipt.status)).to.eq(1);

    writeStore(strandedStore(payee, {
      settlementId: "stl_recover_mined",
      payee,
      asset: ZERO_ADDR,
      mode: "direct",
      status: "broadcast",
      amount: "1000",
      settledCount: 1,
      creditReserved: "400",
      txHash: tx.hash,
      txNonce: tx.nonce,
      createdAt: now() - 3600
    }));

    const res = await reqJson("POST", `${HUB_URL}/v1/admin/settlements/recover`, {}, ADMIN_HDR);
    expect(res.statusCode).to.eq(200);
    expect(res.body.count).to.eq(1);
    expect(res.body.results[0].action).to.eq("finalize");

    const store = readStore();
    expect(store.payeeLedger[payee][0].status).to.eq("settled");
    expect(store.payeeLedger[payee][0].settleTx).to.eq(tx.hash);
    expect(store.settlements.stl_recover_mined.status).to.eq("completed");
    // The pre-send credit debit stands — the money went out on-chain.
    expect((store.payerCredits[payee] || {})[ZERO_ADDR.toLowerCase()] || "0").to.eq("0");

    // Recovery is idempotent: a completed record is no longer a candidate.
    const again = await reqJson("POST", `${HUB_URL}/v1/admin/settlements/recover`,
      { settlementId: "stl_recover_mined" }, ADMIN_HDR);
    expect(again.statusCode).to.eq(200);
    expect(again.body.count).to.eq(0);
  });

  it("recovery reverts a stranded settlement whose tx can never mine", async function () {
    this.timeout(60000);
    const payee = payeeWallet.address.toLowerCase();
    const phantomHash = ethers.utils.hexlify(crypto.randomBytes(32));

    writeStore(strandedStore(payee, {
      settlementId: "stl_recover_phantom",
      payee,
      asset: ZERO_ADDR,
      mode: "direct",
      status: "broadcast",
      amount: "1000",
      settledCount: 1,
      creditReserved: "400",
      txHash: phantomHash,
      txNonce: 0, // hub's confirmed nonce is already past 0 — can never mine
      createdAt: now() - 3600
    }));

    const res = await reqJson("POST", `${HUB_URL}/v1/admin/settlements/recover`, {}, ADMIN_HDR);
    expect(res.statusCode).to.eq(200);
    expect(res.body.results[0].action).to.eq("revert");

    const store = readStore();
    expect(store.payeeLedger[payee][0].status).to.eq("issued");
    expect(store.payeeLedger[payee][0].settlementId).to.eq(undefined);
    expect(store.settlements.stl_recover_phantom.status).to.eq("failed");
    // The reserved credit is restored — nothing was paid out.
    expect(store.payerCredits[payee][ZERO_ADDR.toLowerCase()]).to.eq("400");
  });

  it("recovery refuses to guess a hashless direct settlement unless forced", async function () {
    this.timeout(60000);
    const payee = payeeWallet.address.toLowerCase();
    const seed = () => strandedStore(payee, {
      settlementId: "stl_recover_nohash",
      payee,
      asset: ZERO_ADDR,
      mode: "direct",
      status: "pending",
      amount: "1000",
      settledCount: 1,
      creditReserved: "0",
      txHash: null,
      createdAt: now() - 3600
    });

    writeStore(seed());
    const unforced = await reqJson("POST", `${HUB_URL}/v1/admin/settlements/recover`, {}, ADMIN_HDR);
    expect(unforced.statusCode).to.eq(200);
    expect(unforced.body.results[0].action).to.eq("none");
    expect(String(unforced.body.results[0].reason)).to.contain("force");
    expect(readStore().payeeLedger[payee][0].status).to.eq("settling");

    const forced = await reqJson("POST", `${HUB_URL}/v1/admin/settlements/recover`, { force: true }, ADMIN_HDR);
    expect(forced.statusCode).to.eq(200);
    expect(forced.body.results[0].action).to.eq("revert");
    expect(readStore().payeeLedger[payee][0].status).to.eq("issued");
  });
});
