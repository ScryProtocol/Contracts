const os = require("os");
const path = require("path");
const fs = require("fs");
const { expect } = require("chai");
const { ScpAgentClient } = require("../node/scp-agent/agent-client");

// Deterministic Anvil test key (unfunded); never used on-chain here.
const TEST_KEY = "0x59c6995e998f97a5a0044976f5d81f39bcb8c4f7f2d1b6c2c9f6f2c7d4b6f001";

function freshAgent() {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "scp-agent-unit-"));
  return new ScpAgentClient({
    privateKey: TEST_KEY,
    stateDir,
    persistEnabled: false,
    networkAllowlist: ["eip155:8453"],
    maxAmountDefault: "1000",
    maxFeeDefault: "100"
  });
}

describe("ScpAgentClient hardening", function () {
  let agent;
  before(function () { agent = freshAgent(); });
  after(function () { agent.close(); });

  describe("computeFee validates the hub-controlled feePolicy", function () {
    it("computes a well-formed policy", function () {
      expect(agent.computeFee("1000000", { base: "10", bps: "30", gasSurcharge: "0" }).toString())
        .to.eq((10n + (1000000n * 30n / 10000n)).toString());
    });
    it("throws (not a raw BigInt SyntaxError) on a non-integer fee field", function () {
      expect(() => agent.computeFee("1000000", { base: "1.5" })).to.throw(/feePolicy\.base/);
      expect(() => agent.computeFee("1000000", { bps: "abc" })).to.throw(/feePolicy\.bps/);
    });
  });

  describe("offer filtering tolerates a missing asset field", function () {
    it("does not throw when an offer omits asset and an asset filter is set", function () {
      const offers = [
        { network: "eip155:8453", scheme: "statechannel-hub-v1" }, // no asset
        { network: "eip155:8453", scheme: "statechannel-hub-v1", asset: "0xABC" }
      ];
      expect(() => agent.filterOffersByOptions(offers, { asset: "0xabc" })).to.not.throw();
      const filtered = agent.filterOffersByOptions(offers, { asset: "0xabc" });
      expect(filtered).to.have.length(1);
    });
  });

  describe("_withChannelLock serializes overlapping work on one key", function () {
    it("runs same-key sections one at a time and different keys concurrently", async function () {
      const order = [];
      const mk = (tag, delay) => async () => {
        order.push(`${tag}:start`);
        await new Promise((r) => setTimeout(r, delay));
        order.push(`${tag}:end`);
        return tag;
      };
      // Two sections on the same key must not interleave.
      const p1 = agent._withChannelLock("k1", mk("a", 30));
      const p2 = agent._withChannelLock("k1", mk("b", 5));
      // A different key runs independently.
      const p3 = agent._withChannelLock("k2", mk("c", 5));
      await Promise.all([p1, p2, p3]);
      // a fully completes before b starts (same key), proving serialization.
      expect(order.indexOf("a:end")).to.be.lessThan(order.indexOf("b:start"));
    });
  });

  describe("corrupt agent-state.json fails closed instead of clobbering", function () {
    it("refuses to start (and keeps the file) when the state file is corrupt", function () {
      const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "scp-agent-corrupt-"));
      const stateFile = path.join(stateDir, "agent-state.json");
      const corrupt = '{"channels": {"hub:x": {"channelId": "0xabc"'; // truncated JSON
      fs.writeFileSync(stateFile, corrupt, "utf8");
      let threw = null;
      try {
        // eslint-disable-next-line no-new
        new ScpAgentClient({ privateKey: TEST_KEY, stateDir, persistEnabled: true });
      } catch (e) { threw = e; }
      expect(threw, "expected a fail-closed error").to.be.an("error");
      expect(threw.message).to.match(/corrupt|Refusing/i);
      // The corrupt file is untouched — not overwritten with an empty store.
      expect(fs.readFileSync(stateFile, "utf8")).to.eq(corrupt);
    });

    it("treats an absent state file as an empty (fresh) store", function () {
      const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "scp-agent-fresh-"));
      const a = new ScpAgentClient({ privateKey: TEST_KEY, stateDir, persistEnabled: false });
      expect(a.state.channels).to.deep.eq({});
      a.close();
    });
  });

  describe("payChannel direct branch enforces MAX_AMOUNT", function () {
    it("rejects an over-cap amount before any network call", async function () {
      const channelId = "0x" + "cd".repeat(32);
      agent.state.channels[`direct:0x000000000000000000000000000000000000dead`] = {
        channelId,
        nonce: 0,
        balA: "1000000000",
        balB: "0",
        network: "eip155:8453",
        endpoint: "http://127.0.0.1:1/never",
        participantB: "0x000000000000000000000000000000000000dEaD"
      };
      let threw = null;
      try {
        await agent.payChannel(channelId, "999999999", {
          payee: "0x000000000000000000000000000000000000dEaD"
        });
      } catch (e) { threw = e; }
      expect(threw, "expected a cap violation").to.be.an("error");
      expect(threw.message).to.match(/exceeds maxAmount/i);
    });
  });
});
