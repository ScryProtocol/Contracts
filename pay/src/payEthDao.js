import { BrowserProvider, Contract, JsonRpcProvider, isAddress } from "ethers";

function envText(key, fallback = "") {
  const value = import.meta.env[key];
  return value == null || String(value).trim() === "" ? fallback : String(value).trim();
}

// Read a Shard setting, falling back to the legacy VITE_FLIP2X_* name then a default.
function shardEnv(suffix, fallback = "") {
  return envText(`VITE_SHARD_${suffix}`, envText(`VITE_FLIP2X_${suffix}`, fallback));
}

export const PAY_ETH_DAO_ADDRESS =
  envText("VITE_PAY_ETH_DAO_ADDRESS", "0xA7B29a49840Ba72caEd95bcdDa786b2f1aC8401a");

export const ETHEREUM_CHAIN_ID = 1;
export const ETHEREUM_CHAIN_HEX = "0x1";
export const ETHERSCAN_ADDRESS_URL = `https://etherscan.io/address/${PAY_ETH_DAO_ADDRESS}`;
export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const MAINNET = { chainId: ETHEREUM_CHAIN_ID, name: "mainnet" };
const READ_RPC_URL =
  envText("VITE_PAY_ETH_DAO_RPC_URL", "https://ethereum-rpc.publicnode.com");

// Deployed Shard pool contract address — a real 20-byte address, set via
// VITE_SHARD_ADDRESS (legacy: VITE_FLIP2X_ADDRESS) to the pool you deployed
// through ShardFactory. There is deliberately NO fallback: a frontend silently
// pointed at an unset or bogus address renders a fake "empty pool" as if it were
// real on-chain state. SHARD_ADDRESS_VALID lets the UI show a clear
// "not configured" message instead. Verify with `eth_getCode(addr) !== "0x"`.
export const SHARD_ADDRESS = shardEnv("ADDRESS", "");
export const SHARD_ADDRESS_VALID = isAddress(SHARD_ADDRESS);
export const SHARD_CHAIN_ID = Number(shardEnv("CHAIN_ID", "1"));
export const SHARD_CHAIN_HEX = `0x${SHARD_CHAIN_ID.toString(16)}`;
export const SHARD_CHAIN_NAME = shardEnv(
  "CHAIN_NAME",
  SHARD_CHAIN_ID === 1 ? "Ethereum Mainnet" : `Chain ${SHARD_CHAIN_ID}`,
);
export const SHARD_RPC_URL = shardEnv("RPC_URL", READ_RPC_URL);
export const SHARD_EXPLORER_URL = shardEnv(
  "EXPLORER_URL",
  SHARD_CHAIN_ID === 1 ? "https://etherscan.io" : "",
).replace(/\/+$/, "");
export const SHARD_EXPLORER_ADDRESS_URL = SHARD_EXPLORER_URL
  ? `${SHARD_EXPLORER_URL}/address/${SHARD_ADDRESS}`
  : "#";

export const PAY_ETH_DAO_ABI = [
  "function SALE_GOAL() view returns (uint256)",
  "function PAY_SUPPLY() view returns (uint256)",
  "function milestone1() view returns (uint256)",
  "function milestone2() view returns (uint256)",
  "function milestone3() view returns (uint256)",
  "function treasury() view returns (address)",
  "function pr0() view returns (address)",
  "function totalRaised() view returns (uint256)",
  "function totalClaimedPay() view returns (uint256)",
  "function totalContributionClaimed() view returns (uint256)",
  "function totalReferralRewardsReserved() view returns (uint256)",
  "function totalReferralRewardsClaimed() view returns (uint256)",
  "function contributors() view returns (uint256)",
  "function countdown() view returns (uint256)",
  "function saleState() view returns (uint8)",
  "function remainingToGoal() view returns (uint256)",
  "function contributions(address) view returns (uint256)",
  "function claimedPay(address) view returns (uint256)",
  "function claimedReferralRewards(address) view returns (uint256)",
  "function referrerOf(address) view returns (address)",
  "function previewPay(address) view returns (uint256)",
  "function previewReferralReward(address) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function contribute() payable",
  "function contribute(address referrer) payable",
  "function withdrawRefund()",
  "function claimPay()",
  "function claimPayAndDelegate(address delegatee)",
  "function claimReferralReward() returns (uint256 amount)",
  "function startCountdown()",
];

// Shard basket-pool ABI. `paymentToken` == address(0) means native ETH;
// otherwise deposits/bids are made in that ERC20 (approve first, then call
// deposit(amount) / offer(amount) with no msg.value).
export const SHARD_ABI = [
  "event Deposited(address indexed who, uint256 amount, uint256 refund)",
  "event Offered(address indexed bidder, uint256 amount, uint256 auctionEnd)",
  "event Bought(address indexed buyer, uint256 paid)",
  "function seller() view returns (address)",
  "function paymentToken() view returns (address)",
  "function nft() view returns (address)",
  "function tokenId() view returns (uint256)",
  "function nftCount() view returns (uint256)",
  "function getAssets() view returns (address[] addrs, uint256[] ids)",
  "function price() view returns (uint256)",
  "function minBidIncrement() view returns (uint256)",
  "function totalDeposited() view returns (uint256)",
  "function highestBid() view returns (uint256)",
  "function highestBidder() view returns (address)",
  "function auctionEnd() view returns (uint256)",
  "function saleProceeds() view returns (uint256)",
  "function listed() view returns (bool)",
  "function funded() view returns (bool)",
  "function auctionStarted() view returns (bool)",
  "function sold() view returns (bool)",
  "function shares(address account) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function lockedTokens(address account) view returns (uint256)",
  "function pendingReturns(address account) view returns (uint256)",
  "function getBid(address bidder) view returns (uint256 minBid, uint256 endTime)",
  "function list()",
  "function deposit(uint256 amount) payable",
  "function withdraw()",
  "function offer(uint256 amount) payable",
  "function buy(uint256 amount) payable",
  "function settle()",
  "function claim()",
  "function withdrawRefund()",
];

