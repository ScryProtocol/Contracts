const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("ScryPredictionMarket", function () {
  const OracleKind = {
    OpenOracleFramework: 0,
    Morpheus: 1,
  };
  const ResolutionKind = {
    WinnerBitmask: 0,
    ScalarThreshold: 1,
  };

  let owner;
  let trader;
  let token;
  let oofOracle;
  let morpheusOracle;
  let factory;

  const deploy = async (name, ...args) => (await ethers.getContractFactory(name)).deploy(...args);
  const usdc = (value) => ethers.utils.parseUnits(value, 6);

  beforeEach(async function () {
    [owner, trader] = await ethers.getSigners();

    token = await deploy("MockERC20", "Mock USDC", "USDC", 6);
    oofOracle = await deploy("MockOOFOracle");
    morpheusOracle = await deploy("MockMorpheusOracle");
    factory = await deploy("ScryPredictionMarketFactory");

    await token.mint(owner.address, usdc("1000"));
    await token.mint(trader.address, usdc("1000"));
  });

  async function marketAt(index = 0) {
    return ethers.getContractAt("ScryPredictionMarket", await factory.markets(index));
  }

  function params(feedId, outcomeCount, resolveAfter, maxOracleDelay, winnersRequired, scalarThreshold) {
    return [feedId, outcomeCount, resolveAfter, maxOracleDelay, winnersRequired, scalarThreshold];
  }

  it("creates an m-of-n market, transfers outcome shares, resolves by Scry bitmask, and redeems", async function () {
    await factory.createMarket(
      "Which two assets finish top two?",
      "ipfs://top-two-assets",
      token.address,
      oofOracle.address,
      params(7, 3, 0, 0, 2, 0),
      OracleKind.OpenOracleFramework,
      ResolutionKind.WinnerBitmask,
      true
    );
    const market = await marketAt();

    await token.approve(market.address, usdc("100"));
    await market.splitPosition(usdc("100"));

    await market.transferOutcome(trader.address, 0, usdc("50"));
    expect(await market.balanceOf(trader.address, 0)).to.equal(usdc("50"));

    const setFeedTx = await oofOracle.setFeed(7, 5, 0); // outcomes 0 and 2 win: 0b101
    const setFeedReceipt = await setFeedTx.wait();
    const setFeedBlock = await ethers.provider.getBlock(setFeedReceipt.blockNumber);
    await expect(market.resolve()).to.emit(market, "Resolved").withArgs(5, 5, setFeedBlock.timestamp);

    const ownerBefore = await token.balanceOf(owner.address);
    await market.redeem();
    expect((await token.balanceOf(owner.address)).sub(ownerBefore)).to.equal(usdc("75"));

    const traderBefore = await token.balanceOf(trader.address);
    await market.connect(trader).redeem();
    expect((await token.balanceOf(trader.address)).sub(traderBefore)).to.equal(usdc("25"));

    expect(await token.balanceOf(market.address)).to.equal(0);
  });

  it("rejects a winner bitmask that does not match the configured m-of-n winner count", async function () {
    await factory.createMarket(
      "Which two outcomes win?",
      "ipfs://two-of-three",
      token.address,
      oofOracle.address,
      params(1, 3, 0, 0, 2, 0),
      OracleKind.OpenOracleFramework,
      ResolutionKind.WinnerBitmask,
      true
    );
    const market = await marketAt();

    await oofOracle.setFeed(1, 1, 0);
    await expect(market.resolve()).to.be.revertedWith("Wrong winner count");
  });

  it("can request a new Morpheus feed and create a scalar threshold market against it", async function () {
    const bounty = ethers.utils.parseEther("0.01");

    await factory.requestMorpheusFeed(
      morpheusOracle.address,
      "https://api.example.test/eth",
      "price,usd",
      8,
      bounty,
      { value: bounty }
    );
    const feedId = 0;

    await factory.createMarket(
      "Will ETH close above 5000?",
      "ipfs://eth-above-5000",
      token.address,
      morpheusOracle.address,
      params(feedId, 2, 0, 0, 1, 5000),
      OracleKind.Morpheus,
      ResolutionKind.ScalarThreshold,
      true
    );

    const market = await marketAt();
    expect(await market.oracle()).to.equal(morpheusOracle.address);
    expect(await market.feedId()).to.equal(feedId);
    expect(await morpheusOracle.feedCount()).to.equal(1);

    await token.approve(market.address, usdc("25"));
    await market.splitPosition(usdc("25"));

    await morpheusOracle.setFeed(0, 5100, 8, "");
    await market.resolve();

    expect(await market.winnerMask()).to.equal(1);
    const ownerBefore = await token.balanceOf(owner.address);
    await market.redeem();
    expect((await token.balanceOf(owner.address)).sub(ownerBefore)).to.equal(usdc("25"));
  });

  it("requires oracle data at or after the market resolution time", async function () {
    const now = await latestTimestamp();
    const resolveAfter = now + 3600;

    await factory.createMarket(
      "Will the value be fresh?",
      "ipfs://fresh-value",
      token.address,
      oofOracle.address,
      params(3, 2, resolveAfter, 600, 1, 10),
      OracleKind.OpenOracleFramework,
      ResolutionKind.ScalarThreshold,
      true
    );
    const market = await marketAt();

    await oofOracle.setFeedWithTimestamp(3, 11, now, 0);
    await ethers.provider.send("evm_setNextBlockTimestamp", [resolveAfter]);
    await ethers.provider.send("evm_mine");

    await expect(market.resolve()).to.be.revertedWith("Oracle value before resolution");

    await oofOracle.setFeed(3, 11, 0);
    await market.resolve();
    expect(await market.winnerMask()).to.equal(1);
  });

  async function latestTimestamp() {
    const block = await ethers.provider.getBlock("latest");
    return block.timestamp;
  }
});
