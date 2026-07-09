const fs = require("fs");
const path = require("path");
const http = require("http");
const { expect } = require("chai");
const { ethers } = require("ethers");

const { signPayeeAuth } = require("../node/scp-common/payee-auth");

// Financial read endpoints expose per-address ledgers, credit balances, and
// payment records. In production (REQUIRE_READ_AUTH=1) each must demand a
// payee-signature from the subject address; unfiltered dumps must demand the
// admin token. This suite pins that contract — the wiring was previously
// dead code (requireReadAuth defined, never called).
describe("SCP Read Auth Unit", function () {
  this.timeout(15000);
  const HUB_HOST = "127.0.0.1";
  const HUB_PORT = 4331;
  const HUB_URL = `http://${HUB_HOST}:${HUB_PORT}`;
  const storePath = path.resolve(__dirname, "../node/scp-hub/data/store.read-auth-test.json");
  const HUB_KEY = "0x59c6995e998f97a5a0044976f5d81f39bcb8c4f7f2d1b6c2c9f6f2c7d4b6f001";
  const PAYEE_KEY = "0x7d577fdd4a1ec2aa00e7cdbf95db7fdbd7a6fd531f4be75f4fca31f6d8b3af88";
  const OTHER_KEY = "0x0123456789012345678901234567890123456789012345678901234567890123";
  const ADMIN_TOKEN = "test-admin-token-0123456789abcdef";
  const ZERO32 = "0x" + "0".repeat(64);

  let hub;
  const payeeWallet = new ethers.Wallet(PAYEE_KEY);
  const otherWallet = new ethers.Wallet(OTHER_KEY);
  const PAYEE = payeeWallet.address;

  function reqJson(method, endpoint, { body, headers } = {}) {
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
            ...(headers || {})
          }
        },
        (res) => {
          let data = "";
          res.on("data", (c) => (data += c.toString("utf8")));
          res.on("end", () =>
            resolve({ statusCode: res.statusCode, body: data ? JSON.parse(data) : {} })
          );
        }
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  async function authHeaders(method, pathname, subject, wallet, body = {}) {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await signPayeeAuth({ method, path: pathname, payee: subject, timestamp, body }, wallet);
    return {
      "x-scp-payee-signature": signature,
      "x-scp-payee-timestamp": String(timestamp)
    };
  }

  before(async function () {
    fs.mkdirSync(path.dirname(storePath), { recursive: true });
    // Seed a payee ledger + credit balance + an issued payment bound to PAYEE.
    const seq = 1;
    const seed = {
      quotes: {},
      payments: {
        pay_issued_1: {
          paymentId: "pay_issued_1",
          status: "issued",
          payee: PAYEE,
          asset: ethers.constants.AddressZero,
          amount: "1000",
          channelId: ZERO32
        },
        pay_quoted_1: { paymentId: "pay_quoted_1", status: "quoted" }
      },
      paymentsByTicketId: {},
      paymentIdsByChannel: {},
      paymentIdsByPayee: { [PAYEE.toLowerCase()]: { pay_issued_1: 1 } },
      channels: {},
      hubChannels: {},
      payeeLedger: {
        [PAYEE.toLowerCase()]: [
          { seq, createdAt: 1, paymentId: "pay_issued_1", amount: "1000", asset: ethers.constants.AddressZero, status: "issued" }
        ]
      },
      payerCredits: { [PAYEE.toLowerCase()]: { [ethers.constants.AddressZero.toLowerCase()]: "1000" } },
      legacyScalarCredits: {},
      nextSeq: 2
    };
    // A payer channel with a stored latest state + the payer's own sigA: the
    // public view must redact everything, the owner view must return the full
    // state + a fresh hub counter-signature (and never the stored sigA).
    seed.channels["0x" + "aa".repeat(32)] = {
      channelId: "0x" + "aa".repeat(32),
      participantA: PAYEE,
      participantB: new ethers.Wallet(HUB_KEY).address,
      asset: ethers.constants.AddressZero,
      status: "open",
      latestNonce: 4,
      sigA: "0x" + "11".repeat(65),
      latestState: {
        channelId: "0x" + "aa".repeat(32),
        stateNonce: 4,
        balA: "700",
        balB: "300",
        locksRoot: ZERO32,
        stateExpiry: 1999999999,
        contextHash: ZERO32
      }
    };
    fs.writeFileSync(storePath, JSON.stringify(seed), "utf8");

    process.env.HOST = HUB_HOST;
    process.env.PORT = String(HUB_PORT);
    process.env.STORE_PATH = storePath;
    process.env.NETWORK = "base";
    process.env.HUB_PRIVATE_KEY = HUB_KEY;
    process.env.HUB_ADMIN_TOKEN = ADMIN_TOKEN;
    process.env.REQUIRE_READ_AUTH = "1";
    delete process.env.RPC_URL;
    delete process.env.CONTRACT_ADDRESS;

    delete require.cache[require.resolve("../node/scp-hub/server")];
    const { createServer } = require("../node/scp-hub/server");
    hub = createServer();
    await new Promise((resolve) => hub.listen(HUB_PORT, HUB_HOST, resolve));
  });

  after(async function () {
    if (hub) await new Promise((resolve) => hub.close(resolve));
    if (fs.existsSync(storePath)) fs.rmSync(storePath, { force: true });
    delete process.env.REQUIRE_READ_AUTH;
    delete process.env.HUB_ADMIN_TOKEN;
  });

  const subjectEndpoints = [
    { name: "payee/balance", pathname: "/v1/payee/balance", query: `?payee=${PAYEE}`, subject: PAYEE },
    { name: "payee/inbox", pathname: "/v1/payee/inbox", query: `?payee=${PAYEE}`, subject: PAYEE },
    { name: "payee/receipts", pathname: "/v1/payee/receipts", query: `?payee=${PAYEE}`, subject: PAYEE },
    { name: "credit/balance", pathname: "/v1/credit/balance", query: `?address=${PAYEE}`, subject: PAYEE }
  ];

  for (const ep of subjectEndpoints) {
    it(`${ep.name}: 401 without a signature`, async function () {
      const res = await reqJson("GET", `${HUB_URL}${ep.pathname}${ep.query}`);
      expect(res.statusCode).to.eq(401);
    });

    it(`${ep.name}: 401 when signed by the wrong address`, async function () {
      const headers = await authHeaders("GET", ep.pathname, ep.subject, otherWallet);
      const res = await reqJson("GET", `${HUB_URL}${ep.pathname}${ep.query}`, { headers });
      expect(res.statusCode).to.eq(401);
    });

    it(`${ep.name}: 200 when signed by the subject address`, async function () {
      const headers = await authHeaders("GET", ep.pathname, ep.subject, payeeWallet);
      const res = await reqJson("GET", `${HUB_URL}${ep.pathname}${ep.query}`, { headers });
      expect(res.statusCode).to.eq(200);
    });
  }

  it("payments/:id (issued, payee-bound): 401 without auth, 200 for the payee", async function () {
    const pathname = "/v1/payments/pay_issued_1";
    const unauth = await reqJson("GET", `${HUB_URL}${pathname}`);
    expect(unauth.statusCode).to.eq(401);
    const headers = await authHeaders("GET", pathname, PAYEE, payeeWallet);
    const ok = await reqJson("GET", `${HUB_URL}${pathname}`, { headers });
    expect(ok.statusCode).to.eq(200);
    expect(ok.body.paymentId).to.eq("pay_issued_1");
  });

  it("payments/:id (quoted, no payee bound): readable without auth (no per-address data)", async function () {
    const res = await reqJson("GET", `${HUB_URL}/v1/payments/pay_quoted_1`);
    expect(res.statusCode).to.eq(200);
    expect(res.body.status).to.eq("quoted");
  });

  it("agent/receipts unfiltered dump: 403/401 without admin, 200 with admin token", async function () {
    const noauth = await reqJson("GET", `${HUB_URL}/v1/agent/receipts`);
    expect(noauth.statusCode).to.be.oneOf([401, 403]);
    const ok = await reqJson("GET", `${HUB_URL}/v1/agent/receipts`, {
      headers: { "x-scp-admin-token": ADMIN_TOKEN }
    });
    expect(ok.statusCode).to.eq(200);
  });

  it("agent/receipts?payee= : requires the payee signature", async function () {
    const pathname = "/v1/agent/receipts";
    const noauth = await reqJson("GET", `${HUB_URL}${pathname}?payee=${PAYEE}`);
    expect(noauth.statusCode).to.eq(401);
    const headers = await authHeaders("GET", pathname, PAYEE, payeeWallet);
    const ok = await reqJson("GET", `${HUB_URL}${pathname}?payee=${PAYEE}`, { headers });
    expect(ok.statusCode).to.eq(200);
  });

  const CHANNEL_PATH = "/v1/channels/0x" + "aa".repeat(32);

  it("channels/:id public view: state redacted, no signatures", async function () {
    const res = await reqJson("GET", `${HUB_URL}${CHANNEL_PATH}`);
    expect(res.statusCode).to.eq(200);
    expect(res.body.latestState.balA).to.eq("700");
    expect(res.body.latestState.locksRoot).to.eq(undefined);
    expect(res.body.latestState.stateExpiry).to.eq(undefined);
    expect(res.body.latestStateSigB).to.eq(undefined);
    expect(res.body.sigA).to.eq(undefined);
    expect(res.body.sigB).to.eq(undefined);
  });

  it("channels/:id owner view: full state + verifiable hub counter-signature, never sigA", async function () {
    const headers = await authHeaders("GET", CHANNEL_PATH, PAYEE, payeeWallet);
    const res = await reqJson("GET", `${HUB_URL}${CHANNEL_PATH}`, { headers });
    expect(res.statusCode).to.eq(200);
    const st = res.body.latestState;
    expect(st.stateNonce).to.eq(4);
    expect(st.locksRoot).to.eq(ZERO32);
    expect(Number(st.stateExpiry)).to.eq(1999999999);
    expect(typeof res.body.latestStateSigB).to.eq("string");
    // The counter-signature recovers to the hub — usable as dispute evidence.
    const { recoverChannelStateSigner } = require("../node/scp-hub/state-signing");
    const recovered = recoverChannelStateSigner(st, res.body.latestStateSigB);
    expect(recovered.toLowerCase()).to.eq(new ethers.Wallet(HUB_KEY).address.toLowerCase());
    // The payer's own close authorization is never released.
    expect(res.body.sigA).to.eq(undefined);
  });

  it("channels/:id: a signature from the wrong wallet is rejected outright", async function () {
    const headers = await authHeaders("GET", CHANNEL_PATH, PAYEE, otherWallet);
    const res = await reqJson("GET", `${HUB_URL}${CHANNEL_PATH}`, { headers });
    expect(res.statusCode).to.eq(401);
  });
});