// Minimal ERC20 surface used to fund/bid Shard pools settled in a token.
export const ERC20_ABI = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
];

const readProvider = new JsonRpcProvider(READ_RPC_URL, MAINNET, {
  staticNetwork: true,
});

const shardReadProvider = new JsonRpcProvider(
  SHARD_RPC_URL,
  { chainId: SHARD_CHAIN_ID, name: SHARD_CHAIN_NAME },
  { staticNetwork: true },
);

export function getReadProvider() {
  return readProvider;
}

export function getReadContract() {
  return new Contract(PAY_ETH_DAO_ADDRESS, PAY_ETH_DAO_ABI, readProvider);
}

export function getShardReadProvider() {
  return shardReadProvider;
}

export function getShardReadContract() {
  if (!SHARD_ADDRESS_VALID) return null;
  return new Contract(SHARD_ADDRESS, SHARD_ABI, shardReadProvider);
}

// Read-only ERC20 handle on the Shard read network.
export function getErc20ReadContract(address) {
  return new Contract(address, ERC20_ABI, shardReadProvider);
}

export async function getBrowserProvider() {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error("Install an injected Ethereum wallet to interact with the sale.");
  }

  return new BrowserProvider(window.ethereum);
}

export async function buildWalletContract() {
  const provider = await getBrowserProvider();
  const signer = await provider.getSigner();
  const network = await provider.getNetwork();
  const account = await signer.getAddress();

  return {
    provider,
    signer,
    account,
    chainId: Number(network.chainId),
    contract: new Contract(PAY_ETH_DAO_ADDRESS, PAY_ETH_DAO_ABI, signer),
  };
}

export async function buildShardWalletContract() {
  if (!SHARD_ADDRESS_VALID) {
    throw new Error(
      "Shard pool address is not configured. Set VITE_SHARD_ADDRESS to the deployed contract address.",
    );
  }
  const provider = await getBrowserProvider();
  const signer = await provider.getSigner();
  const network = await provider.getNetwork();
  const account = await signer.getAddress();

  return {
    provider,
    signer,
    account,
    chainId: Number(network.chainId),
    contract: new Contract(SHARD_ADDRESS, SHARD_ABI, signer),
    erc20: (address) => new Contract(address, ERC20_ABI, signer),
  };
}

export async function switchWalletToEthereumMainnet() {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error("Install an injected Ethereum wallet to interact with the sale.");
  }

  const currentChainId = await window.ethereum.request({ method: "eth_chainId" });
  if (currentChainId === ETHEREUM_CHAIN_HEX) {
    return;
  }

  await window.ethereum.request({
    method: "wallet_switchEthereumChain",
    params: [{ chainId: ETHEREUM_CHAIN_HEX }],
  });
}

export async function switchWalletToShardNetwork() {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error("Install an injected Ethereum wallet to interact with Shard.");
  }

  const currentChainId = await window.ethereum.request({ method: "eth_chainId" });
  if (String(currentChainId).toLowerCase() === SHARD_CHAIN_HEX.toLowerCase()) {
    return;
  }

  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: SHARD_CHAIN_HEX }],
    });
  } catch (err) {
    if (err?.code !== 4902) throw err;
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: SHARD_CHAIN_HEX,
        chainName: SHARD_CHAIN_NAME,
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: [SHARD_RPC_URL],
        blockExplorerUrls: SHARD_EXPLORER_URL ? [SHARD_EXPLORER_URL] : undefined,
      }],
    });
  }
}

/* ----------------------- legacy Flip2x aliases ----------------------- */
// Kept so older imports keep resolving after the Shard rename.
export const FLIP2X_ADDRESS = SHARD_ADDRESS;
export const FLIP2X_CHAIN_ID = SHARD_CHAIN_ID;
export const FLIP2X_CHAIN_HEX = SHARD_CHAIN_HEX;
export const FLIP2X_CHAIN_NAME = SHARD_CHAIN_NAME;
export const FLIP2X_RPC_URL = SHARD_RPC_URL;
export const FLIP2X_EXPLORER_URL = SHARD_EXPLORER_URL;
export const FLIP2X_EXPLORER_ADDRESS_URL = SHARD_EXPLORER_ADDRESS_URL;
export const FLIP2X_ABI = SHARD_ABI;
export const getFlip2xReadProvider = getShardReadProvider;
export const getFlip2xReadContract = getShardReadContract;
export const buildFlip2xWalletContract = buildShardWalletContract;
export const switchWalletToFlip2xNetwork = switchWalletToShardNetwork;
