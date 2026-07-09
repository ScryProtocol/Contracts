const { expect } = require("chai");
const { ethers, network } = require("hardhat");

describe("X402StateChannel", function () {
  let hub;
  let token;
  let failingToken;
  let a;
  let b;
  let other;
  let third;

  const ONE_ETH = ethers.utils.parseEther("1");

  const EIP712_TYPES = {
    ChannelState: [
      { name: "channelId", type: "bytes32" },
      { name: "stateNonce", type: "uint64" },
      { name: "balA", type: "uint256" },
      { name: "balB", type: "uint256" },
      { name: "locksRoot", type: "bytes32" },
      { name: "stateExpiry", type: "uint64" },
      { name: "contextHash", type: "bytes32" }
    ]
  };

  function eip712Domain() {
    return {
      name: "X402StateChannel",
      version: "1",
      chainId: 31337, // hardhat default
      verifyingContract: hub.address
    };
  }

  async function signState(state, signer) {
    return signer._signTypedData(eip712Domain(), EIP712_TYPES, state);
  }

  async function increaseTime(seconds) {
    await network.provider.send("evm_increaseTime", [seconds]);
    await network.provider.send("evm_mine");
  }

  beforeEach(async function () {
    [a, b, other, third] = await ethers.getSigners();

    const Hub = await ethers.getContractFactory("X402StateChannel");
    hub = await Hub.deploy();
    await hub.deployed();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    token = await MockERC20.deploy("Mock USD", "mUSD", 6);
    await token.deployed();

    const MockERC20FailingTransfer = await ethers.getContractFactory("MockERC20FailingTransfer");
    failingToken = await MockERC20FailingTransfer.deploy("Mock Fail USD", "mfUSD", 6);
    await failingToken.deployed();
  });

  async function openEthChannel(amount, challenge, expiryDelta, saltLabel) {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const salt = ethers.utils.formatBytes32String(saltLabel);
    const tx = await hub
      .connect(a)
      .openChannel(b.address, ethers.constants.AddressZero, amount, challenge, now + expiryDelta, salt, 0, {
        value: amount,
      });
    const rc = await tx.wait();
    const channelId = rc.events.find((e) => e.event === "ChannelOpened").args.channelId;
    return { channelId, now };
  }

  it("opens and deposits ETH channel", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const salt = ethers.utils.formatBytes32String("eth-open");
    const openTx = await hub
      .connect(a)
      .openChannel(b.address, ethers.constants.AddressZero, ONE_ETH, 3600, now + 7200, salt, 0, {
        value: ONE_ETH,
      });

    const openRc = await openTx.wait();
    const ev = openRc.events.find((e) => e.event === "ChannelOpened");
    const channelId = ev.args.channelId;

    const ch = await hub.getChannel(channelId);
    expect(ch.participantA).to.eq(a.address);
    expect(ch.participantB).to.eq(b.address);
    expect(ch.totalBalance).to.eq(ONE_ETH);

    const addAmount = ethers.utils.parseEther("0.25");
    await hub.connect(b).deposit(channelId, addAmount, { value: addAmount });

    const ch2 = await hub.getChannel(channelId);
    expect(ch2.totalBalance).to.eq(ONE_ETH.add(addAmount));
  });

  it("cooperative close settles ETH balances", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const salt = ethers.utils.formatBytes32String("coop-eth");
    const amount = ethers.utils.parseEther("1");

    const openTx = await hub
      .connect(a)
      .openChannel(b.address, ethers.constants.AddressZero, amount, 600, now + 7200, salt, 0, {
        value: amount,
      });
    const openRc = await openTx.wait();
    const channelId = openRc.events.find((e) => e.event === "ChannelOpened").args.channelId;

    const state = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.7"),
      balB: ethers.utils.parseEther("0.3"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 1800,
      contextHash: ethers.utils.id("payee:demo"),
    };

    const sigA = await signState(state, a);
    const sigB = await signState(state, b);

    const hBalBefore = await ethers.provider.getBalance(b.address);
    await hub.connect(other).cooperativeClose(state, sigA, sigB);
    const hBalAfter = await ethers.provider.getBalance(b.address);

    expect(hBalAfter.sub(hBalBefore)).to.eq(state.balB);

    const closed = await hub.getChannel(channelId);
    expect(closed.participantA).to.eq(ethers.constants.AddressZero);
    expect(await ethers.provider.getBalance(hub.address)).to.eq(0);
  });

  it("unilateral close can be challenged with newer nonce", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const salt = ethers.utils.formatBytes32String("challenge-eth");
    const amount = ethers.utils.parseEther("1");

    const openTx = await hub
      .connect(a)
      .openChannel(b.address, ethers.constants.AddressZero, amount, 100, now + 7200, salt, 0, {
        value: amount,
      });
    const openRc = await openTx.wait();
    const channelId = openRc.events.find((e) => e.event === "ChannelOpened").args.channelId;

    const state1 = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.8"),
      balB: ethers.utils.parseEther("0.2"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 1800,
      contextHash: ethers.utils.id("n1"),
    };

    const state2 = {
      channelId,
      stateNonce: 2,
      balA: ethers.utils.parseEther("0.75"),
      balB: ethers.utils.parseEther("0.25"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 1800,
      contextHash: ethers.utils.id("n2"),
    };

    const sigBOn1 = await signState(state1, b);
    await hub.connect(a).startClose(state1, sigBOn1);

    const sigAOn2 = await signState(state2, a);
    await hub.connect(b).challenge(state2, sigAOn2);

    await increaseTime(101);

    const hBalBefore = await ethers.provider.getBalance(b.address);
    await hub.connect(other).finalizeClose(channelId);
    const hBalAfter = await ethers.provider.getBalance(b.address);

    expect(hBalAfter.sub(hBalBefore)).to.eq(state2.balB);
  });

  it("rejects expired state in cooperative close", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const salt = ethers.utils.formatBytes32String("expired");

    const openTx = await hub
      .connect(a)
      .openChannel(b.address, ethers.constants.AddressZero, ONE_ETH, 600, now + 7200, salt, 0, {
        value: ONE_ETH,
      });
    const openRc = await openTx.wait();
    const channelId = openRc.events.find((e) => e.event === "ChannelOpened").args.channelId;

    const expiredState = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.9"),
      balB: ethers.utils.parseEther("0.1"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now - 1,
      contextHash: ethers.utils.id("expired"),
    };

    const sigA = await signState(expiredState, a);
    const sigB = await signState(expiredState, b);

    await expect(hub.connect(other).cooperativeClose(expiredState, sigA, sigB)).to.be.revertedWith(
      "SCP: state expired"
    );
  });

  it("supports ERC20 channel open and cooperative close", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const amount = ethers.BigNumber.from("1000000");

    await token.mint(a.address, amount);
    await token.connect(a).approve(hub.address, amount);

    const salt = ethers.utils.formatBytes32String("erc20");
    const openTx = await hub.connect(a).openChannel(b.address, token.address, amount, 600, now + 7200, salt, 0);
    const openRc = await openTx.wait();
    const channelId = openRc.events.find((e) => e.event === "ChannelOpened").args.channelId;

    const state = {
      channelId,
      stateNonce: 1,
      balA: ethers.BigNumber.from("750000"),
      balB: ethers.BigNumber.from("250000"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 1800,
      contextHash: ethers.utils.id("erc20-state"),
    };

    const sigA = await signState(state, a);
    const sigB = await signState(state, b);

    await hub.connect(other).cooperativeClose(state, sigA, sigB);

    expect(await token.balanceOf(a.address)).to.eq(state.balA);
    expect(await token.balanceOf(b.address)).to.eq(state.balB);
    expect(await token.balanceOf(hub.address)).to.eq(0);
  });

  it("credits only the received amount for a fee-on-transfer token", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const FeeToken = await ethers.getContractFactory("MockERC20FeeOnTransfer");
    const feeToken = await FeeToken.deploy(1000); // 10% fee
    await feeToken.deployed();

    const amount = ethers.BigNumber.from("1000000");
    await feeToken.mint(a.address, amount);
    await feeToken.connect(a).approve(hub.address, amount);

    const salt = ethers.utils.formatBytes32String("erc20-fee");
    const openTx = await hub.connect(a).openChannel(b.address, feeToken.address, amount, 600, now + 7200, salt, 0);
    const openRc = await openTx.wait();
    const channelId = openRc.events.find((e) => e.event === "ChannelOpened").args.channelId;

    // The contract actually received 900000 (10% burned), and must credit that,
    // not the nominal 1000000 — otherwise the pool would owe more than it holds.
    const received = ethers.BigNumber.from("900000");
    expect(await feeToken.balanceOf(hub.address)).to.eq(received);
    const ch = await hub.getChannel(channelId);
    expect(ch.totalBalance).to.eq(received);

    // And the channel can fully close for exactly what was received (solvent).
    const state = {
      channelId,
      stateNonce: 1,
      balA: received,
      balB: ethers.constants.Zero,
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 1800,
      contextHash: ethers.utils.id("erc20-fee-state"),
    };
    const sigA = await signState(state, a);
    const sigB = await signState(state, b);
    await hub.connect(other).cooperativeClose(state, sigA, sigB);
    expect(await feeToken.balanceOf(hub.address)).to.eq(0);
  });

  it("defers failed ERC20 payouts and allows later withdrawal", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const amount = ethers.BigNumber.from("1000000");

    await failingToken.mint(a.address, amount);
    await failingToken.connect(a).approve(hub.address, amount);
    await failingToken.setFailure(b.address, true);

    const salt = ethers.utils.formatBytes32String("erc20-defer");
    const openTx = await hub
      .connect(a)
      .openChannel(b.address, failingToken.address, amount, 600, now + 7200, salt, 0);
    const openRc = await openTx.wait();
    const channelId = openRc.events.find((e) => e.event === "ChannelOpened").args.channelId;

    const state = {
      channelId,
      stateNonce: 1,
      balA: ethers.BigNumber.from("750000"),
      balB: ethers.BigNumber.from("250000"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 1800,
      contextHash: ethers.utils.id("erc20-defer-state"),
    };
    const sigA = await signState(state, a);
    const sigB = await signState(state, b);

    await hub.connect(other).cooperativeClose(state, sigA, sigB);

    const closed = await hub.getChannel(channelId);
    expect(closed.participantA).to.eq(ethers.constants.AddressZero);
    expect(await failingToken.balanceOf(a.address)).to.eq(state.balA);
    expect(await failingToken.balanceOf(b.address)).to.eq(0);
    expect(await hub.pendingPayout(failingToken.address, b.address)).to.eq(state.balB);
    expect(await failingToken.balanceOf(hub.address)).to.eq(state.balB);

    await failingToken.setFailure(b.address, false);
    await hub.connect(b).withdrawPayout(failingToken.address);

    expect(await hub.pendingPayout(failingToken.address, b.address)).to.eq(0);
    expect(await failingToken.balanceOf(b.address)).to.eq(state.balB);
    expect(await failingToken.balanceOf(hub.address)).to.eq(0);
  });

  it("rejects non-participant deposits", async function () {
    const { channelId } = await openEthChannel(ONE_ETH, 3600, 7200, "deposit-auth");
    await expect(
      hub.connect(other).deposit(channelId, ethers.utils.parseEther("0.1"), { value: ethers.utils.parseEther("0.1") })
    ).to.be.revertedWith("SCP: not participant");
  });

  it("rejects ETH deposits with wrong msg.value", async function () {
    const { channelId } = await openEthChannel(ONE_ETH, 3600, 7200, "deposit-value");
    await expect(
      hub.connect(b).deposit(channelId, ethers.utils.parseEther("0.1"), { value: ethers.utils.parseEther("0.09") })
    ).to.be.revertedWith("SCP: bad msg.value");
  });

  it("rejects opening duplicate channel id", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const salt = ethers.utils.formatBytes32String("dup");
    await hub
      .connect(a)
      .openChannel(b.address, ethers.constants.AddressZero, ONE_ETH, 600, now + 3600, salt, 0, { value: ONE_ETH });
    await expect(
      hub
        .connect(a)
        .openChannel(b.address, ethers.constants.AddressZero, ONE_ETH, 600, now + 3600, salt, 0, { value: ONE_ETH })
    ).to.be.revertedWith("SCP: exists");
  });

  it("rejects cooperative close with invalid counterparty signature", async function () {
    const { channelId, now } = await openEthChannel(ONE_ETH, 600, 7200, "bad-sig-close");
    const state = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.6"),
      balB: ethers.utils.parseEther("0.4"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 600,
      contextHash: ethers.utils.id("bad-sig"),
    };
    const sigA = await signState(state, a);
    const sigNotHub = await signState(state, other);
    await expect(hub.connect(other).cooperativeClose(state, sigA, sigNotHub)).to.be.revertedWith("SCP: bad sigB");
  });

  it("rejects cooperative close if balances do not sum to channel total", async function () {
    const { channelId, now } = await openEthChannel(ONE_ETH, 600, 7200, "bad-bal");
    const state = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.95"),
      balB: ethers.utils.parseEther("0.02"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 600,
      contextHash: ethers.utils.id("bad-bal"),
    };
    const sigA = await signState(state, a);
    const sigB = await signState(state, b);
    await expect(hub.connect(other).cooperativeClose(state, sigA, sigB)).to.be.revertedWith("SCP: bad balances");
  });

  it("rejects startClose by non-participant", async function () {
    const { channelId, now } = await openEthChannel(ONE_ETH, 600, 7200, "startclose-auth");
    const state = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.8"),
      balB: ethers.utils.parseEther("0.2"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 600,
      contextHash: ethers.utils.id("start-auth"),
    };
    const sigB = await signState(state, b);
    await expect(hub.connect(other).startClose(state, sigB)).to.be.revertedWith("SCP: not participant");
  });

  it("rejects challenge with stale nonce", async function () {
    const { channelId, now } = await openEthChannel(ONE_ETH, 100, 7200, "stale-challenge");
    const state1 = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.8"),
      balB: ethers.utils.parseEther("0.2"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 600,
      contextHash: ethers.utils.id("c1"),
    };
    const sigBOn1 = await signState(state1, b);
    await hub.connect(a).startClose(state1, sigBOn1);
    const sigAOn1 = await signState(state1, a);
    await expect(hub.connect(b).challenge(state1, sigAOn1)).to.be.revertedWith("SCP: stale nonce");
  });

  it("rejects finalizeClose before deadline", async function () {
    const { channelId, now } = await openEthChannel(ONE_ETH, 300, 7200, "finalize-early");
    const state1 = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.8"),
      balB: ethers.utils.parseEther("0.2"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 600,
      contextHash: ethers.utils.id("fe"),
    };
    const sigB = await signState(state1, b);
    await hub.connect(a).startClose(state1, sigB);
    await expect(hub.connect(other).finalizeClose(channelId)).to.be.revertedWith("SCP: challenge open");
  });

  it("rejects challenge after deadline", async function () {
    const { channelId, now } = await openEthChannel(ONE_ETH, 50, 7200, "challenge-late");
    const state1 = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.8"),
      balB: ethers.utils.parseEther("0.2"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 600,
      contextHash: ethers.utils.id("late-1"),
    };
    const state2 = {
      channelId,
      stateNonce: 2,
      balA: ethers.utils.parseEther("0.75"),
      balB: ethers.utils.parseEther("0.25"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 600,
      contextHash: ethers.utils.id("late-2"),
    };
    const sigB = await signState(state1, b);
    await hub.connect(a).startClose(state1, sigB);
    await increaseTime(51);
    const sigA = await signState(state2, a);
    await expect(hub.connect(b).challenge(state2, sigA)).to.be.revertedWith("SCP: deadline passed");
  });

  it("rejects repeated startClose after channel enters closing", async function () {
    const { channelId, now } = await openEthChannel(ONE_ETH, 100, 7200, "startclose-repeat");
    const state1 = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.8"),
      balB: ethers.utils.parseEther("0.2"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 600,
      contextHash: ethers.utils.id("repeat-startclose"),
    };
    const sigBOn1 = await signState(state1, b);
    await hub.connect(a).startClose(state1, sigBOn1);
    await expect(hub.connect(a).startClose(state1, sigBOn1)).to.be.revertedWith("SCP: already closing");
  });

  it("rejects reopening a previously closed channel id", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const amount = ONE_ETH;
    const salt = ethers.utils.formatBytes32String("reopen-same-id");
    const openTx = await hub
      .connect(a)
      .openChannel(b.address, ethers.constants.AddressZero, amount, 600, now + 7200, salt, 0, {
        value: amount,
      });
    const openRc = await openTx.wait();
    const channelId = openRc.events.find((e) => e.event === "ChannelOpened").args.channelId;

    const closeState = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.7"),
      balB: ethers.utils.parseEther("0.3"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 1800,
      contextHash: ethers.utils.id("close-once"),
    };
    const sigA = await signState(closeState, a);
    const sigB = await signState(closeState, b);
    await hub.connect(other).cooperativeClose(closeState, sigA, sigB);

    await expect(
      hub
        .connect(a)
        .openChannel(b.address, ethers.constants.AddressZero, amount, 600, now + 7200, salt, 0, {
          value: amount,
        })
    ).to.be.revertedWith("SCP: id used");
  });

  it("rejects ERC20 open without allowance", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const amount = ethers.BigNumber.from("1000000");
    await token.mint(a.address, amount);
    await expect(
      hub.connect(a).openChannel(b.address, token.address, amount, 600, now + 3600, ethers.utils.formatBytes32String("no-allow"), 0)
    ).to.be.revertedWith("SCP: transferFrom");
  });

  it("rejects operations on unknown channels", async function () {
    const fake = ethers.utils.id("fake");
    await expect(hub.getChannel(fake)).to.not.be.reverted;
    await expect(hub.connect(a).deposit(fake, 1, { value: 1 })).to.be.revertedWith("SCP: not found");
    await expect(hub.connect(a).finalizeClose(fake)).to.be.revertedWith("SCP: not found");
  });

  it("removes closed channels from active indexes", async function () {
    const { channelId, now } = await openEthChannel(ONE_ETH, 600, 7200, "index-cleanup");
    const state = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.6"),
      balB: ethers.utils.parseEther("0.4"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 1800,
      contextHash: ethers.utils.id("cleanup"),
    };
    const sigA = await signState(state, a);
    const sigB = await signState(state, b);

    await hub.connect(other).cooperativeClose(state, sigA, sigB);

    expect(await hub.getChannelCount()).to.eq(0);
    const ids = await hub.getChannelIds(0, 10);
    expect(ids.length).to.eq(0);
    const aIds = await hub.getChannelsByParticipant(a.address);
    const bIds = await hub.getChannelsByParticipant(b.address);
    expect(aIds.length).to.eq(0);
    expect(bIds.length).to.eq(0);
  });

  it("rejects open with invalid params", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(
      hub
        .connect(a)
        .openChannel(
          ethers.constants.AddressZero,
          ethers.constants.AddressZero,
          ONE_ETH,
          600,
          now + 3600,
          ethers.utils.formatBytes32String("bad-h"),
          0,
          { value: ONE_ETH }
        )
    ).to.be.revertedWith("SCP: bad participantB");

    await expect(
      hub
        .connect(a)
        .openChannel(
          b.address,
          ethers.constants.AddressZero,
          ONE_ETH,
          0,
          now + 3600,
          ethers.utils.formatBytes32String("bad-c"),
          0,
          { value: ONE_ETH }
        )
    ).to.be.revertedWith("SCP: bad challenge");

    // Challenge period beyond the cap would truncate closeDeadline into the
    // past and let a stale state finalize before it can be challenged.
    const thirtyOneDays = 31 * 24 * 3600;
    await expect(
      hub
        .connect(a)
        .openChannel(
          b.address,
          ethers.constants.AddressZero,
          ONE_ETH,
          thirtyOneDays,
          now + 3600,
          ethers.utils.formatBytes32String("long-c"),
          0,
          { value: ONE_ETH }
        )
    ).to.be.revertedWith("SCP: challenge too long");
  });

  it("blocks a reentrant deposit via an ERC-777-style callback token (no balance inflation)", async function () {
    const RToken = await ethers.getContractFactory("MockERC20Reentrant");
    const rtoken = await RToken.deploy();
    await rtoken.deployed();

    const Depositor = await ethers.getContractFactory("ReentrantDepositor");
    const depositor = await Depositor.deploy(hub.address, rtoken.address);
    await depositor.deployed();

    const oneK = ethers.utils.parseEther("1000");
    await rtoken.mint(a.address, oneK);
    await rtoken.mint(depositor.address, oneK);

    // a (EOA, no hook) opens a channel with the depositor contract as the other
    // participant, funding 100 tokens.
    await rtoken.connect(a).approve(hub.address, ethers.constants.MaxUint256);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const openAmt = ethers.utils.parseEther("100");
    const tx = await hub
      .connect(a)
      .openChannel(depositor.address, rtoken.address, openAmt, 3600, now + 86400, ethers.utils.formatBytes32String("reentry"), 0);
    const rc = await tx.wait();
    const channelId = rc.events.find((e) => e.event === "ChannelOpened").args.channelId;

    await depositor.setChan(channelId);
    await depositor.approve(oneK); // depositor approves the hub
    await depositor.arm(); // enable the token's sender-hook reentrancy

    const before = (await hub.getChannel(channelId)).totalBalance;
    // Outer deposit(100) → _collectAsset transferFrom fires the depositor's
    // onSend hook → it reenters deposit(500). The nonReentrant guard reverts the
    // reentrant call, which propagates and reverts the whole outer transferFrom.
    await expect(depositor.doDeposit(ethers.utils.parseEther("100"))).to.be.reverted;
    const after = (await hub.getChannel(channelId)).totalBalance;
    // No credit landed — totalBalance is unchanged, never inflated past holdings.
    expect(after.toString()).to.eq(before.toString());
  });

  it("expiryClose rejects early calls, non-participants, and double closes", async function () {
    const { channelId } = await openEthChannel(ONE_ETH, 600, 7200, "expiry-guards");

    await expect(hub.connect(a).expiryClose(channelId)).to.be.revertedWith("SCP: not expired");

    await increaseTime(7201);
    await expect(hub.connect(other).expiryClose(channelId)).to.be.revertedWith("SCP: not participant");
    await expect(
      hub.connect(a).expiryClose(ethers.utils.formatBytes32String("nope"))
    ).to.be.revertedWith("SCP: not found");

    await hub.connect(a).expiryClose(channelId);
    await expect(hub.connect(b).expiryClose(channelId)).to.be.revertedWith("SCP: already closing");
  });

  it("expiryClose refunds the funded split after the challenge window when the counterparty never signed", async function () {
    const { channelId } = await openEthChannel(ONE_ETH, 600, 7200, "expiry-refund");
    const half = ethers.utils.parseEther("0.5");
    await hub.connect(b).deposit(channelId, half, { value: half });

    await increaseTime(7201);
    const tx = await hub.connect(a).expiryClose(channelId);
    const rc = await tx.wait();
    const ev = rc.events.find((e) => e.event === "CloseStarted");
    expect(ev.args.stateNonce).to.eq(0);
    expect(ev.args.stateHash).to.eq(ethers.constants.HashZero);

    const ch = await hub.getChannel(channelId);
    expect(ch.isClosing).to.eq(true);

    // The challenge window still applies — no instant payout.
    await expect(hub.connect(a).finalizeClose(channelId)).to.be.revertedWith("SCP: challenge open");

    await increaseTime(601);
    const aBefore = await ethers.provider.getBalance(a.address);
    const bBefore = await ethers.provider.getBalance(b.address);
    await hub.connect(other).finalizeClose(channelId);
    const aAfter = await ethers.provider.getBalance(a.address);
    const bAfter = await ethers.provider.getBalance(b.address);

    // Each side recovers exactly what it funded.
    expect(aAfter.sub(aBefore)).to.eq(ONE_ETH);
    expect(bAfter.sub(bBefore)).to.eq(half);
    expect(await ethers.provider.getBalance(hub.address)).to.eq(0);
  });

  it("a newer co-signed state beats an expiry close even after its stateExpiry passed", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const { channelId } = await openEthChannel(ONE_ETH, 600, 7200, "expiry-challenge");

    // Off-chain payment: A pays B 0.3, state valid for on-chain *initiation*
    // for only 60 seconds (mirrors the hub's short stateExpiry policy).
    const state1 = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.7"),
      balB: ethers.utils.parseEther("0.3"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 60,
      contextHash: ethers.constants.HashZero,
    };
    const sigA1 = await signState(state1, a);

    // Long after both the state and the channel expired, A tries to roll the
    // payment back by exiting at the funded split (1.0 / 0).
    await increaseTime(7201);
    await hub.connect(a).expiryClose(channelId);

    // B counters with the newer co-signed state — admissible as challenge
    // evidence even though its stateExpiry has passed.
    await hub.connect(b).challenge(state1, sigA1);

    await increaseTime(601);
    const aBefore = await ethers.provider.getBalance(a.address);
    const bBefore = await ethers.provider.getBalance(b.address);
    await hub.connect(other).finalizeClose(channelId);
    const aAfter = await ethers.provider.getBalance(a.address);
    const bAfter = await ethers.provider.getBalance(b.address);

    expect(aAfter.sub(aBefore)).to.eq(state1.balA);
    expect(bAfter.sub(bBefore)).to.eq(state1.balB);
  });

  it("challenge accepts an expired newer state in a normal dispute too", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const { channelId } = await openEthChannel(ONE_ETH, 600, 7200, "expired-evidence");

    const state1 = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.9"),
      balB: ethers.utils.parseEther("0.1"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 3600,
      contextHash: ethers.constants.HashZero,
    };
    const state2 = {
      ...state1,
      stateNonce: 2,
      balA: ethers.utils.parseEther("0.6"),
      balB: ethers.utils.parseEther("0.4"),
      stateExpiry: now + 60, // newest state, short-lived
    };
    const sigB1 = await signState(state1, b);
    const sigA2 = await signState(state2, a);

    // state2's expiry lapses; A starts a close with the older (still
    // unexpired) state1, attempting to freeze the stale split.
    await increaseTime(120);
    await hub.connect(a).startClose(state1, sigB1);

    // B challenges with the newer-but-expired state2 — evidence, not initiation.
    await hub.connect(b).challenge(state2, sigA2);

    await increaseTime(601);
    const bBefore = await ethers.provider.getBalance(b.address);
    await hub.connect(other).finalizeClose(channelId);
    const bAfter = await ethers.provider.getBalance(b.address);
    expect(bAfter.sub(bBefore)).to.eq(state2.balB);
  });

  it("expired states still cannot initiate cooperativeClose or startClose", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const { channelId } = await openEthChannel(ONE_ETH, 600, 7200, "expired-init");

    const state1 = {
      channelId,
      stateNonce: 1,
      balA: ethers.utils.parseEther("0.5"),
      balB: ethers.utils.parseEther("0.5"),
      locksRoot: ethers.constants.HashZero,
      stateExpiry: now + 60,
      contextHash: ethers.constants.HashZero,
    };
    const sigA1 = await signState(state1, a);
    const sigB1 = await signState(state1, b);

    await increaseTime(120);
    await expect(hub.connect(a).cooperativeClose(state1, sigA1, sigB1)).to.be.revertedWith(
      "SCP: state expired"
    );
    await expect(hub.connect(a).startClose(state1, sigB1)).to.be.revertedWith(
      "SCP: state expired"
    );
  });

  describe("rebalance", function () {
    // ch: a -> b with hubFlags=2 (b is the hub in this channel).
    async function openHubChannel(amount, saltLabel, opener = a, flags = 2) {
      const now = (await ethers.provider.getBlock("latest")).timestamp;
      const salt = ethers.utils.formatBytes32String(saltLabel);
      const tx = await hub.connect(opener).openChannel(
        b.address, ethers.constants.AddressZero, amount, 600, now + 7200, salt, flags, { value: amount }
      );
      const rc = await tx.wait();
      return rc.events.find((e) => e.event === "ChannelOpened").args.channelId;
    }

    async function fromState(channelId, balA, balB) {
      const now = (await ethers.provider.getBlock("latest")).timestamp;
      return {
        channelId, stateNonce: 1,
        balA: ethers.utils.parseEther(balA), balB: ethers.utils.parseEther(balB),
        locksRoot: ethers.constants.HashZero, stateExpiry: now + 3600, contextHash: ethers.constants.HashZero,
      };
    }

    it("moves the hub's earned balance into another channel; both stay solvent", async function () {
      const ch1 = await openHubChannel(ONE_ETH, "rebal-from");            // a->b(hub), 1.0
      const ch2 = await openHubChannel(ethers.utils.parseEther("0.2"), "rebal-to", other); // other->b(hub), 0.2
      // Co-signed state proving b (hub) earned 0.6 in ch1.
      const st = await fromState(ch1, "0.4", "0.6");
      const sigA = await signState(st, a);

      const moveAmt = ethers.utils.parseEther("0.5");
      await hub.connect(b).rebalance(st, ch2, moveAmt, sigA);

      const c1 = await hub.balance(ch1);
      const c2 = await hub.balance(ch2);
      expect(c1.totalBalance).to.eq(ethers.utils.parseEther("0.5"));  // shrank by 0.5
      expect(c2.totalBalance).to.eq(ethers.utils.parseEther("0.7"));  // grew by 0.5
      // Solvency invariant fundedBalA + fundedBalB == totalBalance holds on both.
      expect(c1.balA.add(c1.balB)).to.eq(c1.totalBalance);
      expect(c2.balA.add(c2.balB)).to.eq(c2.totalBalance);
      // The hub's collectible on the destination reflects the moved funds.
      expect(c2.balB).to.eq(ethers.utils.parseEther("0.5"));
    });

    it("reverts a self-rebalance (from == to)", async function () {
      const ch1 = await openHubChannel(ONE_ETH, "rebal-self");
      const st = await fromState(ch1, "0.4", "0.6");
      const sigA = await signState(st, a);
      await expect(
        hub.connect(b).rebalance(st, ch1, ethers.utils.parseEther("0.5"), sigA)
      ).to.be.revertedWith("SCP: same channel");
    });

    it("reverts when the amount exceeds the hub's signed balance", async function () {
      const ch1 = await openHubChannel(ONE_ETH, "rebal-over-from");
      const ch2 = await openHubChannel(ethers.utils.parseEther("0.2"), "rebal-over-to", other);
      const st = await fromState(ch1, "0.4", "0.6");
      const sigA = await signState(st, a);
      await expect(
        hub.connect(b).rebalance(st, ch2, ethers.utils.parseEther("0.7"), sigA) // > balB 0.6
      ).to.be.revertedWith("SCP: amount exceeds hub balance");
    });

    it("reverts when the caller is not flagged as hub in the from-channel", async function () {
      const ch1 = await openHubChannel(ONE_ETH, "rebal-nohub-from", a, 0); // hubFlags=0
      const ch2 = await openHubChannel(ethers.utils.parseEther("0.2"), "rebal-nohub-to", other);
      const st = await fromState(ch1, "0.4", "0.6");
      const sigA = await signState(st, a);
      await expect(
        hub.connect(b).rebalance(st, ch2, ethers.utils.parseEther("0.5"), sigA)
      ).to.be.revertedWith("SCP: not hub in from");
    });

    it("reverts on a bad counterparty signature", async function () {
      const ch1 = await openHubChannel(ONE_ETH, "rebal-badsig-from");
      const ch2 = await openHubChannel(ethers.utils.parseEther("0.2"), "rebal-badsig-to", other);
      const st = await fromState(ch1, "0.4", "0.6");
      const sigWrong = await signState(st, other); // not participantA (a)
      await expect(
        hub.connect(b).rebalance(st, ch2, ethers.utils.parseEther("0.5"), sigWrong)
      ).to.be.revertedWith("SCP: bad counter sig");
    });
  });

  it("rejects a malleable (high-s) signature on cooperativeClose", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const { channelId } = await openEthChannel(ONE_ETH, 600, 7200, "malleable");
    const state = {
      channelId, stateNonce: 1,
      balA: ethers.utils.parseEther("0.5"), balB: ethers.utils.parseEther("0.5"),
      locksRoot: ethers.constants.HashZero, stateExpiry: now + 3600, contextHash: ethers.constants.HashZero,
    };
    const sigA = await signState(state, a);
    const sigB = await signState(state, b);
    // Transform sigB into its EIP-2-forbidden twin (N - s, v ^ 1) — a different
    // byte string that recovers to the same signer on a naive verifier.
    const N = ethers.BigNumber.from("0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141");
    const r = sigB.slice(0, 66);
    const s = ethers.BigNumber.from("0x" + sigB.slice(66, 130));
    const v = parseInt(sigB.slice(130, 132), 16);
    const sHigh = ethers.utils.hexZeroPad(N.sub(s).toHexString(), 32).slice(2);
    const vFlip = (v === 27 ? 28 : 27).toString(16).padStart(2, "0");
    const malleable = r + sHigh + vFlip;
    await expect(
      hub.connect(a).cooperativeClose(state, sigA, malleable)
    ).to.be.revertedWith("SCP: sig malleability");
  });

  it("paginates getChannelsByParticipant (unbounded-view DoS mitigation)", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    for (let i = 0; i < 3; i++) {
      const salt = ethers.utils.formatBytes32String("page-" + i);
      await hub.connect(a).openChannel(
        b.address, ethers.constants.AddressZero, ONE_ETH, 600, now + 7200, salt, 0, { value: ONE_ETH }
      );
    }
    expect(await hub.getChannelsByParticipantCount(a.address)).to.eq(3);
    expect((await hub.getChannelsByParticipantPaged(a.address, 0, 2)).length).to.eq(2);
    expect((await hub.getChannelsByParticipantPaged(a.address, 2, 2)).length).to.eq(1);
    expect((await hub.getChannelsByParticipantPaged(a.address, 5, 2)).length).to.eq(0);
    expect((await hub.getChannelsByParticipant(a.address)).length).to.eq(3);
  });
});
