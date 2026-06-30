const { expect } = require("chai");
const { ethers } = require("hardhat");

const ZERO = ethers.constants.AddressZero;
const DAY = 24 * 60 * 60;
const PRICE = ethers.utils.parseEther("1");
const OPENING_BID = ethers.utils.parseEther("2");

async function increaseTime(seconds) {
  await ethers.provider.send("evm_increaseTime", [seconds]);
  await ethers.provider.send("evm_mine", []);
}

describe("Shard", function () {
  let Shard, factory, impl;
  let seller, alice, bob, buyer;

  beforeEach(async () => {
    [seller, alice, bob, buyer] = await ethers.getSigners();
    Shard = await ethers.getContractFactory("Shard");
    impl = await Shard.deploy();
    await impl.deployed();
    const Factory = await ethers.getContractFactory("ShardFactory");
    factory = await Factory.deploy(impl.address);
    await factory.deployed();
  });

  async function deployNFT() {
    const NFT = await ethers.getContractFactory("MockERC721");
    const nft = await NFT.deploy();
    await nft.deployed();
    return nft;
  }

  async function deployToken() {
    const ERC20 = await ethers.getContractFactory("MockERC20");
    const token = await ERC20.deploy("Mock USD", "mUSD", 18);
    await token.deployed();
    return token;
  }

  // Create + list a pool. `assets` = [{nft, tokenId}]. paymentToken ZERO => ETH.
  async function makePool(assets, paymentToken = ZERO, price = PRICE) {
    for (const a of assets) await a.nft.mint(seller.address, a.tokenId);
    const nfts = assets.map((a) => a.nft.address);
    const ids = assets.map((a) => a.tokenId);
    const tx = await factory
      .connect(seller)
      .createShard(nfts, ids, price, paymentToken);
    const rcpt = await tx.wait();
    const created = rcpt.events.find((e) => e.event === "ShardCreated");
    const pool = Shard.attach(created.args.shard);
    await pool.connect(seller).list();
    return pool;
  }

  /* ----------------------------- ETH path ----------------------------- */

  it("ETH: full flip — deposit, fund seller, auction, settle, claim", async () => {
    const nft = await deployNFT();
    const pool = await makePool([{ nft, tokenId: 42 }]);

    expect(await nft.ownerOf(42)).to.equal(pool.address);
    expect(await pool.paymentToken()).to.equal(ZERO);
    expect(await pool.minBidIncrement()).to.equal(PRICE.div(100));

    const sellerBefore = await ethers.provider.getBalance(seller.address);
    await pool.connect(alice).deposit(ethers.utils.parseEther("0.3"), {
      value: ethers.utils.parseEther("0.3"),
    });
    await pool.connect(bob).deposit(ethers.utils.parseEther("0.7"), {
      value: ethers.utils.parseEther("0.7"),
    });

    expect(await pool.funded()).to.equal(true);
    const sellerAfter = await ethers.provider.getBalance(seller.address);
    expect(sellerAfter.sub(sellerBefore)).to.equal(PRICE);

    await pool.connect(buyer).offer(OPENING_BID, { value: OPENING_BID });
    await increaseTime(7 * DAY);
    await pool.connect(alice).settle();

    expect(await nft.ownerOf(42)).to.equal(buyer.address);
    expect(await pool.sold()).to.equal(true);
    expect(await pool.saleProceeds()).to.equal(OPENING_BID);

    const aBefore = await ethers.provider.getBalance(alice.address);
    const tx = await pool.connect(alice).claim();
    const rcpt = await tx.wait();
    const gas = rcpt.gasUsed.mul(tx.gasPrice || rcpt.effectiveGasPrice);
    const aAfter = await ethers.provider.getBalance(alice.address);
    expect(aAfter.add(gas).sub(aBefore)).to.equal(ethers.utils.parseEther("0.6"));
  });

  it("ETH: refunds excess when deposit exceeds remaining", async () => {
    const nft = await deployNFT();
    const pool = await makePool([{ nft, tokenId: 7 }]);

    const before = await ethers.provider.getBalance(alice.address);
    const tx = await pool
      .connect(alice)
      .deposit(ethers.utils.parseEther("2"), { value: ethers.utils.parseEther("2") });
    const rcpt = await tx.wait();
    const gas = rcpt.gasUsed.mul(tx.gasPrice || rcpt.effectiveGasPrice);
    const after = await ethers.provider.getBalance(alice.address);
    expect(before.sub(after).sub(gas)).to.equal(PRICE); // net spend == price
    expect(await pool.shares(alice.address)).to.equal(PRICE);
    expect(await pool.funded()).to.equal(true);
  });

  it("ETH: rejects offers before funded and below the minimum step", async () => {
    const nft = await deployNFT();
    const pool = await makePool([{ nft, tokenId: 9 }]);
    await expect(
      pool.connect(buyer).offer(OPENING_BID, { value: OPENING_BID })
    ).to.be.revertedWith("not funded");
    await pool.connect(alice).deposit(PRICE, { value: PRICE });
    await expect(
      pool.connect(buyer).buy(OPENING_BID.sub(1), { value: OPENING_BID.sub(1) })
    ).to.be.revertedWith("need 2x");
    await pool.connect(buyer).offer(OPENING_BID, { value: OPENING_BID });
    await expect(
      pool.connect(bob).offer(OPENING_BID.add(OPENING_BID.div(100)).sub(1), {
        value: OPENING_BID.add(OPENING_BID.div(100)).sub(1),
      })
    ).to.be.revertedWith("min +1%");
  });

  /* ---------------------------- ERC20 path ---------------------------- */

  it("ERC20: full flip settles in tokens, no ETH involved", async () => {
    const nft = await deployNFT();
    const token = await deployToken();
    const mint = ethers.utils.parseEther("100");
    for (const who of [alice, bob, buyer]) await token.mint(who.address, mint);

    const pool = await makePool([{ nft, tokenId: 1 }], token.address);
    expect(await pool.paymentToken()).to.equal(token.address);

    // ETH must be rejected on a token pool
    await expect(
      pool.connect(alice).deposit(PRICE, { value: 1 })
    ).to.be.revertedWith("no eth");

    await token.connect(alice).approve(pool.address, ethers.constants.MaxUint256);
    await token.connect(bob).approve(pool.address, ethers.constants.MaxUint256);
    await token.connect(buyer).approve(pool.address, ethers.constants.MaxUint256);

    const sellerBefore = await token.balanceOf(seller.address);
    await pool.connect(alice).deposit(ethers.utils.parseEther("0.3"));
    await pool.connect(bob).deposit(ethers.utils.parseEther("0.7"));
    expect(await pool.funded()).to.equal(true);
    expect((await token.balanceOf(seller.address)).sub(sellerBefore)).to.equal(PRICE);

    await pool.connect(buyer).offer(OPENING_BID);
    await increaseTime(7 * DAY);
    await pool.connect(bob).settle();
    expect(await nft.ownerOf(1)).to.equal(buyer.address);

    const aBefore = await token.balanceOf(alice.address);
    await pool.connect(alice).claim();
    expect((await token.balanceOf(alice.address)).sub(aBefore)).to.equal(
      ethers.utils.parseEther("0.6")
    );
    const bBefore = await token.balanceOf(bob.address);
    await pool.connect(bob).claim();
    expect((await token.balanceOf(bob.address)).sub(bBefore)).to.equal(
      ethers.utils.parseEther("1.4")
    );
  });

  it("ERC20: refunds excess deposit in tokens", async () => {
    const nft = await deployNFT();
    const token = await deployToken();
    await token.mint(alice.address, ethers.utils.parseEther("10"));
    const pool = await makePool([{ nft, tokenId: 5 }], token.address);
    await token.connect(alice).approve(pool.address, ethers.constants.MaxUint256);

    const before = await token.balanceOf(alice.address);
    await pool.connect(alice).deposit(ethers.utils.parseEther("3")); // only 1 needed
    const after = await token.balanceOf(alice.address);
    expect(before.sub(after)).to.equal(PRICE); // exactly price pulled, rest refunded
    expect(await pool.funded()).to.equal(true);
  });

  /* --------------------------- NFT baskets ---------------------------- */

  it("basket: lists and settles several NFTs to the auction winner", async () => {
    const a = await deployNFT();
    const b = await deployNFT();
    const c = await deployNFT();
    const pool = await makePool([
      { nft: a, tokenId: 11 },
      { nft: b, tokenId: 22 },
      { nft: c, tokenId: 33 },
    ]);

    expect(await pool.nftCount()).to.equal(3);
    const [addrs, ids] = await pool.getAssets();
    expect(addrs).to.deep.equal([a.address, b.address, c.address]);
    expect(ids.map((x) => x.toNumber())).to.deep.equal([11, 22, 33]);
    expect(await a.ownerOf(11)).to.equal(pool.address);
    expect(await b.ownerOf(22)).to.equal(pool.address);
    expect(await c.ownerOf(33)).to.equal(pool.address);

    await pool.connect(alice).deposit(PRICE, { value: PRICE });
    await pool.connect(buyer).offer(OPENING_BID, { value: OPENING_BID });
    await increaseTime(7 * DAY);
    await pool.connect(bob).settle();

    expect(await a.ownerOf(11)).to.equal(buyer.address);
    expect(await b.ownerOf(22)).to.equal(buyer.address);
    expect(await c.ownerOf(33)).to.equal(buyer.address);
  });

  it("basket: sole funder can buy the whole basket and is refunded the bid", async () => {
    const a = await deployNFT();
    const b = await deployNFT();
    const pool = await makePool([
      { nft: a, tokenId: 1 },
      { nft: b, tokenId: 2 },
    ]);

    await pool.connect(alice).deposit(PRICE, { value: PRICE }); // alice owns 100%
    const before = await ethers.provider.getBalance(alice.address);
    const tx = await pool.connect(alice).buy(0, { value: 0 });
    const rcpt = await tx.wait();
    const gas = rcpt.gasUsed.mul(tx.gasPrice || rcpt.effectiveGasPrice);
    const after = await ethers.provider.getBalance(alice.address);

    expect(await pool.sold()).to.equal(true);
    expect(await a.ownerOf(1)).to.equal(alice.address);
    expect(await b.ownerOf(2)).to.equal(alice.address);
    expect(before.sub(after)).to.equal(gas); // only gas spent, bid (0) refunded
  });

  it("factory: indexes shards by every NFT in the basket", async () => {
    const a = await deployNFT();
    const b = await deployNFT();
    const pool = await makePool([
      { nft: a, tokenId: 1 },
      { nft: b, tokenId: 2 },
    ]);
    expect(await factory.getTotalShards()).to.equal(1);
    expect(await factory.getShardsByNFT(a.address)).to.deep.equal([pool.address]);
    expect(await factory.getShardsByNFT(b.address)).to.deep.equal([pool.address]);
    const infos = await factory.getShardsBy(0, 1);
    expect(infos[0].nftCount).to.equal(2);
    expect(infos[0].paymentToken).to.equal(ZERO);
  });
});
