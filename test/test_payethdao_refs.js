const { expect } = require("chai");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ethers, network } = require("hardhat");

const ROOT = path.resolve(__dirname, "..");
const ENS_REGISTRY = "0x57f1887a8BF19b14fC0dF6Fd9B2acc9Af147eA85";

const compiledArtifacts = new Map();

function buildArtifactKey(sourcePath, contractName) {
  return `${sourcePath}:${contractName}`;
}

function sanitizeSourcePath(sourcePath) {
  return sourcePath.replace(/[/.]/g, "_");
}

function compileContract(sourcePath, contractName) {
  const key = buildArtifactKey(sourcePath, contractName);
  if (compiledArtifacts.has(key)) {
    return compiledArtifacts.get(key);
  }

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "payethdao-"));
  execFileSync(
    "npx",
    [
      "solc@0.8.28",
      "--base-path",
      ".",
      "--include-path",
      "node_modules",
      "--abi",
      "--bin",
      sourcePath,
      "-o",
      outDir,
    ],
    {
      cwd: ROOT,
      stdio: "pipe",
    }
  );

  const outputPrefix = `${sanitizeSourcePath(sourcePath)}_${contractName}`;
  const abi = JSON.parse(
    fs.readFileSync(path.join(outDir, `${outputPrefix}.abi`), "utf8")
  );
  const bytecode = `0x${fs
    .readFileSync(path.join(outDir, `${outputPrefix}.bin`), "utf8")
    .trim()}`;
  const artifact = { abi, bytecode };

  compiledArtifacts.set(key, artifact);
  return artifact;
}

async function deployCompiledContract(signer, sourcePath, contractName, args = []) {
  const { abi, bytecode } = compileContract(sourcePath, contractName);
  const factory = new ethers.ContractFactory(abi, bytecode, signer);
  const contract = await factory.deploy(...args);
  await contract.deployed();
  return contract;
}

describe("PayETHDAO referral rewards", function () {
  let owner;
  let treasury;
  let referrer;
  let contributor;
  let whale;
  let payEthDao;

  beforeEach(async function () {
    [owner, treasury, referrer, contributor, whale] = await ethers.getSigners();
    payEthDao = await deployCompiledContract(
      owner,
      "contracts/PayETHDAO.sol",
      "PayETHDAO",
      [treasury.address]
    );
  });

  it("accrues a 10% referral reward and blocks claims before 700 ETH", async function () {
    await payEthDao
      .connect(contributor)["contribute(address)"](referrer.address, {
        value: ethers.utils.parseEther("10"),
      });

    expect(await payEthDao.referrerOf(contributor.address)).to.equal(referrer.address);
    expect(await payEthDao.previewReferralReward(referrer.address)).to.equal(
      ethers.utils.parseEther("1")
    );

    await expect(payEthDao.connect(referrer).claimReferralReward()).to.be.revertedWith(
      "Sale has not filled"
    );
    await expect(payEthDao.connect(contributor).claimPay()).to.be.revertedWith(
      "Sale has not filled"
    );
  });

  it("reverses the pending referral reward when the contribution is refunded", async function () {
    await payEthDao
      .connect(contributor)["contribute(address)"](referrer.address, {
        value: ethers.utils.parseEther("10"),
      });

    await payEthDao.connect(contributor).withdrawRefund();

    expect(await payEthDao.contributions(contributor.address)).to.equal(0);
    expect(await payEthDao.previewReferralReward(referrer.address)).to.equal(0);
    expect(await payEthDao.referralRewardsByContributor(contributor.address)).to.equal(0);
    expect(await payEthDao.totalReferralRewardsReserved()).to.equal(0);
    expect(await ethers.provider.getBalance(payEthDao.address)).to.equal(0);
  });

  it("keeps referral ETH reserved after proceeds withdrawal and lets the referrer claim after 700", async function () {
    const mockEnsOwner = await deployCompiledContract(
      owner,
      "contracts/mocks/MockENSOwner.sol",
      "MockENSOwner",
      [treasury.address]
    );
    await network.provider.send("hardhat_setCode", [
      ENS_REGISTRY,
      await ethers.provider.getCode(mockEnsOwner.address),
    ]);

    await payEthDao
      .connect(contributor)["contribute(address)"](referrer.address, {
        value: ethers.utils.parseEther("100"),
      });
    await payEthDao.connect(whale)["contribute()"]({
      value: ethers.utils.parseEther("600"),
    });

    expect(await payEthDao.totalRaised()).to.equal(ethers.utils.parseEther("700"));
    expect(await payEthDao.previewReferralReward(referrer.address)).to.equal(
      ethers.utils.parseEther("10")
    );

    const paySupply = await payEthDao.PAY_SUPPLY();
    const saleGoal = await payEthDao.SALE_GOAL();
    const expectedPay = ethers.utils
      .parseEther("100")
      .mul(paySupply)
      .div(saleGoal);

    await payEthDao.connect(contributor).claimPay();
    expect(await payEthDao.balanceOf(contributor.address)).to.equal(expectedPay);

    const proceedsRecipient = await payEthDao.pr0();
    const proceedsBalanceBefore = await ethers.provider.getBalance(proceedsRecipient);
    await payEthDao.withdrawProceeds();
    const proceedsBalanceAfter = await ethers.provider.getBalance(proceedsRecipient);

    expect(proceedsBalanceAfter.sub(proceedsBalanceBefore)).to.equal(
      ethers.utils.parseEther("690")
    );
    expect(await ethers.provider.getBalance(payEthDao.address)).to.equal(
      ethers.utils.parseEther("10")
    );

    const referrerBalanceBefore = await ethers.provider.getBalance(referrer.address);
    const tx = await payEthDao.connect(referrer).claimReferralReward();
    const receipt = await tx.wait();
    const gasCost = receipt.gasUsed.mul(receipt.effectiveGasPrice);
    const referrerBalanceAfter = await ethers.provider.getBalance(referrer.address);

    expect(referrerBalanceAfter.sub(referrerBalanceBefore).add(gasCost)).to.equal(
      ethers.utils.parseEther("10")
    );
    expect(await payEthDao.pendingReferralRewards(referrer.address)).to.equal(0);
    expect(await payEthDao.claimedReferralRewards(referrer.address)).to.equal(
      ethers.utils.parseEther("10")
    );
    expect(await payEthDao.totalReferralRewardsReserved()).to.equal(0);
    expect(await payEthDao.totalReferralRewardsClaimed()).to.equal(
      ethers.utils.parseEther("10")
    );
    expect(await ethers.provider.getBalance(payEthDao.address)).to.equal(0);
  });
});
