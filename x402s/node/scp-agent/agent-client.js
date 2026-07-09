const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ethers } = require("ethers");
const { hashChannelState, signChannelState, recoverChannelStateSigner, setDomainDefaults } = require("../scp-hub/state-signing");
const { HttpJsonClient } = require("../scp-common/http-client");
const { resolveAsset, resolveNetwork, resolveContract, resolveHubEndpointForNetwork, toCaip2, ASSETS } = require("../scp-common/networks");

const ZERO32 = "0x0000000000000000000000000000000000000000000000000000000000000000";
const ZERO_ADDRESS_LOWER = ethers.constants.AddressZero.toLowerCase();
const CAP_ASSET_SYMBOLS = ["eth", "usdc", "usdt"];
const DEFAULT_RPC_TIMEOUT_MS = 8000;
const RPC_PRESETS = {
  1: ["https://eth.llamarpc.com", "https://ethereum-rpc.publicnode.com"],
  8453: ["https://mainnet.base.org", "https://base-rpc.publicnode.com"],
  11155111: ["https://ethereum-sepolia-rpc.publicnode.com", "https://1rpc.io/sepolia"],
  84532: ["https://sepolia.base.org", "https://base-sepolia-rpc.publicnode.com"]
};

const CHANNEL_ABI = [
  "function openChannel(address participantB, address asset, uint256 amount, uint64 challengePeriodSec, uint64 channelExpiry, bytes32 salt, uint8 hubFlags) external payable returns (bytes32 channelId)",
  "function deposit(bytes32 channelId, uint256 amount) external payable",
  // NOTE: ChannelState members must be uint64 nonce/expiry to match
  // IX402StateChannel — a uint256 here changes the 4-byte selector and every
  // call reverts at dispatch (no matching function).
  "function cooperativeClose(tuple(bytes32 channelId, uint64 stateNonce, uint256 balA, uint256 balB, bytes32 locksRoot, uint64 stateExpiry, bytes32 contextHash) st, bytes sigA, bytes sigB) external",
  "function startClose(tuple(bytes32 channelId, uint64 stateNonce, uint256 balA, uint256 balB, bytes32 locksRoot, uint64 stateExpiry, bytes32 contextHash) st, bytes sigFromCounterparty) external",
  "function expiryClose(bytes32 channelId) external",
  "function rebalance(tuple(bytes32 channelId, uint64 stateNonce, uint256 balA, uint256 balB, bytes32 locksRoot, uint64 stateExpiry, bytes32 contextHash) state, bytes32 toChannelId, uint256 amount, bytes sigCounterparty) external",
  "function balance(bytes32 channelId) external view returns (tuple(uint256 totalBalance, uint256 balA, uint256 balB, uint64 latestNonce, bool isClosing))",
  "function getChannel(bytes32 channelId) external view returns (tuple(address participantA, address participantB, address asset, uint64 challengePeriodSec, uint64 channelExpiry, uint256 totalBalance, bool isClosing, uint64 closeDeadline, uint64 latestNonce, uint8 hubFlags))",
  "event ChannelOpened(bytes32 indexed channelId, address indexed participantA, address indexed participantB, address asset, uint64 challengePeriodSec, uint64 channelExpiry)",
  "event Deposited(bytes32 indexed channelId, address indexed sender, uint256 amount, uint256 newTotalBalance)",
  "event Rebalanced(bytes32 indexed fromChannelId, bytes32 indexed toChannelId, uint256 amount, uint256 fromNewTotal, uint256 toNewTotal)",
  "event ChannelClosed(bytes32 indexed channelId, uint256 stateNonce, uint256 payoutA, uint256 payoutB)"
];

const LEGACY_CHANNEL_ABI = [
  "function openChannel(address participantB, address asset, uint256 amount, uint64 challengePeriodSec, uint64 channelExpiry, bytes32 salt) external payable returns (bytes32 channelId)",
  "function getChannel(bytes32 channelId) external view returns (tuple(address participantA, address participantB, address asset, uint64 challengePeriodSec, uint64 channelExpiry, uint256 totalBalance, bool isClosing, uint64 closeDeadline, uint64 latestNonce))",
  "event ChannelOpened(bytes32 indexed channelId, address indexed participantA, address indexed participantB, address asset, uint64 challengePeriodSec, uint64 channelExpiry)"
];

const ERC20_ABI = [
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)"
];

