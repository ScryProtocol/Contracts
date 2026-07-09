const { expect } = require("chai");
const { ethers } = require("ethers");

const { applyHubResync } = require("../node/scp-agent/channel-cli");
const { signChannelState } = require("../node/scp-hub/state-signing");

// `channel resync` adopts hub-reported channel state into local agent state.
// Prior behavior adopted it blindly AND nulled the local watch signatures —
// destroying close/challenge evidence on every resync and letting a hostile
// hub regress the nonce. This suite pins the hardened contract:
//   * verified counter-signature  → adopt + watch data becomes dispute-ready
//   * wrong signer                → refuse
//   * nonce regression            → refuse without force
//   * unverified snapshot         → update balances, never touch evidence
describe("SCP Channel Resync Unit", function () {
  const ZERO32 = ethers.constants.HashZero;
  const HUB_KEY = "0x59c6995e998f97a5a0044976f5d81f39bcb8c4f7f2d1b6c2c9f6f2c7d4b6f001";
  const OTHER_KEY = "0x0123456789012345678901234567890123456789012345678901234567890123";
  const hubWallet = new ethers.Wallet(HUB_KEY);
  const otherWallet = new ethers.Wallet(OTHER_KEY);
  const DOMAIN = { chainId: 8453, contractAddress: "0x07ECA6701062Db12eDD04bEa391eD226C95aaD4b" };
  const CH_ID = "0x" + "ab".repeat(32);
  const KEY = "hub:http://hub.test";

  function makeAgent({ nonce = 3, watch = null } = {}) {
    return {
      state: {
        channels: {
          [KEY]: {
            channelId: CH_ID,
            nonce,
            balA: "900",
            balB: "100",
            participantB: hubWallet.address
          }
        },
        watch: { byChannelId: watch ? { [CH_ID]: watch } : {} }
      }
    };
  }

  function fullState(nonce, balA, balB) {
    return {
      channelId: CH_ID,
      stateNonce: nonce,
      balA: String(balA),
      balB: String(balB),
      locksRoot: ZERO32,
      stateExpiry: 1999999999,
      contextHash: ZERO32
    };
  }

  const entry = () => ({ key: KEY, channelId: CH_ID, participantB: hubWallet.address });

  it("adopts a verified hub state and stores the counter-signature as watch evidence", async function () {
    const agent = makeAgent({ nonce: 3 });
    const st = fullState(5, "700", "300");
    const sigB = await signChannelState(st, hubWallet, DOMAIN);

    const out = applyHubResync(agent, entry(), {
      latestState: st,
      latestStateSigB: sigB,
      participantB: hubWallet.address
    }, CH_ID, { domain: DOMAIN });

    expect(out.verified).to.eq(true);
    expect(agent.state.channels[KEY].nonce).to.eq(5);
    expect(agent.state.channels[KEY].balA).to.eq("700");
    const watch = agent.state.watch.byChannelId[CH_ID];
    expect(watch.source).to.eq("hub-resync-verified");
    expect(watch.sigB).to.eq(sigB);
    expect(watch.state.stateNonce).to.eq(5);
    expect(watch.state.locksRoot).to.eq(ZERO32);
  });

  it("refuses a counter-signature that does not recover to the channel counterparty", async function () {
    const agent = makeAgent({ nonce: 3 });
    const st = fullState(5, "700", "300");
    const sigB = await signChannelState(st, otherWallet, DOMAIN);

    expect(() => applyHubResync(agent, entry(), {
      latestState: st,
      latestStateSigB: sigB,
      participantB: hubWallet.address
    }, CH_ID, { domain: DOMAIN })).to.throw(/refusing to adopt/);
    // Nothing adopted.
    expect(agent.state.channels[KEY].nonce).to.eq(3);
  });

  it("refuses nonce regression unless forced", async function () {
    const agent = makeAgent({ nonce: 7 });
    const st = fullState(5, "700", "300");
    const sigB = await signChannelState(st, hubWallet, DOMAIN);
    const body = { latestState: st, latestStateSigB: sigB, participantB: hubWallet.address };

    expect(() => applyHubResync(agent, entry(), body, CH_ID, { domain: DOMAIN }))
      .to.throw(/refusing to regress/);
    expect(agent.state.channels[KEY].nonce).to.eq(7);

    const out = applyHubResync(agent, entry(), body, CH_ID, { domain: DOMAIN, force: true });
    expect(out.latestNonce).to.eq(5);
    expect(agent.state.channels[KEY].nonce).to.eq(5);
  });

  it("an unverified snapshot updates balances but never erases watch evidence", function () {
    const priorWatch = {
      role: "agent",
      source: "payment",
      state: { channelId: CH_ID, stateNonce: 3, balA: "900", balB: "100", locksRoot: ZERO32, stateExpiry: 0, contextHash: ZERO32 },
      sigA: "0x" + "11".repeat(65),
      sigB: "0x" + "22".repeat(65)
    };
    const agent = makeAgent({ nonce: 3, watch: priorWatch });

    // Redacted public-view shape: balances + nonce only, no signature.
    const out = applyHubResync(agent, entry(), {
      latestState: { balA: "600", balB: "400", stateNonce: 6 }
    }, CH_ID, { domain: DOMAIN });

    expect(out.verified).to.eq(false);
    expect(agent.state.channels[KEY].nonce).to.eq(6);
    expect(agent.state.channels[KEY].balA).to.eq("600");
    // The signed evidence at nonce 3 is still the best we can prove — kept.
    expect(agent.state.watch.byChannelId[CH_ID]).to.deep.eq(priorWatch);
  });

  it("an unverified snapshot fills an empty watch slot as explicitly unsigned", function () {
    const agent = makeAgent({ nonce: 3 });
    applyHubResync(agent, entry(), {
      latestState: { balA: "600", balB: "400", stateNonce: 6 }
    }, CH_ID, { domain: DOMAIN });

    const watch = agent.state.watch.byChannelId[CH_ID];
    expect(watch.source).to.eq("hub-resync-unverified");
    expect(watch.sigA).to.eq(null);
    expect(watch.sigB).to.eq(null);
  });
});
