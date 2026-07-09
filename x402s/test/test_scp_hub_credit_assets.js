const fs = require("fs");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { expect } = require("chai");
const { ethers } = require("ethers");

const { startLocalChain, localAccount } = require("./helpers/local-chain");
const { signChannelState } = require("../node/scp-hub/state-signing");
const { signPayeeAuth } = require("../node/scp-common/payee-auth");
const { buildCreditPayMessage, buildWithdrawMessage } = require("../node/scp-common/credit-sig");

const MOCK_ERC20_ARTIFACT = require(path.resolve(
  __dirname,
  "../artifacts/contracts/mocks/MockERC20.sol/MockERC20.json"
));
const MOCK_ERC20_FAILING_ARTIFACT = require(path.resolve(
  __dirname,
  "../artifacts/contracts/mocks/MockERC20FailingTransfer.sol/MockERC20FailingTransfer.json"
));

describe("SCP Hub Asset-Scoped Credits", function () {
  const HUB_HOST = "127.0.0.1";
  const HUB_PORT = 4386;
  const HUB_URL = `http://${HUB_HOST}:${HUB_PORT}`;
  const STORE_PATH = path.resolve(__dirname, "../node/scp-hub/data/store.credit-assets-test.json");
  const ZERO32 = ethers.constants.HashZero;
  const ZERO_ADDR = ethers.constants.AddressZero;
  const USDC_ADDR = "0x833589fCD6eDb6E08f4c7C32D4f71b54bDa02913";
  const HUB_CHAIN_ID = 8453; // NETWORK=base — must match the hub's CHAIN_ID for v2 credit sigs

  const HUB_KEY = "0x59c6995e998f97a5a0044976f5d81f39bcb8c4f7f2d1b6c2c9f6f2c7d4b6f001";
  const PAYEE_KEY = "0x8b3a350cf5c34c9194ca3a545d8048f270f09f626b0f7238f71d0f8f8f005555";
  const PAYER_KEY = "0x7d577fdd4a1ec2aa00e7cdbf95db7fdbd7a6fd531f4be75f4fca31f6d8b3af88";

  let chain;
  let hubServer;
  let createHubServer;
  let contract;
  let hubWallet;
  let payeeWallet;
  let payerWallet;

  function now() {
    return Math.floor(Date.now() / 1000);
  }

  function emptyStore(overrides = {}) {
    return {
      quotes: {},
      payments: {},
      paymentsByTicketId: {},
      paymentIdsByChannel: {},
      paymentIdsByPayee: {},
      channels: {},
      hubChannels: {},
      payeeLedger: {},
      payerCredits: {},
      legacyScalarCredits: {},
      nextSeq: 1,
      ...overrides
    };
  }

  function readStore() {
    return fs.existsSync(STORE_PATH) ? JSON.parse(fs.readFileSync(STORE_PATH, "utf8")) : emptyStore();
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

  async function openRealHubChannel(totalBalance = "1000000") {
    const amount = ethers.BigNumber.from(String(totalBalance));
    const block = await chain.provider.getBlock("latest");
    const salt = ethers.utils.hexlify(crypto.randomBytes(32));
    const tx = await contract.connect(payerWallet).openChannel(
      hubWallet.address,
      ZERO_ADDR,
      amount,
      300,
      block.timestamp + 86400,
      salt,
      2,
      { value: amount }
    );
    const rc = await tx.wait(1);
    return {
      channelId: rc.events.find((e) => e.event === "ChannelOpened").args.channelId,
      totalBalance: BigInt(amount.toString())
    };
  }

  function trackedChannel({ channelId, totalBalance, balB = "0", asset = ZERO_ADDR, payer = payerWallet.address, nonce = 1 }) {
    const balBBn = BigInt(balB);
    const totalBn = BigInt(totalBalance);
    return {
      channelId,
      latestNonce: nonce,
      status: "open",
      asset,
      participantA: payer,
      latestState: {
        channelId,
        stateNonce: nonce,
        balA: (totalBn - balBBn).toString(),
        balB: balBBn.toString(),
        locksRoot: ZERO32,
        stateExpiry: now() + 3600,
        contextHash: ZERO32
      }
    };
  }

  async function quoteAndIssueTracked({ paymentId, invoiceId, tracked, payee, amount = "5000" }) {
    const quote = await reqJson("POST", `${HUB_URL}/v1/tickets/quote`, {
      invoiceId,
      paymentId,
      channelId: tracked.channelId,
      payee,
      asset: tracked.asset,
      amount,
      maxFee: "0",
      quoteExpiry: now() + 120,
      contextHash: ZERO32
    });
    expect(quote.statusCode).to.eq(200);
    const totalDebit = BigInt(quote.body.totalDebit);
    const payerCredit = BigInt(quote.body.payerCredit || "0");
    const netDebit = totalDebit > payerCredit ? totalDebit - payerCredit : 0n;
    const state = {
      channelId: tracked.channelId,
      stateNonce: Number(tracked.latestNonce) + 1,
      balA: (BigInt(tracked.latestState.balA) - netDebit).toString(),
      balB: (BigInt(tracked.latestState.balB) + netDebit).toString(),
      locksRoot: ZERO32,
      stateExpiry: now() + 120,
      contextHash: ZERO32
    };
    const sigA = await signChannelState(state, payerWallet);
    const issue = await reqJson("POST", `${HUB_URL}/v1/tickets/issue`, {
      quote: quote.body,
      channelState: state,
      sigA
    });
    expect(issue.statusCode).to.eq(200);
    return { quote: quote.body, issue: issue.body, state };
  }

  async function payeeAuthHeaders(pathname, body) {
    const timestamp = now();
    const nonce = `pa_${crypto.randomBytes(8).toString("hex")}`;
    const sig = await signPayeeAuth({
      method: "POST",
      path: pathname,
      payee: payeeWallet.address,
      timestamp,
      nonce,
      body
    }, payeeWallet);
    return {
      "x-scp-payee-timestamp": String(timestamp),
      "x-scp-payee-nonce": nonce,
      "x-scp-payee-signature": sig
    };
  }

  before(async function () {
    fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
    if (fs.existsSync(STORE_PATH)) fs.rmSync(STORE_PATH, { force: true });

    chain = await startLocalChain({
      chainId: 8453,
      accounts: [
        localAccount("hub", HUB_KEY, "100"),
        localAccount("payee", PAYEE_KEY, "100"),
        localAccount("payer", PAYER_KEY, "100")
      ]
    });
    contract = await chain.deploy(chain.wallets.hub);
    hubWallet = chain.wallets.hub;
    payeeWallet = chain.wallets.payee;
    payerWallet = chain.wallets.payer;

    process.env.HOST = HUB_HOST;
    process.env.PORT = String(HUB_PORT);
    process.env.STORE_PATH = STORE_PATH;
    process.env.NETWORK = "base";
    process.env.RPC_URL = chain.rpcUrl;
    process.env.CONTRACT_ADDRESS = contract.address;
    process.env.HUB_PRIVATE_KEY = HUB_KEY;
    process.env.FEE_BASE = "0";
    process.env.FEE_BPS = "0";
    process.env.GAS_SURCHARGE = "0";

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

  beforeEach(function () {
    writeStore(emptyStore());
  });

  it("quotes only same-asset credit and ignores legacy scalar balances", async function () {
    const opened = await openRealHubChannel("1000000");
    const tracked = trackedChannel({
      channelId: opened.channelId,
      totalBalance: opened.totalBalance.toString(),
      balB: "1200",
      nonce: 1
    });

    writeStore(emptyStore({
      channels: {
        [tracked.channelId]: tracked
      },
      payerCredits: {
        [payerWallet.address.toLowerCase()]: {
          [ZERO_ADDR.toLowerCase()]: "900",
          [USDC_ADDR.toLowerCase()]: "7000"
        }
      },
      legacyScalarCredits: {
        [payerWallet.address.toLowerCase()]: "5000"
      }
    }));

    const quote = await reqJson("POST", `${HUB_URL}/v1/tickets/quote`, {
      invoiceId: `inv_quote_${Date.now()}`,
      paymentId: `pay_quote_${Date.now()}`,
      channelId: tracked.channelId,
      payee: payeeWallet.address,
      asset: ZERO_ADDR,
      amount: "5000",
      maxFee: "0",
      quoteExpiry: now() + 120,
      contextHash: ZERO32
    });

    expect(quote.statusCode).to.eq(200);
    expect(quote.body.payerCredit).to.eq("900");

    const balance = await reqJson("GET", `${HUB_URL}/v1/credit/balance?address=${payerWallet.address}`);
    expect(balance.statusCode).to.eq(200);
    expect(balance.body.creditsByAsset[ZERO_ADDR.toLowerCase()]).to.eq("900");
    expect(balance.body.creditsByAsset[USDC_ADDR.toLowerCase()]).to.eq("7000");
    expect(balance.body.legacyScalarCredit).to.eq("5000");
    expect(balance.body.credit).to.eq("5000");
  });

  it("issue consumes same-asset credit and refund restores only that asset bucket", async function () {
    const opened = await openRealHubChannel("1000000");
    const tracked = trackedChannel({
      channelId: opened.channelId,
      totalBalance: opened.totalBalance.toString(),
      balB: "2000",
      nonce: 1
    });

    writeStore(emptyStore({
      channels: {
        [tracked.channelId]: tracked
      },
      payerCredits: {
        [payerWallet.address.toLowerCase()]: {
          [ZERO_ADDR.toLowerCase()]: "1200",
          [USDC_ADDR.toLowerCase()]: "7000"
        }
      }
    }));

    const bundle = await quoteAndIssueTracked({
      paymentId: `pay_issue_${Date.now()}`,
      invoiceId: `inv_issue_${Date.now()}`,
      tracked,
      payee: payeeWallet.address
    });

    const afterIssue = readStore();
    expect(afterIssue.payerCredits[payerWallet.address.toLowerCase()][ZERO_ADDR.toLowerCase()]).to.eq("0");
    expect(afterIssue.payerCredits[payerWallet.address.toLowerCase()][USDC_ADDR.toLowerCase()]).to.eq("7000");
    expect(afterIssue.payerCredits[payeeWallet.address.toLowerCase()][ZERO_ADDR.toLowerCase()]).to.eq("5000");

    const refundBody = {
      ticketId: bundle.issue.ticketId,
      refundAmount: bundle.quote.ticketDraft.amount,
      reason: "asset-test"
    };
    const refund = await reqJson("POST", `${HUB_URL}/v1/refunds`, refundBody, await payeeAuthHeaders("/v1/refunds", refundBody));
    expect(refund.statusCode).to.eq(200);

    const afterRefund = readStore();
    expect(afterRefund.payerCredits[payeeWallet.address.toLowerCase()][ZERO_ADDR.toLowerCase()] || "0").to.eq("0");
    expect(afterRefund.payerCredits[payeeWallet.address.toLowerCase()][USDC_ADDR.toLowerCase()] || "0").to.eq("0");
    expect(afterRefund.payments[bundle.quote.paymentId].status).to.eq("refunded");
  });

  it("does NOT consume payer credit when the payer signs a full-debit state", async function () {
    // Regression: a payer who holds credit but chooses to pay the FULL debit
    // in-channel (deltaA==deltaB==totalDebit) must keep their credit — the hub
    // must not silently burn it. Previously the consumed amount was recomputed
    // as min(credit, debit) unconditionally, ignoring the full-debit branch.
    const opened = await openRealHubChannel("1000000");
    const tracked = trackedChannel({
      channelId: opened.channelId,
      totalBalance: opened.totalBalance.toString(),
      balB: "2000",
      nonce: 1
    });
    writeStore(emptyStore({
      channels: { [tracked.channelId]: tracked },
      payerCredits: {
        [payerWallet.address.toLowerCase()]: { [ZERO_ADDR.toLowerCase()]: "1200" }
      }
    }));

    const paymentId = `pay_full_${Date.now()}`;
    const invoiceId = `inv_full_${Date.now()}`;
    const quote = await reqJson("POST", `${HUB_URL}/v1/tickets/quote`, {
      invoiceId, paymentId, channelId: tracked.channelId,
      payee: payeeWallet.address, asset: tracked.asset,
      amount: "5000", maxFee: "0", quoteExpiry: now() + 120, contextHash: ZERO32
    });
    expect(quote.statusCode).to.eq(200);
    expect(BigInt(quote.body.payerCredit || "0") > 0n).to.eq(true); // credit IS available

    // Build a FULL-debit state (subtract totalDebit, not netDebit).
    const totalDebit = BigInt(quote.body.totalDebit);
    const state = {
      channelId: tracked.channelId,
      stateNonce: Number(tracked.latestNonce) + 1,
      balA: (BigInt(tracked.latestState.balA) - totalDebit).toString(),
      balB: (BigInt(tracked.latestState.balB) + totalDebit).toString(),
      locksRoot: ZERO32, stateExpiry: now() + 120, contextHash: ZERO32
    };
    const sigA = await signChannelState(state, payerWallet);
    const issue = await reqJson("POST", `${HUB_URL}/v1/tickets/issue`, {
      quote: quote.body, channelState: state, sigA
    });
    expect(issue.statusCode).to.eq(200);

    // Credit untouched because the payer paid in full.
    const after = readStore();
    expect(after.payerCredits[payerWallet.address.toLowerCase()][ZERO_ADDR.toLowerCase()]).to.eq("1200");
  });

  it("close and confirm-close only consume the channel asset bucket", async function () {
    const opened = await openRealHubChannel("1000000");
    const tracked = trackedChannel({
      channelId: opened.channelId,
      totalBalance: opened.totalBalance.toString(),
      balB: "1500",
      nonce: 1
    });

    writeStore(emptyStore({
      channels: {
        [tracked.channelId]: tracked
      },
      payerCredits: {
        [payerWallet.address.toLowerCase()]: {
          [ZERO_ADDR.toLowerCase()]: "600",
          [USDC_ADDR.toLowerCase()]: "7000"
        }
      }
    }));

    const closeSig = await payerWallet.signMessage(ethers.utils.arrayify(tracked.channelId));
    const closeRes = await reqJson("POST", `${HUB_URL}/v1/channels/${tracked.channelId}/close`, { sig: closeSig });
    expect(closeRes.statusCode).to.eq(200);
    expect(closeRes.body.creditApplied).to.eq("600");
    // Nonce burn: the close state sits strictly above the co-signed nonce (1).
    expect(Number(closeRes.body.state.stateNonce)).to.eq(2);
    let store = readStore();
    const folds = store.channels[tracked.channelId].closeStates;
    expect(folds.length).to.eq(1);
    expect(folds[0].creditApplied).to.eq("600");
    expect(folds[0].asset).to.eq(ZERO_ADDR.toLowerCase());
    expect(Number(folds[0].state.stateNonce)).to.eq(2);

    const confirmChannelId = ethers.utils.hexlify(crypto.randomBytes(32));
    store = emptyStore({
      channels: {
        [confirmChannelId]: {
          channelId: confirmChannelId,
          participantA: payerWallet.address,
          asset: ZERO_ADDR,
          status: "open",
          pendingCloseCredit: {
            amount: "600",
            asset: ZERO_ADDR
          }
        }
      },
      payerCredits: {
        [payerWallet.address.toLowerCase()]: {
          [ZERO_ADDR.toLowerCase()]: "600",
          [USDC_ADDR.toLowerCase()]: "7000"
        }
      }
    });
    writeStore(store);

    const confirm = await reqJson("POST", `${HUB_URL}/v1/channels/${confirmChannelId}/confirm-close`, {});
    expect(confirm.statusCode).to.eq(200);

    const afterConfirm = readStore();
    expect(afterConfirm.channels[confirmChannelId].status).to.eq("closed");
    expect(afterConfirm.payerCredits[payerWallet.address.toLowerCase()][ZERO_ADDR.toLowerCase()] || "0").to.eq("0");
    expect(afterConfirm.payerCredits[payerWallet.address.toLowerCase()][USDC_ADDR.toLowerCase()]).to.eq("7000");
  });

  it("credit-pay transfers the declared asset and records that asset in the payee ledger", async function () {
    writeStore(emptyStore({
      payerCredits: {
        [payerWallet.address.toLowerCase()]: {
          [USDC_ADDR.toLowerCase()]: "5000"
        }
      }
    }));

    const amount = "1200";
    const nonce = `cp_${Date.now()}`;
    const msg = buildCreditPayMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      payer: payerWallet.address, payee: payeeWallet.address,
      asset: USDC_ADDR, amount, invoiceId: "inv_credit_asset", nonce
    });
    const sig = await payerWallet.signMessage(ethers.utils.arrayify(msg));
    const res = await reqJson("POST", `${HUB_URL}/v1/credit/pay`, {
      payer: payerWallet.address,
      payee: payeeWallet.address,
      asset: USDC_ADDR,
      amount,
      sig,
      invoiceId: "inv_credit_asset",
      nonce
    });

    expect(res.statusCode).to.eq(200);
    expect(res.body.asset).to.eq(USDC_ADDR.toLowerCase());

    const store = readStore();
    expect(store.payerCredits[payerWallet.address.toLowerCase()][USDC_ADDR.toLowerCase()]).to.eq("3800");
    expect(store.payerCredits[payeeWallet.address.toLowerCase()][USDC_ADDR.toLowerCase()]).to.eq("1200");
    expect(store.payeeLedger[payeeWallet.address.toLowerCase()][0].asset).to.eq(USDC_ADDR.toLowerCase());
  });

  it("rejects credit/pay signatures bound to a different hub identity (cross-hub replay)", async function () {
    writeStore(emptyStore({
      payerCredits: {
        [payerWallet.address.toLowerCase()]: { [USDC_ADDR.toLowerCase()]: "5000" }
      }
    }));

    const amount = "1200";
    const nonce = `cp_xhub_${Date.now()}`;
    // Same financial fields, but the payer signed for a DIFFERENT hub address —
    // exactly the payload a foreign hub instance would try to replay here.
    const foreignHub = ethers.Wallet.createRandom().address;
    const wrongMsg = buildCreditPayMessage({
      chainId: HUB_CHAIN_ID, hubAddress: foreignHub,
      payer: payerWallet.address, payee: payeeWallet.address,
      asset: USDC_ADDR, amount, invoiceId: "inv_xhub", nonce
    });
    const wrongSig = await payerWallet.signMessage(ethers.utils.arrayify(wrongMsg));
    const replay = await reqJson("POST", `${HUB_URL}/v1/credit/pay`, {
      payer: payerWallet.address, payee: payeeWallet.address,
      asset: USDC_ADDR, amount, sig: wrongSig, invoiceId: "inv_xhub", nonce
    });
    expect(replay.statusCode).to.eq(403);
    // Credit untouched — the foreign-hub signature moved nothing.
    expect(readStore().payerCredits[payerWallet.address.toLowerCase()][USDC_ADDR.toLowerCase()]).to.eq("5000");

    // A wrong chainId is likewise rejected even with this hub's real address.
    const wrongChainMsg = buildCreditPayMessage({
      chainId: HUB_CHAIN_ID + 1, hubAddress: hubWallet.address,
      payer: payerWallet.address, payee: payeeWallet.address,
      asset: USDC_ADDR, amount, invoiceId: "inv_xhub", nonce
    });
    const wrongChainSig = await payerWallet.signMessage(ethers.utils.arrayify(wrongChainMsg));
    const chainReplay = await reqJson("POST", `${HUB_URL}/v1/credit/pay`, {
      payer: payerWallet.address, payee: payeeWallet.address,
      asset: USDC_ADDR, amount, sig: wrongChainSig, invoiceId: "inv_xhub", nonce
    });
    expect(chainReplay.statusCode).to.eq(403);

    // The correctly-bound signature (this hub, this chain) still works.
    const goodMsg = buildCreditPayMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      payer: payerWallet.address, payee: payeeWallet.address,
      asset: USDC_ADDR, amount, invoiceId: "inv_xhub", nonce
    });
    const goodSig = await payerWallet.signMessage(ethers.utils.arrayify(goodMsg));
    const ok = await reqJson("POST", `${HUB_URL}/v1/credit/pay`, {
      payer: payerWallet.address, payee: payeeWallet.address,
      asset: USDC_ADDR, amount, sig: goodSig, invoiceId: "inv_xhub", nonce
    });
    expect(ok.statusCode).to.eq(200);
    expect(readStore().payerCredits[payerWallet.address.toLowerCase()][USDC_ADDR.toLowerCase()]).to.eq("3800");
  });

  it("withdraw rejects unsupported assets and succeeds for ETH-scoped credit", async function () {
    writeStore(emptyStore({
      payerCredits: {
        [payerWallet.address.toLowerCase()]: {
          [USDC_ADDR.toLowerCase()]: "2500",
          [ZERO_ADDR.toLowerCase()]: "1000000000000000"
        }
      }
    }));

    const badNonce = `wd_bad_${Date.now()}`;
    const badMsg = buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payerWallet.address, asset: USDC_ADDR, amount: "2500", nonce: badNonce
    });
    const badSig = await payerWallet.signMessage(ethers.utils.arrayify(badMsg));
    const bad = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payerWallet.address,
      asset: USDC_ADDR,
      amount: "2500",
      sig: badSig,
      nonce: badNonce
    });
    expect(bad.statusCode).to.eq(400);
    expect(String(bad.body.message || "")).to.contain("only ETH");

    const goodAmount = "1000000000000000";
    const goodNonce = `wd_good_${Date.now()}`;
    const goodMsg = buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payerWallet.address, asset: ZERO_ADDR, amount: goodAmount, nonce: goodNonce
    });
    const goodSig = await payerWallet.signMessage(ethers.utils.arrayify(goodMsg));
    const good = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payerWallet.address,
      asset: ZERO_ADDR,
      amount: goodAmount,
      sig: goodSig,
      nonce: goodNonce
    });
    expect(good.statusCode).to.eq(200);
    expect(good.body.asset).to.eq(ZERO_ADDR.toLowerCase());

    const store = readStore();
    expect(store.payerCredits[payerWallet.address.toLowerCase()][ZERO_ADDR.toLowerCase()] || "0").to.eq("0");
    expect(store.payerCredits[payerWallet.address.toLowerCase()][USDC_ADDR.toLowerCase()]).to.eq("2500");
  });

  it("withdraw retires matching payee-ledger entries so settle cannot double-pay", async function () {
    // The payee earned 1000000000000000 wei: it appears BOTH as withdrawable
    // credit and as an "issued" payeeLedger entry (settle pays those out
    // on-chain). If withdraw drained credit but left the ledger entry "issued",
    // a later /v1/payee/settle would send the same money again. Withdraw must
    // retire the ledger entry too.
    const payeeKey = payeeWallet.address.toLowerCase();
    const amount = "1000000000000000";
    writeStore(emptyStore({
      payerCredits: {
        [payeeKey]: { [ZERO_ADDR.toLowerCase()]: amount }
      },
      payeeLedger: {
        [payeeKey]: [
          {
            seq: 1,
            createdAt: now(),
            paymentId: "pay_dp_1",
            invoiceId: "inv_dp_1",
            ticketId: "tkt_dp_1",
            amount,
            asset: ZERO_ADDR.toLowerCase(),
            status: "issued"
          }
        ]
      },
      nextSeq: 2
    }));

    const nonce = `wd_dp_${Date.now()}`;
    const msg = buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payeeWallet.address, asset: ZERO_ADDR, amount, nonce
    });
    const sig = await payeeWallet.signMessage(ethers.utils.arrayify(msg));
    const res = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payeeWallet.address,
      asset: ZERO_ADDR,
      amount,
      sig,
      nonce
    });
    expect(res.statusCode).to.eq(200);

    const store = readStore();
    // Credit drained AND the ledger entry is no longer "issued" — settle sums
    // only "issued" entries, so it can no longer re-pay this earning.
    expect(store.payerCredits[payeeKey][ZERO_ADDR.toLowerCase()] || "0").to.eq("0");
    expect(store.payeeLedger[payeeKey][0].status).to.eq("credit_consumed");
  });

  it("refuses withdraw of credit backed by an open hub-payee channel (must cooperative_close)", async function () {
    // The payee's credit here is the off-chain twin of an on-chain hub↔payee
    // channel balB. Paying it out of the hot wallet would let the payee ALSO
    // cooperativeClose the channel with the hub's sigA — a double payout.
    const payeeKey = payeeWallet.address.toLowerCase();
    const amount = "1000000000000000";
    writeStore(emptyStore({
      payerCredits: { [payeeKey]: { [ZERO_ADDR.toLowerCase()]: amount } },
      hubChannels: {
        [payeeKey]: {
          channelId: "0x" + "ab".repeat(32),
          payee: payeeWallet.address,
          asset: ZERO_ADDR,
          totalDeposit: amount,
          balA: "0",
          balB: amount,
          status: "open",
          nonce: 1,
          latestState: { channelId: "0x" + "ab".repeat(32), stateNonce: 1, balA: "0", balB: amount, locksRoot: ZERO32, stateExpiry: 0, contextHash: ZERO32 },
          sigA: "0x" + "11".repeat(65)
        }
      }
    }));

    const nonce = `wd_hc_${Date.now()}`;
    const sig = await payeeWallet.signMessage(ethers.utils.arrayify(buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payeeWallet.address, asset: ZERO_ADDR, amount, nonce
    })));
    const res = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payeeWallet.address, asset: ZERO_ADDR, amount, sig, nonce
    });
    expect(res.statusCode).to.eq(409);
    expect(String(res.body.message || "")).to.contain("open hub-payee channel");
    // Credit untouched.
    expect(readStore().payerCredits[payeeKey][ZERO_ADDR.toLowerCase()]).to.eq(amount);
  });

  it("refuses to withdraw credit reserved by a pending (unexpired) channel close", async function () {
    // A payer's /close folds credit into the on-chain balA but only debits it at
    // confirm-close. Withdrawing it before confirm-close would double-collect.
    const payerKey = payerWallet.address.toLowerCase();
    const credit = "5000000000000000";
    const reserved = "3000000000000000";
    const remainder = "2000000000000000";
    const chId = "0x" + "cd".repeat(32);
    writeStore(emptyStore({
      payerCredits: { [payerKey]: { [ZERO_ADDR.toLowerCase()]: credit } },
      channels: {
        [chId]: {
          participantA: payerWallet.address,
          asset: ZERO_ADDR,
          status: "open",
          pendingCloseCredit: { amount: reserved, asset: ZERO_ADDR.toLowerCase() },
          pendingCloseState: { stateExpiry: now() + 3600 }
        }
      }
    }));

    // Withdrawing the full credit is blocked — `reserved` is committed to the close.
    const n1 = `wd_pc_${Date.now()}`;
    const s1 = await payerWallet.signMessage(ethers.utils.arrayify(buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payerWallet.address, asset: ZERO_ADDR, amount: credit, nonce: n1
    })));
    const full = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payerWallet.address, asset: ZERO_ADDR, amount: credit, sig: s1, nonce: n1
    });
    expect(full.statusCode).to.eq(400);
    expect(String(full.body.message || "")).to.contain("reserved for a pending channel close");

    // The unreserved remainder is withdrawable.
    const n2 = `wd_pc2_${Date.now()}`;
    const s2 = await payerWallet.signMessage(ethers.utils.arrayify(buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payerWallet.address, asset: ZERO_ADDR, amount: remainder, nonce: n2
    })));
    const part = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payerWallet.address, asset: ZERO_ADDR, amount: remainder, sig: s2, nonce: n2
    });
    expect(part.statusCode).to.eq(200);
    expect(readStore().payerCredits[payerKey][ZERO_ADDR.toLowerCase()]).to.eq(reserved);
  });

  it("withdraw pays out real ERC20 tokens and re-credits when the token returns false", async function () {
    this.timeout(60000);
    const TokenFactory = new ethers.ContractFactory(MOCK_ERC20_ARTIFACT.abi, MOCK_ERC20_ARTIFACT.bytecode, hubWallet);
    const token = await TokenFactory.deploy("Mock USD", "mUSD", 6);
    await token.deployTransaction.wait(1);
    await (await token.mint(hubWallet.address, "1000000")).wait(1);

    const FailFactory = new ethers.ContractFactory(MOCK_ERC20_FAILING_ARTIFACT.abi, MOCK_ERC20_FAILING_ARTIFACT.bytecode, hubWallet);
    const failToken = await FailFactory.deploy("Broken USD", "bUSD", 6);
    await failToken.deployTransaction.wait(1);
    await (await failToken.mint(hubWallet.address, "1000000")).wait(1);

    const tokenKey = token.address.toLowerCase();
    const failKey = failToken.address.toLowerCase();
    writeStore(emptyStore({
      payerCredits: {
        [payerWallet.address.toLowerCase()]: {
          [tokenKey]: "60000",
          [failKey]: "5000"
        }
      }
    }));

    // Happy path: hub transfers real tokens and zeroes the credit.
    const okNonce = `wd_erc20_${Date.now()}`;
    const okMsg = buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payerWallet.address, asset: token.address, amount: "60000", nonce: okNonce
    });
    const okSig = await payerWallet.signMessage(ethers.utils.arrayify(okMsg));
    const ok = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payerWallet.address, asset: token.address, amount: "60000", sig: okSig, nonce: okNonce
    });
    expect(ok.statusCode).to.eq(200);
    expect((await token.balanceOf(payerWallet.address)).toString()).to.eq("60000");
    expect(readStore().payerCredits[payerWallet.address.toLowerCase()][tokenKey] || "0").to.eq("0");

    // Return-false token: the tx mines with status 1 but no Transfer happens.
    // The hub must detect the missing Transfer log, re-credit, and free the nonce.
    await (await failToken.setFailure(payerWallet.address, true)).wait(1);
    const badNonce = `wd_false_${Date.now()}`;
    const badMsg = buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payerWallet.address, asset: failToken.address, amount: "5000", nonce: badNonce
    });
    const badSig = await payerWallet.signMessage(ethers.utils.arrayify(badMsg));
    const bad = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payerWallet.address, asset: failToken.address, amount: "5000", sig: badSig, nonce: badNonce
    });
    expect(bad.statusCode).to.eq(500);
    expect(String(bad.body.message || "")).to.contain("did not execute");
    expect(readStore().payerCredits[payerWallet.address.toLowerCase()][failKey]).to.eq("5000");
    expect((await failToken.balanceOf(payerWallet.address)).toString()).to.eq("0");

    // The SAME signed request must be retryable once the token behaves again.
    await (await failToken.setFailure(payerWallet.address, false)).wait(1);
    const retry = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payerWallet.address, asset: failToken.address, amount: "5000", sig: badSig, nonce: badNonce
    });
    expect(retry.statusCode).to.eq(200);
    expect((await failToken.balanceOf(payerWallet.address)).toString()).to.eq("5000");
    expect(readStore().payerCredits[payerWallet.address.toLowerCase()][failKey] || "0").to.eq("0");
  });

  it("surfaces legacy scalar credit but does not auto-apply it to quotes", async function () {
    const opened = await openRealHubChannel("1000000");
    const tracked = trackedChannel({
      channelId: opened.channelId,
      totalBalance: opened.totalBalance.toString(),
      balB: "2500",
      nonce: 1
    });

    writeStore(emptyStore({
      channels: {
        [tracked.channelId]: tracked
      },
      payerCredits: {
        [payerWallet.address.toLowerCase()]: "3333"
      }
    }));

    const balance = await reqJson("GET", `${HUB_URL}/v1/channels/${tracked.channelId}`);
    expect(balance.statusCode).to.eq(200);
    expect(balance.body.payerCreditsByAsset).to.deep.eq({});
    expect(balance.body.payerCredit).to.eq("3333");

    const quote = await reqJson("POST", `${HUB_URL}/v1/tickets/quote`, {
      invoiceId: `inv_legacy_${Date.now()}`,
      paymentId: `pay_legacy_${Date.now()}`,
      channelId: tracked.channelId,
      payee: payeeWallet.address,
      asset: ZERO_ADDR,
      amount: "5000",
      maxFee: "0",
      quoteExpiry: now() + 120,
      contextHash: ZERO32
    });
    expect(quote.statusCode).to.eq(200);
    expect(quote.body.payerCredit).to.eq("0");
  });

  it("burns a fresh nonce per close request and never folds already-reserved credit", async function () {
    this.timeout(60000);
    const opened = await openRealHubChannel("1000000");
    const tracked = trackedChannel({
      channelId: opened.channelId,
      totalBalance: opened.totalBalance.toString(),
      balB: "1500",
      nonce: 1
    });
    writeStore(emptyStore({
      channels: { [tracked.channelId]: tracked },
      payerCredits: { [payerWallet.address.toLowerCase()]: { [ZERO_ADDR.toLowerCase()]: "600" } }
    }));

    const closeSig = await payerWallet.signMessage(ethers.utils.arrayify(tracked.channelId));
    const first = await reqJson("POST", `${HUB_URL}/v1/channels/${tracked.channelId}/close`, { sig: closeSig });
    expect(first.statusCode).to.eq(200);
    expect(first.body.creditApplied).to.eq("600");
    expect(Number(first.body.state.stateNonce)).to.eq(2);

    // Retry: allowed, but at a strictly higher nonce and with NO second fold —
    // the 600 is already committed to the first close state.
    const second = await reqJson("POST", `${HUB_URL}/v1/channels/${tracked.channelId}/close`, { sig: closeSig });
    expect(second.statusCode).to.eq(200);
    expect(second.body.creditApplied).to.eq("0");
    expect(Number(second.body.state.stateNonce)).to.eq(3);

    const store = readStore();
    expect(store.channels[tracked.channelId].closeStates.length).to.eq(2);

    // The fold blocks withddrawal of the same credit.
    const n = `wd_burn_${Date.now()}`;
    const sig = await payerWallet.signMessage(ethers.utils.arrayify(buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payerWallet.address, asset: ZERO_ADDR, amount: "600", nonce: n
    })));
    const wd = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payerWallet.address, asset: ZERO_ADDR, amount: "600", sig, nonce: n
    });
    expect(wd.statusCode).to.eq(400);
    expect(String(wd.body.message || "")).to.contain("reserved for a pending channel close");
  });

  it("cannot fold the same credit into close states of two different channels", async function () {
    this.timeout(60000);
    const openedA = await openRealHubChannel("1000000");
    const openedB = await openRealHubChannel("1000000");
    const trackedA = trackedChannel({
      channelId: openedA.channelId,
      totalBalance: openedA.totalBalance.toString(),
      balB: "1500",
      nonce: 1
    });
    const trackedB = trackedChannel({
      channelId: openedB.channelId,
      totalBalance: openedB.totalBalance.toString(),
      balB: "1500",
      nonce: 1
    });
    writeStore(emptyStore({
      channels: { [trackedA.channelId]: trackedA, [trackedB.channelId]: trackedB },
      payerCredits: { [payerWallet.address.toLowerCase()]: { [ZERO_ADDR.toLowerCase()]: "600" } }
    }));

    const sigA1 = await payerWallet.signMessage(ethers.utils.arrayify(trackedA.channelId));
    const closeA = await reqJson("POST", `${HUB_URL}/v1/channels/${trackedA.channelId}/close`, { sig: sigA1 });
    expect(closeA.statusCode).to.eq(200);
    expect(closeA.body.creditApplied).to.eq("600");

    // Same credit, second channel: the fold must see the reservation and apply 0.
    const sigB1 = await payerWallet.signMessage(ethers.utils.arrayify(trackedB.channelId));
    const closeB = await reqJson("POST", `${HUB_URL}/v1/channels/${trackedB.channelId}/close`, { sig: sigB1 });
    expect(closeB.statusCode).to.eq(200);
    expect(closeB.body.creditApplied).to.eq("0");
  });

  it("keeps the fold reserved after stateExpiry and releases it on co-signed supersession", async function () {
    const payerKey = payerWallet.address.toLowerCase();
    const chId = "0x" + "ee".repeat(32);
    const fold = "3000000000000000";
    const seed = (latestNonce) => emptyStore({
      payerCredits: { [payerKey]: { [ZERO_ADDR.toLowerCase()]: fold } },
      channels: {
        [chId]: {
          channelId: chId,
          participantA: payerWallet.address,
          asset: ZERO_ADDR,
          status: "open",
          latestNonce,
          closeStates: [{
            state: { channelId: chId, stateNonce: 2, balA: "1", balB: "0", locksRoot: ZERO32, stateExpiry: now() - 600, contextHash: ZERO32 },
            creditApplied: fold,
            asset: ZERO_ADDR.toLowerCase(),
            issuedAt: now() - 7200
          }]
        }
      }
    });

    // Close state expired an hour ago — under expiry-close contract semantics
    // it is STILL enforceable as challenge evidence, so no time-based release.
    writeStore(seed(1));
    const n1 = `wd_noexp_${Date.now()}`;
    const s1 = await payerWallet.signMessage(ethers.utils.arrayify(buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payerWallet.address, asset: ZERO_ADDR, amount: fold, nonce: n1
    })));
    const blocked = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payerWallet.address, asset: ZERO_ADDR, amount: fold, sig: s1, nonce: n1
    });
    expect(blocked.statusCode).to.eq(400);
    expect(String(blocked.body.message || "")).to.contain("reserved for a pending channel close");

    // A payer-co-signed state at a HIGHER nonce supersedes the fold (the hub
    // holds winning dispute evidence) — the reservation releases.
    writeStore(seed(3));
    const n2 = `wd_super_${Date.now()}`;
    const s2 = await payerWallet.signMessage(ethers.utils.arrayify(buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payerWallet.address, asset: ZERO_ADDR, amount: fold, nonce: n2
    })));
    const released = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payerWallet.address, asset: ZERO_ADDR, amount: fold, sig: s2, nonce: n2
    });
    expect(released.statusCode).to.eq(200);
    expect(readStore().payerCredits[payerKey][ZERO_ADDR.toLowerCase()] || "0").to.eq("0");
  });

  it("confirm-close consumes the fold only when its close state actually closed the channel", async function () {
    this.timeout(60000);
    const payerKey = payerWallet.address.toLowerCase();

    // --- Variant 1: the fold IS enforced on-chain → credit consumed. ---
    const openedA = await openRealHubChannel("1000000");
    const trackedA = trackedChannel({
      channelId: openedA.channelId,
      totalBalance: openedA.totalBalance.toString(),
      balB: "1500",
      nonce: 1
    });
    writeStore(emptyStore({
      channels: { [trackedA.channelId]: trackedA },
      payerCredits: { [payerKey]: { [ZERO_ADDR.toLowerCase()]: "600" } }
    }));
    const closeSigA = await payerWallet.signMessage(ethers.utils.arrayify(trackedA.channelId));
    const closeA = await reqJson("POST", `${HUB_URL}/v1/channels/${trackedA.channelId}/close`, { sig: closeSigA });
    expect(closeA.statusCode).to.eq(200);
    expect(closeA.body.creditApplied).to.eq("600");

    const sigAA = await signChannelState(closeA.body.state, payerWallet);
    const txA = await contract.connect(payerWallet).cooperativeClose(closeA.body.state, sigAA, closeA.body.sigB);
    await txA.wait(1);

    const confirmA = await reqJson("POST", `${HUB_URL}/v1/channels/${trackedA.channelId}/confirm-close`, {});
    expect(confirmA.statusCode).to.eq(200);
    let store = readStore();
    expect(store.channels[trackedA.channelId].status).to.eq("closed");
    expect(store.channels[trackedA.channelId].closeStates).to.eq(undefined);
    expect(store.payerCredits[payerKey][ZERO_ADDR.toLowerCase()] || "0").to.eq("0");

    // --- Variant 2: channel closes at a DIFFERENT (co-signed) state → the
    // fold was never paid out, so the payer's credit must survive. ---
    const openedB = await openRealHubChannel("1000000");
    const trackedB = trackedChannel({
      channelId: openedB.channelId,
      totalBalance: openedB.totalBalance.toString(),
      balB: "1500",
      nonce: 1
    });
    writeStore(emptyStore({
      channels: { [trackedB.channelId]: trackedB },
      payerCredits: { [payerKey]: { [ZERO_ADDR.toLowerCase()]: "600" } }
    }));
    const closeSigB = await payerWallet.signMessage(ethers.utils.arrayify(trackedB.channelId));
    const closeB = await reqJson("POST", `${HUB_URL}/v1/channels/${trackedB.channelId}/close`, { sig: closeSigB });
    expect(closeB.statusCode).to.eq(200);
    expect(closeB.body.creditApplied).to.eq("600");
    expect(Number(closeB.body.state.stateNonce)).to.eq(2);

    // Both parties co-sign a fresh state at nonce 3 (no fold) and close with it.
    const coState = {
      channelId: trackedB.channelId,
      stateNonce: 3,
      balA: (openedB.totalBalance - 1500n).toString(),
      balB: "1500",
      locksRoot: ZERO32,
      stateExpiry: now() + 600,
      contextHash: ZERO32
    };
    const coSigA = await signChannelState(coState, payerWallet);
    const coSigB = await signChannelState(coState, hubWallet);
    const txB = await contract.connect(payerWallet).cooperativeClose(coState, coSigA, coSigB);
    await txB.wait(1);

    const confirmB = await reqJson("POST", `${HUB_URL}/v1/channels/${trackedB.channelId}/confirm-close`, {});
    expect(confirmB.statusCode).to.eq(200);
    store = readStore();
    expect(store.channels[trackedB.channelId].status).to.eq("closed");
    // Credit intact: the fold's close state never made it on-chain.
    expect(store.payerCredits[payerKey][ZERO_ADDR.toLowerCase()]).to.eq("600");
  });

  it("advertises nextStateNonce past burned close nonces and enforces it at issue", async function () {
    this.timeout(60000);
    const opened = await openRealHubChannel("1000000");
    const tracked = trackedChannel({
      channelId: opened.channelId,
      totalBalance: opened.totalBalance.toString(),
      balB: "1500",
      nonce: 1
    });
    // An outstanding close state at nonce 2 burns that nonce.
    tracked.closeStates = [{
      state: { channelId: tracked.channelId, stateNonce: 2, balA: tracked.latestState.balA, balB: tracked.latestState.balB, locksRoot: ZERO32, stateExpiry: now() + 3600, contextHash: ZERO32 },
      creditApplied: "0",
      asset: ZERO_ADDR.toLowerCase(),
      issuedAt: now()
    }];
    writeStore(emptyStore({ channels: { [tracked.channelId]: tracked } }));

    const paymentId = `pay_burn_${Date.now()}`;
    const invoiceId = `inv_burn_${Date.now()}`;
    const quote = await reqJson("POST", `${HUB_URL}/v1/tickets/quote`, {
      invoiceId, paymentId, channelId: tracked.channelId,
      payee: payeeWallet.address, asset: tracked.asset,
      amount: "5000", maxFee: "0", quoteExpiry: now() + 120, contextHash: ZERO32
    });
    expect(quote.statusCode).to.eq(200);
    expect(quote.body.nextStateNonce).to.eq(3);

    const totalDebit = BigInt(quote.body.totalDebit);
    const stateAt = (nonce) => ({
      channelId: tracked.channelId,
      stateNonce: nonce,
      balA: (BigInt(tracked.latestState.balA) - totalDebit).toString(),
      balB: (BigInt(tracked.latestState.balB) + totalDebit).toString(),
      locksRoot: ZERO32,
      stateExpiry: now() + 120,
      contextHash: ZERO32
    });

    // nonce 2 collides with the burned close state — refused, with guidance.
    const stale = stateAt(2);
    const staleIssue = await reqJson("POST", `${HUB_URL}/v1/tickets/issue`, {
      quote: quote.body, channelState: stale, sigA: await signChannelState(stale, payerWallet)
    });
    expect(staleIssue.statusCode).to.eq(409);
    expect(staleIssue.body.expectedNonce).to.eq(3);

    // nonce 3 (as advertised) is accepted.
    const fresh = stateAt(3);
    const issue = await reqJson("POST", `${HUB_URL}/v1/tickets/issue`, {
      quote: quote.body, channelState: fresh, sigA: await signChannelState(fresh, payerWallet)
    });
    expect(issue.statusCode).to.eq(200);

    // Regression (fold record must survive a payment): the outstanding close
    // state is still present after the issue overwrote the channel record —
    // dropping it would zero reservedCloseCredit while the payer still holds the
    // hub's co-signed, on-chain-collectible close (fold-then-withdraw).
    const afterIssue = readStore();
    expect(Array.isArray(afterIssue.channels[tracked.channelId].closeStates)).to.eq(true);
    expect(afterIssue.channels[tracked.channelId].closeStates.length).to.eq(1);
    expect(Number(afterIssue.channels[tracked.channelId].closeStates[0].state.stateNonce)).to.eq(2);
  });

  it("keeps the fold reserved when superseded by an UNEXPIRED co-signed state", async function () {
    // A fold at nonce 2 whose stateExpiry is in the FUTURE can still be
    // collected INSTANTLY via cooperativeClose (the contract has no challenge
    // window there), so a newer co-signed nonce (3) the hub merely holds does
    // NOT make it safe to release. Releasing on supersession alone (the prior
    // behavior) reopened withdraw + on-chain double-collect of the same credit.
    const payerKey = payerWallet.address.toLowerCase();
    const chId = "0x" + "ab".repeat(32);
    const fold = "3000000000000000";
    writeStore(emptyStore({
      payerCredits: { [payerKey]: { [ZERO_ADDR.toLowerCase()]: fold } },
      channels: {
        [chId]: {
          channelId: chId, participantA: payerWallet.address, asset: ZERO_ADDR,
          status: "open", latestNonce: 3,
          closeStates: [{
            state: { channelId: chId, stateNonce: 2, balA: "1", balB: "0", locksRoot: ZERO32, stateExpiry: now() + 3600, contextHash: ZERO32 },
            creditApplied: fold, asset: ZERO_ADDR.toLowerCase(), issuedAt: now()
          }]
        }
      }
    }));
    const n = `wd_unexp_super_${Date.now()}`;
    const sig = await payerWallet.signMessage(ethers.utils.arrayify(buildWithdrawMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      address: payerWallet.address, asset: ZERO_ADDR, amount: fold, nonce: n
    })));
    const wd = await reqJson("POST", `${HUB_URL}/v1/credit/withdraw`, {
      address: payerWallet.address, asset: ZERO_ADDR, amount: fold, sig, nonce: n
    });
    expect(wd.statusCode).to.eq(400);
    expect(String(wd.body.message || "")).to.contain("reserved for a pending channel close");
  });

  it("refuses to SPEND fold-reserved credit via /v1/credit/pay", async function () {
    // The fold reserves the payer's credit for an on-chain-collectible close.
    // /v1/credit/pay must floor on spendableCredit (credit − reserved), not raw
    // getCredit — otherwise the same credit is moved off-chain AND collected
    // on-chain via the fold (hub insolvency).
    const payerKey = payerWallet.address.toLowerCase();
    const chId = "0x" + "cd".repeat(32);
    const fold = "600";
    writeStore(emptyStore({
      payerCredits: { [payerKey]: { [ZERO_ADDR.toLowerCase()]: fold } },
      channels: {
        [chId]: {
          channelId: chId, participantA: payerWallet.address, asset: ZERO_ADDR,
          status: "open", latestNonce: 1,
          closeStates: [{
            state: { channelId: chId, stateNonce: 2, balA: "1", balB: "0", locksRoot: ZERO32, stateExpiry: now() + 3600, contextHash: ZERO32 },
            creditApplied: fold, asset: ZERO_ADDR.toLowerCase(), issuedAt: now()
          }]
        }
      }
    }));
    const cpNonce = `cp_${Date.now()}`;
    const sig = await payerWallet.signMessage(ethers.utils.arrayify(buildCreditPayMessage({
      chainId: HUB_CHAIN_ID, hubAddress: hubWallet.address,
      payer: payerWallet.address, payee: payeeWallet.address, asset: ZERO_ADDR,
      amount: fold, invoiceId: "", nonce: cpNonce
    })));
    const pay = await reqJson("POST", `${HUB_URL}/v1/credit/pay`, {
      payer: payerWallet.address, payee: payeeWallet.address, asset: ZERO_ADDR,
      amount: fold, sig, nonce: cpNonce
    });
    expect(pay.statusCode).to.eq(400);
    expect(String(pay.body.message || "")).to.contain("insufficient credit");
    // Credit untouched (not double-spent).
    expect(readStore().payerCredits[payerKey][ZERO_ADDR.toLowerCase()]).to.eq(fold);
  });

  it("refuses /v1/payee/settle while the payee's credit is reserved for a pending fold", async function () {
    // A payee that is ALSO a payer can fold its credit into a close. Settling
    // the same earning on-chain while that fold is collectible double-pays
    // (settle + cooperativeClose of the fold). Refuse until the close resolves.
    const payeeKey = payeeWallet.address.toLowerCase();
    const chId = "0x" + "ef".repeat(32);
    writeStore(emptyStore({
      payerCredits: { [payeeKey]: { [ZERO_ADDR.toLowerCase()]: "600" } },
      payeeLedger: { [payeeKey]: [{ seq: 1, createdAt: now(), paymentId: "p1", invoiceId: "", amount: "600", asset: ZERO_ADDR.toLowerCase(), status: "issued" }] },
      channels: {
        [chId]: {
          channelId: chId, participantA: payeeWallet.address, asset: ZERO_ADDR,
          status: "open", latestNonce: 1,
          closeStates: [{
            state: { channelId: chId, stateNonce: 2, balA: "1", balB: "0", locksRoot: ZERO32, stateExpiry: now() + 3600, contextHash: ZERO32 },
            creditApplied: "600", asset: ZERO_ADDR.toLowerCase(), issuedAt: now()
          }]
        }
      }
    }));
    const body = { payee: payeeWallet.address, asset: ZERO_ADDR, mode: "direct" };
    const headers = await payeeAuthHeaders("/v1/payee/settle", body);
    const settle = await reqJson("POST", `${HUB_URL}/v1/payee/settle`, body, headers);
    expect(settle.statusCode).to.eq(409);
    expect(String(settle.body.message || "")).to.contain("reserved for a pending channel close");
  });
});
