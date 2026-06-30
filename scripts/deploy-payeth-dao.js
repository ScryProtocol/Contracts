#!/usr/bin/env node

const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ethers } = require("ethers");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_RPC_URL = process.env.PAYETH_RPC_URL || "https://ethereum-rpc.publicnode.com";
const OPEN_EXECUTOR = ethers.constants.AddressZero;
const DEFAULTS = Object.freeze({
  timelockDelaySeconds: 2 * 24 * 60 * 60,
  votingDelayBlocks: 7200,
  votingPeriodBlocks: 50400,
  proposalThresholdTokens: "10000",
  quorumNumerator: 4,
});

const compiledArtifacts = new Map();

function sanitizePath(input) {
  return input.replace(/[/.]/g, "_");
}

function artifactPrefix(sourcePath, contractName) {
  return `${sanitizePath(sourcePath)}_${contractName}`;
}

function compileContract(sourcePath, contractName) {
  const cacheKey = `${sourcePath}:${contractName}`;
  if (compiledArtifacts.has(cacheKey)) {
    return compiledArtifacts.get(cacheKey);
  }

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "payethdao-deploy-"));
  execFileSync(
    "npx",
    [
      "solc@0.8.28",
      "--base-path",
      ".",
      "--include-path",
      "node_modules",
      "--optimize",
      "--optimize-runs",
      "200",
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

  const prefix = artifactPrefix(sourcePath, contractName);
  const artifact = {
    abi: JSON.parse(fs.readFileSync(path.join(outDir, `${prefix}.abi`), "utf8")),
    bytecode: `0x${fs
      .readFileSync(path.join(outDir, `${prefix}.bin`), "utf8")
      .toString()
      .trim()}`,
  };

  compiledArtifacts.set(cacheKey, artifact);
  return artifact;
}

function parseArgs(argv) {
  const args = { broadcast: false, "allow-any-chain": false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--broadcast") {
      args.broadcast = true;
      continue;
    }
    if (arg === "--allow-any-chain") {
      args["allow-any-chain"] = true;
      continue;
    }
    if (!arg.startsWith("--")) {
      throw new Error(`Unexpected argument: ${arg}`);
    }
    const key = arg.slice(2);
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for --${key}`);
    }
    args[key] = value;
    i += 1;
  }
  return args;
}

function requireArg(args, key, envKeys = []) {
  if (args[key]) {
    return args[key];
  }
  for (const envKey of envKeys) {
    if (process.env[envKey]) {
      return process.env[envKey];
    }
  }
  throw new Error(`Missing required value for ${key}`);
}

function parseUint(name, value) {
  if (!/^\d+$/.test(String(value))) {
    throw new Error(`${name} must be an unsigned integer`);
  }
  return value;
}

function parseDecimalGwei(name, value) {
  if (!/^\d+(\.\d+)?$/.test(String(value))) {
    throw new Error(`${name} must be a decimal number`);
  }
  return ethers.utils.parseUnits(String(value), "gwei");
}

function formatEth(value) {
  return ethers.utils.formatEther(value);
}

function formatGwei(value) {
  return ethers.utils.formatUnits(value, "gwei");
}

function estimateCost(totalGas, feePerGas) {
  return totalGas.mul(feePerGas);
}

async function estimateDeployment(factory, signer, args, overrides) {
  const deployTx = factory.getDeployTransaction(...args, overrides);
  const gasLimit = await signer.estimateGas(deployTx);
  return { deployTx, gasLimit };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const privateKey = requireArg(args, "private-key", ["DEPLOY_PRIVATE_KEY", "PK"]);
  const timelockAdmin = ethers.utils.getAddress(
    requireArg(args, "timelock-admin", ["PAYETH_TIMELOCK_ADMIN"])
  );
  const rpcUrl = args["rpc-url"] || DEFAULT_RPC_URL;
  const timelockDelaySeconds = parseUint(
    "timelock delay",
    args["timelock-delay"] || process.env.PAYETH_TIMELOCK_DELAY || DEFAULTS.timelockDelaySeconds
  );
  const votingDelayBlocks = parseUint(
    "voting delay",
    args["voting-delay"] || process.env.PAYETH_VOTING_DELAY || DEFAULTS.votingDelayBlocks
  );
  const votingPeriodBlocks = parseUint(
    "voting period",
    args["voting-period"] || process.env.PAYETH_VOTING_PERIOD || DEFAULTS.votingPeriodBlocks
  );
  const proposalThresholdTokens = parseUint(
    "proposal threshold",
    args["proposal-threshold"] ||
      process.env.PAYETH_PROPOSAL_THRESHOLD ||
      DEFAULTS.proposalThresholdTokens
  );
  const quorumNumerator = parseUint(
    "quorum numerator",
    args["quorum"] || process.env.PAYETH_QUORUM_NUMERATOR || DEFAULTS.quorumNumerator
  );
  const gasPriceOverride = args["gas-price-gwei"] || process.env.PAYETH_GAS_PRICE_GWEI;

  const provider = new ethers.providers.JsonRpcProvider(rpcUrl);
  const wallet = new ethers.Wallet(
    privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`,
    provider
  );
  const network = await provider.getNetwork();
  if (network.chainId !== 1 && !args["allow-any-chain"]) {
    throw new Error(`Expected Ethereum mainnet (chainId 1), got chainId ${network.chainId}`);
  }

  const balance = await wallet.getBalance();
  const nonce = await wallet.getTransactionCount("latest");
  const predictedTimelock = ethers.utils.getContractAddress({
    from: wallet.address,
    nonce,
  });
  const predictedPayETHDAO = ethers.utils.getContractAddress({
    from: wallet.address,
    nonce: nonce + 1,
  });
  const predictedGovernor = ethers.utils.getContractAddress({
    from: wallet.address,
    nonce: nonce + 2,
  });

  const feeData = await provider.getFeeData();
  const feePerGas = gasPriceOverride
    ? parseDecimalGwei("gas price", gasPriceOverride)
    : feeData.maxFeePerGas || feeData.gasPrice;
  if (!feePerGas) {
    throw new Error("Could not determine fee per gas from provider");
  }

  const timelockArtifact = compileContract(
    "node_modules/@openzeppelin/contracts-v5/governance/TimelockController.sol",
    "TimelockController"
  );
  const payEthDaoArtifact = compileContract("contracts/PayETHDAO.sol", "PayETHDAO");
  const governorArtifact = compileContract("contracts/PayETHGovernor.sol", "PayETHGovernor");

  const timelockFactory = new ethers.ContractFactory(
    timelockArtifact.abi,
    timelockArtifact.bytecode,
    wallet
  );
  const payEthDaoFactory = new ethers.ContractFactory(
    payEthDaoArtifact.abi,
    payEthDaoArtifact.bytecode,
    wallet
  );
  const governorFactory = new ethers.ContractFactory(
    governorArtifact.abi,
    governorArtifact.bytecode,
    wallet
  );

  const timelockArgs = [
    Number(timelockDelaySeconds),
    [predictedGovernor],
    [OPEN_EXECUTOR],
    timelockAdmin,
  ];
  const payEthDaoArgs = [predictedTimelock];
  const governorArgs = [
    predictedPayETHDAO,
    predictedTimelock,
    Number(votingDelayBlocks),
    Number(votingPeriodBlocks),
    ethers.utils.parseEther(String(proposalThresholdTokens)),
    Number(quorumNumerator),
  ];

  const [timelockEstimate, payEthDaoEstimate, governorEstimate] = await Promise.all([
    estimateDeployment(timelockFactory, wallet, timelockArgs, { nonce }),
    estimateDeployment(payEthDaoFactory, wallet, payEthDaoArgs, { nonce: nonce + 1 }),
    estimateDeployment(governorFactory, wallet, governorArgs, { nonce: nonce + 2 }),
  ]);

  const totalGas = timelockEstimate.gasLimit
    .add(payEthDaoEstimate.gasLimit)
    .add(governorEstimate.gasLimit);
  const estimatedCost = estimateCost(totalGas, feePerGas);
  const safetyCost = estimatedCost.mul(120).div(100);

  const summary = {
    network: network.name,
    chainId: network.chainId,
    rpcUrl,
    deployer: wallet.address,
    deployerBalanceEth: formatEth(balance),
    timelockAdmin,
    timelockDelaySeconds: Number(timelockDelaySeconds),
    votingDelayBlocks: Number(votingDelayBlocks),
    votingPeriodBlocks: Number(votingPeriodBlocks),
    proposalThresholdTokens: String(proposalThresholdTokens),
    quorumNumerator: Number(quorumNumerator),
    predictedAddresses: {
      timelock: predictedTimelock,
      payEthDao: predictedPayETHDAO,
      governor: predictedGovernor,
    },
    gasEstimates: {
      timelock: timelockEstimate.gasLimit.toString(),
      payEthDao: payEthDaoEstimate.gasLimit.toString(),
      governor: governorEstimate.gasLimit.toString(),
      total: totalGas.toString(),
    },
    feeData: {
      maxFeePerGasGwei: feeData.maxFeePerGas ? formatGwei(feeData.maxFeePerGas) : null,
      maxPriorityFeePerGasGwei: feeData.maxPriorityFeePerGas
        ? formatGwei(feeData.maxPriorityFeePerGas)
        : null,
      gasPriceGwei: feeData.gasPrice ? formatGwei(feeData.gasPrice) : null,
      selectedFeePerGasGwei: formatGwei(feePerGas),
      estimatedCostEth: formatEth(estimatedCost),
      safetyCostEth: formatEth(safetyCost),
    },
    broadcast: args.broadcast,
  };

  console.log(JSON.stringify(summary, null, 2));

  if (!args.broadcast) {
    return;
  }

  if (balance.lt(safetyCost)) {
    throw new Error(
      `Insufficient balance for broadcast. Balance ${formatEth(balance)} ETH, need about ${formatEth(
        safetyCost
      )} ETH with 20% safety margin`
    );
  }

  const feeOverrides = gasPriceOverride
    ? { gasPrice: feePerGas }
    : {
        maxFeePerGas: feeData.maxFeePerGas || undefined,
        maxPriorityFeePerGas: feeData.maxPriorityFeePerGas || undefined,
      };

  const timelockContract = await timelockFactory.deploy(...timelockArgs, {
    nonce,
    ...feeOverrides,
    gasLimit: timelockEstimate.gasLimit.mul(115).div(100),
  });
  const timelockReceipt = await timelockContract.deployTransaction.wait();

  const payEthDaoContract = await payEthDaoFactory.deploy(...payEthDaoArgs, {
    nonce: nonce + 1,
    ...feeOverrides,
    gasLimit: payEthDaoEstimate.gasLimit.mul(115).div(100),
  });
  const payEthDaoReceipt = await payEthDaoContract.deployTransaction.wait();

  const governorContract = await governorFactory.deploy(...governorArgs, {
    nonce: nonce + 2,
    ...feeOverrides,
    gasLimit: governorEstimate.gasLimit.mul(115).div(100),
  });
  const governorReceipt = await governorContract.deployTransaction.wait();

  if (governorContract.address.toLowerCase() !== predictedGovernor.toLowerCase()) {
    throw new Error(
      `Governor address mismatch: predicted ${predictedGovernor}, got ${governorContract.address}`
    );
  }

  const timelock = new ethers.Contract(
    timelockContract.address,
    timelockArtifact.abi,
    wallet
  );
  const payEthDao = new ethers.Contract(
    payEthDaoContract.address,
    payEthDaoArtifact.abi,
    wallet
  );
  const governor = new ethers.Contract(
    governorContract.address,
    governorArtifact.abi,
    wallet
  );

  const proposerRole = await timelock.PROPOSER_ROLE();
  const executorRole = await timelock.EXECUTOR_ROLE();
  const cancellerRole = await timelock.CANCELLER_ROLE();

  const result = {
    deployer: wallet.address,
    timelockAdmin,
    deployedAddresses: {
      timelock: timelock.address,
      payEthDao: payEthDao.address,
      governor: governor.address,
    },
    txHashes: {
      timelock: timelockReceipt.transactionHash,
      payEthDao: payEthDaoReceipt.transactionHash,
      governor: governorReceipt.transactionHash,
    },
    treasuryAddress: await payEthDao.treasury(),
    governorTimelock: await governor.timelock(),
    timelockRoles: {
      governorIsProposer: await timelock.hasRole(proposerRole, governor.address),
      governorIsCanceller: await timelock.hasRole(cancellerRole, governor.address),
      openExecutorEnabled: await timelock.hasRole(executorRole, OPEN_EXECUTOR),
      adminStillHasDefaultAdminRole: await timelock.hasRole(
        ethers.constants.HashZero,
        timelockAdmin
      ),
    },
  };

  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exit(1);
});