function now() {
  return Math.floor(Date.now() / 1000);
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomBytes(10).toString("hex")}`;
}

function safeMkdir(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

function loadJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (e) {
    throw new Error(`cannot read agent state at ${filePath}: ${e.message}`);
  }
  if (raw.trim() === "") return fallback;
  // SECURITY / durability: absent is fine (fallback above), but a PRESENT-but
  // corrupt state file must fail CLOSED, not silently reset. A silent reset
  // would drop the channel registry and the watch sigA/sigB close-evidence, and
  // the very next persist() would overwrite the file with the empty fallback —
  // permanently stranding funds (you can't close a channel you've forgotten).
  // Refuse to start so the operator can restore the .bak saveJson keeps, or
  // repair the file. (Mirrors the hub storage `_parseDiskStrict` fix.)
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error(
      `agent state at ${filePath} is corrupt (${e.message}). Refusing to start so it is not overwritten. ` +
      `Restore ${filePath}.bak or repair the file, then retry.`
    );
  }
}

function saveJson(filePath, value) {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), "utf8");
  // Keep the last good copy as a recovery point before replacing it: a crash
  // mid-rename or a future corrupt read can fall back to .bak.
  if (fs.existsSync(filePath)) {
    try { fs.copyFileSync(filePath, `${filePath}.bak`); } catch (_e) { /* best-effort */ }
  }
  fs.renameSync(tmp, filePath);
}

function isUintString(value) {
  return /^[0-9]+$/.test(String(value || "").trim());
}

function normalizeAssetKey(rawKey) {
  const key = String(rawKey || "").trim().toLowerCase();
  if (!key) return null;
  return key;
}

function normalizeCapMap(input, label) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  for (const [rawKey, rawValue] of Object.entries(input)) {
    const key = normalizeAssetKey(rawKey);
    const value = String(rawValue || "").trim();
    if (!key || !value) continue;
    if (!isUintString(value)) {
      throw new Error(`${label}.${rawKey} must be a non-negative integer string`);
    }
    out[key] = value;
  }
  return out;
}

function parseCapMapString(raw, label) {
  const value = String(raw || "").trim();
  if (!value) return {};

  if (value.startsWith("{")) {
    let parsed;
    try {
      parsed = JSON.parse(value);
    } catch (_e) {
      throw new Error(`${label} must be valid JSON object`);
    }
    return normalizeCapMap(parsed, label);
  }

  const out = {};
  const pairs = value.split(",").map((x) => x.trim()).filter(Boolean);
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx <= 0 || idx === pair.length - 1) {
      throw new Error(`${label} entries must be key=value (example: eth=1000000,usdc=5000000)`);
    }
    const key = normalizeAssetKey(pair.slice(0, idx));
    const cap = String(pair.slice(idx + 1)).trim();
    if (!key || !isUintString(cap)) {
      throw new Error(`${label} invalid entry: ${pair}`);
    }
    out[key] = cap;
  }
  return out;
}

function envCapMap(prefix) {
  const out = {};
  for (const symbol of CAP_ASSET_SYMBOLS) {
    const v = process.env[`${prefix}_${symbol.toUpperCase()}`];
    if (!v) continue;
    const cap = String(v).trim();
    if (!isUintString(cap)) {
      throw new Error(`${prefix}_${symbol.toUpperCase()} must be a non-negative integer string`);
    }
    out[symbol] = cap;
  }
  const byAssetRaw = process.env[`${prefix}_BY_ASSET`];
  if (byAssetRaw) Object.assign(out, parseCapMapString(byAssetRaw, `${prefix}_BY_ASSET`));
  return out;
}

function parseChainId(network) {
  const raw = String(network || "").trim().toLowerCase();
  if (!raw) return null;
  if (raw.startsWith("eip155:")) {
    const chainId = Number(raw.split(":")[1]);
    return Number.isInteger(chainId) && chainId > 0 ? chainId : null;
  }
  if (/^\d+$/.test(raw)) {
    const chainId = Number(raw);
    return Number.isInteger(chainId) && chainId > 0 ? chainId : null;
  }
  try {
    return resolveNetwork(raw).chainId;
  } catch (_e) {
    return null;
  }
}

function normalizeNetworkLabel(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  return toCaip2(raw) || raw.toLowerCase();
}

function inferAssetSymbol(network, assetAddress) {
  const asset = String(assetAddress || "").trim().toLowerCase();
  if (!asset) return null;
  if (asset === ZERO_ADDRESS_LOWER) return "eth";

  const chainId = parseChainId(network);
  if (chainId) {
    for (const symbol of CAP_ASSET_SYMBOLS) {
      try {
        const known = resolveAsset(chainId, symbol);
        if (String(known.address || "").toLowerCase() === asset) return symbol;
      } catch (_e) {
        // symbol not configured on this chain
      }
    }
  }

  const matches = new Set();
  for (const item of Object.values(ASSETS || {})) {
    if (!item || !item.address) continue;
    if (String(item.address).toLowerCase() !== asset) continue;
    if (item.symbol) matches.add(String(item.symbol).toLowerCase());
  }
  if (matches.size === 1) return [...matches][0];
  return null;
}

function capKeysForOffer(offer) {
  const out = [];
  const assetAddress = normalizeAssetKey((offer || {}).asset);
  const symbol = inferAssetSymbol((offer || {}).network, (offer || {}).asset);
  if (symbol) out.push(symbol);
  if (assetAddress) out.push(assetAddress);
  return [...new Set(out)];
}

function offerDebitAmount(offer) {
  const fallback = String((offer || {}).maxAmountRequired || "0");
  if (!offer || offer.scheme !== "statechannel-hub-v1") return fallback;
  const ext = ((offer.extensions || {})["statechannel-hub-v1"] || {});
  const raw = String(((ext.stream || {}).amount ?? "") || "").trim();
  if (/^[0-9]+$/.test(raw)) return raw;
  return fallback;
}

function resolveOfferCap({ explicit, offer, byAsset, fallback }) {
  if (explicit !== undefined && explicit !== null && String(explicit).trim() !== "") {
    return String(explicit).trim();
  }
  for (const key of capKeysForOffer(offer)) {
    if (byAsset[key]) return byAsset[key];
  }
  return String(fallback || "");
}

function splitCsv(raw) {
  return String(raw || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

function uniqueStrings(items) {
  const out = [];
  const seen = new Set();
  for (const item of items) {
    const key = String(item || "").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

function shortErr(err) {
  if (!err) return "unknown";
  if (err.reason) return String(err.reason);
  if (err.error && err.error.message) return String(err.error.message);
  return String(err.message || err);
}

async function withTimeout(promise, timeoutMs, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function preferredAliasForChainId(chainId) {
  const preferred = {
    1: "mainnet",
    8453: "base",
    11155111: "sepolia",
    84532: "base-sepolia"
  };
  return preferred[chainId] || null;
}

class ScpAgentClient {
  constructor(options = {}) {
    if (!options.wallet && !options.privateKey) {
      throw new Error("AGENT_PRIVATE_KEY or wallet required. Never use hardcoded keys.");
    }
    this.wallet = options.wallet
      ? options.wallet
      : new ethers.Wallet(options.privateKey);
    this.networkAllowlist = (options.networkAllowlist || ["eip155:8453"])
      .map((item) => normalizeNetworkLabel(item))
      .filter(Boolean);
    this.assetAllowlist = (options.assetAllowlist || []).map((x) => x.toLowerCase());
    this.maxFeeDefault = options.maxFeeDefault || "5000";
    this.maxAmountDefault = options.maxAmountDefault || "5000000";
    this.maxFeeByAsset = {
      ...envCapMap("MAX_FEE"),
      ...normalizeCapMap(options.maxFeeByAsset, "maxFeeByAsset")
    };
    this.maxAmountByAsset = {
      ...envCapMap("MAX_AMOUNT"),
      ...normalizeCapMap(options.maxAmountByAsset, "maxAmountByAsset")
    };
    // SECURITY: devMode must be explicitly enabled. Previously it was implicitly
    // enabled when no privateKey was provided, which could silently create virtual
    // channels with fabricated balances — creating real hub liability (see audit Finding #1).
    this.devMode = options.devMode === true || process.env.DEV_MODE === "1";
    if (this.devMode && options.privateKey) {
      console.warn("[agent] WARNING: devMode is enabled WITH a real private key. Virtual channels may be created.");
    }
    if (!options.privateKey && !this.devMode) {
      console.warn("[agent] No privateKey provided and devMode is off. Set DEV_MODE=1 to use virtual channels.");
    }
    this.persistEnabled = options.persistEnabled !== false;
    this.http = new HttpJsonClient({
      timeoutMs: options.timeoutMs || 8000,
      maxSockets: options.maxSockets || 128
    });
    this.stateDir = options.stateDir || path.resolve(__dirname, "./state");
    safeMkdir(this.stateDir);
    this.stateFile = path.join(this.stateDir, "agent-state.json");
    this.state = loadJson(this.stateFile, {
      sessions: {},
      channels: {},
      payments: {},
      watch: {
        byChannelId: {}
      }
    });
    if (!this.state.sessions) this.state.sessions = {};
    if (!this.state.channels) this.state.channels = {};
    if (!this.state.payments) this.state.payments = {};
    if (!this.state.watch) this.state.watch = {};
    if (!this.state.watch.byChannelId) this.state.watch.byChannelId = {};

    // EIP-712 signing domain. signChannelState() uses a process-global default
    // taken from env at module load; the agent never set it, so a mismatch
    // (e.g. NETWORKS configured but the loader only read NETWORK → chainId
    // 31337, or CONTRACT_ADDRESS unset → AddressZero) silently produced
    // states the hub/contract reject. Pin it to the agent's primary network and
    // the canonical contract so signatures verify. Per-payment overrides use the
    // channel's own network (see channelDomain()).
    const primaryChainId = parseChainId(this.networkAllowlist[0]) || null;
    if (primaryChainId) {
      let contract = process.env.CONTRACT_ADDRESS;
      if (!contract) { try { contract = resolveContract(primaryChainId); } catch (_e) { /* fall back */ } }
      this._domainChainId = primaryChainId;
      this._domainContract = contract || ethers.constants.AddressZero;
      setDomainDefaults(this._domainChainId, this._domainContract);
    }

    // Per-channel serialization: nextChannelState() reads nonce/balA and
    // commitChannelState() writes them, with several awaits (quote/sign/issue)
    // in between. Two concurrent pays on the same channel would otherwise both
    // read nonce N and sign two *different* states at N+1 (equivocation on the
    // direct route; a wasted quote on the hub route). This lock serializes the
    // whole read→sign→commit span per channel key.
    this._channelLocks = new Map();
  }

  // Resolve the EIP-712 signing domain for a specific channel record. Falls back
  // to the agent's configured default when the channel carries no network.
  channelDomain(channel) {
    const chainId = channel ? parseChainId(channel.network) : null;
    if (!chainId) {
      return { chainId: this._domainChainId, contractAddress: this._domainContract };
    }
    let contract = this._domainContract;
    if (chainId !== this._domainChainId) {
      try { contract = resolveContract(chainId) || contract; } catch (_e) { /* keep default */ }
    }
    return { chainId, contractAddress: contract };
  }

  // Serialize `fn` against `key`. Each key runs a promise chain so overlapping
  // callers queue instead of racing on channel nonce/balance.
  async _withChannelLock(key, fn) {
    const prev = this._channelLocks.get(key) || Promise.resolve();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const next = prev.then(() => gate);
    this._channelLocks.set(key, next);
    try {
      await prev;
      return await fn();
    } finally {
      release();
      // If nobody queued behind us, the map still points at our node — drop it
      // so the lock map stays bounded to actively-contended channels.
      if (this._channelLocks.get(key) === next) this._channelLocks.delete(key);
    }
  }

  persist() {
    if (!this.persistEnabled) return;
    saveJson(this.stateFile, this.state);
  }

  existingHubChannel(hubEndpoint) {
    const channelKey = `hub:${hubEndpoint}`;
    const ch = this.state.channels[channelKey] || null;
    if (ch && !ch.endpoint) {
      ch.endpoint = hubEndpoint;
      this.persist();
    }
    return ch;
  }

  mergeWatchState(channel) {
    if (!channel || !channel.channelId) return channel;
    const watchEntry = (((this.state || {}).watch || {}).byChannelId || {})[channel.channelId];
    if (!watchEntry || !watchEntry.state) return channel;
    return {
      ...channel,
      nonce: Number(watchEntry.state.stateNonce),
      balA: String(watchEntry.state.balA),
      balB: String(watchEntry.state.balB)
    };
  }

  findUniqueChannelForCounterparty(counterparty, options = {}) {
    const participantB = String(counterparty || "").trim().toLowerCase();
    if (!participantB) return null;

    const asset = String(options.asset || "").trim().toLowerCase();
    const expectedNetwork = normalizeNetworkLabel(options.network);
    const uniqueByChannelId = new Map();

    for (const channel of Object.values(this.state.channels)) {
      if (!channel || !channel.channelId) continue;
      if (String(channel.status || "").toLowerCase() === "closed") continue;
      if (String(channel.participantB || "").trim().toLowerCase() !== participantB) continue;
      if (asset && String(channel.asset || "").trim().toLowerCase() !== asset) continue;

      const storedNetwork = normalizeNetworkLabel(channel.network);
      if (expectedNetwork && storedNetwork && storedNetwork !== expectedNetwork) continue;

      if (!uniqueByChannelId.has(channel.channelId)) {
        uniqueByChannelId.set(channel.channelId, this.mergeWatchState(channel));
      }
    }

    if (uniqueByChannelId.size !== 1) return null;
    return [...uniqueByChannelId.values()][0];
  }

  aliasHubChannel(hubEndpoint, channel) {
    if (!channel) return null;
    const channelKey = `hub:${hubEndpoint}`;
    const next = {
      ...this.mergeWatchState(channel),
      endpoint: hubEndpoint
    };
    const prev = this.state.channels[channelKey];
    this.state.channels[channelKey] = next;
    if (!prev || JSON.stringify(prev) !== JSON.stringify(next)) {
      this.persist();
    }
    return this.state.channels[channelKey];
  }

  async recoverHubChannel(hubEndpoint, options = {}) {
    const existing = this.existingHubChannel(hubEndpoint);
    if (existing) return existing;

    const hubInfo = options.hubInfo || await this.queryHubInfo(hubEndpoint).catch(() => null);
    const hubAddress = String((hubInfo || {}).address || "").trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(hubAddress)) return null;

    const recovered = this.findUniqueChannelForCounterparty(hubAddress, options);
    if (!recovered) return null;
    return this.aliasHubChannel(hubEndpoint, recovered);
  }

  channelForKey(channelKey) {
    if (!this.state.channels[channelKey]) {
      if (this.devMode) {
        this.state.channels[channelKey] = {
          channelId:
            "0x" + crypto.createHash("sha256").update(`${channelKey}:${this.wallet.address}`).digest("hex"),
          nonce: 0,
          balA: "100000000000",
          balB: "0",
          virtual: true
        };
        this.persist();
      } else {
        return null;
      }
    }
    return this.state.channels[channelKey];
  }

  channelForHub(hubEndpoint) {
    const existing = this.existingHubChannel(hubEndpoint);
    if (existing) return existing;

    const ch = this.channelForKey(`hub:${hubEndpoint}`);
    if (ch && !ch.endpoint) { ch.endpoint = hubEndpoint; this.persist(); }
    return ch;
  }

  channelForDirect(payeeAddress, endpoint) {
    const ch = this.channelForKey(`direct:${payeeAddress.toLowerCase()}`);
    if (ch && endpoint && !ch.endpoint) { ch.endpoint = endpoint; this.persist(); }
    return ch;
  }

  existingDirectChannel(payeeAddress) {
    return this.state.channels[`direct:${payeeAddress.toLowerCase()}`] || null;
  }

  async queryHubInfo(hubEndpoint) {
    const res = await this.http.request("GET", `${hubEndpoint}/.well-known/x402`);
    if (res.statusCode !== 200) return null;
    return res.body;
  }

  computeFee(amount, feePolicy) {
    // feePolicy comes from the hub's /.well-known/x402 and is fully attacker-
    // controlled. Raw BigInt() on a non-integer (e.g. "1.5") throws SyntaxError;
    // if that escapes into a Promise.all over several offers, one hostile hub
    // denies payment across all of them. Validate to a clean Error instead so
    // the caller can drop just that offer.
    const fp = feePolicy || {};
    const toUint = (v, field) => {
      const s = String(v == null ? "0" : v).trim();
      if (!/^[0-9]+$/.test(s)) {
        throw new Error(`invalid hub feePolicy.${field}: ${JSON.stringify(v)}`);
      }
      return BigInt(s);
    };
    if (!/^[0-9]+$/.test(String(amount).trim())) {
      throw new Error(`invalid amount for fee: ${JSON.stringify(amount)}`);
    }
    const base = toUint(fp.base, "base");
    const bps = toUint(fp.bps, "bps");
    const gas = toUint(fp.gasSurcharge, "gasSurcharge");
    return base + (BigInt(amount) * bps / 10000n) + gas;
  }

  formatSetupHint(hubInfo, amount) {
    const fee = this.computeFee(amount, hubInfo.feePolicy);
    const perPayment = BigInt(amount) + fee;
    const for100 = perPayment * 100n;
    const for1000 = perPayment * 1000n;
    const lines = [
      `No channel open with hub ${hubInfo.hubName || hubInfo.address}.`,
      ``,
      `Hub:     ${hubInfo.address}`,
      `Fee:     base=${hubInfo.feePolicy.base} + ${hubInfo.feePolicy.bps}bps + gas=${hubInfo.feePolicy.gasSurcharge}`,
      `Assets:  ${(hubInfo.supportedAssets || []).join(", ")}`,
      ``,
      `Per payment: ${amount} + ${fee} fee = ${perPayment}`,
      `  100 payments ≈ ${for100}`,
      `  1000 payments ≈ ${for1000}`,
      ``,
      `Open a channel:`,
      `  npm run scp:channel:open -- ${hubInfo.address} base usdc <amount>`
    ];
    return lines.join("\n");
  }

  nextChannelState(channelKey, totalDebit, contextHash, suggestedNonce) {
    const ch = this.channelForKey(channelKey);
    const debit = BigInt(totalDebit);
    const balA = BigInt(ch.balA);
    const balB = BigInt(ch.balB);
    if (debit > balA) {
      throw new Error(
        `Insufficient channel balance: need ${debit} but have ${balA}. ` +
        `Top up with: npm run scp:channel:fund -- ${ch.channelId} <amount>`
      );
    }

    // The hub's quote advertises the nonce the next state must carry
    // (`nextStateNonce`). It can jump past our local counter when the hub has
    // signed close states on this channel (burned nonces). Accept a bounded
    // forward jump — nonces only order states, balances are what we verify —
    // but never let a hostile hub exhaust the uint64 nonce space or rewind us.
    let nextNonce = Number(ch.nonce) + 1;
    const sn = Number(suggestedNonce);
    if (Number.isSafeInteger(sn) && sn > nextNonce && sn - nextNonce <= 1_000_000) {
      nextNonce = sn;
    }
    const nextBalA = (balA - debit).toString();
    const nextBalB = (balB + debit).toString();
    return {
      channelId: ch.channelId,
      stateNonce: nextNonce,
      balA: nextBalA,
      balB: nextBalB,
      locksRoot: ZERO32,
      stateExpiry: now() + 120,
      contextHash
    };
  }

  commitChannelState(channelKey, state) {
    const ch = this.channelForKey(channelKey);
    if (!ch) throw new Error(`Channel ${channelKey} not found`);
    if (String(ch.channelId).toLowerCase() !== String(state.channelId).toLowerCase()) {
      throw new Error("channel state channelId mismatch");
    }
    // The committed state may jump past nonce+1 when the hub burned nonces via
    // close states (see nextChannelState) — only non-increasing commits are
    // corrupt.
    if (Number(state.stateNonce) <= Number(ch.nonce)) {
      throw new Error(`channel nonce regression (have ${ch.nonce}, got ${state.stateNonce})`);
    }
    ch.nonce = Number(state.stateNonce);
    ch.balA = String(state.balA);
    ch.balB = String(state.balB);
  }

  async discoverOffers(resourceUrl, method = "GET") {
    const parseOffers = (res) => (res.body.accepts || []).filter((offer) => {
      const offerNetwork = normalizeNetworkLabel(offer.network);
      if (!offerNetwork || !this.networkAllowlist.includes(offerNetwork)) return false;
      // offer.asset may be absent on a malformed/hostile offer — guard before
      // .toLowerCase() so one bad offer can't throw and abort discovery.
      if (this.assetAllowlist.length > 0 && !this.assetAllowlist.includes(String(offer.asset || "").toLowerCase())) return false;
      return offer.scheme === "statechannel-hub-v1" || offer.scheme === "statechannel-direct-v1";
    });

    const directRes = await this.http.request(method, resourceUrl);
    if (directRes.statusCode === 402 || directRes.statusCode === 200) {
      if (directRes.body && Array.isArray(directRes.body.accepts)) {
        const directOffers = parseOffers(directRes);
        if (directOffers.length > 0) return directOffers;
      } else if (directRes.statusCode === 402) {
        throw new Error("payee returned 402 without accepts[] offers");
      }
    } else {
      throw new Error(`expected 402, got ${directRes.statusCode}`);
    }

    const base = resourceUrl.replace(/\/[^/]*$/, "");
    const payUrl = `${base}/pay`;
    try {
      const payRes = await this.http.request("GET", payUrl);
      if (payRes.body && Array.isArray(payRes.body.accepts)) {
        return parseOffers(payRes);
      }
    } catch (_e) {
      // Ignore /pay parse/network errors and rely on direct 402 offers.
    }
    return [];
  }

  buildContextHash(data) {
    const canonical = JSON.stringify(data, Object.keys(data).sort());
    return ethers.utils.keccak256(ethers.utils.toUtf8Bytes(canonical));
  }

  filterOffersByOptions(offers, options = {}) {
    let filtered = offers;
    if (options.network) {
      const requestedNetwork = normalizeNetworkLabel(options.network);
      if (requestedNetwork) {
        filtered = filtered.filter((o) => normalizeNetworkLabel(o.network) === requestedNetwork);
      }
    }
    if (options.asset) {
      const wantAsset = String(options.asset).toLowerCase();
      filtered = filtered.filter((o) => String(o.asset || "").toLowerCase() === wantAsset);
    }
    return filtered;
  }

  computeHubFundingPlan(offer, options = {}, hubInfo = null) {
    const amount = BigInt(offerDebitAmount(offer));
    const fee = hubInfo ? this.computeFee(amount, hubInfo.feePolicy) : 0n;
    const perPaymentDebit = amount + fee;

    const rawTopup = options.topupPayments !== undefined
      ? String(options.topupPayments)
      : String(process.env.AUTO_402_TOPUP_PAYMENTS || "1");
    const topupPayments = isUintString(rawTopup) && BigInt(rawTopup) > 0n ? BigInt(rawTopup) : 1n;

    let targetBalance = perPaymentDebit * topupPayments;
    if (options.targetBalance !== undefined && options.targetBalance !== null && String(options.targetBalance).trim()) {
      const rawTarget = String(options.targetBalance).trim();
      if (isUintString(rawTarget)) {
        targetBalance = BigInt(rawTarget);
      }
    }
    if (targetBalance < perPaymentDebit) targetBalance = perPaymentDebit;
    return { amount, fee, perPaymentDebit, targetBalance };
  }

  getRpcCandidatesForOffer(offer, options = {}) {
    const chainId = parseChainId(offer.network);
    if (!chainId) return { chainId: null, rpcCandidates: [] };

    let defaultRpc = "";
    const alias = preferredAliasForChainId(chainId);
    if (alias) {
      try {
        defaultRpc = resolveNetwork(alias).rpc || "";
      } catch (_e) {
        defaultRpc = "";
      }
    }

    const rpcCandidates = uniqueStrings([
      ...splitCsv(options.rpcUrl),
      ...splitCsv(options.rpcUrls),
      ...splitCsv(process.env.RPC_URL),
      ...splitCsv(process.env.RPC_URLS),
      ...(RPC_PRESETS[chainId] || []),
      defaultRpc
    ]);
    return { chainId, rpcCandidates };
  }

  async selectResponsiveRpcForChain(chainId, rpcCandidates, timeoutMs) {
    for (const rpcUrl of rpcCandidates) {
      const provider = new ethers.providers.JsonRpcProvider(
        { url: rpcUrl, timeout: timeoutMs },
        chainId
      );
      try {
        const net = await withTimeout(provider.getNetwork(), timeoutMs, `RPC network check ${rpcUrl}`);
        if (Number(net.chainId) !== Number(chainId)) continue;
        await withTimeout(provider.getBlockNumber(), timeoutMs, `RPC block check ${rpcUrl}`);
        return { rpcUrl, provider };
      } catch (_e) {
        // Try next candidate
      }
    }
    return null;
  }

  async assessHubOfferAffordability(offer, options = {}) {
    const ext = (offer.extensions || {})["statechannel-hub-v1"] || {};
    const hubEndpoint = ext.hubEndpoint;
    if (!hubEndpoint) {
      return { offer, affordable: false, reason: "missing hubEndpoint" };
    }

    const hubInfo = await this.queryHubInfo(hubEndpoint).catch(() => null);
    const ch = await this.recoverHubChannel(hubEndpoint, {
      hubInfo,
      asset: offer.asset,
      network: offer.network
    });
    const currentBal = ch ? BigInt(ch.balA || "0") : 0n;
    let plan;
    try {
      // computeFee (inside) validates the hub-controlled feePolicy and throws on
      // a malformed one. Contain it here so a single hostile hub only fails its
      // own offer instead of rejecting the whole Promise.all in the prefilter.
      plan = this.computeHubFundingPlan(offer, options, hubInfo);
    } catch (err) {
      return { offer, affordable: false, reason: shortErr(err), hubEndpoint };
    }
    const additionalFunding = plan.targetBalance > currentBal ? plan.targetBalance - currentBal : 0n;
    if (additionalFunding === 0n) {
      return {
        offer,
        affordable: true,
        reason: "channel already sufficiently funded",
        additionalFunding: "0",
        hubEndpoint
      };
    }

    const { chainId, rpcCandidates } = this.getRpcCandidatesForOffer(offer, options);
    if (!chainId) {
      return { offer, affordable: false, reason: `unknown chain from offer network ${offer.network}`, hubEndpoint };
    }
    if (!rpcCandidates.length) {
      return { offer, affordable: false, reason: `no RPC candidates for chain ${chainId}`, hubEndpoint };
    }

    const timeoutMs = options.rpcTimeoutMs || DEFAULT_RPC_TIMEOUT_MS;
    const rpc = await this.selectResponsiveRpcForChain(chainId, rpcCandidates, timeoutMs);
    if (!rpc) {
      return { offer, affordable: false, reason: `no responsive RPC for chain ${chainId}`, hubEndpoint };
    }

    try {
      let walletBalance;
      const asset = String(offer.asset || "").toLowerCase();
      if (asset === ZERO_ADDRESS_LOWER) {
        walletBalance = (await withTimeout(
          rpc.provider.getBalance(this.wallet.address),
          timeoutMs,
          "native balance check"
        )).toBigInt();
      } else {
        const token = new ethers.Contract(offer.asset, ["function balanceOf(address owner) view returns (uint256)"], rpc.provider);
        walletBalance = (await withTimeout(
          token.balanceOf(this.wallet.address),
          timeoutMs,
          "erc20 balance check"
        )).toBigInt();
      }

      return {
        offer,
        affordable: walletBalance >= additionalFunding,
        reason: walletBalance >= additionalFunding
          ? "wallet balance is sufficient"
          : `insufficient wallet balance (need ${additionalFunding}, have ${walletBalance})`,
        additionalFunding: additionalFunding.toString(),
        walletBalance: walletBalance.toString(),
        hubEndpoint
      };
    } catch (err) {
      return { offer, affordable: false, reason: shortErr(err), hubEndpoint };
    }
  }

  async prefilterHubOffersByAffordability(offers, route, options = {}) {
    if (route === "direct") return offers;
    const filteredByUser = this.filterOffersByOptions(offers, options);
    const hubOffers = filteredByUser.filter((o) => o.scheme === "statechannel-hub-v1");
    if (hubOffers.length < 2) return offers;

    const hasAnyHubChannel = hubOffers.some((o) => {
      const endpoint = ((o.extensions || {})["statechannel-hub-v1"] || {}).hubEndpoint;
      return endpoint && this.state.channels[`hub:${endpoint}`];
    });
    if (hasAnyHubChannel) return offers;

    const checks = await Promise.all(hubOffers.map((offer) => this.assessHubOfferAffordability(offer, options)));
    const affordableHubOffers = checks.filter((x) => x.affordable).map((x) => x.offer);
    if (affordableHubOffers.length > 0) {
      const affordableEndpoints = new Set(
        affordableHubOffers.map((o) => ((o.extensions || {})["statechannel-hub-v1"] || {}).hubEndpoint)
      );
      return offers.filter((offer) => {
        if (offer.scheme !== "statechannel-hub-v1") return true;
        const endpoint = ((offer.extensions || {})["statechannel-hub-v1"] || {}).hubEndpoint;
        return endpoint && affordableEndpoints.has(endpoint);
      });
    }

    const directOffers = filteredByUser.filter((o) => o.scheme === "statechannel-direct-v1");
    if (route === "hub" || directOffers.length === 0) {
      const reason = checks.map((x) => x.reason).filter(Boolean)[0] || "wallet balance too low";
      throw new Error(`No affordable hub offers found (${reason})`);
    }
    return offers.filter((offer) => offer.scheme !== "statechannel-hub-v1");
  }

  async chooseOfferSmart(offers, route, options = {}) {
    const pool = await this.prefilterHubOffersByAffordability(offers, route, options);
    return this.chooseOffer(pool, route, options);
  }

  chooseOffer(offers, route, options = {}) {
    let filtered = this.filterOffersByOptions(offers, options);
    const hubs = filtered.filter((o) => o.scheme === "statechannel-hub-v1");
    const directs = filtered.filter((o) => o.scheme === "statechannel-direct-v1");

    const offerAmount = (o) => {
      try { return BigInt(offerDebitAmount(o)); } catch (_e) { return 0n; }
    };

    const rankHub = (o) => {
      const ext = (o.extensions || {})["statechannel-hub-v1"] || {};
      const endpoint = ext.hubEndpoint;
      if (!endpoint) return 0;
      const ch = this.state.channels[`hub:${endpoint}`];
      if (!ch) return 0;
      try {
        return BigInt(ch.balA || "0") >= offerAmount(o) ? 2 : 1;
      } catch (_e) {
        return 1;
      }
    };

    const rankDirect = (o) => {
      const ext = (o.extensions || {})["statechannel-direct-v1"] || {};
      const payee = ext.payeeAddress;
      if (!payee) return 0;
      const ch = this.state.channels[`direct:${payee.toLowerCase()}`];
      if (!ch) return 0;
      try {
        return BigInt(ch.balA || "0") >= offerAmount(o) ? 2 : 1;
      } catch (_e) {
        return 1;
      }
    };

    const pickBest = (list, rankFn) => {
      if (!list.length) return undefined;
      const scored = list.map((offer, idx) => ({ offer, idx, rank: rankFn(offer), amount: offerAmount(offer) }));
      scored.sort((a, b) => {
        if (a.rank !== b.rank) return b.rank - a.rank;
        if (a.amount !== b.amount) return a.amount < b.amount ? -1 : 1;
        return a.idx - b.idx;
      });
      return scored[0].offer;
    };

    if (route === "hub") return pickBest(hubs, rankHub);
    if (route === "direct") return pickBest(directs, rankDirect);
    if (route === "auto") {
      const d = pickBest(directs, rankDirect);
      if (d && rankDirect(d) >= 2) return d;
      const h = pickBest(hubs, rankHub);
      return h || d;
    }
    return pickBest(hubs, rankHub) || pickBest(directs, rankDirect);
  }

  resolveHttpCallOptions(options = {}) {
    const method = String(options.method || "GET").toUpperCase();
    const requestHeaders = options.requestHeaders || {};
    const requestBody =
      options.requestBody !== undefined ? options.requestBody : options.body !== undefined ? options.body : null;
    return { method, requestHeaders, requestBody };
  }

  enforceMaxAmount(amount, offer, options = {}) {
    const maxAmount = resolveOfferCap({
      explicit: options.maxAmount,
      offer,
      byAsset: this.maxAmountByAsset,
      fallback: this.maxAmountDefault
    });
    if (BigInt(amount) > BigInt(maxAmount)) {
      throw new Error(`amount exceeds maxAmount policy (${amount} > ${maxAmount})`);
    }
    return maxAmount;
  }

  async ensureHubChannel(hubEndpoint, amount, options = {}) {
    let ch = this.existingHubChannel(hubEndpoint);
    const hubInfo = ch ? null : await this.queryHubInfo(hubEndpoint).catch(() => null);
    if (!ch) {
      ch = await this.recoverHubChannel(hubEndpoint, {
        ...options,
        hubInfo
      });
    }
    if (!ch && this.devMode) {
      ch = this.channelForHub(hubEndpoint);
    }
    if (ch) {
      // SECURITY: refuse to pay via hub with a virtual channel — the hub will
      // reject it anyway after Finding #1 fix, but fail early with a clear error.
      if (ch.virtual) {
        throw new Error(
          "Cannot pay via hub with a virtual channel (devMode). " +
          "Open a real on-chain channel first: npm run scp:channel:open -- <hubAddress> <deposit>"
        );
      }
      return ch;
    }
    if (hubInfo) throw new Error(this.formatSetupHint(hubInfo, amount));
    throw new Error(`No channel open with hub at ${hubEndpoint}. Open one with: npm run scp:channel:open -- <hubAddress> <deposit>`);
  }

  // Reject a hub quote that does not honor the amount/maxFee the caller agreed
  // to. Throws a descriptive Error on any violation; returns silently when the
  // quote is safe to sign. Kept pure/synchronous so it is easy to unit-test.
  assertQuoteWithinCaps(quoteBody, quoteReq) {
    const q = quoteBody || {};
    let reqAmount, reqMaxFee, quotedFee, quotedDebit, quotedAmount;
    try {
      reqAmount = BigInt(quoteReq.amount);
      reqMaxFee = BigInt(quoteReq.maxFee);
      quotedFee = BigInt(q.fee);
      quotedDebit = BigInt(q.totalDebit);
      // ticketDraft.amount is what the hub will actually charge the payee; fall
      // back to the requested amount only if the hub omitted it (older hubs).
      quotedAmount = BigInt(q.ticketDraft && q.ticketDraft.amount != null ? q.ticketDraft.amount : reqAmount);
    } catch (_e) {
      throw new Error("quote rejected: hub returned a non-numeric fee/totalDebit/amount");
    }
    if (quotedAmount !== reqAmount) {
      throw new Error(`quote rejected: hub changed amount to ${quotedAmount} (requested ${reqAmount})`);
    }
    if (quotedFee < 0n || quotedFee > reqMaxFee) {
      throw new Error(`quote rejected: fee ${quotedFee} exceeds maxFee ${reqMaxFee}`);
    }
    if (quotedDebit !== reqAmount + quotedFee) {
      throw new Error(`quote rejected: totalDebit ${quotedDebit} != amount ${reqAmount} + fee ${quotedFee}`);
    }
  }

  async quoteAndIssueHubTicket(hubEndpoint, contextHash, quoteReq) {
    const quote = await this.http.request("POST", `${hubEndpoint}/v1/tickets/quote`, quoteReq);
    if (quote.statusCode !== 200) {
      throw new Error(`quote failed: ${quote.statusCode} ${JSON.stringify(quote.body)}`);
    }

    // FUND SAFETY: the hub returns the quote it wants us to sign, and the very
    // next step signs `totalDebit` into a channel state that moves that amount
    // to the hub. The only downstream guard is `debit > balA`, so without this
    // check a malicious/compromised hub could return a totalDebit up to the
    // entire channel balance and we would sign it blindly — draining the channel
    // in a single payment. Enforce the caps the caller already agreed to:
    // amount unchanged, fee within maxFee, and totalDebit == amount + fee.
    this.assertQuoteWithinCaps(quote.body, quoteReq);

    const channelKey = `hub:${hubEndpoint}`;
    const chRec = this.channelForKey(channelKey);
    const domain = this.channelDomain(chRec);
    // The hub's on-chain counterparty for this channel, if we know it. The
    // channelAck.sigB must recover to THIS address to be usable on-chain — not
    // merely to the hub-declared ticketDraft.hub (which the same hub controls).
    const knownCounterparty = String((chRec && chRec.participantB) || "").toLowerCase();

    // Serialize the read→sign→commit span: concurrent pays on the same channel
    // must not both read nonce N and sign two different states at N+1.
    return this._withChannelLock(channelKey, async () => {
      const state = this.nextChannelState(
        channelKey, quote.body.totalDebit, contextHash, quote.body.nextStateNonce
      );
      const sigA = await signChannelState(state, this.wallet, domain);
      const issueReq = { quote: quote.body, channelState: state, sigA };
      const issued = await this.http.request("POST", `${hubEndpoint}/v1/tickets/issue`, issueReq);
      if (issued.statusCode !== 200) {
        throw new Error(`issue failed: ${issued.statusCode} ${JSON.stringify(issued.body)}`);
      }

      const issuedTicket = { ...issued.body };
      const channelAck = issuedTicket.channelAck || {};
      delete issuedTicket.channelAck;
      if (!channelAck || !channelAck.sigB) {
        throw new Error("issue failed: missing channelAck.sigB");
      }
      if (Number(channelAck.stateNonce) !== Number(state.stateNonce)) {
        throw new Error(
          `issue failed: channelAck nonce mismatch (${channelAck.stateNonce} != ${state.stateNonce})`
        );
      }
      const localStateHash = hashChannelState(state, domain);
      if (String(channelAck.stateHash || "").toLowerCase() !== localStateHash.toLowerCase()) {
        throw new Error("issue failed: channelAck stateHash mismatch");
      }
      let recoveredHub;
      try {
        recoveredHub = recoverChannelStateSigner(state, channelAck.sigB, domain);
      } catch (_e) {
        throw new Error("issue failed: invalid hub signature on channelAck");
      }
      // Prefer the on-chain counterparty; fall back to the hub-declared signer
      // only when we don't yet know participantB (e.g. a freshly recovered
      // channel). A sigB that isn't from participantB is worthless on-chain.
      const expectedHub = (knownCounterparty || String(quote.body.ticketDraft?.hub || issuedTicket.hub || "").toLowerCase());
      if (!expectedHub) {
        throw new Error("issue failed: missing expected hub signer");
      }
      if (recoveredHub.toLowerCase() !== expectedHub) {
        throw new Error(
          `issue failed: channelAck signer mismatch (${recoveredHub} != ${expectedHub})`
        );
      }
      this.commitChannelState(channelKey, state);
      this.persist();
      return {
        quote: quote.body,
        state,
        stateHash: localStateHash,
        sigA,
        issuedTicket,
        channelAck
      };
    });
  }

  async sendPaidRequest({ method, targetUrl, requestBody, requestHeaders, paymentPayload, rejectionPrefix }) {
    const paid = await this.http.request(
      method,
      targetUrl,
      method === "GET" || method === "HEAD" ? null : requestBody,
      {
        ...requestHeaders,
        "PAYMENT-SIGNATURE": JSON.stringify(paymentPayload)
      }
    );
    if (paid.statusCode !== 200) {
      throw new Error(`${rejectionPrefix}: ${paid.statusCode} ${JSON.stringify(paid.body)}`);
    }
    return paid.body;
  }

  persistHubPayment(paymentId, payment, state, sigA, sigB) {
    this.state.payments[paymentId] = {
      paidAt: now(),
      route: "hub",
      ...payment
    };
    this.state.watch.byChannelId[state.channelId] = {
      role: "agent",
      state,
      sigA,
      sigB: sigB || null,
      updatedAt: now()
    };
    this.persist();
  }

  persistDirectPayment(paymentId, payment) {
    this.state.payments[paymentId] = {
      paidAt: now(),
      route: "direct",
      ...payment
    };
    this.persist();
  }

  async payViaHub(resourceUrl, offer, options = {}) {
    const ext = offer.extensions["statechannel-hub-v1"];
    const hubEndpoint = ext.hubEndpoint;
    const invoiceId = ext.invoiceId || randomId("inv");
    const paymentId = options.paymentId || randomId("pay");
    const { method, requestHeaders, requestBody } = this.resolveHttpCallOptions(options);

    const amount = offerDebitAmount(offer);
    const maxFee = resolveOfferCap({
      explicit: options.maxFee,
      offer,
      byAsset: this.maxFeeByAsset,
      fallback: this.maxFeeDefault
    });
    this.enforceMaxAmount(amount, offer, options);
    await this.ensureHubChannel(hubEndpoint, amount, {
      asset: offer.asset,
      network: offer.network
    });

    const contextHash = this.buildContextHash({
      payee: ext.payeeAddress || offer.payTo,
      resource: offer.resource || resourceUrl,
      method,
      invoiceId,
      paymentId,
      amount,
      asset: offer.asset
    });

    const quoteReq = {
      invoiceId,
      paymentId,
      channelId: this.channelForHub(hubEndpoint).channelId,
      payee: ext.payeeAddress,
      asset: offer.asset,
      amount,
      maxFee,
      quoteExpiry: now() + 120,
      contextHash
    };
    const issuedBundle = await this.quoteAndIssueHubTicket(hubEndpoint, contextHash, quoteReq);

    const paymentPayload = {
      scheme: "statechannel-hub-v1",
      paymentId,
      invoiceId,
      ticket: issuedBundle.issuedTicket,
      channelProof: {
        channelId: issuedBundle.state.channelId,
        stateNonce: issuedBundle.state.stateNonce,
        stateHash: issuedBundle.stateHash,
        sigA: issuedBundle.sigA,
        channelState: issuedBundle.state
      }
    };

    const targetUrl = offer.resource || resourceUrl;
    const response = await this.sendPaidRequest({
      method,
      targetUrl,
      requestBody,
      requestHeaders,
      paymentPayload,
      rejectionPrefix: "payee rejected payment"
    });

    this.persistHubPayment(
      paymentId,
      {
      resourceUrl: targetUrl,
      invoiceId,
      ticketId: issuedBundle.issuedTicket.ticketId,
      amount,
      payee: ext.payeeAddress || offer.payTo,
      receipt: response.receipt
      },
      issuedBundle.state,
      issuedBundle.sigA,
      issuedBundle.channelAck.sigB
    );

    return {
      offer,
      route: "hub",
      quote: issuedBundle.quote,
      ticket: issuedBundle.issuedTicket,
      response
    };
  }

  async payViaDirect(resourceUrl, offer, options = {}) {
    const ext = offer.extensions["statechannel-direct-v1"];
    const invoiceId = ext.invoiceId || randomId("inv");
    const paymentId = options.paymentId || randomId("pay");
    const { method, requestHeaders, requestBody } = this.resolveHttpCallOptions(options);
    const amount = offerDebitAmount(offer);
    this.enforceMaxAmount(amount, offer, options);

    const ch = this.channelForDirect(ext.payeeAddress, resourceUrl);
    if (!ch) {
      throw new Error(
        `No direct channel open with ${ext.payeeAddress}.\n` +
        `Open one with: npm run scp:channel:open -- ${ext.payeeAddress} <deposit>`
      );
    }

    const contextHash = this.buildContextHash({
      payee: ext.payeeAddress,
      resource: offer.resource || resourceUrl,
      method,
      invoiceId,
      paymentId,
      amount,
      asset: offer.asset
    });

    const directKey = `direct:${ext.payeeAddress.toLowerCase()}`;
    const domain = this.channelDomain(ch);
    const targetUrl = offer.resource || resourceUrl;
    // Serialize read→sign→commit: two concurrent direct pays on this channel
    // must not both sign a state at the same nonce (equivocation → the payee can
    // pick whichever state favors it at settlement).
    return this._withChannelLock(directKey, async () => {
      const state = this.nextChannelState(directKey, amount, contextHash);
      const sigA = await signChannelState(state, this.wallet, domain);
      const paymentPayload = {
        scheme: "statechannel-direct-v1",
        paymentId,
        invoiceId,
        direct: {
          payer: this.wallet.address,
          payee: ext.payeeAddress,
          asset: offer.asset,
          amount,
          expiry: now() + 120,
          invoiceId,
          paymentId,
          channelState: state,
          sigA
        }
      };

      // Commit + persist the nonce BEFORE handing the signed state to the payee
      // (mirrors the hub route at commitChannelState/persist above). The direct
      // route has no hub intermediary and no nextStateNonce self-heal: if the
      // send is rejected — or the process dies after the payee already received
      // the state in the request header — we must NEVER reuse this nonce. A
      // second, differently-balanced signed state at the same nonce is
      // equivocation the payee can exploit (finalize the larger balB, deliver
      // the smaller). A nonce hole on failure is harmless; reuse is not.
      this.commitChannelState(directKey, state);
      this.persist();
      const response = await this.sendPaidRequest({
        method,
        targetUrl,
        requestBody,
        requestHeaders,
        paymentPayload,
        rejectionPrefix: "payee rejected direct payment"
      });

      this.persistDirectPayment(paymentId, {
        resourceUrl: targetUrl,
        invoiceId,
        amount,
        payee: ext.payeeAddress,
        receipt: response.receipt
      });
      return {
        offer,
        route: "direct",
        response
      };
    });
  }

  async payAddress(payeeAddress, amount, options = {}) {
    const hubEndpoint = options.hubEndpoint || resolveHubEndpointForNetwork(options.network || this.networkAllowlist[0]);
    const asset = options.asset || "0x833589fCD6eDb6E08f4c7C32D4f71b54bDa02913";
    const invoiceId = options.invoiceId || randomId("inv");
    const paymentId = options.paymentId || randomId("pay");
    const capOffer = { network: options.network || this.networkAllowlist[0], asset };
    const maxFee = resolveOfferCap({
      explicit: options.maxFee,
      offer: capOffer,
      byAsset: this.maxFeeByAsset,
      fallback: this.maxFeeDefault
    });
    this.enforceMaxAmount(amount, capOffer, options);
    await this.ensureHubChannel(hubEndpoint, amount, {
      asset,
      network: options.network || this.networkAllowlist[0]
    });

    const contextHash = this.buildContextHash({
      payee: payeeAddress,
      method: "transfer",
      invoiceId,
      paymentId,
      amount,
      asset
    });

    const quoteReq = {
      invoiceId,
      paymentId,
      channelId: this.channelForHub(hubEndpoint).channelId,
      payee: payeeAddress,
      asset,
      amount,
      maxFee,
      quoteExpiry: now() + 120,
      contextHash
    };
    const issuedBundle = await this.quoteAndIssueHubTicket(hubEndpoint, contextHash, quoteReq);
    this.persistHubPayment(
      paymentId,
      {
        payee: payeeAddress,
        invoiceId,
        ticketId: issuedBundle.issuedTicket.ticketId,
        amount
      },
      issuedBundle.state,
      issuedBundle.sigA,
      issuedBundle.channelAck.sigB
    );

    return {
      route: "hub",
      payee: payeeAddress,
      amount,
      fee: issuedBundle.quote.fee,
      ticket: issuedBundle.issuedTicket,
      quote: issuedBundle.quote
    };
  }

  async payResource(resourceUrl, options = {}) {
    const offers = await this.discoverOffers(resourceUrl, options.method || "GET");
    if (offers.length === 0) {
      throw new Error("No compatible payment offers from payee.");
    }
    const routes = offers.map((o) => o.scheme.replace("statechannel-", "").replace("-v1", ""));
    const route = options.route || "hub";
    const offer = await this.chooseOfferSmart(offers, route, options);
    if (!offer) {
      throw new Error(
        `Payee does not offer "${route}" route.\n` +
        `Available: ${routes.join(", ")}\n` +
        `Try: agent:pay ${resourceUrl} ${routes[0]}`
      );
    }
    if (offer.scheme === "statechannel-direct-v1") {
      return this.payViaDirect(resourceUrl, offer, options);
    }
    return this.payViaHub(resourceUrl, offer, options);
  }

  async callApi(resourceUrl, options = {}) {
    const result = await this.payResource(resourceUrl, options);
    return result.response;
  }

  // --- On-chain channel operations ---

  getContract(rpcUrl, contractAddress) {
    if (!rpcUrl) throw new Error("RPC_URL required for on-chain operations");
    if (!contractAddress) throw new Error("CONTRACT_ADDRESS required");
    const provider = new ethers.providers.JsonRpcProvider(rpcUrl);
    const signer = this.wallet.connect(provider);
    return new ethers.Contract(contractAddress, CHANNEL_ABI, signer);
  }

  getLegacyContract(rpcUrl, contractAddress) {
    if (!rpcUrl) throw new Error("RPC_URL required for on-chain operations");
    if (!contractAddress) throw new Error("CONTRACT_ADDRESS required");
    const provider = new ethers.providers.JsonRpcProvider(rpcUrl);
    const signer = this.wallet.connect(provider);
    return new ethers.Contract(contractAddress, LEGACY_CHANNEL_ABI, signer);
  }

  getErc20Contract(rpcUrl, tokenAddress) {
    if (!rpcUrl) throw new Error("RPC_URL required for ERC20 operations");
    if (!tokenAddress) throw new Error("token address required");
    const provider = new ethers.providers.JsonRpcProvider(rpcUrl);
    const signer = this.wallet.connect(provider);
    return new ethers.Contract(tokenAddress, ERC20_ABI, signer);
  }

  async ensureErc20Approval(rpcUrl, tokenAddress, spender, amount, options = {}) {
    const token = this.getErc20Contract(rpcUrl, tokenAddress);
    const owner = this.wallet.address;
    const needed = BigInt(amount || "0");
    const current = (await token.allowance(owner, spender)).toBigInt();
    if (current >= needed) {
      return { approved: false, allowance: current.toString(), txHash: null };
    }

    const targetAmount = options.approvalAmount
      ? ethers.BigNumber.from(String(options.approvalAmount))
      : ethers.constants.MaxUint256;

    const approveWithFallback = async (value) => {
      let gasLimit;
      try {
        gasLimit = (await token.estimateGas.approve(spender, value)).mul(130).div(100);
      } catch (_e) {
        gasLimit = ethers.BigNumber.from("100000");
      }
      const tx = await token.approve(spender, value, { gasLimit });
      await tx.wait(1);
      return tx.hash;
    };

    try {
      const txHash = await approveWithFallback(targetAmount);
      const finalAllowance = (await token.allowance(owner, spender)).toBigInt();
      return { approved: true, allowance: finalAllowance.toString(), txHash };
    } catch (err) {
      if (current === 0n) throw err;
      await approveWithFallback(0);
      const txHash = await approveWithFallback(targetAmount);
      const finalAllowance = (await token.allowance(owner, spender)).toBigInt();
      return { approved: true, allowance: finalAllowance.toString(), txHash };
    }
  }

  async getChannelParams(contract, channelId, options = {}) {
    try {
      return await contract.getChannel(channelId);
    } catch (err) {
      if (!options.legacyContract) throw err;
      const legacy = await options.legacyContract.getChannel(channelId);
      return {
        participantA: legacy.participantA,
        participantB: legacy.participantB,
        asset: legacy.asset,
        challengePeriodSec: legacy.challengePeriodSec,
        channelExpiry: legacy.channelExpiry,
        totalBalance: legacy.totalBalance,
        isClosing: legacy.isClosing,
        closeDeadline: legacy.closeDeadline,
        latestNonce: legacy.latestNonce,
        hubFlags: 0
      };
    }
  }

  async openChannel(participantB, options = {}) {
    const rpcUrl = options.rpcUrl || process.env.RPC_URL;
    const contractAddress = options.contractAddress || process.env.CONTRACT_ADDRESS;
    const contract = this.getContract(rpcUrl, contractAddress);
    const legacyContract = this.getLegacyContract(rpcUrl, contractAddress);
    const asset = options.asset || ethers.constants.AddressZero;
    const amount = BigInt(options.amount || "0");
    const challengePeriod = Number(options.challengePeriodSec || 86400);
    const channelExpiry = Number(options.channelExpiry || now() + 86400 * 30);
    const salt = options.salt || ethers.utils.hexlify(crypto.randomBytes(32));
    const channelNetwork = normalizeNetworkLabel(options.network);
    const hubFlags = Number.isInteger(options.hubFlags)
      ? options.hubFlags
      : (options.hubEndpoint ? 2 : 0);

    let approval = null;
    if (asset !== ethers.constants.AddressZero) {
      approval = await this.ensureErc20Approval(rpcUrl, asset, contractAddress, amount, options);
    }

    const baseTxOpts = asset === ethers.constants.AddressZero
      ? { value: amount }
      : {};
    let gasLimit;
    let useLegacyOpen = false;
    try {
      const estimated = await contract.estimateGas.openChannel(
        ethers.utils.getAddress(participantB), asset, amount, challengePeriod, channelExpiry, salt, hubFlags, baseTxOpts
      );
      gasLimit = estimated.mul(130).div(100);
    } catch (err) {
      try {
        const estimatedLegacy = await legacyContract.estimateGas.openChannel(
          ethers.utils.getAddress(participantB), asset, amount, challengePeriod, channelExpiry, salt, baseTxOpts
        );
        gasLimit = estimatedLegacy.mul(130).div(100);
        useLegacyOpen = true;
      } catch (_e) {
        const msg = err.reason || err.message || "";
        if (/execution reverted|CALL_EXCEPTION/i.test(msg)) {
          throw new Error("openChannel would revert on-chain (salt collision, contract rejection, or ABI mismatch). Try again.");
        }
        console.error("ESTIMATE GAS FAILED (using fallback):", msg);
        gasLimit = ethers.BigNumber.from("700000");
      }
    }
    const txOpts = { ...baseTxOpts, gasLimit };
    const tx = useLegacyOpen
      ? await legacyContract.openChannel(
          ethers.utils.getAddress(participantB), asset, amount,
          challengePeriod, channelExpiry, salt, txOpts
        )
      : await contract.openChannel(
          ethers.utils.getAddress(participantB), asset, amount,
          challengePeriod, channelExpiry, salt, hubFlags, txOpts
        );
    const rc = await tx.wait(1);
    const ev = rc.events.find(e => e.event === "ChannelOpened");
    const channelId = ev.args.channelId;

    // Store in agent state
    const baseChannel = {
      channelId,
      participantB: ethers.utils.getAddress(participantB),
      asset,
      hubFlags,
      nonce: 0,
      balA: amount.toString(),
      balB: "0",
      totalDeposit: amount.toString(),
      challengePeriodSec: challengePeriod,
      channelExpiry,
      ...(channelNetwork ? { network: channelNetwork } : {}),
      contractAddress,
      txHash: tx.hash
    };
    const channelKey = `onchain:${channelId}`;
    this.state.channels[channelKey] = { ...baseChannel };
    if (options.hubEndpoint) {
      this.state.channels[`hub:${options.hubEndpoint}`] = {
        ...baseChannel,
        endpoint: options.hubEndpoint
      };
    }
    if (options.directPayee) {
      this.state.channels[`direct:${String(options.directPayee).toLowerCase()}`] = {
        ...baseChannel,
        endpoint: options.endpoint || ""
      };
    }
    this.persist();

    return {
      channelId,
      participantA: this.wallet.address,
      participantB: ethers.utils.getAddress(participantB),
      asset,
      hubFlags: useLegacyOpen ? 0 : hubFlags,
      amount: amount.toString(),
      challengePeriodSec: challengePeriod,
      txHash: tx.hash,
      ...(approval ? { approval } : {})
    };
  }

  async fundChannel(channelId, amount, options = {}) {
    const rpcUrl = options.rpcUrl || process.env.RPC_URL;
    const contractAddress = options.contractAddress || process.env.CONTRACT_ADDRESS;
    const contract = this.getContract(rpcUrl, contractAddress);
    const legacyContract = this.getLegacyContract(rpcUrl, contractAddress);
    const value = BigInt(amount);

    // Check if ETH or ERC20 by reading on-chain
    const params = await this.getChannelParams(contract, channelId, { legacyContract });
    const isEth = params.asset === ethers.constants.AddressZero;

    let approval = null;
    if (!isEth) {
      approval = await this.ensureErc20Approval(rpcUrl, params.asset, contractAddress, value, options);
    }

    const baseTxOpts = isEth ? { value } : {};
    let gasLimit;
    try {
      const estimated = await contract.estimateGas.deposit(channelId, value, baseTxOpts);
      gasLimit = estimated.mul(130).div(100);
    } catch (_e) {
      gasLimit = ethers.BigNumber.from("200000");
    }
    const txOpts = { ...baseTxOpts, gasLimit };
    const tx = await contract.deposit(channelId, value, txOpts);
    const rc = await tx.wait(1);
    const ev = rc.events.find(e => e.event === "Deposited");

    // Update local state. A channel is stored under several keys that share one
    // channelId (onchain:, hub:, direct:) as SEPARATE object copies; the pay
    // path reads the hub:/direct: copy. Applying the deposit only to onchain:
    // (the old behavior) left the spendable copy stale, so freshly-deposited
    // funds were unusable until a `channel resync`. Credit balA on EVERY copy of
    // this channel so the deposit is immediately spendable (the hub reconciles
    // the higher balA against the on-chain totalBalance on the next payment).
    const cidLc = String(channelId).toLowerCase();
    let updated = 0;
    for (const rec of Object.values(this.state.channels)) {
      if (!rec || String(rec.channelId).toLowerCase() !== cidLc) continue;
      rec.balA = (BigInt(rec.balA) + value).toString();
      rec.totalDeposit = (BigInt(rec.totalDeposit || "0") + value).toString();
      updated++;
    }
    if (updated) this.persist();

    return {
      channelId,
      deposited: value.toString(),
      newTotalBalance: ev ? ev.args.newTotalBalance.toString() : null,
      txHash: tx.hash,
      ...(approval ? { approval } : {})
    };
  }

  async closeChannel(channelId, options = {}) {
    const rpcUrl = options.rpcUrl || process.env.RPC_URL;
    const contractAddress = options.contractAddress || process.env.CONTRACT_ADDRESS;
    const contract = this.getContract(rpcUrl, contractAddress);

    // Find the latest state for this channel
    const channelKey = `onchain:${channelId}`;
    const ch = this.state.channels[channelKey];
    const watchData = this.state.watch.byChannelId[channelId];

    // Try cooperative close if we have both signatures
    if (watchData && watchData.sigA && watchData.sigB) {
      const tx = await contract.cooperativeClose(watchData.state, watchData.sigA, watchData.sigB, { gasLimit: 200000 });
      await tx.wait(1);
      if (ch) ch.status = "closed";
      this.persist();
      return { channelId, method: "cooperative", txHash: tx.hash };
    }

    // Otherwise start unilateral close
    if (watchData && watchData.state && watchData.sigB) {
      const tx = await contract.startClose(watchData.state, watchData.sigB, { gasLimit: 200000 });
      await tx.wait(1);
      if (ch) ch.status = "closing";
      this.persist();
      return { channelId, method: "unilateral", txHash: tx.hash };
    }

    // Last resort — no counterparty signature at all. After channelExpiry the
    // contract allows a unilateral exit at the funded split (challenge window
    // still applies), which is exactly the vanished-counterparty case.
    try {
      const params = await contract.getChannel(channelId);
      const expiry = Number(params.channelExpiry);
      if (expiry > 0 && Math.floor(Date.now() / 1000) >= expiry && !params.isClosing) {
        const tx = await contract.expiryClose(channelId, { gasLimit: 200000 });
        await tx.wait(1);
        if (ch) ch.status = "closing";
        this.persist();
        return { channelId, method: "expiry", txHash: tx.hash };
      }
    } catch (_e) { /* fall through to the guidance error */ }

    throw new Error("no counterparty signature available; request cooperative close from hub, run the challenge watcher, or wait for channelExpiry to expiry-close");
  }

  channelById(channelId) {
    for (const [key, ch] of Object.entries(this.state.channels)) {
      if (ch.channelId === channelId) return { key, ...ch };
    }
    return null;
  }

  async payChannel(channelId, amount, options = {}) {
    const matches = [];
    for (const [key, ch] of Object.entries(this.state.channels)) {
      if (ch.channelId === channelId) matches.push({ key, ...ch });
    }
    const ch =
      matches.find(entry => /^hub:/.test(entry.key)) ||
      matches.find(entry => /^direct:/.test(entry.key)) ||
      matches.find(entry => /^onchain:/.test(entry.key)) ||
      null;
    if (!ch) throw new Error(`Channel ${channelId} not found in agent state.`);

    const hubMatch = ch.key.match(/^hub:(.+)$/);
    const directMatch = ch.key.match(/^direct:(.+)$/);

    if (hubMatch) {
      return this.payAddress(options.payee || this.wallet.address, amount, {
        hubEndpoint: hubMatch[1],
        ...options
      });
    }

    if (directMatch) {
      const payeeAddress = directMatch[1];
      const endpoint = ch.endpoint;
      if (!endpoint) {
        throw new Error(
          `No endpoint stored for direct channel ${channelId.slice(0, 10)}...\n` +
          `Pay a URL first to establish the endpoint, or use: agent:pay <url> direct`
        );
      }
      // SECURITY: every other signing path bounds the debit by MAX_AMOUNT; this
      // direct branch previously signed the caller-supplied amount with only a
      // `debit > balA` check, so a caller reaching /v1/pay-channel could move up
      // to the whole channel balance past the per-payment policy cap.
      this.enforceMaxAmount(amount, { network: ch.network, asset: options.asset || ch.asset }, options);
      const paymentId = randomId("pay");
      const contextHash = this.buildContextHash({
        payee: payeeAddress,
        method: "transfer",
        paymentId,
        amount
      });
      const domain = this.channelDomain(ch);
      return this._withChannelLock(ch.key, async () => {
        const state = this.nextChannelState(ch.key, amount, contextHash);
        const sigA = await signChannelState(state, this.wallet, domain);
        const paymentPayload = {
          scheme: "statechannel-direct-v1",
          paymentId,
          direct: { payer: this.wallet.address, payee: payeeAddress, amount, channelState: state, sigA }
        };
        // Commit + persist the nonce BEFORE the send — see payViaDirect: a
        // rejected/crashed send must not let a second state reuse this nonce.
        this.commitChannelState(ch.key, state);
        this.persist();
        const response = await this.sendPaidRequest({
          method: "GET",
          targetUrl: endpoint,
          requestBody: null,
          requestHeaders: {},
          paymentPayload,
          rejectionPrefix: "direct payment failed"
        });
        this.persistDirectPayment(paymentId, { payee: payeeAddress, amount });
        return { route: "direct", payee: payeeAddress, amount, response };
      });
    }

    throw new Error(`Unknown channel type (key=${ch.key}).`);
  }

  listChannels() {
    const result = [];
    for (const [key, ch] of Object.entries(this.state.channels)) {
      result.push({ key, ...ch });
    }
    return result;
  }

  // --- Webhooks / event subscription ---

  async subscribeWebhook(hubEndpoint, webhookUrl, options = {}) {
    const channelKey = `hub:${hubEndpoint}`;
    const ch = this.state.channels[channelKey];
    const body = {
      url: webhookUrl,
      events: options.events || [
        "channel.close_started",
        "channel.challenged",
        "channel.closed",
        "payment.refunded",
        "balance.low"
      ],
      channelId: ch ? ch.channelId : "*",
      secret: options.secret || undefined
    };
    const res = await this.http.request("POST", `${hubEndpoint}/v1/webhooks`, body);
    if (res.statusCode !== 201) {
      throw new Error(`webhook registration failed: ${res.statusCode} ${JSON.stringify(res.body)}`);
    }
    if (!this.state.webhooks) this.state.webhooks = {};
    this.state.webhooks[res.body.webhookId] = {
      hubEndpoint,
      webhookId: res.body.webhookId,
      secret: res.body.secret,
      events: body.events,
      createdAt: now()
    };
    this.persist();
    return res.body;
  }

  async pollEvents(hubEndpoint, options = {}) {
    const since = options.since || (this.state._eventCursor || {})[hubEndpoint] || 0;
    const channelId = options.channelId || null;
    const limit = options.limit || 50;
    const qs = `since=${since}&limit=${limit}${channelId ? `&channelId=${channelId}` : ""}`;
    const res = await this.http.request("GET", `${hubEndpoint}/v1/events?${qs}`);
    if (res.statusCode !== 200) {
      throw new Error(`poll failed: ${res.statusCode}`);
    }
    if (!this.state._eventCursor) this.state._eventCursor = {};
    if (res.body.nextCursor > since) {
      this.state._eventCursor[hubEndpoint] = res.body.nextCursor;
      this.persist();
    }
    return res.body;
  }

  close() {
    this.http.close();
  }
}

module.exports = { ScpAgentClient };
