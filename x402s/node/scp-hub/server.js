/* eslint-disable no-console */
const http = require("http");
const url = require("url");
const crypto = require("crypto");
const os = require("os");
const fs = require("fs");
const path = require("path");
const cluster = require("cluster");
const { ethers } = require("ethers");
const { createStorage } = require("./storage");
const { buildValidators, validationMessage } = require("./validator");
const { signTicketDraft } = require("./ticket");
const { buildAgentSummary, buildAgentReceipts } = require("./payment-views");
const {
  signChannelState,
  hashChannelState,
  recoverChannelStateSigner,
  setDomainDefaults
} = require("./state-signing");
const { WebhookManager, EVENT, redactHook } = require("./webhooks");
const {
  resolveNetwork,
  resolveAsset,
  resolveContract,
  resolveHubEndpointForNetwork
} = require("../scp-common/networks");
const { recoverPayeeAuthSigner } = require("../scp-common/payee-auth");
const { buildCreditPayMessage, buildWithdrawMessage } = require("../scp-common/credit-sig");
const { sanitizeRequestId, formatAccessLog, resolveLogConfig } = require("./logger");

const LOG = resolveLogConfig(process.env);

const PORT = Number(process.env.PORT || 4021);
const HOST = process.env.HOST || "127.0.0.1";
const HUB_NAME = process.env.HUB_NAME || "pay.eth";

// NETWORK=sepolia | base | mainnet  (or CHAIN_ID=11155111 for back-compat)
let CHAIN_ID;
const netInput = process.env.NETWORK;
if (netInput) {
  const net = netInput.startsWith("eip155:")
    ? { chainId: Number(netInput.split(":")[1]) }
    : resolveNetwork(netInput);
  CHAIN_ID = net.chainId;
} else {
  CHAIN_ID = Number(process.env.CHAIN_ID || 11155111);
}
if (!Number.isInteger(CHAIN_ID) || CHAIN_ID <= 0) {
  console.error("FATAL: invalid chain id. Set NETWORK (recommended) or CHAIN_ID.");
  process.exit(1);
}

const SIG_FORMAT = "eth_sign";

// Secret resolution with a *_FILE indirection: Docker/Kubernetes secrets are
// mounted as files, and reading from a file keeps the raw value out of the
// process environment (where `docker inspect` / `/proc/<pid>/environ` expose
// it). `${NAME}_FILE` wins over `${NAME}` when set.
function readSecret(name) {
  const filePath = process.env[`${name}_FILE`];
  if (filePath) {
    try {
      return fs.readFileSync(filePath, "utf8").trim();
    } catch (e) {
      console.error(`FATAL: ${name}_FILE is set but unreadable (${filePath}): ${e.message}`);
      process.exit(1);
    }
  }
  return process.env[name];
}

const PRIVATE_KEY = readSecret("HUB_PRIVATE_KEY");
if (!PRIVATE_KEY) {
  console.error("FATAL: HUB_PRIVATE_KEY (or HUB_PRIVATE_KEY_FILE) is required. Never use hardcoded keys.");
  process.exit(1);
}
const wallet = new ethers.Wallet(PRIVATE_KEY);
const HUB_ADDRESS = wallet.address;

// DEFAULT_ASSET: resolve by name or use raw address
let DEFAULT_ASSET = process.env.DEFAULT_ASSET;
if (!DEFAULT_ASSET) {
  try { DEFAULT_ASSET = resolveAsset(CHAIN_ID, "usdc").address; }
  catch (_) { DEFAULT_ASSET = "0x833589fCD6eDb6E08f4c7C32D4f71b54bDa02913"; }
}
const FEE_BASE = BigInt(process.env.FEE_BASE || "10");
const FEE_BPS = BigInt(process.env.FEE_BPS || "30");
const GAS_SURCHARGE = BigInt(process.env.GAS_SURCHARGE || "0");
const RPC_URL = process.env.RPC_URL || "";
const CONTRACT_ADDRESS = process.env.CONTRACT_ADDRESS || "";
const REDIS_URL = process.env.REDIS_URL || "";
const HUB_ADMIN_TOKEN = readSecret("HUB_ADMIN_TOKEN") || "";
const NODE_ENV = String(process.env.NODE_ENV || "").toLowerCase();
const IS_PRODUCTION = NODE_ENV === "production";
const ALLOW_UNSAFE_PROD_STORAGE = process.env.ALLOW_UNSAFE_PROD_STORAGE === "1";
// Gate read endpoints that expose per-address financial data (payee ledgers,
// credit balances, unfiltered payment dumps) behind payee-signature auth.
// Defaults ON in production, OFF otherwise so local demos/tests stay friction-free.
const REQUIRE_READ_AUTH = process.env.REQUIRE_READ_AUTH != null
  ? process.env.REQUIRE_READ_AUTH === "1"
  : IS_PRODUCTION;
const PAYEE_AUTH_MAX_SKEW_SEC = Number(process.env.PAYEE_AUTH_MAX_SKEW_SEC || 300);
const RATE_LIMIT_WINDOW_SEC = Math.max(1, Number(process.env.RATE_LIMIT_WINDOW_SEC || 60));
const RATE_LIMIT_DEFAULT = Math.max(0, Number(process.env.RATE_LIMIT_DEFAULT || 600));
const RATE_LIMIT_QUOTE = Math.max(0, Number(process.env.RATE_LIMIT_QUOTE || 240));
const RATE_LIMIT_ISSUE = Math.max(0, Number(process.env.RATE_LIMIT_ISSUE || 240));
const RATE_LIMIT_REFUNDS = Math.max(0, Number(process.env.RATE_LIMIT_REFUNDS || 60));
const RATE_LIMIT_LOOKUP = Math.max(0, Number(process.env.RATE_LIMIT_LOOKUP || 30));
const RATE_LIMIT_MAX_KEYS = Math.max(1000, Number(process.env.RATE_LIMIT_MAX_KEYS || 50000));
const ADMIN_FAIL_LIMIT = Math.max(0, Number(process.env.ADMIN_FAIL_LIMIT || 10));
const QUOTE_SWEEP_INTERVAL_SEC = Math.max(1, Number(process.env.QUOTE_SWEEP_INTERVAL_SEC || 30));
// Bound payment-record growth. `expired` payments (quoted but never paid) are
// dropped after PAYMENT_RETENTION_SEC; a hard cap evicts the oldest terminal
// records so a long-lived single-blob store cannot grow without limit. Completed
// (`issued`) records are retained until the cap, preserving recent history.
// paymentIds are crypto-random and channel nonces are monotonic, so pruning an
// old record cannot enable a replay.
const PAYMENT_RETENTION_SEC = Math.max(3600, Number(process.env.PAYMENT_RETENTION_SEC || 30 * 24 * 3600));
const PAYMENTS_MAX = Math.max(1000, Number(process.env.PAYMENTS_MAX || 200000));
const SETTLEMENT_MODE = String(process.env.SETTLEMENT_MODE || "cooperative_close").toLowerCase();
// Minimum challengePeriodSec a payer channel must carry before the hub will
// issue tickets against it. The challenge window is the hub watcher's ONLY
// defense against a stale close or an expiryClose rollback at the funded
// split — a channel with a seconds-long window is uncollectable in practice.
// 0 disables the check (dev/local chains use tiny windows).
const HUB_MIN_CHALLENGE_SEC = Math.max(0, Number(process.env.HUB_MIN_CHALLENGE_SEC || 0));
const HANDLE_ENABLED = process.env.HANDLE_ENABLED === "1";
const HANDLE_DOMAIN = process.env.HANDLE_DOMAIN || "";
const HANDLE_PRICE = process.env.HANDLE_PRICE || "0";
const HANDLE_ASSET = process.env.HANDLE_ASSET || "0x0000000000000000000000000000000000000000";
// NOTE: these signatures must match contracts/interfaces/IX402StateChannel.sol
// exactly — a wrong param count or width changes the 4-byte selector (calls
// revert) or the return tuple layout (decodes garbage). openChannel/getChannel
// carry the trailing uint8 hubFlags; ChannelState uses uint64 nonce/expiry.
const CHANNEL_ABI = [
  "function openChannel(address participantB, address asset, uint256 amount, uint64 challengePeriodSec, uint64 channelExpiry, bytes32 salt, uint8 hubFlags) external payable returns (bytes32 channelId)",
  "function deposit(bytes32 channelId, uint256 amount) external payable",
  "function cooperativeClose(tuple(bytes32 channelId, uint64 stateNonce, uint256 balA, uint256 balB, bytes32 locksRoot, uint64 stateExpiry, bytes32 contextHash) st, bytes sigA, bytes sigB) external",
  "function rebalance(tuple(bytes32 channelId, uint64 stateNonce, uint256 balA, uint256 balB, bytes32 locksRoot, uint64 stateExpiry, bytes32 contextHash) state, bytes32 toChannelId, uint256 amount, bytes sigCounterparty) external",
  "function balance(bytes32 channelId) external view returns (tuple(uint256 totalBalance, uint256 balA, uint256 balB, uint64 latestNonce, bool isClosing))",
  "function getChannel(bytes32 channelId) external view returns (tuple(address participantA, address participantB, address asset, uint64 challengePeriodSec, uint64 channelExpiry, uint256 totalBalance, bool isClosing, uint64 closeDeadline, uint64 latestNonce, uint8 hubFlags))",
  "event ChannelOpened(bytes32 indexed channelId, address indexed participantA, address indexed participantB, address asset, uint64 challengePeriodSec, uint64 channelExpiry)",
  "event Deposited(bytes32 indexed channelId, address indexed sender, uint256 amount, uint256 newTotalBalance)",
  "event Rebalanced(bytes32 indexed fromChannelId, bytes32 indexed toChannelId, uint256 amount, uint256 fromNewTotal, uint256 toNewTotal)",
  "event ChannelClosed(bytes32 indexed channelId, uint64 indexed finalNonce, uint256 payoutA, uint256 payoutB)",
  "function getChannelsByParticipant(address participant) external view returns (bytes32[] memory)"
];
// How far back confirm-close scans for the ChannelClosed event that names the
// closing state's nonce (which decides whether a credit fold was enforced).
const CONFIRM_CLOSE_SCAN_BLOCKS = Math.max(1000, Number(process.env.CONFIRM_CLOSE_SCAN_BLOCKS || 50000));

// Find the nonce the channel actually closed at, from its ChannelClosed event.
// Scans backwards in RPC-friendly chunks; returns null when not found in range.
async function findChannelClosedNonce(contract, channelId) {
  const latest = await contract.provider.getBlockNumber();
  const floor = Math.max(0, latest - CONFIRM_CLOSE_SCAN_BLOCKS);
  const CHUNK = 9500;
  let hi = latest;
  while (hi >= floor) {
    const lo = Math.max(floor, hi - CHUNK + 1);
    const events = await contract.queryFilter(contract.filters.ChannelClosed(channelId), lo, hi);
    if (events.length) return Number(events[events.length - 1].args.finalNonce);
    hi = lo - 1;
  }
  return null;
}
// When the hub itself opens a hub↔payee channel it is participantA (msg.sender),
// so hubFlags=1 ("A is hub"). See X402StateChannel.openChannel.
const HUB_FLAG_A_IS_HUB = 1;
const RPC_TIMEOUT_MS = Math.max(1000, Number(process.env.RPC_TIMEOUT_MS || 10000));

// Centralized provider factory: ethers v5 JsonRpcProvider has NO default
// timeout, so a hung RPC would pin HTTP connections open forever. Always go
// through this so every provider carries a request timeout.
function makeProvider() {
  if (!RPC_URL) return null;
  return new ethers.providers.StaticJsonRpcProvider({ url: RPC_URL, timeout: RPC_TIMEOUT_MS });
}
const STORE_PATH = process.env.STORE_PATH || path.resolve(__dirname, "./data/store.json");
const WORKERS = Number(process.env.HUB_WORKERS || 0);
const DOMAIN_CONTRACT = (() => {
  const raw = CONTRACT_ADDRESS || resolveContract(CHAIN_ID) || ethers.constants.AddressZero;
  try {
    return ethers.utils.getAddress(raw);
  } catch (_e) {
    return ethers.constants.AddressZero;
  }
})();
setDomainDefaults(CHAIN_ID, DOMAIN_CONTRACT);

if (IS_PRODUCTION && !REDIS_URL && !ALLOW_UNSAFE_PROD_STORAGE) {
  console.error(
    "FATAL: Production mode requires REDIS_URL for hub storage.\n" +
    "File-backed JSON storage is not production-safe for reliability/concurrency.\n" +
    "Set REDIS_URL, or set ALLOW_UNSAFE_PROD_STORAGE=1 to override at your own risk."
  );
  process.exit(1);
}

// Provider + funded wallet for on-chain settlement (lazy init)
let hubSigner = null;
let hubSignerTs = 0;
function getHubSigner() {
  if (hubSigner && Date.now() - hubSignerTs < 300000) return hubSigner;
  const provider = makeProvider();
  if (!provider) return null;
  hubSigner = wallet.connect(provider);
  hubSignerTs = Date.now();
  return hubSigner;
}

// Read-only contract for view calls (no wallet `from` in eth_call)
let _roContract = null;
let _roContractTs = 0;
function getReadOnlyContract() {
  if (_roContract && Date.now() - _roContractTs < 300000) return _roContract;
  if (!CONTRACT_ADDRESS) return null;
  const provider = makeProvider();
  if (!provider) return null;
  _roContract = new ethers.Contract(CONTRACT_ADDRESS, CHANNEL_ABI, provider);
  _roContractTs = Date.now();
  return _roContract;
}

const store = createStorage(REDIS_URL ? { redisUrl: REDIS_URL } : STORE_PATH);
const validate = buildValidators();
const webhooks = new WebhookManager(store);
const rateWindow = new Map();
let lastQuoteSweepAt = 0;

const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
// Number of trusted reverse proxies in front of the hub. The real client IP is
// this many hops in from the RIGHT of X-Forwarded-For (see resolveClientIp).
const TRUST_PROXY_HOPS = Math.max(1, Number(process.env.TRUST_PROXY_HOPS || 1));
const CORS_HEADERS = [
  "Content-Type",
  "Payment-Signature",
  "Authorization",
  "Idempotency-Key",
  "X-SCP-Access-Token",
  "X-SCP-Admin-Token",
  "X-SCP-Payee-Signature",
  "X-SCP-Payee-Timestamp"
].join(", ");
const CORS_METHODS = "GET, POST, PATCH, DELETE, OPTIONS";
const CORS_EXPOSE_HEADERS = ["Retry-After"].join(", ");

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", CORS_ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", CORS_METHODS);
  res.setHeader("Access-Control-Allow-Headers", CORS_HEADERS);
  res.setHeader("Access-Control-Expose-Headers", CORS_EXPOSE_HEADERS);
  res.setHeader("Access-Control-Max-Age", "86400");
  res.setHeader("Vary", "Origin, Payment-Signature");
  res.setHeader("Cache-Control", "no-store");
}

function sendJson(res, code, payload) {
  // The response may already be gone (client disconnect, server timeout, or an
  // error thrown after a handler replied). Writing again would throw
  // ERR_HTTP_HEADERS_SENT out of the top-level catch and become an unhandled
  // rejection — drop the write instead of taking the process down.
  if (res.writableEnded || res.destroyed) return;
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const body = JSON.stringify(payload);
  setCorsHeaders(res);
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

// Strip prototype-pollution keys during JSON parse. AJV guards the core
// schemas, but this closes it for every body (defense in depth).
function safeJsonReviver(key, value) {
  if (key === "__proto__" || key === "constructor" || key === "prototype") return undefined;
  return value;
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let data = "";
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const succeed = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    req.on("data", (chunk) => {
      data += chunk.toString("utf8");
      if (data.length > 1024 * 1024) {
        const err = new Error("payload too large");
        err.statusCode = 413;
        fail(err);
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!data) return succeed({});
      try {
        succeed(JSON.parse(data, safeJsonReviver));
      } catch (err) {
        err.statusCode = 400;
        fail(err);
      }
    });
    req.on("error", fail);
  });
}

function isHex32(v) {
  return typeof v === "string" && /^0x[a-fA-F0-9]{64}$/.test(v);
}

function isHexAddress(v) {
  return typeof v === "string" && /^0x[a-fA-F0-9]{40}$/.test(v);
}

function isAssetId(v) {
  return typeof v === "string" && (v.toLowerCase() === "eth" || isHexAddress(v));
}

function calcFee(amountStr) {
  const amount = BigInt(amountStr);
  const variable = (amount * FEE_BPS) / 10000n;
  const fee = FEE_BASE + variable + GAS_SURCHARGE;
  return {
    fee,
    breakdown: {
      base: FEE_BASE.toString(),
      bps: Number(FEE_BPS),
      variable: variable.toString(),
      gasSurcharge: GAS_SURCHARGE.toString()
    }
  };
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomBytes(10).toString("hex")}`;
}

function policyHash(obj) {
  const enc = JSON.stringify(obj);
  return ethers.utils.keccak256(Buffer.from(enc, "utf8"));
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = canonicalize(value[k]);
    return out;
  }
  return value;
}

function stableStringify(value) {
  return JSON.stringify(canonicalize(value));
}

function now() {
  return Math.floor(Date.now() / 1000);
}

const ZERO32 = "0x" + "0".repeat(64);

function makeError(code, message, retryable = false) {
  return { errorCode: code, message, retryable };
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label || "operation"} timed out after ${ms}ms`)), ms);
    })
  ]).finally(() => clearTimeout(timer));
}

const HUB_VERSION = (() => {
  try { return require("../../package.json").version || "0.0.0"; }
  catch (_e) { return "0.0.0"; }
})();
const READYZ_TIMEOUT_MS = Math.max(100, Number(process.env.READYZ_TIMEOUT_MS || 3000));
const READYZ_CHECK_RPC = process.env.READYZ_CHECK_RPC === "1";

// --- Metrics (Prometheus text exposition) ---
// Off unless METRICS_ENABLED=1. If METRICS_TOKEN is set, scrapes must send it
// as `Authorization: Bearer <token>`. Counters are per-process: in cluster
// mode scrape each worker (or aggregate downstream) — noted here on purpose
// rather than hidden behind cross-process plumbing.
const METRICS_ENABLED = process.env.METRICS_ENABLED === "1";
const METRICS_TOKEN = readSecret("METRICS_TOKEN") || "";
const metrics = {
  requestsTotal: 0,
  responsesByClass: { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 },
  rateLimitedTotal: 0,
  paymentsIssuedTotal: 0,
  refundsTotal: 0,
  withdrawalsTotal: 0,
  creditPaysTotal: 0
};

// Prometheus latency histogram (cumulative buckets, rendered in seconds).
const LATENCY_BUCKETS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
const latency = {
  counts: new Array(LATENCY_BUCKETS_MS.length).fill(0),
  inf: 0,
  sumMs: 0,
  count: 0
};

function observeLatency(ms) {
  latency.count += 1;
  latency.sumMs += ms;
  for (let i = 0; i < LATENCY_BUCKETS_MS.length; i++) {
    if (ms <= LATENCY_BUCKETS_MS[i]) {
      latency.counts[i] += 1;
      return;
    }
  }
  latency.inf += 1;
}

// Per-request instrumentation: stamp a request id (echoed as X-Request-Id so a
// client can quote it in a bug report), count the response by class, record
// latency, and emit one access-log line on finish.
function instrumentRequest(req, res, pathname) {
  metrics.requestsTotal += 1;
  const requestId = sanitizeRequestId(req.headers && req.headers["x-request-id"]);
  req._reqId = requestId;
  const startNs = process.hrtime.bigint();
  if (typeof res.setHeader === "function" && !res.headersSent) {
    try { res.setHeader("X-Request-Id", requestId); } catch (_e) { /* headers already flushed */ }
  }
  // The selftest (and any embedder) may pass a minimal res stub — instrumentation
  // is best-effort and must never break request handling.
  if (typeof res.on !== "function") return;
  res.on("finish", () => {
    const code = res.statusCode || 0;
    if (code >= 500) metrics.responsesByClass["5xx"] += 1;
    else if (code >= 400) metrics.responsesByClass["4xx"] += 1;
    else if (code >= 300) metrics.responsesByClass["3xx"] += 1;
    else if (code >= 200) metrics.responsesByClass["2xx"] += 1;
    if (code === 429) metrics.rateLimitedTotal += 1;
    if (code >= 200 && code < 300 && req.method === "POST") {
      if (pathname === "/v1/tickets/issue") metrics.paymentsIssuedTotal += 1;
      else if (pathname === "/v1/refunds") metrics.refundsTotal += 1;
      else if (pathname === "/v1/credit/withdraw") metrics.withdrawalsTotal += 1;
      else if (pathname === "/v1/credit/pay") metrics.creditPaysTotal += 1;
    }
    const durMs = Number(process.hrtime.bigint() - startNs) / 1e6;
    observeLatency(durMs);
    if (LOG.accessLog) {
      let bytes;
      const cl = typeof res.getHeader === "function" ? res.getHeader("Content-Length") : undefined;
      if (cl != null && cl !== "") bytes = Number(cl);
      const line = formatAccessLog({
        ts: new Date().toISOString(),
        level: code >= 500 ? "error" : "info",
        requestId,
        method: req.method,
        // pathname only — never the query string, which can carry addresses/tokens.
        path: pathname,
        status: code,
        durationMs: Math.round(durMs),
        ip: resolveClientIp(req),
        bytes: Number.isFinite(bytes) ? bytes : undefined
      }, LOG.format);
      if (code >= 500) console.error(line);
      else console.log(line);
    }
  });
}

function renderMetrics() {
  const mem = process.memoryUsage();
  const lines = [
    "# HELP scp_hub_uptime_seconds Process uptime in seconds.",
    "# TYPE scp_hub_uptime_seconds gauge",
    `scp_hub_uptime_seconds ${Math.floor(process.uptime())}`,
    "# HELP scp_hub_requests_total HTTP requests received.",
    "# TYPE scp_hub_requests_total counter",
    `scp_hub_requests_total ${metrics.requestsTotal}`,
    "# HELP scp_hub_responses_total HTTP responses by status class.",
    "# TYPE scp_hub_responses_total counter"
  ];
  for (const [cls, n] of Object.entries(metrics.responsesByClass)) {
    lines.push(`scp_hub_responses_total{class="${cls}"} ${n}`);
  }
  lines.push(
    "# HELP scp_hub_rate_limited_total Requests rejected by rate limiting.",
    "# TYPE scp_hub_rate_limited_total counter",
    `scp_hub_rate_limited_total ${metrics.rateLimitedTotal}`,
    "# HELP scp_hub_payments_issued_total Tickets successfully issued.",
    "# TYPE scp_hub_payments_issued_total counter",
    `scp_hub_payments_issued_total ${metrics.paymentsIssuedTotal}`,
    "# HELP scp_hub_refunds_total Refunds successfully processed.",
    "# TYPE scp_hub_refunds_total counter",
    `scp_hub_refunds_total ${metrics.refundsTotal}`,
    "# HELP scp_hub_withdrawals_total Credit withdrawals successfully paid out.",
    "# TYPE scp_hub_withdrawals_total counter",
    `scp_hub_withdrawals_total ${metrics.withdrawalsTotal}`,
    "# HELP scp_hub_credit_pays_total Credit-to-credit payments processed.",
    "# TYPE scp_hub_credit_pays_total counter",
    `scp_hub_credit_pays_total ${metrics.creditPaysTotal}`,
    "# HELP scp_hub_webhook_pending_retries Webhook retry timers currently scheduled.",
    "# TYPE scp_hub_webhook_pending_retries gauge",
    `scp_hub_webhook_pending_retries ${webhooks && webhooks._timers ? webhooks._timers.size : 0}`,
    "# HELP scp_hub_rate_limit_tracked_keys Distinct rate-limit buckets in memory.",
    "# TYPE scp_hub_rate_limit_tracked_keys gauge",
    `scp_hub_rate_limit_tracked_keys ${rateWindow.size}`,
    "# HELP scp_hub_process_heap_used_bytes V8 heap used.",
    "# TYPE scp_hub_process_heap_used_bytes gauge",
    `scp_hub_process_heap_used_bytes ${mem.heapUsed}`,
    "# HELP scp_hub_process_rss_bytes Resident set size.",
    "# TYPE scp_hub_process_rss_bytes gauge",
    `scp_hub_process_rss_bytes ${mem.rss}`
  );
  // Request latency histogram (Prometheus cumulative buckets, in seconds).
  lines.push(
    "# HELP scp_hub_request_duration_seconds Request handling latency in seconds.",
    "# TYPE scp_hub_request_duration_seconds histogram"
  );
  let cum = 0;
  for (let i = 0; i < LATENCY_BUCKETS_MS.length; i++) {
    cum += latency.counts[i];
    lines.push(`scp_hub_request_duration_seconds_bucket{le="${LATENCY_BUCKETS_MS[i] / 1000}"} ${cum}`);
  }
  cum += latency.inf;
  lines.push(
    `scp_hub_request_duration_seconds_bucket{le="+Inf"} ${cum}`,
    `scp_hub_request_duration_seconds_sum ${(latency.sumMs / 1000).toFixed(6)}`,
    `scp_hub_request_duration_seconds_count ${latency.count}`
  );
  // Webhook delivery outcomes.
  const ws = (webhooks && webhooks.stats) || {};
  lines.push(
    "# HELP scp_hub_webhook_deliveries_total Webhook delivery attempts by outcome.",
    "# TYPE scp_hub_webhook_deliveries_total counter",
    `scp_hub_webhook_deliveries_total{result="delivered"} ${ws.delivered || 0}`,
    `scp_hub_webhook_deliveries_total{result="failed"} ${ws.failed || 0}`,
    `scp_hub_webhook_deliveries_total{result="blocked"} ${ws.blocked || 0}`,
    `scp_hub_webhook_deliveries_total{result="dropped"} ${ws.dropped || 0}`
  );
  return lines.join("\n") + "\n";
}

function parseUint(v, fieldName) {
  try {
    return BigInt(v);
  } catch (_e) {
    throw new Error(`invalid ${fieldName}`);
  }
}

function parseIdempotencyKey(req, body) {
  const headerKey = typeof req.headers["idempotency-key"] === "string"
    ? req.headers["idempotency-key"]
    : "";
  const bodyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
  const raw = String(bodyKey || headerKey || "").trim();
  if (!raw) return "";
  if (!/^[A-Za-z0-9:_-]{6,128}$/.test(raw)) {
    throw new Error("idempotencyKey must match [A-Za-z0-9:_-]{6,128}");
  }
  return raw;
}

function parseSettlementMode(value) {
  const raw = String(value || SETTLEMENT_MODE || "cooperative_close").trim().toLowerCase();
  if (raw === "cooperative_close" || raw === "channel_close" || raw === "cooperative") {
    return "cooperative_close";
  }
  if (raw === "direct") return "direct";
  throw new Error("mode must be cooperative_close|direct");
}

function ensureIndexBucket(state, key) {
  if (!state[key] || typeof state[key] !== "object") state[key] = {};
  return state[key];
}

function normalizeAssetKey(asset) {
  const raw = String(asset || ethers.constants.AddressZero).trim().toLowerCase();
  if (!raw || raw === "eth" || raw === ethers.constants.AddressZero.toLowerCase()) {
    return ethers.constants.AddressZero.toLowerCase();
  }
  return raw;
}

function ensureCreditState(state) {
  if (!state.payerCredits || typeof state.payerCredits !== "object") state.payerCredits = {};
  if (!state.legacyScalarCredits || typeof state.legacyScalarCredits !== "object") {
    state.legacyScalarCredits = {};
  }
}

function ensureCreditBucket(state, addr) {
  ensureCreditState(state);
  const payerKey = String(addr || "").toLowerCase();
  const existing = state.payerCredits[payerKey];
  if (!existing || typeof existing !== "object" || Array.isArray(existing)) {
    state.payerCredits[payerKey] = {};
  }
  return state.payerCredits[payerKey];
}

function readCreditBucket(state, addr) {
  const payerKey = String(addr || "").toLowerCase();
  const credits = state && state.payerCredits;
  if (!credits || typeof credits !== "object") return {};
  const bucket = credits[payerKey];
  if (!bucket || typeof bucket !== "object" || Array.isArray(bucket)) return {};
  return bucket;
}

function getCreditsByAsset(state, addr) {
  const bucket = readCreditBucket(state, addr);
  return { ...bucket };
}

function getCredit(state, addr, asset) {
  const bucket = readCreditBucket(state, addr);
  return BigInt(bucket[normalizeAssetKey(asset)] || "0");
}

function addCredit(state, addr, asset, amount) {
  const delta = BigInt(amount || "0");
  if (delta < 0n) throw new Error("credit delta must be >= 0");
  const bucket = ensureCreditBucket(state, addr);
  const assetKey = normalizeAssetKey(asset);
  const next = BigInt(bucket[assetKey] || "0") + delta;
  bucket[assetKey] = next.toString();
  return next;
}

function subCredit(state, addr, asset, amount) {
  const delta = BigInt(amount || "0");
  if (delta < 0n) throw new Error("credit delta must be >= 0");
  const bucket = ensureCreditBucket(state, addr);
  const assetKey = normalizeAssetKey(asset);
  const current = BigInt(bucket[assetKey] || "0");
  if (current < delta) {
    throw new Error("insufficient credit");
  }
  const next = current - delta;
  bucket[assetKey] = next.toString();
  return next;
}

function getLegacyScalarCredit(state, addr) {
  const payerKey = String(addr || "").toLowerCase();
  const legacy = state && state.legacyScalarCredits;
  if (!legacy || typeof legacy !== "object") return 0n;
  return BigInt(legacy[payerKey] || "0");
}

function entryMatchesAsset(entry, asset) {
  return normalizeAssetKey(entry && entry.asset) === normalizeAssetKey(asset);
}

// Consume up to `amount` worth of a payee's still-"issued" ledger entries,
// marking them credit_consumed (splitting the boundary entry exactly). This is
// the ledger side of spending a payee's off-chain credit: whenever credit is
// paid out (rebated on a spend, or withdrawn via /v1/credit/withdraw) the
// matching ledger entries MUST be retired, or /v1/payee/settle would pay the
// same earning out again on-chain (double payout). Returns the amount actually
// retired (== min(amount, sum of matching issued entries)).
// `undoLog`, when provided, receives one `{paymentId, prevStatus, prevAmount}`
// record per entry this call mutates — enough to reverse EXACTLY these changes
// later without a wholesale array restore (which would also clobber entries a
// concurrent tx touched — e.g. a settle marking OTHER entries settled). Keyed by
// paymentId (not the object) so the undo works on a fresh state re-read from a
// Redis/JSON backend, where each tx() deserializes its own copy.
function consumePayeeLedgerCredit(state, payeeKey, asset, amount, undoLog) {
  let remaining = BigInt(amount || "0");
  if (remaining <= 0n) return 0n;
  const entries = (state.payeeLedger && state.payeeLedger[payeeKey]) || [];
  const start = remaining;
  for (const pe of entries) {
    if (remaining <= 0n) break;
    if (pe.status !== "issued") continue;
    if (!entryMatchesAsset(pe, asset)) continue;
    if (undoLog) undoLog.push({ paymentId: pe.paymentId, prevStatus: pe.status, prevAmount: pe.amount });
    const ea = BigInt(pe.amount || "0");
    if (ea <= remaining) {
      pe.status = "credit_consumed";
      pe.creditConsumedAt = now();
      remaining -= ea;
    } else {
      // Partial: mark a consumed copy for the retired portion, keep remainder.
      pe.amount = (ea - remaining).toString();
      remaining = 0n;
    }
  }
  return start - remaining;
}

// Credit that a payer has already committed to collecting on-chain via a
// hub-signed close state ("fold"). `POST /v1/channels/:id/close` folds a
// payer's credit into the close state's balA (so it is paid out on-chain) but
// does NOT debit the credit until `confirm-close` — a deliberate choice so a
// reverted close never loses credit. Treat folded-but-unconfirmed credit as
// reserved (unavailable to withdraw or to fold again).
//
// A fold is enforceable on-chain by the payer ALONE — they hold the hub's
// sigB, and the contract's challenge() admits even expired states as dispute
// evidence (expiryClose design). So a reservation is released ONLY by:
//   * supersession — a payer-co-signed state exists at a HIGHER nonce, so the
//     hub can beat the fold in any dispute with evidence it holds, or
//   * consumption — the channel closed on-chain and confirm-close retired it.
// It is deliberately NOT released when the close state's stateExpiry passes:
// expiry only stops the state from *initiating* a cooperativeClose, not from
// winning a challenge, so a time release would reopen fold-then-withdraw.
//
// Per channel the payer can enforce at most one close state on-chain, so the
// reservation is the max outstanding fold per channel, summed across channels.
function reservedCloseCredit(state, addr, asset) {
  const wantAddr = String(addr || "").toLowerCase();
  const wantAsset = normalizeAssetKey(asset);
  const ts = now();
  let reserved = 0n;
  const channels = state.channels || {};
  for (const ch of Object.values(channels)) {
    if (!ch || ch.status === "closed") continue;
    if (String(ch.participantA || "").toLowerCase() !== wantAddr) continue;
    const coSignedNonce = Number(ch.latestNonce || 0);
    let chReserved = 0n;
    for (const cs of (Array.isArray(ch.closeStates) ? ch.closeStates : [])) {
      if (!cs || !cs.state) continue;
      const csAsset = normalizeAssetKey(cs.asset || ch.asset || ethers.constants.AddressZero);
      if (csAsset !== wantAsset) continue;
      // A fold is only safe to RELEASE (stop reserving) when BOTH hold:
      //   * superseded — the hub holds a strictly-newer co-signed state, so it
      //     beats this fold in any challenge (newer-nonce-wins, expired evidence
      //     admissible), AND
      //   * expired — the fold's stateExpiry has passed, so the payer can no
      //     longer INSTANTLY collect it via cooperativeClose (the contract
      //     rejects expired states there, and a coop-close leaves the hub no
      //     challenge window to intervene).
      // Supersession ALONE is not enough: an unexpired fold stays instantly
      // cooperativeClose-able, so the payer can collect it on-chain regardless
      // of a newer state the hub merely holds — reopening fold-then-spend.
      const superseded = Number(cs.state.stateNonce) <= coSignedNonce;
      const expired = Number(cs.state.stateExpiry || 0) > 0 && Number(cs.state.stateExpiry) <= ts;
      if (superseded && expired) continue;
      let amt = 0n;
      try { amt = BigInt(cs.creditApplied || "0"); } catch (_e) { /* malformed */ }
      if (amt > chReserved) chReserved = amt;
    }
    // Legacy single-slot fold (pre-closeStates stores). These states were
    // signed against the PREVIOUS contract deployment's EIP-712 domain, where
    // expired states really are dead on-chain — keep the old expiry release
    // for them only.
    if (ch.pendingCloseCredit) {
      const pcc = ch.pendingCloseCredit;
      const pccAsset = normalizeAssetKey(
        typeof pcc === "object" && pcc ? pcc.asset : (ch.asset || ethers.constants.AddressZero)
      );
      const st = ch.pendingCloseState;
      const lapsed = st && Number(st.stateExpiry) > 0 && Number(st.stateExpiry) <= ts;
      if (pccAsset === wantAsset && !lapsed) {
        try {
          const legacyAmt = BigInt(typeof pcc === "object" && pcc ? (pcc.amount || "0") : pcc);
          if (legacyAmt > chReserved) chReserved = legacyAmt;
        } catch (_e) { /* ignore malformed record */ }
      }
    }
    reserved += chReserved;
  }
  return reserved;
}

// Credit an address may actually SPEND right now: its ledger credit minus any
// amount already committed to an on-chain-enforceable channel close ("fold").
// Every path that DECREASES an address's credit — /v1/credit/pay and the
// /v1/tickets/issue rebate — MUST floor on this, not raw getCredit(). A fold
// only RESERVES credit (debited later at confirm-close) while handing the payer
// a hub-co-signed close state they can collect on-chain alone; spending the same
// credit off-chain against raw getCredit() would double-collect it (hub
// insolvency). /v1/payee/settle guards separately (it also moves the ledger
// entries), so it refuses outright while reservedCloseCredit > 0.
function spendableCredit(state, addr, asset) {
  const credit = getCredit(state, addr, asset);
  const reserved = reservedCloseCredit(state, addr, asset);
  return credit > reserved ? credit - reserved : 0n;
}

// Highest state nonce the hub has ever signed for this channel record —
// co-signed payments plus any outstanding hub-signed close states. New close
// states and new payment states must both start ABOVE this ("nonce burn"), so
// two hub signatures can never exist at the same nonce (equivocation), which
// would be unchallengeable evidence in a dispute.
function highestSignedNonce(rec) {
  let highest = Number((rec && rec.latestNonce) || 0);
  for (const cs of (rec && Array.isArray(rec.closeStates) ? rec.closeStates : [])) {
    if (cs && cs.state && Number(cs.state.stateNonce) > highest) highest = Number(cs.state.stateNonce);
  }
  if (rec && rec.pendingCloseState && Number(rec.pendingCloseState.stateNonce) > highest) {
    highest = Number(rec.pendingCloseState.stateNonce);
  }
  return highest;
}

function indexIssuedPayment(state, payment) {
  const paymentId = payment.paymentId;
  const ticketId = payment.ticketId;
  const channelId = payment.channelId;
  const payee = String(payment.payee || "").toLowerCase();
  if (!paymentId || !ticketId || !channelId || !payee) return;

  const byTicket = ensureIndexBucket(state, "paymentsByTicketId");
  byTicket[ticketId] = paymentId;

  const byChannel = ensureIndexBucket(state, "paymentIdsByChannel");
  if (!byChannel[channelId] || typeof byChannel[channelId] !== "object") byChannel[channelId] = {};
  byChannel[channelId][paymentId] = 1;

  const byPayee = ensureIndexBucket(state, "paymentIdsByPayee");
  if (!byPayee[payee] || typeof byPayee[payee] !== "object") byPayee[payee] = {};
  byPayee[payee][paymentId] = 1;
}

// Remove a payment record AND its index entries (ticket/channel/payee) so
// pruning never leaves dangling index references. Used by the retention sweep.
function removePaymentRecord(state, paymentId, payment) {
  if (state.payments) delete state.payments[paymentId];
  const p = payment || {};
  if (state.paymentsByTicketId && p.ticketId && state.paymentsByTicketId[p.ticketId] === paymentId) {
    delete state.paymentsByTicketId[p.ticketId];
  }
  const ch = p.channelId;
  if (ch && state.paymentIdsByChannel && state.paymentIdsByChannel[ch]) {
    delete state.paymentIdsByChannel[ch][paymentId];
    if (Object.keys(state.paymentIdsByChannel[ch]).length === 0) delete state.paymentIdsByChannel[ch];
  }
  const payee = String(p.payee || "").toLowerCase();
  if (payee && state.paymentIdsByPayee && state.paymentIdsByPayee[payee]) {
    delete state.paymentIdsByPayee[payee][paymentId];
    if (Object.keys(state.paymentIdsByPayee[payee]).length === 0) delete state.paymentIdsByPayee[payee];
  }
}

const adminFailWindow = new Map();

function noteAdminFailure(ip) {
  const ts = now();
  const bucket = adminFailWindow.get(ip);
  if (!bucket || ts >= bucket.resetAt) {
    adminFailWindow.set(ip, { count: 1, resetAt: ts + RATE_LIMIT_WINDOW_SEC });
  } else {
    bucket.count += 1;
  }
  if (adminFailWindow.size > 10000) {
    for (const [k, b] of adminFailWindow.entries()) {
      if (ts >= b.resetAt) adminFailWindow.delete(k);
    }
  }
}

function requireAdminAuth(req, res) {
  // SECURITY: if no admin token is configured, block admin endpoints entirely.
  // Previously this returned true (allow-all), enabling unauthenticated webhook
  // registration (SSRF vector) and arbitrary event emission.
  if (!HUB_ADMIN_TOKEN) {
    sendJson(res, 403, makeError("SCP_012_UNAUTHORIZED", "admin endpoints disabled (set HUB_ADMIN_TOKEN)"));
    return false;
  }
  // Dedicated brute-force throttle: the generic per-route limit (600/min) is far
  // too loose to protect a bearer token. Cap failed admin auths per IP hard.
  const ip = resolveClientIp(req);
  if (ADMIN_FAIL_LIMIT > 0) {
    const bucket = adminFailWindow.get(ip);
    if (bucket && now() < bucket.resetAt && bucket.count >= ADMIN_FAIL_LIMIT) {
      res.setHeader("Retry-After", String(Math.max(1, bucket.resetAt - now())));
      sendJson(res, 429, makeError("SCP_011_RATE_LIMITED", "too many failed admin auth attempts", true));
      return false;
    }
  }
  const hdrToken = typeof req.headers["x-scp-admin-token"] === "string"
    ? req.headers["x-scp-admin-token"]
    : "";
  const authz = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
  const bearer = authz.toLowerCase().startsWith("bearer ") ? authz.slice(7).trim() : "";
  const token = hdrToken || bearer;
  const tokenBuf = Buffer.from(token || "");
  const expectedBuf = Buffer.from(HUB_ADMIN_TOKEN);
  if (!token || tokenBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(tokenBuf, expectedBuf)) {
    noteAdminFailure(ip);
    sendJson(res, 401, makeError("SCP_012_UNAUTHORIZED", "admin auth required"));
    return false;
  }
  return true;
}

function requirePayeeAuth(req, res, pathname, payee, body) {
  const sig = typeof req.headers["x-scp-payee-signature"] === "string"
    ? req.headers["x-scp-payee-signature"]
    : "";
  const tsRaw = req.headers["x-scp-payee-timestamp"];
  const ts = Number(tsRaw);
  if (!sig) {
    sendJson(res, 401, makeError("SCP_012_UNAUTHORIZED", "missing x-scp-payee-signature"));
    return false;
  }
  if (!Number.isInteger(ts)) {
    sendJson(res, 401, makeError("SCP_012_UNAUTHORIZED", "invalid x-scp-payee-timestamp"));
    return false;
  }
  if (Math.abs(now() - ts) > PAYEE_AUTH_MAX_SKEW_SEC) {
    sendJson(res, 401, makeError("SCP_012_UNAUTHORIZED", "stale payee auth timestamp"));
    return false;
  }
  // The nonce (empty for reads) is part of the signed message, so a caller
  // cannot swap it while replaying a signature.
  const nonceHdr = typeof req.headers["x-scp-payee-nonce"] === "string"
    ? req.headers["x-scp-payee-nonce"]
    : "";
  let recovered;
  try {
    recovered = recoverPayeeAuthSigner({
      method: req.method,
      path: pathname,
      payee,
      timestamp: ts,
      nonce: nonceHdr,
      body,
      signature: sig
    });
  } catch (_e) {
    sendJson(res, 401, makeError("SCP_012_UNAUTHORIZED", "invalid payee auth signature"));
    return false;
  }
  if (String(recovered || "").toLowerCase() !== String(payee || "").toLowerCase()) {
    sendJson(res, 401, makeError("SCP_012_UNAUTHORIZED", "payee signature mismatch"));
    return false;
  }
  return true;
}

// Write variant: authenticate the payee signature AND consume a one-time nonce,
// so a captured signature for a mutating endpoint cannot be replayed inside the
// ±PAYEE_AUTH_MAX_SKEW_SEC window. The nonce is authenticated by requirePayeeAuth
// (it is part of the signed message), then atomically recorded here. Unlike the
// credit/withdraw nonce maps, these entries are prunable: a replay carries the
// original timestamp, which the skew check rejects once it ages out, so records
// older than the skew window can be swept (see sweepExpiredQuotes).
async function requirePayeeWrite(req, res, pathname, payee, body) {
  if (!requirePayeeAuth(req, res, pathname, payee, body)) return false;
  const nonce = typeof req.headers["x-scp-payee-nonce"] === "string"
    ? req.headers["x-scp-payee-nonce"].trim()
    : "";
  if (!nonce) {
    sendJson(res, 401, makeError("SCP_012_UNAUTHORIZED", "missing x-scp-payee-nonce"));
    return false;
  }
  if (nonce.length > 200) {
    sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "payee-auth nonce too long"));
    return false;
  }
  const key = `${String(payee || "").toLowerCase()}:${nonce}`;
  let fresh = false;
  await store.tx((s) => {
    if (!s.spentPayeeAuthNonces) s.spentPayeeAuthNonces = {};
    if (s.spentPayeeAuthNonces[key]) return; // replay — fresh stays false
    s.spentPayeeAuthNonces[key] = now();
    fresh = true;
  });
  if (!fresh) {
    sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "payee-auth nonce already used"));
    return false;
  }
  return true;
}

// Read-auth gate for endpoints that expose a subject address's financial data.
// Open in dev mode; in production (or REQUIRE_READ_AUTH=1) the caller must
// present a payee-auth signature from the subject address itself.
function requireReadAuth(req, res, pathname, subjectAddr) {
  if (!REQUIRE_READ_AUTH) return true;
  return requirePayeeAuth(req, res, pathname, subjectAddr, {});
}

// Optional subject auth for endpoints that serve BOTH a public (redacted) and
// an owner (full) view. Returns "none" when no auth headers were sent, "ok"
// when a valid signature for subjectAddr is present, "bad" otherwise — the
// caller decides whether "none" degrades or denies.
function optionalSubjectReadAuth(req, pathname, subjectAddr) {
  const sig = typeof req.headers["x-scp-payee-signature"] === "string"
    ? req.headers["x-scp-payee-signature"]
    : "";
  if (!sig) return "none";
  const ts = Number(req.headers["x-scp-payee-timestamp"]);
  if (!Number.isInteger(ts) || Math.abs(now() - ts) > PAYEE_AUTH_MAX_SKEW_SEC) return "bad";
  const nonceHdr = typeof req.headers["x-scp-payee-nonce"] === "string"
    ? req.headers["x-scp-payee-nonce"]
    : "";
  try {
    const recovered = recoverPayeeAuthSigner({
      method: req.method,
      path: pathname,
      payee: subjectAddr,
      timestamp: ts,
      nonce: nonceHdr,
      body: {},
      signature: sig
    });
    return String(recovered || "").toLowerCase() === String(subjectAddr || "").toLowerCase() ? "ok" : "bad";
  } catch (_e) {
    return "bad";
  }
}

function resolveClientIp(req) {
  // Only trust X-Forwarded-For when behind a known reverse proxy.
  // Without this, attackers can spoof the header to bypass rate limits.
  if (TRUST_PROXY) {
    const fwd = req.headers["x-forwarded-for"];
    if (typeof fwd === "string" && fwd.trim()) {
      // XFF is appended left→right, one entry per hop: "client, proxy1, proxy2".
      // Only the rightmost entries are added by infrastructure we control; the
      // leftmost are attacker-supplied and forgeable. Count TRUST_PROXY_HOPS in
      // from the right to reach the address our own proxy actually observed.
      // (The previous code took the LEFTMOST entry — fully client-spoofable, so
      // an attacker could mint unlimited rate-limit identities by prepending an
      // X-Forwarded-For value.)
      const parts = fwd.split(",").map((s) => s.trim()).filter(Boolean);
      if (parts.length) {
        return parts[Math.max(0, parts.length - TRUST_PROXY_HOPS)];
      }
    }
  }
  return req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : "unknown";
}

// Collapse high-cardinality path segments (ids, handles) to a stable route
// template for rate-limit keying. Without this, enumerating /v1/payments/<id>
// both explodes the bucket map (memory) and hands each distinct id its own
// fresh per-route budget — defeating the limit it was supposed to enforce.
function rateKeyPath(pathname) {
  if (pathname === "/v1/channels/lookup") return "/v1/channels/lookup";
  if (pathname.startsWith("/v1/payments/")) return "/v1/payments/:id";
  if (pathname.startsWith("/v1/handles/")) return "/v1/handles/:id";
  if (pathname.startsWith("/handle/")) return "/handle/:name";
  if (pathname.startsWith("/v1/webhooks/")) return "/v1/webhooks/:id";
  if (pathname.startsWith("/v1/channels/")) {
    if (pathname.endsWith("/confirm-close")) return "/v1/channels/:id/confirm-close";
    if (pathname.endsWith("/close")) return "/v1/channels/:id/close";
    return "/v1/channels/:id";
  }
  return pathname;
}

function routeRateLimit(req, pathname) {
  if (req.method === "POST" && pathname === "/v1/tickets/quote") return RATE_LIMIT_QUOTE;
  if (req.method === "POST" && pathname === "/v1/tickets/issue") return RATE_LIMIT_ISSUE;
  if (req.method === "POST" && pathname === "/v1/refunds") return RATE_LIMIT_REFUNDS;
  // Channel lookup fans out into multiple on-chain reads per request — keep it
  // on a tight limit so it can't be used to amplify load against the RPC.
  if (req.method === "GET" && pathname === "/v1/channels/lookup") return RATE_LIMIT_LOOKUP;
  return RATE_LIMIT_DEFAULT;
}

function enforceRateLimit(req, res, pathname) {
  const limit = routeRateLimit(req, pathname);
  if (!Number.isFinite(limit) || limit <= 0) return true;

  const ts = now();
  const key = `${req.method}:${rateKeyPath(pathname)}:${resolveClientIp(req)}`;
  const bucket = rateWindow.get(key);
  if (!bucket || ts >= bucket.resetAt) {
    rateWindow.set(key, { count: 1, resetAt: ts + RATE_LIMIT_WINDOW_SEC });
  } else if (bucket.count >= limit) {
    res.setHeader("Retry-After", String(Math.max(1, bucket.resetAt - ts)));
    sendJson(res, 429, makeError("SCP_011_RATE_LIMITED", "rate limit exceeded", true));
    return false;
  } else {
    bucket.count += 1;
  }

  // Opportunistic cleanup so this map does not grow without bound.
  if (Math.random() < 0.02) {
    for (const [k, b] of rateWindow.entries()) {
      if (ts >= b.resetAt) rateWindow.delete(k);
    }
  }
  // Hard cap: under a botnet-style spray of unique keys, probabilistic cleanup
  // can lose the race. Once over the cap, drop expired entries first, then evict
  // oldest-inserted keys (Map preserves insertion order) to reclaim memory.
  if (rateWindow.size > RATE_LIMIT_MAX_KEYS) {
    for (const [k, b] of rateWindow.entries()) {
      if (ts >= b.resetAt) rateWindow.delete(k);
    }
    while (rateWindow.size > RATE_LIMIT_MAX_KEYS) {
      const oldest = rateWindow.keys().next().value;
      if (oldest === undefined) break;
      rateWindow.delete(oldest);
    }
  }
  return true;
}

async function sweepExpiredQuotes() {
  const ts = now();
  if (ts - lastQuoteSweepAt < QUOTE_SWEEP_INTERVAL_SEC) return 0;
  lastQuoteSweepAt = ts;
  let pruned = 0;
  // Payee-auth write nonces are only replayable while their signed timestamp is
  // within ±PAYEE_AUTH_MAX_SKEW_SEC; once a record ages past that window the skew
  // check rejects any replay before the nonce is even consulted, so the record is
  // safe to drop. Keep a 2× margin. (Credit/withdraw nonces have no timestamp
  // binding and are deliberately retained forever — do NOT prune those.)
  const payeeNonceTtl = 2 * PAYEE_AUTH_MAX_SKEW_SEC;
  await store.tx((s) => {
    const quotes = s.quotes || {};
    for (const [key, entry] of Object.entries(quotes)) {
      const expiry = Number(entry && entry.quote && entry.quote.expiry);
      if (!Number.isFinite(expiry) || expiry >= ts) continue;
      delete quotes[key];
      pruned += 1;
      const paymentId = entry && entry.quote && entry.quote.paymentId;
      if (paymentId && s.payments && s.payments[paymentId] && s.payments[paymentId].status === "quoted") {
        s.payments[paymentId].status = "expired";
      }
    }
    const payeeNonces = s.spentPayeeAuthNonces;
    if (payeeNonces) {
      for (const [key, recordedAt] of Object.entries(payeeNonces)) {
        if (ts - Number(recordedAt) > payeeNonceTtl) delete payeeNonces[key];
      }
    }
    // Bound payment-record growth (runs after the quote sweep above, which has
    // already flipped stale `quoted` payments to `expired`).
    const payments = s.payments;
    if (payments) {
      // 1) TTL: drop `expired` records (quoted but never paid) past retention.
      for (const [id, p] of Object.entries(payments)) {
        if (!p) continue;
        const created = Number(p.createdAt || 0);
        if (p.status === "expired" && created > 0 && ts - created > PAYMENT_RETENTION_SEC) {
          removePaymentRecord(s, id, p);
        }
      }
      // 2) Hard cap: if still over PAYMENTS_MAX, evict the oldest records so the
      //    single-blob store cannot grow without bound.
      const ids = Object.keys(payments);
      if (ids.length > PAYMENTS_MAX) {
        ids.sort((a, b) => Number(payments[a] && payments[a].createdAt || 0) - Number(payments[b] && payments[b].createdAt || 0));
        const evict = ids.length - PAYMENTS_MAX;
        for (let i = 0; i < evict; i++) removePaymentRecord(s, ids[i], payments[ids[i]]);
      }
    }
  });
  return pruned;
}

async function handleRequest(req, res) {
  const { pathname } = url.parse(req.url, true);
  instrumentRequest(req, res, pathname);

  // CORS preflight
  if (req.method === "OPTIONS") {
    setCorsHeaders(res);
    res.writeHead(204);
    return res.end();
  }

  try {
    // Health probes come before rate limiting: load-balancer checks must never
    // consume rate budget, and an attacker draining the default bucket must not
    // be able to flap the hub out of its target group.
    if (req.method === "GET" && (pathname === "/healthz" || pathname === "/livez")) {
      return sendJson(res, 200, {
        ok: true,
        name: HUB_NAME,
        version: HUB_VERSION,
        uptimeSec: Math.floor(process.uptime())
      });
    }
    if (req.method === "GET" && pathname === "/readyz") {
      try {
        await withTimeout(store.get("payments", "__readyz__"), READYZ_TIMEOUT_MS, "storage check");
      } catch (e) {
        return sendJson(res, 503, { ok: false, reason: `storage: ${e.message}` });
      }
      if (READYZ_CHECK_RPC && RPC_URL) {
        try {
          const provider = makeProvider();
          await withTimeout(provider.getBlockNumber(), READYZ_TIMEOUT_MS, "rpc check");
        } catch (e) {
          return sendJson(res, 503, { ok: false, reason: `rpc: ${e.message}` });
        }
      }
      return sendJson(res, 200, { ok: true, version: HUB_VERSION });
    }
    if (req.method === "GET" && pathname === "/metrics") {
      if (!METRICS_ENABLED) return sendJson(res, 404, makeError("SCP_009_POLICY_VIOLATION", "not found"));
      if (METRICS_TOKEN) {
        const auth = String(req.headers["authorization"] || "");
        const presented = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        const pBuf = Buffer.from(presented);
        const eBuf = Buffer.from(METRICS_TOKEN);
        if (pBuf.length !== eBuf.length || !crypto.timingSafeEqual(pBuf, eBuf)) {
          return sendJson(res, 401, makeError("SCP_012_UNAUTHORIZED", "metrics auth required"));
        }
      }
      const body = renderMetrics();
      res.writeHead(200, { "Content-Type": "text/plain; version=0.0.4; charset=utf-8" });
      return res.end(body);
    }

    if (!enforceRateLimit(req, res, pathname)) return;

    if (req.method === "GET" && pathname === "/.well-known/x402") {
      return sendJson(res, 200, {
        hubName: HUB_NAME,
        address: HUB_ADDRESS,
        chainId: CHAIN_ID,
        schemes: ["statechannel-hub-v1"],
        supportedAssets: [DEFAULT_ASSET, ethers.constants.AddressZero],
        modes: ["proxy_hold", "peer_simple"],
        signature: {
          format: SIG_FORMAT,
          keyId: "hub-main-1",
          publicKey: HUB_ADDRESS
        },
        feePolicy: {
          base: FEE_BASE.toString(),
          bps: Number(FEE_BPS),
          gasSurcharge: GAS_SURCHARGE.toString()
        }
      });
    }

    if (req.method === "POST" && pathname === "/v1/tickets/quote") {
      const body = await parseBody(req);
      if (!validate.quoteRequest(body)) {
        return sendJson(
          res,
          400,
          makeError("SCP_009_POLICY_VIOLATION", validationMessage(validate.quoteRequest))
        );
      }
      if (typeof body.quoteExpiry !== "number" || body.quoteExpiry <= now()) {
        return sendJson(
          res,
          400,
          makeError("SCP_009_POLICY_VIOLATION", "quoteExpiry must be future unix ts")
        );
      }
      await sweepExpiredQuotes();
      const existingPayment = await store.getPayment(body.paymentId);
      if (existingPayment) {
        return sendJson(
          res,
          409,
          makeError("SCP_009_POLICY_VIOLATION", "paymentId already exists")
        );
      }

      // Fee waiver for handle registration ONLY. The prefix alone is not
      // trustworthy — invoiceId is caller-controlled, so `inv_hr_*` must also
      // (a) have handles enabled, (b) reference a real hub-issued registration
      // invoice recorded in `handleRegs`, and (c) pay the hub itself. Otherwise
      // any payer could set the prefix to zero the fee on an ordinary payment.
      const isHandleOp = HANDLE_ENABLED
        && typeof body.invoiceId === "string"
        && body.invoiceId.startsWith("inv_hr_")
        && String(body.payee || "").toLowerCase() === HUB_ADDRESS.toLowerCase()
        && !!(await store.get("handleRegs", body.invoiceId));
      const { fee: rawFee, breakdown } = calcFee(body.amount);
      const fee = isHandleOp ? 0n : rawFee;
      if (isHandleOp) { breakdown.base = "0"; breakdown.variable = "0"; breakdown.gasSurcharge = "0"; }
      const maxFee = BigInt(body.maxFee);
      if (fee > maxFee) {
        return sendJson(res, 400, makeError("SCP_003_FEE_EXCEEDS_MAX", "fee > maxFee"));
      }

      const amount = BigInt(body.amount);
      const totalDebit = amount + fee;
      const expiry = Math.min(body.quoteExpiry, now() + 120);
      const ticketDraft = {
        ticketId: randomId("tkt"),
        hub: HUB_ADDRESS,
        payee: body.payee,
        invoiceId: body.invoiceId,
        paymentId: body.paymentId,
        asset: body.asset,
        amount: body.amount,
        feeCharged: fee.toString(),
        totalDebit: totalDebit.toString(),
        expiry,
        policyHash: policyHash({
          channelId: body.channelId,
          chainId: CHAIN_ID,
          paymentMemo: body.paymentMemo || ""
        })
      };

      const quote = {
        invoiceId: body.invoiceId,
        paymentId: body.paymentId,
        ticketDraft,
        fee: fee.toString(),
        totalDebit: totalDebit.toString(),
        expiry,
        feeBreakdown: breakdown
      };
      if (!validate.quoteResponse(quote)) {
        return sendJson(
          res,
          500,
          makeError("SCP_009_POLICY_VIOLATION", validationMessage(validate.quoteResponse), true)
        );
      }

      // Look up same-asset payer credits (earned from incoming payments).
      // Legacy scalar credits remain visible via compatibility fields only and
      // are not auto-applied to fresh quotes.
      let payerCredit = "0";
      const existingCh = await store.getChannel(body.channelId);
      if (existingCh && existingCh.participantA) {
        const payerKey = existingCh.participantA.toLowerCase();
        // read(), not tx(): a quote must not mutate. On the Redis backend tx()
        // rewrites the whole state blob (and manufactures CAS contention with
        // real writers) on every quote — a hot route. spendableCredit() excludes
        // credit already reserved for an outstanding on-chain close fold.
        const credits = await store.read((s) => {
          return spendableCredit(s, payerKey, ticketDraft.asset).toString();
        });
        if (BigInt(credits) > 0n) {
          // Credit is capped at hub's balB in this channel (hub can only give back what it has)
          const hubBalB = existingCh.latestState ? BigInt(existingCh.latestState.balB) : 0n;
          const available = BigInt(credits) > hubBalB ? hubBalB : BigInt(credits);
          payerCredit = available.toString();
        }
      }

      await store.tx((s) => {
        s.quotes[`${body.invoiceId}:${body.paymentId}`] = {
          quote,
          channelId: body.channelId,
          contextHash: body.contextHash || ZERO32,
          createdAt: now(),
          payerCredit
        };
        s.payments[body.paymentId] = {
          paymentId: body.paymentId,
          status: "quoted"
        };
      });

      // Advertise the nonce the next signed state must carry. Normally
      // latest + 1, but outstanding close states burn nonces past it — agents
      // should prefer this over a locally tracked counter.
      const nextStateNonce = existingCh ? highestSignedNonce(existingCh) + 1 : 1;
      return sendJson(res, 200, { ...quote, payerCredit, nextStateNonce });
    }

    if (req.method === "POST" && pathname === "/v1/tickets/issue") {
      const body = await parseBody(req);
      // Strip response-only advisory fields from the submitted quote (added by
      // the hub in the quote response; not part of the signed quote schema).
      if (body.quote && body.quote.payerCredit !== undefined) delete body.quote.payerCredit;
      if (body.quote && body.quote.nextStateNonce !== undefined) delete body.quote.nextStateNonce;
      if (!validate.issueRequest(body)) {
        return sendJson(
          res,
          400,
          makeError("SCP_009_POLICY_VIOLATION", validationMessage(validate.issueRequest))
        );
      }

      const submittedQuote = body.quote;
      const key = `${submittedQuote.invoiceId}:${submittedQuote.paymentId}`;
      const stored = await store.getQuote(key);
      if (!stored) return sendJson(res, 409, makeError("SCP_002_QUOTE_EXPIRED", "quote not found"));
      const quote = stored.quote;
      if (stableStringify(submittedQuote) !== stableStringify(quote)) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "quote mismatch"));
      }

      if (quote.expiry < now()) {
        return sendJson(res, 409, makeError("SCP_002_QUOTE_EXPIRED", "quote expired"));
      }
      if (body.channelState.channelId !== stored.channelId) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "channel mismatch"));
      }
      if (stored.contextHash && body.channelState.contextHash !== stored.contextHash) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "context hash mismatch"));
      }
      if (body.channelState.stateExpiry <= now()) {
        return sendJson(res, 409, makeError("SCP_006_STATE_EXPIRED", "state expired"));
      }
      let recoveredA;
      try {
        recoveredA = recoverChannelStateSigner(body.channelState, body.sigA);
      } catch (_e) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "invalid sigA"));
      }

      const existingChannel = await store.getChannel(body.channelState.channelId);
      if (existingChannel && existingChannel.status === "closed") {
        return sendJson(res, 409, makeError("SCP_007_CHANNEL_NOT_FOUND", "channel is closed"));
      }
      let stateBalA;
      let stateBalB;
      let stateTotal;
      let quoteDebit;
      // How much payer credit this issue actually consumes. Set in the
      // continuation branch (0 when the payer signed a full-debit state); the
      // first-seen branch never applies credit, so it stays 0.
      let appliedCredit = 0n;
      try {
        stateBalA = parseUint(body.channelState.balA, "balA");
        stateBalB = parseUint(body.channelState.balB, "balB");
        stateTotal = stateBalA + stateBalB;
        quoteDebit = parseUint(quote.totalDebit, "totalDebit");
      } catch (e) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", e.message));
      }

      if (existingChannel && existingChannel.latestState) {
        // The next payment state continues from the latest CO-SIGNED balances,
        // but its nonce must clear every nonce the hub has signed for this
        // channel — including outstanding close states ("burned" nonces). Two
        // hub signatures at one nonce would be equivocation a dispute cannot
        // resolve. Quotes advertise this as `nextStateNonce`.
        const requiredNonce = highestSignedNonce(existingChannel) + 1;
        if (Number(body.channelState.stateNonce) !== requiredNonce) {
          return sendJson(res, 409, {
            ...makeError("SCP_005_NONCE_CONFLICT", `stateNonce must be ${requiredNonce}`),
            expectedNonce: requiredNonce
          });
        }
        if (String(existingChannel.participantA || "").toLowerCase() !== recoveredA.toLowerCase()) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "participantA mismatch"));
        }
        // Re-validate on-chain liveness for continuation issues
        let onChainData = null;
        const roContract = getReadOnlyContract();
        if (roContract) {
          try {
            onChainData = await roContract.getChannel(body.channelState.channelId);
            if (onChainData.isClosing) {
              return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "channel is closing on-chain"));
            }
            const chainExpiry = Number(onChainData.channelExpiry);
            if (chainExpiry > 0 && chainExpiry <= now()) {
              return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "channel expired on-chain"));
            }
          } catch (e) {
            // H2: fail-closed — do not issue tickets when liveness cannot be verified
            console.warn("[issue] on-chain liveness check failed (fail-closed):", e.message);
            return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE",
              "on-chain liveness check failed, retry later: " + (e.message || "unknown")));
          }
        }
        let prevBalA;
        let prevBalB;
        try {
          prevBalA = parseUint(existingChannel.latestState.balA, "prev balA");
          prevBalB = parseUint(existingChannel.latestState.balB, "prev balB");
        } catch (e) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", e.message));
        }
        let prevTotal = prevBalA + prevBalB;
        // Reconcile on-chain deposits: if totalBalance increased, assign drift to payer (balA)
        if (stateTotal !== prevTotal) {
          if (!onChainData && roContract) {
            try {
              onChainData = await roContract.getChannel(body.channelState.channelId);
            } catch (e) {
              console.warn("[issue] on-chain reconciliation failed:", e.message);
            }
          }
          if (onChainData) {
            const onChainTotal = BigInt(onChainData.totalBalance.toString());
            if (onChainTotal > prevTotal && stateTotal === onChainTotal) {
              const drift = onChainTotal - prevTotal;
              console.log("[issue] deposit reconciled: drift=" + drift + " onChain=" + onChainTotal + " prev=" + prevTotal);
              prevBalA = prevBalA + drift;
              prevTotal = onChainTotal;
            }
          }
          if (stateTotal !== prevTotal) {
            return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "channel balance invariant violated"));
          }
        }
        // Allow payer credits (rebates from incoming handle payments) to offset the debit.
        // With credit C: balA decreases by (totalDebit - C), balB increases by (totalDebit - C).
        const credit = BigInt(stored.payerCredit || "0");
        const netDebit = quoteDebit > credit ? quoteDebit - credit : 0n;
        appliedCredit = quoteDebit > credit ? credit : quoteDebit;
        const deltaA = prevBalA - stateBalA;
        const deltaB = stateBalB - prevBalB;
        // Accept either: full debit (no credit applied) or net debit (credit applied)
        const fullDebitOk = deltaA === quoteDebit && deltaB === quoteDebit;
        const creditDebitOk = credit > 0n && deltaA === netDebit && deltaB === netDebit;
        if (!fullDebitOk && !creditDebitOk) {
          console.log("[issue] delta mismatch: deltaA=" + deltaA + " deltaB=" + deltaB + " quoteDebit=" + quoteDebit + " credit=" + credit + " netDebit=" + netDebit);
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "state delta must equal quote totalDebit"));
        }
        if (fullDebitOk) appliedCredit = 0n; // Payer didn't apply credit — don't consume it
      } else {
        // SECURITY: First-seen channel — verify on-chain before issuing any ticket.
        // Without this, an attacker can submit arbitrary channelIds with fabricated
        // balances and get the hub to sign tickets (creating uncollectible liability).
        if (Number(body.channelState.stateNonce) < 1) {
          return sendJson(res, 409, makeError("SCP_005_NONCE_CONFLICT", "first stateNonce must be >= 1"));
        }
        const roContract2 = getReadOnlyContract();
        if (!roContract2) {
          return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE",
            "on-chain verification required for first payment on a channel (set RPC_URL, CONTRACT_ADDRESS)"));
        }
        let onChainData;
        try {
          onChainData = await roContract2.getChannel(body.channelState.channelId);
        } catch (e) {
          return sendJson(res, 409, makeError("SCP_007_CHANNEL_NOT_FOUND",
            "on-chain channel lookup failed: " + (e.message || "unknown error")));
        }
        // Verify channel exists (participantA != address(0))
        if (!onChainData || !onChainData.participantA ||
            onChainData.participantA === ethers.constants.AddressZero) {
          return sendJson(res, 409, makeError("SCP_007_CHANNEL_NOT_FOUND",
            "channel does not exist on-chain"));
        }
        // Verify hub is a participant
        const pA = onChainData.participantA.toLowerCase();
        const pB = onChainData.participantB.toLowerCase();
        if (pA !== HUB_ADDRESS.toLowerCase() && pB !== HUB_ADDRESS.toLowerCase()) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
            "hub is not a participant in this channel"));
        }
        // Verify the signer is the other participant (not the hub)
        const expectedPayer = pA === HUB_ADDRESS.toLowerCase() ? pB : pA;
        if (recoveredA.toLowerCase() !== expectedPayer) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
            "sigA must recover to the non-hub channel participant"));
        }
        // Verify channel asset matches quoted asset
        const onChainAsset = String(onChainData.asset || ethers.constants.AddressZero).toLowerCase();
        const quotedAsset = String(quote.ticketDraft?.asset || ethers.constants.AddressZero).toLowerCase();
        // Normalize: zero address and "eth" both mean native ETH
        const normAsset = (a) => (a === "eth" || a === ethers.constants.AddressZero.toLowerCase()) ? ethers.constants.AddressZero.toLowerCase() : a;
        if (normAsset(onChainAsset) !== normAsset(quotedAsset)) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
            `channel asset (${onChainAsset}) does not match quoted asset (${quotedAsset})`));
        }
        // Verify channel is live (not closing, not expired)
        if (onChainData.isClosing) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
            "channel is closing"));
        }
        const chainExpiry = Number(onChainData.channelExpiry);
        if (chainExpiry > 0 && chainExpiry <= now()) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
            "channel expired on-chain"));
        }
        // Policy: the challenge window must be long enough for the hub's
        // watcher to actually dispute a bad close (see HUB_MIN_CHALLENGE_SEC).
        if (HUB_MIN_CHALLENGE_SEC > 0 && Number(onChainData.challengePeriodSec) < HUB_MIN_CHALLENGE_SEC) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
            `channel challengePeriodSec (${onChainData.challengePeriodSec}) is below this hub's minimum (${HUB_MIN_CHALLENGE_SEC}); reopen with a longer challenge window`));
        }
        // Verify balance invariant: balA + balB must equal on-chain totalBalance
        const onChainTotal = BigInt(onChainData.totalBalance.toString());
        if (stateTotal !== onChainTotal) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
            `state balance total (${stateTotal}) != on-chain totalBalance (${onChainTotal})`));
        }
        // Verify debit is correct for first state (starting from full balance on payer side)
        if (onChainTotal - stateBalA !== quoteDebit || stateBalB !== quoteDebit) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
            "first state delta must equal quote totalDebit from full payer balance"));
        }
      }

      // Cheap load-shed before expensive signing: if a concurrent request
      // already consumed this quote, bail now instead of doing O(N) redundant
      // ECDSA signs for N parallel requests on the same quote. The authoritative
      // check is still the CAS inside store.tx() below.
      const stillQuoted = await store.getQuote(key);
      if (!stillQuoted) {
        return sendJson(res, 409, makeError("SCP_002_QUOTE_EXPIRED", "quote already consumed"));
      }

      const ticket = { ...quote.ticketDraft, sig: await signTicketDraft(quote.ticketDraft, wallet) };
      if (!validate.ticket(ticket)) {
        return sendJson(
          res,
          500,
          makeError("SCP_009_POLICY_VIOLATION", validationMessage(validate.ticket), true)
        );
      }

      const sigB = await signChannelState(body.channelState, wallet);
      const channelAck = {
        stateNonce: body.channelState.stateNonce,
        stateHash: hashChannelState(body.channelState),
        sigB
      };

      // H2: Pre-validate hub-payee channel capacity BEFORE committing payer state.
      // Prepare hub-payee update so it can be committed atomically with the payer side.
      let hubChannelAck = null;
      const payeeKey = String(ticket.payee || "").toLowerCase();
      const hc = await store.getHubChannel(payeeKey);
      let hcPrepared = null;
      if (hc && hc.channelId && hc.status !== "closed") {
        const paymentAmount = BigInt(ticket.amount);
        if (BigInt(hc.balA) < paymentAmount) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "hub-payee channel balance insufficient"));
        }
        const newBalA = (BigInt(hc.balA) - paymentAmount).toString();
        const newBalH = (BigInt(hc.balB) + paymentAmount).toString();
        const newNonce = hc.nonce + 1;
        const hcState = {
          channelId: hc.channelId,
          stateNonce: newNonce,
          balA: newBalA,
          balB: newBalH,
          locksRoot: ZERO32,
          stateExpiry: now() + 3600,
          contextHash: body.channelState.contextHash || ZERO32
        };
        const hcSigA = await signChannelState(hcState, wallet);
        hcPrepared = { expectedNonce: hc.nonce, newBalA, newBalH, newNonce, hcState, hcSigA };
      }

      // Single atomic tx: payer-side commit + hub-payee CAS + credit consumption
      // V1+V2: ALL checks run before ANY mutations to avoid partial state on early return
      // (storage backends do not rollback mutations on early return from tx mutator)
      let _txReject = null;
      await store.tx((s) => {
        // --- Phase 1: all CAS checks (no mutations) ---
        // C1: verify quote still exists (prevents double-issue from parallel requests)
        if (!s.quotes[key]) {
          _txReject = "quote already consumed (concurrent issue)";
          return;
        }
        // C1: verify no other signature landed at-or-past this nonce (CAS over
        // co-signed latestNonce AND burned close-state nonces).
        const curCh = s.channels[body.channelState.channelId];
        if (curCh && curCh.latestState) {
          if (highestSignedNonce(curCh) !== Number(body.channelState.stateNonce) - 1) {
            _txReject = "channel nonce conflict (concurrent issue)";
            return;
          }
        }
        if (appliedCredit > 0n) {
          const payerKey = recoveredA.toLowerCase();
          // spendableCredit, not raw getCredit: credit reserved for an
          // outstanding fold must not be rebated onto a fresh payment (it is
          // already committed to an on-chain-collectible close).
          const prev = spendableCredit(s, payerKey, ticket.asset);
          if (prev < appliedCredit) {
            _txReject = "payer credit consumed by concurrent request";
            return;
          }
        }
        if (hcPrepared) {
          if (!s.hubChannels) s.hubChannels = {};
          const cur = s.hubChannels[payeeKey];
          if (!cur || cur.nonce !== hcPrepared.expectedNonce) {
            _txReject = "concurrent hub-payee channel update, retry";
            return;
          }
          if (BigInt(cur.balA) < BigInt(ticket.amount)) {
            _txReject = "hub-payee channel balance insufficient";
            return;
          }
        }

        // --- Phase 2: all checks passed — now mutate ---
        delete s.quotes[key];

        if (appliedCredit > 0n) {
          const payerKey = recoveredA.toLowerCase();
          const creditRemaining = subCredit(s, payerKey, ticket.asset, appliedCredit);
          console.log("[credits] consumed", appliedCredit.toString(), "from", payerKey, "asset:", normalizeAssetKey(ticket.asset), "remaining:", creditRemaining.toString());
          // SECURITY: retire the matching payeeLedger entries so /v1/payee/settle
          // cannot pay this same earning out again after the credit rebate.
          consumePayeeLedgerCredit(s, payerKey, ticket.asset, appliedCredit);
        }

        if (hcPrepared) {
          const cur = s.hubChannels[payeeKey];
          cur.balA = hcPrepared.newBalA;
          cur.balB = hcPrepared.newBalH;
          cur.nonce = hcPrepared.newNonce;
          cur.latestState = hcPrepared.hcState;
          cur.sigA = hcPrepared.hcSigA;
          cur.status = "open";
        }

        const issuedPayment = {
          paymentId: quote.paymentId,
          status: "issued",
          createdAt: now(),
          invoiceId: quote.invoiceId,
          ticketId: ticket.ticketId,
          stateNonce: body.channelState.stateNonce,
          channelId: body.channelState.channelId,
          payee: ticket.payee,
          asset: ticket.asset,
          amount: ticket.amount,
          fee: ticket.feeCharged,
          totalDebit: ticket.totalDebit
        };
        s.payments[quote.paymentId] = issuedPayment;
        indexIssuedPayment(s, issuedPayment);
        // Spread the existing record: a fresh payment must NOT drop outstanding
        // fold records (closeStates / pendingClose*). Dropping them would make
        // reservedCloseCredit() return 0 while the payer still holds a
        // hub-co-signed, on-chain-collectible close state — reopening the
        // fold-then-withdraw double collect.
        const prevChRec = s.channels[body.channelState.channelId] || {};
        s.channels[body.channelState.channelId] = {
          ...prevChRec,
          channelId: body.channelState.channelId,
          latestNonce: body.channelState.stateNonce,
          status: "open",
          asset: ticket.asset,
          latestState: body.channelState,
          participantA: recoveredA,
          sigA: body.sigA,
          sigB
        };
        const payee = String(ticket.payee || "").toLowerCase();
        if (!s.payeeLedger[payee]) s.payeeLedger[payee] = [];
        const seq = Number(s.nextSeq || 1);
        s.payeeLedger[payee].push({
          seq,
          createdAt: now(),
          paymentId: quote.paymentId,
          invoiceId: quote.invoiceId,
          ticketId: ticket.ticketId,
          amount: ticket.amount,
          asset: ticket.asset,
          status: "issued"
        });
        s.nextSeq = seq + 1;

        // Accumulate payer credits: when a payee has a payer channel,
        // track the incoming payment so it can be rebated on their next spend.
        const creditKey = payee; // payee address (lowercase)
        const nextCredit = addCredit(s, creditKey, ticket.asset, ticket.amount);
        console.log("[credits] credited", ticket.amount, "to", creditKey, "asset:", normalizeAssetKey(ticket.asset), "total:", nextCredit.toString());
      });
      if (_txReject) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", _txReject));
      }
      if (hcPrepared) {
        hubChannelAck = { channelId: hcPrepared.hcState.channelId, stateNonce: hcPrepared.newNonce, balB: hcPrepared.newBalH, sigA: hcPrepared.hcSigA };
      }

      webhooks.emit(EVENT.PAYMENT_RECEIVED, {
        channelId: body.channelState.channelId,
        paymentId: quote.paymentId,
        ticketId: ticket.ticketId,
        payee: ticket.payee,
        amount: ticket.amount,
        asset: ticket.asset
      });

      // Handle registration: if invoice matches a pending registration, create the handle
      if (HANDLE_ENABLED && quote.invoiceId) {
        const reg = await store.get("handleRegs", quote.invoiceId);
        if (reg && reg.handleId) {
          await store.set("handles", reg.handleId, {
            handleId: reg.handleId, handleName: reg.handleName, handleDomain: reg.handleDomain,
            owner: recoveredA, createdAt: now()
          });
          console.log("[handles] registered:", reg.handleId, "owner:", recoveredA);
        }
      }

      // Emit balance.low when agent's remaining balance drops below 10% of total
      const balA = BigInt(body.channelState.balA);
      const totalBal = balA + BigInt(body.channelState.balB);
      if (totalBal > 0n && balA * 10n < totalBal) {
        webhooks.emit(EVENT.BALANCE_LOW, {
          channelId: body.channelState.channelId,
          balA: balA.toString(),
          totalBalance: totalBal.toString(),
          pctRemaining: Number((balA * 100n) / totalBal)
        });
      }

      return sendJson(res, 200, {
        ...ticket,
        channelAck,
        ...(hubChannelAck ? { hubChannelAck } : {})
      });
    }

    if (req.method === "POST" && pathname === "/v1/refunds") {
      const body = await parseBody(req);
      if (!validate.refundRequest(body)) {
        return sendJson(
          res,
          400,
          makeError("SCP_009_POLICY_VIOLATION", validationMessage(validate.refundRequest))
        );
      }

      // C4: Validate ticket exists and refund amount doesn't exceed original
      const ticketPayment = await store.getPaymentByTicketId(body.ticketId);
      if (!ticketPayment) {
        return sendJson(res, 404, makeError("SCP_007_CHANNEL_NOT_FOUND", "ticket not found or already refunded"));
      }
      if (ticketPayment.status !== "issued" && ticketPayment.status !== "partially_refunded") {
        return sendJson(res, 404, makeError("SCP_007_CHANNEL_NOT_FOUND", "ticket not found or already fully refunded"));
      }

      // AUTH: require payee auth — only the payee who received the ticket can trigger refunds
      const refundPayee = String(ticketPayment.payee || "").toLowerCase();
      if (!(await requirePayeeWrite(req, res, pathname, refundPayee, body))) return;

      const alreadyRefunded = BigInt(ticketPayment.refundAmount || "0");
      if (BigInt(body.refundAmount) + alreadyRefunded > BigInt(ticketPayment.amount)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION",
          "refund exceeds remaining amount (already refunded " + alreadyRefunded.toString() + ")"));
      }

      // Build a signed refund state so the payer can advance channel state after refund.
      const ch = await store.getChannel(ticketPayment.channelId);
      if (!ch || !ch.latestState) {
        return sendJson(res, 409, makeError("SCP_007_CHANNEL_NOT_FOUND", "channel state unavailable for refund"));
      }
      const latestState = ch.latestState;

      // Refund math: refund the requested amount, plus pro-rata fee portion.
      // If refundAmount == original amount, refund the full totalDebit (amount + fee).
      // If partial, refund amount + proportional fee.
      const originalAmount = BigInt(ticketPayment.amount || "0");
      const originalTotalDebit = BigInt(ticketPayment.totalDebit || ticketPayment.amount || "0");
      const originalFee = originalTotalDebit - originalAmount;
      const refundAmount = BigInt(body.refundAmount);
      let refundDebit;
      if (refundAmount === originalAmount) {
        // Full refund — return amount + entire fee
        refundDebit = originalTotalDebit;
      } else {
        // Partial refund — return amount + pro-rata fee
        const feeRefund = originalAmount > 0n ? (originalFee * refundAmount / originalAmount) : 0n;
        refundDebit = refundAmount + feeRefund;
      }

      const prevBalA = BigInt(latestState.balA || "0");
      const prevBalB = BigInt(latestState.balB || "0");
      if (refundDebit <= 0n) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "invalid refund debit"));
      }
      if (prevBalB < refundDebit) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "insufficient channel balB for refund"));
      }
      // Burn a nonce strictly above EVERY nonce the hub has ever signed for this
      // channel — co-signed payments AND any outstanding close-state fold — not
      // just latestNonce+1. A close records a fold at highestSignedNonce+1
      // WITHOUT advancing latestNonce, so a naive latestNonce+1 here would (a)
      // equivocate a second hub signature at the fold's nonce and (b) make
      // reservedCloseCredit treat the fold as superseded, releasing its reservation.
      const stateNonce = highestSignedNonce(ch) + 1;
      const receiptId = randomId("rfd");
      const refundState = {
        channelId: latestState.channelId,
        stateNonce,
        balA: (prevBalA + refundDebit).toString(),
        balB: (prevBalB - refundDebit).toString(),
        locksRoot: latestState.locksRoot || ZERO32,
        stateExpiry: now() + 120,
        contextHash: ethers.utils.keccak256(
          Buffer.from(`refund:${ticketPayment.paymentId}:${receiptId}:${body.reason || ""}`, "utf8")
        )
      };
      // Signing before the store.tx() is deliberate: the tx below persists sigB
      // atomically with the state bump, so the signature must exist first. If
      // the tx rejects, the signed state is discarded without ever leaving this
      // process — no counterparty can hold the hub to a state it didn't commit.
      const sigB = await signChannelState(refundState, wallet);
      const channelAck = {
        stateNonce: refundState.stateNonce,
        stateHash: hashChannelState(refundState),
        sigB
      };

      // V3: use _txReject flag to prevent returning signed state on tx no-op
      let _refundReject = null;
      await store.tx((s) => {
        // Re-check status inside tx to prevent double-refund TOCTOU
        const payment = s.payments[ticketPayment.paymentId];
        if (!payment || (payment.status !== "issued" && payment.status !== "partially_refunded")) {
          _refundReject = "ticket already refunded or status changed";
          return;
        }
        // V4: re-check cumulative refund inside tx to prevent over-refund race
        const cumulativeRefunded = BigInt(payment.refundAmount || "0") + BigInt(body.refundAmount);
        if (cumulativeRefunded > BigInt(payment.amount)) {
          _refundReject = "cumulative refund exceeds original amount";
          return;
        }
        // V5: verify payee has sufficient credits to reverse (prevent withdraw-then-refund drain)
        const payee = String(ticketPayment.payee || "").toLowerCase();
        const creditKey = payee;
        const paymentAsset = ticketPayment.asset || ethers.constants.AddressZero;
        const prevCredit = getCredit(s, creditKey, paymentAsset);
        const deduction = BigInt(body.refundAmount);
        if (prevCredit < deduction) {
          _refundReject = "payee credits insufficient for refund (already withdrawn)";
          return;
        }

        // --- all checks passed, now mutate ---
        const newRefundStatus = cumulativeRefunded === BigInt(payment.amount) ? "refunded" : "partially_refunded";
        payment.status = newRefundStatus;
        payment.refundedAt = now();
        payment.refundReceiptId = receiptId;
        // V4: accumulate refundAmount, not overwrite
        payment.refundAmount = cumulativeRefunded.toString();
        payment.refundTotalDebit = (BigInt(payment.refundTotalDebit || "0") + refundDebit).toString();
        s.channels[ticketPayment.channelId] = {
          ...s.channels[ticketPayment.channelId],
          latestNonce: refundState.stateNonce,
          latestState: refundState,
          sigA: null,
          sigB
        };
        const entries = (s.payeeLedger && s.payeeLedger[payee]) || [];
        for (const entry of entries) {
          if (entry.paymentId === ticketPayment.paymentId &&
              (entry.status === "issued" || entry.status === "partially_refunded")) {
            entry.status = newRefundStatus;
            entry.refundedAt = now();
            entry.refundReceiptId = receiptId;
            entry.refundAmount = cumulativeRefunded.toString();
            break;
          }
        }
        // H1: Reverse payee credits
        const remaining = subCredit(s, creditKey, paymentAsset, deduction);
        console.log("[credits] reversed", body.refundAmount, "from", creditKey, "asset:", normalizeAssetKey(paymentAsset), "remaining:", remaining.toString());
      });
      if (_refundReject) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", _refundReject));
      }

      webhooks.emit(EVENT.PAYMENT_REFUNDED, {
        ticketId: body.ticketId,
        receiptId,
        amount: body.refundAmount,
        stateNonce,
        channelId: refundState.channelId
      });

      return sendJson(res, 200, {
        ticketId: body.ticketId,
        amount: body.refundAmount,
        stateNonce,
        receiptId,
        refundedTotalDebit: refundDebit.toString(),
        channelState: refundState,
        channelAck
      });
    }

    if (req.method === "GET" && pathname.startsWith("/v1/payments/")) {
      const paymentId = pathname.split("/").pop();
      const payment = await store.getPayment(paymentId);
      if (!payment) return sendJson(res, 404, makeError("SCP_007_CHANNEL_NOT_FOUND", "payment not found"));
      // An issued payment is bound to a payee and carries amount/asset/channel.
      // A discoverable paymentId must not enumerate those details (or unlock a
      // paid handle), so gate it behind the payee's signature. A pre-issue
      // "quoted" record has no payee/amount and stays open.
      if (payment.payee && !requireReadAuth(req, res, pathname, payment.payee)) return;
      return sendJson(res, 200, payment);
    }

    if (req.method === "GET" && pathname === "/v1/channels/lookup") {
      const parsed = url.parse(req.url, true);
      const payer = String((parsed.query && parsed.query.payer) || "").toLowerCase();
      if (!isHexAddress(payer)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "payer query must be 0x address"));
      }
      // Look up channels via contract view function (single eth_call, no event scanning).
      // Reuse ONE read-only contract for every call — previously this created a
      // fresh JsonRpcProvider per on-chain read (and one *per payment* in the
      // store scan below), an RPC-amplification / connection-exhaustion vector.
      const channels = [];
      const roContract = getReadOnlyContract();
      const MAX_LOOKUP_CHANNELS = 100;
      if (roContract) {
        try {
          const channelIds = await roContract.getChannelsByParticipant(payer);
          for (const channelId of channelIds.slice(0, MAX_LOOKUP_CHANNELS)) {
            try {
              const chData = await roContract.getChannel(channelId);
              channels.push({ channelId, participantA: chData.participantA, participantB: chData.participantB, asset: chData.asset, totalBalance: chData.totalBalance.toString(), latestNonce: Number(chData.latestNonce || 0), isClosing: !!chData.isClosing });
            } catch (_e) {
              channels.push({ channelId });
            }
          }
        } catch (e) {
          console.log("[lookup] on-chain lookup error:", e.message);
        }
      }
      // Also check hub store for channels with this payer (bounded, single contract reuse)
      const allPayments = await store.listPayments();
      const seenIds = new Set(channels.map(c => c.channelId));
      for (const p of Object.values(allPayments)) {
        if (channels.length >= MAX_LOOKUP_CHANNELS) break;
        if (p.channelId && !seenIds.has(p.channelId)) {
          const ch = await store.getChannel(p.channelId);
          if (ch && ch.participantA && ch.participantA.toLowerCase() === payer) {
            let tb = "0";
            if (roContract) {
              try { const cd = await roContract.getChannel(p.channelId); tb = cd.totalBalance.toString(); } catch (_) {}
            }
            channels.push({ channelId: p.channelId, participantA: ch.participantA, participantB: HUB_ADDRESS, totalBalance: tb });
            seenIds.add(p.channelId);
          }
        }
      }
      return sendJson(res, 200, { payer, channels });
    }

    if (req.method === "GET" && pathname.startsWith("/v1/channels/")) {
      const channelId = pathname.split("/").pop();
      if (!isHex32(channelId)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "invalid channel id"));
      }
      const ch = (await store.getChannel(channelId)) || {
        channelId,
        latestNonce: 0,
        status: "open"
      };
      // SECURITY: redact signatures and raw state — these are close authorizations.
      // Exposing both sigA+sigB would let anyone call cooperativeClose on-chain.
      const { sigA, sigB, latestState, ...safe } = ch;
      // Owner view: participantA may authenticate (subject signature, same
      // scheme as payee reads) to receive the FULL latest state plus a fresh
      // hub counter-signature over it. That is exactly the evidence the payer
      // needs to startClose/challenge after losing local state — and only the
      // hub's own signature is ever released, never the payer's sigA, so the
      // both-signatures-never-exposed invariant holds.
      const ownerAuth = ch.participantA
        ? optionalSubjectReadAuth(req, pathname, ch.participantA)
        : "none";
      if (ownerAuth === "bad") {
        return sendJson(res, 401, makeError("SCP_012_UNAUTHORIZED", "invalid subject signature"));
      }
      let ownerView = null;
      if (ownerAuth === "ok" && latestState) {
        ownerView = {
          latestState,
          latestStateSigB: await signChannelState(latestState, wallet)
        };
      }
      const safeState = latestState ? { balA: latestState.balA, balB: latestState.balB, stateNonce: latestState.stateNonce } : null;
      let onChainTotal = null;
      const roForChannel = getReadOnlyContract();
      if (roForChannel && isHex32(channelId)) {
        try {
          const chData = await roForChannel.getChannel(channelId);
          onChainTotal = chData.totalBalance.toString();
        } catch (_e) { /* ignore */ }
      }
      // Include payer credits by asset plus a temporary legacy scalar field.
      let payerCredit = "0";
      let payerCreditsByAsset = {};
      if (ch.participantA) {
        const creditState = await store.read((s) => ({
          payerCreditsByAsset: getCreditsByAsset(s, ch.participantA),
          payerCredit: getLegacyScalarCredit(s, ch.participantA).toString()
        }));
        payerCredit = creditState.payerCredit;
        payerCreditsByAsset = creditState.payerCreditsByAsset;
      }
      return sendJson(res, 200, {
        ...safe,
        hasSignedState: !!(sigA || sigB),
        onChainTotalBalance: onChainTotal,
        latestState: ownerView ? ownerView.latestState : safeState,
        ...(ownerView ? { latestStateSigB: ownerView.latestStateSigB } : {}),
        payerCreditsByAsset,
        payerCredit
      });
    }

    if (req.method === "GET" && pathname === "/v1/payee/inbox") {
      const parsed = url.parse(req.url, true);
      const payee = String((parsed.query && parsed.query.payee) || "").toLowerCase();
      const since = Number((parsed.query && parsed.query.since) || 0);
      const limitRaw = Number((parsed.query && parsed.query.limit) || 50);
      const limit = Math.min(Math.max(limitRaw, 1), 500);
      if (!isHexAddress(payee)) {
        return sendJson(
          res,
          400,
          makeError("SCP_009_POLICY_VIOLATION", "payee query must be 0x address")
        );
      }
      if (!requireReadAuth(req, res, pathname, payee)) return;
      const ledger = await store.getLedger(payee);
      const items = ledger.filter((x) => Number(x.seq) > since).slice(0, limit);
      const nextCursor = items.length ? Number(items[items.length - 1].seq) : since;
      return sendJson(res, 200, {
        payee,
        since,
        count: items.length,
        nextCursor,
        items
      });
    }

    if (req.method === "GET" && pathname === "/v1/agent/summary") {
      const parsed = url.parse(req.url, true);
      const channelId = parsed.query && parsed.query.channelId;
      if (!channelId || !isHex32(channelId)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "channelId required"));
      }
      const ch = await store.getChannel(channelId);
      if (!ch) {
        return sendJson(res, 200, { channelId, payments: 0, totalSpent: "0", totalFees: "0", latestNonce: 0 });
      }
      // Channel spend/fee totals are the payer's private financial data — gate on
      // the channel's participantA (the paying agent).
      if (ch.participantA && !requireReadAuth(req, res, pathname, ch.participantA)) return;
      const payments = await store.listPaymentsByChannel(channelId);
      return sendJson(res, 200, buildAgentSummary(channelId, ch.latestNonce, payments));
    }

    if (req.method === "GET" && pathname === "/v1/agent/receipts") {
      const parsed = url.parse(req.url, true);
      const channelId = (parsed.query && parsed.query.channelId) || null;
      const payeeFilter = String((parsed.query && parsed.query.payee) || "").toLowerCase();
      const since = Number((parsed.query && parsed.query.since) || 0);
      const limitRaw = Number((parsed.query && parsed.query.limit) || 100);
      const limit = Math.min(Math.max(limitRaw, 1), 1000);
      if (channelId && !isHex32(channelId)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "invalid channelId"));
      }
      if (payeeFilter && !isHexAddress(payeeFilter)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "invalid payee"));
      }

      // Scope the read to whoever owns the data:
      //   payee filter   → that payee's signature
      //   channel filter → the channel's participantA (paying agent)
      //   no filter      → full-ledger dump, admin token only
      if (payeeFilter) {
        if (!requireReadAuth(req, res, pathname, payeeFilter)) return;
      } else if (channelId) {
        const scopeCh = await store.getChannel(channelId);
        if (scopeCh && scopeCh.participantA) {
          if (!requireReadAuth(req, res, pathname, scopeCh.participantA)) return;
        } else if (REQUIRE_READ_AUTH && !requireAdminAuth(req, res)) {
          return;
        }
      } else if (REQUIRE_READ_AUTH && !requireAdminAuth(req, res)) {
        return;
      }

      let payments;
      if (channelId) {
        payments = await store.listPaymentsByChannel(channelId);
      } else if (payeeFilter) {
        payments = await store.listPaymentsByPayee(payeeFilter);
      } else {
        payments = Object.values(await store.listPayments());
      }
      return sendJson(res, 200, buildAgentReceipts(payments, {
        since,
        limit,
        channelId,
        payee: payeeFilter
      }));
    }

    if (req.method === "GET" && pathname === "/v1/payee/balance") {
      const parsed = url.parse(req.url, true);
      const payee = String((parsed.query && parsed.query.payee) || "").toLowerCase();
      if (!isHexAddress(payee)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "payee must be 0x address"));
      }
      if (!requireReadAuth(req, res, pathname, payee)) return;
      const ledger = await store.getLedger(payee);
      let earned = 0n;
      let settled = 0n;
      for (const entry of ledger) {
        const amt = BigInt(entry.amount);
        if (entry.status === "refunded") {
          // Full refund — subtract the refunded amount (not the full original)
          const refunded = BigInt(entry.refundAmount || entry.amount);
          earned += amt - refunded;
          continue;
        }
        if (entry.status === "partially_refunded") {
          const refunded = BigInt(entry.refundAmount || "0");
          earned += amt - refunded;
          continue;
        }
        earned += amt;
        if (entry.status === "settled") settled += amt;
      }
      return sendJson(res, 200, {
        payee,
        earned: earned.toString(),
        settled: settled.toString(),
        unsettled: (earned - settled).toString(),
        payments: ledger.length
      });
    }

    if (req.method === "GET" && pathname === "/v1/payee/receipts") {
      const parsed = url.parse(req.url, true);
      const payee = String((parsed.query && parsed.query.payee) || "").toLowerCase();
      const since = Number((parsed.query && parsed.query.since) || 0);
      const statusFilter = String((parsed.query && parsed.query.status) || "").toLowerCase();
      const limitRaw = Number((parsed.query && parsed.query.limit) || 100);
      const limit = Math.min(Math.max(limitRaw, 1), 1000);
      if (!isHexAddress(payee)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "payee must be 0x address"));
      }
      if (statusFilter && statusFilter !== "issued" && statusFilter !== "settled" && statusFilter !== "refunded") {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "status must be issued|settled|refunded"));
      }
      if (!requireReadAuth(req, res, pathname, payee)) return;

      const ledger = await store.getLedger(payee);
      const filtered = ledger
        .filter((x) => Number(x.createdAt || 0) > since)
        .filter((x) => !statusFilter || String(x.status || "").toLowerCase() === statusFilter)
        .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0))
        .slice(0, limit);
      const nextCursor = filtered.length ? Number(filtered[filtered.length - 1].createdAt || since) : since;

      return sendJson(res, 200, {
        payee,
        since,
        count: filtered.length,
        nextCursor,
        items: filtered
      });
    }

    // --- Hub↔Payee channel management ---

    if (req.method === "POST" && pathname === "/v1/hub/open-payee-channel") {
      const body = await parseBody(req);
      const payee = String(body.payee || "").toLowerCase();
      if (!isHexAddress(payee)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "payee must be 0x address"));
      }
      if (!(await requirePayeeWrite(req, res, pathname, payee, body))) return;
      const signer = getHubSigner();
      if (!signer || !CONTRACT_ADDRESS) {
        return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE", "hub has no on-chain provider or contract (set RPC_URL, CONTRACT_ADDRESS)", true));
      }
      const existing = await store.getHubChannel(payee);
      if (existing && existing.channelId && existing.status !== "closed") {
        return sendJson(res, 200, { channelId: existing.channelId, message: "already open", ...existing });
      }
      const asset = body.asset || ethers.constants.AddressZero;
      const deposit = BigInt(body.deposit || "0");
      const challengePeriod = Number(body.challengePeriodSec || 300);
      const expiry = Number(body.channelExpiry || now() + 86400);
      // Random suffix so two opens for the same payee in the same second don't
      // derive the same channel salt (→ CREATE2 collision → guaranteed revert).
      const salt = ethers.utils.formatBytes32String(`hb-${now()}-${crypto.randomBytes(4).toString("hex")}`);

      try {
        const contract = new ethers.Contract(CONTRACT_ADDRESS, CHANNEL_ABI, signer);
        const txOpts = asset === ethers.constants.AddressZero
          ? { value: deposit, gasLimit: 200000 }
          : { gasLimit: 200000 };
        const tx = await contract.openChannel(
          ethers.utils.getAddress(payee), asset, deposit,
          challengePeriod, expiry, salt, HUB_FLAG_A_IS_HUB, txOpts
        );
        const rc = await tx.wait(1);
        const ev = rc.events.find(e => e.event === "ChannelOpened");
        const channelId = ev.args.channelId;
        const hubChannel = {
          channelId,
          payee: ethers.utils.getAddress(payee),
          asset,
          totalDeposit: deposit.toString(),
          balA: deposit.toString(),
          balB: "0",
          status: "open",
          nonce: 0,
          latestState: null,
          sigA: null,
          txHash: tx.hash
        };
        await store.setHubChannel(payee, hubChannel);
        return sendJson(res, 200, hubChannel);
      } catch (err) {
        return sendJson(res, 500, makeError("SCP_011_SETTLEMENT_FAILED", err.message || "open channel failed", true));
      }
    }

    if (req.method === "POST" && pathname === "/v1/hub/register-payee-channel") {
      const body = await parseBody(req);
      const payee = String(body.payee || "").toLowerCase();
      if (!isHexAddress(payee) || !body.channelId || !isHex32(body.channelId)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "payee and 0x32 channelId required"));
      }
      if (!(await requirePayeeWrite(req, res, pathname, payee, body))) return;
      const existing = await store.getHubChannel(payee);
      if (existing && existing.channelId && existing.status !== "closed") {
        return sendJson(res, 200, { message: "already registered", ...existing });
      }
      // SECURITY: never trust the caller's totalDeposit. Read the channel from
      // chain and derive the deposit/asset from on-chain truth — otherwise a
      // payee could register an inflated balance and corrupt hub accounting.
      const roReg = getReadOnlyContract();
      if (!roReg) {
        return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE",
          "on-chain verification required to register a payee channel (set RPC_URL, CONTRACT_ADDRESS)", true));
      }
      let onChainReg;
      try {
        onChainReg = await roReg.getChannel(body.channelId);
      } catch (e) {
        return sendJson(res, 409, makeError("SCP_007_CHANNEL_NOT_FOUND",
          "on-chain channel lookup failed: " + (e.message || "unknown error")));
      }
      if (!onChainReg || !onChainReg.participantA ||
          onChainReg.participantA === ethers.constants.AddressZero) {
        return sendJson(res, 409, makeError("SCP_007_CHANNEL_NOT_FOUND", "channel does not exist on-chain"));
      }
      const regPA = String(onChainReg.participantA).toLowerCase();
      const regPB = String(onChainReg.participantB).toLowerCase();
      // The hub must be one participant and the payee the other.
      if (regPA !== HUB_ADDRESS.toLowerCase() && regPB !== HUB_ADDRESS.toLowerCase()) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "hub is not a participant in this channel"));
      }
      if (regPA !== payee && regPB !== payee) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "payee is not a participant in this channel"));
      }
      const verifiedDeposit = BigInt(onChainReg.totalBalance.toString()).toString();
      const verifiedAsset = String(onChainReg.asset || ethers.constants.AddressZero);
      const hubChannel = {
        channelId: body.channelId,
        payee: ethers.utils.getAddress(payee),
        asset: verifiedAsset,
        totalDeposit: verifiedDeposit,
        balA: verifiedDeposit,
        balB: "0",
        status: "open",
        nonce: 0,
        latestState: null,
        sigA: null
      };
      await store.setHubChannel(payee, hubChannel);
      return sendJson(res, 200, hubChannel);
    }

    if (req.method === "GET" && pathname === "/v1/payee/channel-state") {
      const parsed = url.parse(req.url, true);
      const payee = String((parsed.query && parsed.query.payee) || "").toLowerCase();
      if (!isHexAddress(payee)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "payee must be 0x address"));
      }
      // SECURITY: this response includes sigA, the hub's half of the cooperative
      // close authorization. Only the payee (who holds the matching key) may read
      // it — otherwise it leaks a close credential to any anonymous caller.
      if (!requirePayeeAuth(req, res, pathname, payee, {})) return;
      const hc = await store.getHubChannel(payee);
      if (!hc || !hc.channelId) {
        return sendJson(res, 404, makeError("SCP_007_CHANNEL_NOT_FOUND", "no hub channel for this payee"));
      }
      return sendJson(res, 200, {
        channelId: hc.channelId,
        payee: hc.payee,
        asset: hc.asset,
        totalDeposit: hc.totalDeposit,
        balA: hc.balA,
        balB: hc.balB,
        status: hc.status || "open",
        nonce: hc.nonce,
        latestState: hc.latestState,
        sigA: hc.sigA
      });
    }

    if (req.method === "POST" && pathname === "/v1/payee/settle") {
      const body = await parseBody(req);
      const payee = String(body.payee || "").toLowerCase();
      if (!isHexAddress(payee)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "payee must be 0x address"));
      }
      if (!(await requirePayeeWrite(req, res, pathname, payee, body))) return;
      const signer = getHubSigner();
      if (!signer) {
        return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE", "hub has no on-chain provider (set RPC_URL)", true));
      }
      // Normalize like credit/pay + credit/withdraw do: ledger entries store the
      // asset as a 0x address, so a caller passing asset:"eth" must resolve to
      // the zero address or it matches nothing ("nothing to settle") and the
      // idempotency scope key diverges between the two spellings.
      const asset = normalizeAssetKey(body.asset || ethers.constants.AddressZero);
      let settlementMode;
      try {
        settlementMode = parseSettlementMode(body.mode);
      } catch (e) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", e.message));
      }
      let idemKey;
      try {
        idemKey = parseIdempotencyKey(req, body);
      } catch (e) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", e.message));
      }
      // SECURITY (settle ↔ fold double-payout guard): a payee that also acts as a
      // payer can fold its credit into an on-chain-collectible channel close.
      // settle pays a payee's earnings out on-chain AND retires the matching
      // credit — but credit reserved for an outstanding fold is already committed
      // to a close the payer can enforce alone, so settling it here would pay the
      // same value twice (once via settle, once via cooperativeClose of the fold).
      // Refuse until the close resolves (confirm-close) or its fold expires.
      const settleReserved = await store.read((s) => reservedCloseCredit(s, payee, asset).toString());
      if (BigInt(settleReserved) > 0n) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
          "credit for this asset is reserved for a pending channel close; confirm the close on-chain (or let its fold expire) before settling"));
      }
      const settlementId = randomId("stl");
      const idemScopeKey = idemKey ? `${payee}:${asset.toLowerCase()}:${settlementMode}:${idemKey}` : "";
      let idemReplay = null;

      // ONE atomic tx: idempotency check, entry reservation, the pre-send
      // credit debit, and the settlement record. The record is written even
      // without an idempotency key so that a crash at ANY later point leaves an
      // addressable trail — /v1/admin/settlements/recover resolves stuck
      // records against the chain.
      // SECURITY: only sum entries matching the requested asset to prevent
      // cross-asset errors.
      let unsettled = 0n;
      let unsettledEntries = [];
      let creditReserved = 0n;
      const normalizedAsset = asset.toLowerCase();
      await store.tx((s) => {
        // Reset accumulators at mutator entry: RedisBackend.tx() re-runs the
        // mutator on a fresh state when its optimistic CAS loses a race, and
        // these live outside the mutator. Without the reset a retry would
        // double-count `unsettled` and over-send on-chain.
        unsettled = 0n;
        unsettledEntries = [];
        creditReserved = 0n;
        idemReplay = null;
        if (!s.settlementsByIdempotency || typeof s.settlementsByIdempotency !== "object") {
          s.settlementsByIdempotency = {};
        }
        if (!s.settlements || typeof s.settlements !== "object") {
          s.settlements = {};
        }
        if (idemScopeKey) {
          const existingId = s.settlementsByIdempotency[idemScopeKey];
          if (existingId && s.settlements[existingId]) {
            idemReplay = s.settlements[existingId];
            return;
          }
          s.settlementsByIdempotency[idemScopeKey] = settlementId;
        }
        const entries = s.payeeLedger[payee] || [];
        for (const entry of entries) {
          if (entry.status === "issued" && String(entry.asset || "").toLowerCase() === normalizedAsset) {
            unsettled += BigInt(entry.amount);
            entry.status = "settling";
            entry.settlementId = settlementId;
            unsettledEntries.push({
              paymentId: entry.paymentId,
              amount: entry.amount
            });
          }
        }
        // SECURITY (double-payout guard): debit the payer's matching credit for
        // this earning BEFORE the on-chain send, not after it confirms. A
        // concurrent /v1/credit/withdraw gates purely on getCredit(); if the
        // credit is still present during the on-chain confirmation window it
        // would pay the same earning out of the hot wallet — a double payout.
        // Debiting here (inside the same reserve tx that flips entries to
        // "settling") closes that window. The catch re-credits exactly this
        // amount if the settlement tx definitively never lands.
        if (unsettled > 0n) {
          const cur = getCredit(s, payee, asset);
          creditReserved = cur > unsettled ? unsettled : cur;
          if (creditReserved > 0n) subCredit(s, payee, asset, creditReserved);
        }
        s.settlements[settlementId] = {
          settlementId,
          payee,
          asset,
          mode: settlementMode,
          idempotencyKey: idemKey || null,
          status: unsettled > 0n ? "pending" : "completed",
          amount: unsettled.toString(),
          settledCount: unsettledEntries.length,
          creditReserved: creditReserved.toString(),
          txHash: null,
          createdAt: now(),
          ...(unsettled > 0n ? {} : { completedAt: now() })
        };
      });
      if (idemReplay) {
        if (idemReplay.status === "completed") {
          return sendJson(res, 200, {
            payee: idemReplay.payee,
            amount: idemReplay.amount,
            asset: idemReplay.asset,
            txHash: idemReplay.txHash,
            settledCount: idemReplay.settledCount,
            mode: idemReplay.mode,
            settlementId: idemReplay.settlementId,
            idempotentReplay: true
          });
        }
        if (idemReplay.status === "pending" || idemReplay.status === "broadcast") {
          return sendJson(
            res,
            409,
            makeError("SCP_011_SETTLEMENT_IN_PROGRESS", "idempotent settlement is still pending", true)
          );
        }
        return sendJson(
          res,
          409,
          makeError("SCP_011_SETTLEMENT_FAILED", "idempotent settlement previously failed; use a new key", true)
        );
      }
      if (unsettled === 0n) {
        return sendJson(res, 200, { payee, amount: "0", message: "nothing to settle", mode: settlementMode });
      }

      // Send on-chain
      let txHash;
      let closeChannelId = null;
      let closeSigB = "";
      // knownRevert marks failures where the chain DEFINITIVELY rejected the
      // tx (mined with status 0) — only then is unwinding the reservation
      // safe. Everything else after broadcast is an UNKNOWN outcome.
      const failSettlement = (status, code, message, opts = {}) => {
        const err = new Error(message);
        err.httpStatus = status;
        err.errorCode = code;
        err.knownRevert = !!opts.knownRevert;
        throw err;
      };
      // Persist the tx hash the moment the node accepts the broadcast — BEFORE
      // waiting for confirmation. A crash mid-wait then leaves a record that
      // names the tx, so recovery can check the receipt instead of guessing.
      let broadcastHash = null;
      const recordBroadcast = async (tx, extra = {}) => {
        broadcastHash = tx.hash;
        await store.tx((s) => {
          if (!s.settlements) s.settlements = {};
          s.settlements[settlementId] = {
            ...(s.settlements[settlementId] || {}),
            status: "broadcast",
            txHash: tx.hash,
            txNonce: tx.nonce != null ? Number(tx.nonce) : null,
            broadcastAt: now(),
            ...extra
          };
        });
      };
      try {
        if (settlementMode === "cooperative_close") {
          if (!CONTRACT_ADDRESS) {
            failSettlement(503, "SCP_010_SETTLEMENT_UNAVAILABLE", "contract address required for cooperative_close settlement");
          }
          const hc = await store.getHubChannel(payee);
          if (!hc || !hc.channelId || hc.status === "closed" || !hc.latestState || !hc.sigA) {
            failSettlement(409, "SCP_007_CHANNEL_NOT_FOUND", "no open hub-payee channel with signed state");
          }
          let channelBalB;
          try {
            channelBalB = BigInt(hc.balB || "0");
          } catch (_e) {
            failSettlement(409, "SCP_009_POLICY_VIOLATION", "invalid hub-payee channel balance");
          }
          if (channelBalB !== unsettled) {
            failSettlement(
              409,
              "SCP_009_POLICY_VIOLATION",
              "hub-payee channel balB does not match unsettled ledger; use direct mode or reopen channel"
            );
          }
          closeSigB = typeof body.sigB === "string" ? body.sigB : "";
          if (!closeSigB) {
            failSettlement(400, "SCP_009_POLICY_VIOLATION", "sigB is required for cooperative_close settlement");
          }
          let recoveredB;
          try {
            recoveredB = recoverChannelStateSigner(hc.latestState, closeSigB);
          } catch (_e) {
            failSettlement(409, "SCP_009_POLICY_VIOLATION", "invalid sigB");
          }
          if (!recoveredB || recoveredB.toLowerCase() !== payee.toLowerCase()) {
            failSettlement(409, "SCP_009_POLICY_VIOLATION", "sigB must recover to payee");
          }
          // Pre-check on-chain closing state: cooperativeClose on a channel in
          // unilateral close is a guaranteed revert — refuse before burning gas.
          // A failed read is only advisory (the tx below is authoritative).
          const roSettle = getReadOnlyContract();
          if (roSettle) {
            try {
              const preClose = await roSettle.getChannel(hc.channelId);
              if (preClose.isClosing) {
                failSettlement(409, "SCP_009_POLICY_VIOLATION",
                  "channel is in unilateral close on-chain — cooperative settlement unavailable");
              }
            } catch (e) {
              if (e.httpStatus) throw e;
              console.warn("[settle] isClosing pre-check failed (continuing):", e.message);
            }
          }
          const contract = new ethers.Contract(CONTRACT_ADDRESS, CHANNEL_ABI, signer);
          const tx = await contract.cooperativeClose(hc.latestState, hc.sigA, closeSigB, { gasLimit: 250000 });
          await recordBroadcast(tx, { closeChannelId: hc.channelId, closeSigB });
          const receipt = await tx.wait(1);
          if (!receipt || Number(receipt.status) !== 1) {
            failSettlement(500, "SCP_011_SETTLEMENT_FAILED", "cooperative close reverted", { knownRevert: true });
          }
          txHash = tx.hash;
          closeChannelId = hc.channelId;
        } else {
          const hc = await store.getHubChannel(payee);
          if (hc && hc.channelId && hc.status !== "closed" && hc.latestState && hc.sigA) {
            let collectibleBalB;
            try {
              collectibleBalB = BigInt(hc.balB || "0");
            } catch (_e) {
              failSettlement(409, "SCP_009_POLICY_VIOLATION", "invalid hub-payee channel balance");
            }
            if (collectibleBalB > 0n) {
              failSettlement(
                409,
                "SCP_009_POLICY_VIOLATION",
                "direct settlement unsafe while hub-payee channel still has collectible balB; use cooperative_close"
              );
            }
          }
          if (asset === ethers.constants.AddressZero) {
            const tx = await signer.sendTransaction({
              to: ethers.utils.getAddress(payee),
              value: unsettled,
              gasLimit: 21000
            });
            await recordBroadcast(tx);
            const receipt = await tx.wait(1);
            if (!receipt || Number(receipt.status) !== 1) {
              failSettlement(500, "SCP_011_SETTLEMENT_FAILED", "settlement transaction reverted", { knownRevert: true });
            }
            txHash = tx.hash;
          } else {
            const erc20 = new ethers.Contract(
              asset,
              ["function transfer(address to, uint256 amount) returns (bool)"],
              signer
            );
            const tx = await erc20.transfer(ethers.utils.getAddress(payee), unsettled, { gasLimit: 60000 });
            await recordBroadcast(tx);
            const receipt = await tx.wait(1);
            if (!receipt || Number(receipt.status) !== 1) {
              failSettlement(500, "SCP_011_SETTLEMENT_FAILED", "settlement token transfer reverted", { knownRevert: true });
            }
            txHash = tx.hash;
          }
        }
      } catch (err) {
        // Outcome-aware unwind. Reverting the reservation (entries → issued,
        // re-credit) is only safe when the settlement can NEVER pay out: it was
        // never broadcast, or the chain mined it with status 0. A broadcast tx
        // whose confirmation merely errored (RPC blip, timeout, process about
        // to die) may still mine — unwinding it would re-open the double-payout
        // this reservation exists to prevent. Leave those reserved and resolve
        // them against the chain via /v1/admin/settlements/recover.
        if (broadcastHash && !err.knownRevert) {
          await store.tx((s) => {
            if (!s.settlements) s.settlements = {};
            s.settlements[settlementId] = {
              ...(s.settlements[settlementId] || {}),
              status: "broadcast",
              lastError: err.message || "confirmation failed",
              lastErrorAt: now()
            };
          });
          return sendJson(res, 503, makeError("SCP_011_SETTLEMENT_FAILED",
            `settlement tx ${broadcastHash} broadcast but unconfirmed; resolve via /v1/admin/settlements/recover`, true));
        }
        await store.tx((s) => {
          const entries = s.payeeLedger[payee] || [];
          for (const entry of entries) {
            if (entry.status === "settling" && entry.settlementId === settlementId) {
              entry.status = "issued";
              delete entry.settlementId;
            }
          }
          // Undo the reserve-tx credit debit: the settlement definitively did
          // not complete, so the earning is redeemable again (via a fresh
          // settle or withdraw).
          if (creditReserved > 0n) addCredit(s, payee, asset, creditReserved);
          if (!s.settlements) s.settlements = {};
          s.settlements[settlementId] = {
            ...(s.settlements[settlementId] || {}),
            settlementId,
            payee,
            asset,
            status: "failed",
            mode: settlementMode,
            code: err.errorCode || "SCP_011_SETTLEMENT_FAILED",
            error: err.message || "tx failed",
            failedAt: now()
          };
        });
        const statusCode = Number(err.httpStatus) || 500;
        const errorCode = err.errorCode || "SCP_011_SETTLEMENT_FAILED";
        return sendJson(res, statusCode, makeError(errorCode, err.message || "tx failed", statusCode >= 500));
      }

      // Mark entries settled. Credit was already debited in the reserve tx above
      // (before the on-chain send) to close the settle↔withdraw double-payout
      // window, so it is NOT debited again here.
      await store.tx((s) => {
        const entries = s.payeeLedger[payee] || [];
        for (const entry of entries) {
          if (entry.status === "settling" && entry.settlementId === settlementId) {
            entry.status = "settled";
            entry.settleTx = txHash;
            entry.settledAt = now();
            delete entry.settlementId;
          }
        }
        if (creditReserved > 0n) {
          console.log("[settle] credit reserved+debited pre-send for", payee, "asset:", normalizeAssetKey(asset), "by", creditReserved.toString());
        }
        if (!s.settlements) s.settlements = {};
        s.settlements[settlementId] = {
          ...(s.settlements[settlementId] || {}),
          settlementId,
          payee,
          asset,
          status: "completed",
          mode: settlementMode,
          amount: unsettled.toString(),
          txHash,
          settledCount: unsettledEntries.length,
          completedAt: now()
        };
        if (settlementMode === "cooperative_close") {
          const hc = s.hubChannels && s.hubChannels[payee];
          if (hc && hc.channelId === closeChannelId) {
            hc.status = "closed";
            hc.closedAt = now();
            hc.closeTx = txHash;
            hc.sigB = closeSigB;
          }
        }
      });

      return sendJson(res, 200, {
        payee,
        amount: unsettled.toString(),
        asset,
        mode: settlementMode,
        txHash,
        settledCount: unsettledEntries.length,
        ...(settlementMode === "cooperative_close" ? { channelId: closeChannelId } : {}),
        ...(idemScopeKey ? { settlementId } : {})
      });
    }

    // --- Webhooks ---

    if (req.method === "GET" && pathname === "/v1/webhooks") {
      if (!requireAdminAuth(req, res)) return;
      const parsed = url.parse(req.url, true);
      const channelId = (parsed.query && parsed.query.channelId) || null;
      // Redact secrets — operators need to audit which hooks exist, not re-read
      // the HMAC signing keys.
      const hooks = webhooks.list(channelId).map(redactHook);
      return sendJson(res, 200, { count: hooks.length, webhooks: hooks });
    }

    if (req.method === "POST" && pathname === "/v1/webhooks") {
      if (!requireAdminAuth(req, res)) return;
      const body = await parseBody(req);
      const result = webhooks.register({
        url: body.url,
        events: body.events,
        channelId: body.channelId,
        secret: body.secret
      });
      if (result.error) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", result.error));
      return sendJson(res, 201, result);
    }

    if (pathname.startsWith("/v1/webhooks/")) {
      if (!requireAdminAuth(req, res)) return;
      const webhookId = pathname.split("/").pop();
      if (req.method === "GET") {
        const hook = webhooks.get(webhookId);
        if (!hook) return sendJson(res, 404, makeError("SCP_009_POLICY_VIOLATION", "webhook not found"));
        // SECURITY: never echo the HMAC signing secret back on read.
        return sendJson(res, 200, redactHook(hook));
      }
      if (req.method === "PATCH") {
        const body = await parseBody(req);
        const existing = webhooks.get(webhookId);
        if (!existing) return sendJson(res, 404, makeError("SCP_009_POLICY_VIOLATION", "webhook not found"));
        const hook = webhooks.update(webhookId, body);
        if (!hook) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "invalid webhook update"));
        return sendJson(res, 200, redactHook(hook));
      }
      if (req.method === "DELETE") {
        const removed = webhooks.remove(webhookId);
        if (!removed) return sendJson(res, 404, makeError("SCP_009_POLICY_VIOLATION", "webhook not found"));
        return sendJson(res, 200, { deleted: true });
      }
    }

    if (req.method === "POST" && pathname === "/v1/events/emit") {
      if (!requireAdminAuth(req, res)) return;
      const body = await parseBody(req);
      const validEvents = Object.values(EVENT);
      if (!body.event || !validEvents.includes(body.event)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "invalid event type"));
      }
      const entry = webhooks.emit(body.event, body.data || {});
      return sendJson(res, 200, { ok: true, seq: entry.seq });
    }

    if (req.method === "GET" && pathname === "/v1/events") {
      if (!requireAdminAuth(req, res)) return;
      const parsed = url.parse(req.url, true);
      const since = Number(parsed.query.since || 0);
      const channelId = parsed.query.channelId || parsed.query.channel || null;
      const limit = Number(parsed.query.limit || 50);
      return sendJson(res, 200, webhooks.poll({ since, channelId, limit }));
    }

    // Operator reconciliation: total outstanding credit liability per asset.
    // Credits are claims against the hub's on-chain funds — this is the number
    // to compare against the hub wallet + channel balances so a drift (bug,
    // missed debit, unexpected liability growth) is visible before it matters.
    if (req.method === "GET" && pathname === "/v1/admin/credits") {
      if (!requireAdminAuth(req, res)) return;
      const summary = await store.read((s) => {
        const byAsset = {};
        let holders = 0;
        for (const bucket of Object.values(s.payerCredits || {})) {
          if (!bucket || typeof bucket !== "object") continue;
          let any = false;
          for (const [asset, val] of Object.entries(bucket)) {
            const v = BigInt(String(val || "0"));
            if (v <= 0n) continue;
            any = true;
            byAsset[asset] = ((byAsset[asset] || 0n) + v);
          }
          if (any) holders += 1;
        }
        const totals = {};
        for (const [asset, v] of Object.entries(byAsset)) totals[asset] = v.toString();
        return {
          creditTotalsByAsset: totals,
          creditHolders: holders,
          spentWithdrawNonces: Object.keys(s.spentWithdrawNonces || {}).length,
          spentCreditNonces: Object.keys(s.spentCreditNonces || {}).length
        };
      });
      return sendJson(res, 200, { ok: true, hubAddress: HUB_ADDRESS, ...summary });
    }

    // --- Admin: chain-aware recovery of settlements stranded mid-flight ---
    // A crash between the reserve tx and completion leaves ledger entries in
    // "settling" and (possibly) a broadcast tx of unknown fate. Guessing is
    // unsafe in both directions: reverting a settlement that actually mined
    // double-pays; finalizing one that never mined confiscates the earning.
    // This endpoint resolves each stuck record against the chain:
    //   txHash + receipt ok      → finalize (entries settled, record completed)
    //   txHash + receipt reverted → revert  (entries issued, credit restored)
    //   txHash + no receipt      → revert only if the signer nonce moved past
    //                              it (it can never mine), else report/force
    //   no txHash                → cooperative_close verifies via the channel
    //                              state on-chain; direct requires force
    if (req.method === "POST" && pathname === "/v1/admin/settlements/recover") {
      if (!requireAdminAuth(req, res)) return;
      const body = await parseBody(req);
      const maxAgeSec = Math.max(0, Number(body.maxAgeSec != null ? body.maxAgeSec : 600));
      const dryRun = !!body.dryRun;
      const force = !!body.force;
      const onlyId = typeof body.settlementId === "string" ? body.settlementId : null;
      const provider = makeProvider();
      if (!provider) {
        return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE", "RPC not configured", true));
      }
      const cutoff = now() - maxAgeSec;
      const stuck = await store.read((s) => {
        const out = [];
        for (const rec of Object.values(s.settlements || {})) {
          if (!rec || typeof rec !== "object") continue;
          if (onlyId && rec.settlementId !== onlyId) continue;
          if (rec.status !== "pending" && rec.status !== "broadcast") continue;
          if (!onlyId && Number(rec.createdAt || 0) > cutoff) continue;
          out.push({ ...rec });
        }
        return out;
      });

      const finalizeRecovered = (rec, reason) => store.tx((s) => {
        const entries = (s.payeeLedger && s.payeeLedger[rec.payee]) || [];
        for (const entry of entries) {
          if (entry.status === "settling" && entry.settlementId === rec.settlementId) {
            entry.status = "settled";
            entry.settleTx = rec.txHash || null;
            entry.settledAt = now();
            delete entry.settlementId;
          }
        }
        if (rec.mode === "cooperative_close" && rec.closeChannelId && s.hubChannels) {
          const hc = s.hubChannels[rec.payee];
          if (hc && hc.channelId === rec.closeChannelId) {
            hc.status = "closed";
            hc.closedAt = now();
            hc.closeTx = rec.txHash || null;
            if (rec.closeSigB) hc.sigB = rec.closeSigB;
          }
        }
        if (!s.settlements) s.settlements = {};
        s.settlements[rec.settlementId] = {
          ...(s.settlements[rec.settlementId] || {}),
          status: "completed",
          recoveredAt: now(),
          recoveryReason: reason,
          completedAt: now()
        };
      });

      const revertRecovered = (rec, reason) => store.tx((s) => {
        const entries = (s.payeeLedger && s.payeeLedger[rec.payee]) || [];
        for (const entry of entries) {
          if (entry.status === "settling" && entry.settlementId === rec.settlementId) {
            entry.status = "issued";
            delete entry.settlementId;
          }
        }
        let reserved = 0n;
        try { reserved = BigInt(rec.creditReserved || "0"); } catch (_e) { reserved = 0n; }
        if (reserved > 0n) addCredit(s, rec.payee, rec.asset, reserved);
        if (!s.settlements) s.settlements = {};
        s.settlements[rec.settlementId] = {
          ...(s.settlements[rec.settlementId] || {}),
          status: "failed",
          recoveredAt: now(),
          recoveryReason: reason,
          failedAt: now()
        };
      });

      const results = [];
      for (const rec of stuck) {
        const r = {
          settlementId: rec.settlementId,
          payee: rec.payee,
          asset: rec.asset,
          mode: rec.mode,
          txHash: rec.txHash || null,
          action: "none",
          reason: ""
        };
        try {
          if (rec.txHash) {
            const receipt = await provider.getTransactionReceipt(rec.txHash);
            if (receipt && Number(receipt.status) === 1) {
              r.action = "finalize";
              r.reason = "settlement tx mined successfully";
            } else if (receipt) {
              r.action = "revert";
              r.reason = "settlement tx reverted on-chain";
            } else {
              const confirmedNonce = await provider.getTransactionCount(HUB_ADDRESS);
              if (rec.txNonce != null && confirmedNonce > Number(rec.txNonce)) {
                r.action = "revert";
                r.reason = `signer nonce ${confirmedNonce} passed tx nonce ${rec.txNonce} without mining it — tx can never land`;
              } else if (force) {
                r.action = "revert";
                r.reason = "forced: no receipt, tx may still be in the mempool";
              } else {
                r.reason = "no receipt yet and the tx nonce is still live — wait, or pass force:true";
              }
            }
          } else if (rec.mode === "cooperative_close") {
            const chanId = rec.closeChannelId
              || (await store.read((s) => (s.hubChannels && s.hubChannels[rec.payee] && s.hubChannels[rec.payee].channelId) || null));
            const roC = getReadOnlyContract();
            if (chanId && roC) {
              const cd = await roC.getChannel(chanId);
              if (cd.totalBalance.isZero()) {
                r.action = "finalize";
                r.reason = "hub-payee channel is closed on-chain — the close landed before the crash";
              } else {
                r.action = "revert";
                r.reason = "hub-payee channel still open on-chain — the close never landed";
              }
            } else if (force) {
              r.action = "revert";
              r.reason = "forced: channel unknown / RPC unavailable";
            } else {
              r.reason = "cannot verify channel state — pass force:true to revert";
            }
          } else if (force) {
            r.action = "revert";
            r.reason = "forced: crashed before the broadcast was recorded";
          } else {
            r.reason = "no tx hash recorded (crashed around send) — a direct transfer cannot be verified; pass force:true to revert";
          }
          if (!dryRun && (r.action === "finalize" || r.action === "revert")) {
            if (r.action === "finalize") await finalizeRecovered(rec, r.reason);
            else await revertRecovered(rec, r.reason);
            r.applied = true;
          }
        } catch (e) {
          r.action = "error";
          r.reason = e.message || "recovery check failed";
        }
        results.push(r);
      }
      return sendJson(res, 200, { count: results.length, dryRun, force, results });
    }

    // --- Payer cooperative close: hub returns sigB so payer can close on-chain ---
    if (req.method === "POST" && pathname.startsWith("/v1/channels/") && pathname.endsWith("/close")) {
      const parts = pathname.split("/");
      const channelId = parts[parts.length - 2];
      if (!isHex32(channelId)) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "invalid channel id"));
      const body = await parseBody(req);
      const { sig } = body;
      if (!sig) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "sig required (sign channelId)"));
      // Verify payer owns the channel
      let recovered;
      try {
        recovered = ethers.utils.verifyMessage(ethers.utils.arrayify(channelId), sig);
      } catch (_e) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "invalid signature"));
      }
      let ch = await store.getChannel(channelId);
      // For nonce-0 channels (no tickets issued), create state from on-chain data
      if (!ch || !ch.latestState) {
        try {
          const signer = getHubSigner();
          const contract = new ethers.Contract(CONTRACT_ADDRESS, CHANNEL_ABI, signer);
          const onChain = await contract.getChannel(channelId);
          const total = onChain.totalBalance.toBigInt();
          if (total === 0n) return sendJson(res, 409, makeError("SCP_007_CHANNEL_NOT_FOUND", "channel already closed on-chain"));
          const pA = onChain.participantA || onChain[0];
          const pB = onChain.participantB || onChain[1];
          // H8: verify hub is a participant in this channel
          if (pA.toLowerCase() !== HUB_ADDRESS.toLowerCase() && pB.toLowerCase() !== HUB_ADDRESS.toLowerCase()) {
            return sendJson(res, 403, makeError("SCP_009_POLICY_VIOLATION", "hub is not a participant in this channel"));
          }
          ch = {
            channelId, participantA: pA, participantB: pB,
            latestState: { channelId, balA: total.toString(), balB: "0", stateNonce: 0, locksRoot: ethers.constants.HashZero, contextHash: ethers.constants.HashZero },
            latestNonce: 0, status: "open"
          };
        } catch (e) {
          return sendJson(res, 404, makeError("SCP_007_CHANNEL_NOT_FOUND", "channel not found: " + e.message));
        }
      }
      if (recovered.toLowerCase() !== (ch.participantA || "").toLowerCase()) {
        return sendJson(res, 403, makeError("SCP_009_POLICY_VIOLATION", "sig must be from participantA"));
      }
      // Repeated close requests are allowed — each issues a close state at a
      // strictly higher nonce (see the nonce burn below), so newer requests
      // supersede older ones economically. A small cap bounds how many
      // unresolved hub signatures can be outstanding per channel.
      const MAX_OUTSTANDING_CLOSE_STATES = 50;
      // Apply payer credit to channel state before closing
      const hubSigner = getHubSigner();
      if (!hubSigner) return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE", "hub signer not available"));
      // Fetch on-chain totalBalance to ensure balA+balB matches contract
      let onChainTotal;
      let closeAsset = normalizeAssetKey(ch.asset || ethers.constants.AddressZero);
      try {
        const _roC = getReadOnlyContract() || new ethers.Contract(CONTRACT_ADDRESS, CHANNEL_ABI, hubSigner);
        const onChainData = await _roC.getChannel(channelId);
        onChainTotal = onChainData.totalBalance.toBigInt();
        closeAsset = normalizeAssetKey(onChainData.asset || closeAsset);
        if (onChainTotal === 0n) {
          return sendJson(res, 409, makeError("SCP_007_CHANNEL_NOT_FOUND", "channel already closed on-chain"));
        }
        // A channel in unilateral close can no longer cooperativeClose — issuing
        // sigB here would only send the payer to a guaranteed revert.
        if (onChainData.isClosing) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
            "channel is in unilateral close on-chain — use challenge/finalize instead"));
        }
      } catch (e) {
        return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE", "on-chain lookup failed: " + e.message));
      }
      const payerKey = recovered.toLowerCase();
      const hubBalA = BigInt(ch.latestState.balA || "0");
      const hubBalB = BigInt(ch.latestState.balB || "0");
      const hubTotal = hubBalA + hubBalB;
      // Reconcile: give any drift (from fees/rounding) to payer
      const drift = onChainTotal - hubTotal;
      let baseBalA = hubBalA + (drift > 0n ? drift : 0n);
      let baseBalB = hubBalB - (drift < 0n ? -drift : 0n);
      if (baseBalB < 0n) { baseBalA = baseBalA + baseBalB; baseBalB = 0n; }
      console.log("[close] reconcile: onChain=" + onChainTotal + " hubStore=" + hubTotal + " drift=" + drift + " adjBalA=" + baseBalA + " adjBalB=" + baseBalB);
      // Fold credit from hub side (balB) to payer side (balA) and record the
      // close state — atomically. The fold, the reservation check, and the
      // history append happen in ONE tx so two concurrent /close calls (same
      // or different channels) can never fold the same credit twice.
      // NOTE: credit is NOT consumed here — it's consumed when the channel is
      // actually closed on-chain (confirm-close matches the closing nonce).
      // H8: Only apply credit if tickets were issued on this channel
      // (latestNonce > 0). Nonce-0 channels never had tickets, so
      // cross-channel credit must not apply.
      let creditApplied = 0n;
      let closeState = null;
      let closeRejected = null;
      await store.tx((s) => {
        // Retry-safe: RedisBackend re-runs the mutator on CAS loss.
        creditApplied = 0n;
        closeState = null;
        closeRejected = null;
        if (!s.channels[channelId]) s.channels[channelId] = {};
        const rec = s.channels[channelId];
        if (!Array.isArray(rec.closeStates)) rec.closeStates = [];
        const coSignedNonce = Number(rec.latestNonce ?? ch.latestNonce ?? 0);
        const outstanding = rec.closeStates.filter(
          (cs) => cs && cs.state && Number(cs.state.stateNonce) > coSignedNonce
        );
        if (outstanding.length >= MAX_OUTSTANDING_CLOSE_STATES) {
          closeRejected = "too many unresolved close states for this channel — submit one on-chain (or make a payment to supersede them) first";
          return;
        }
        let newBalA = baseBalA;
        let newBalB = baseBalB;
        if ((ch.latestNonce || 0) > 0 && newBalB > 0n) {
          const credit = getCredit(s, payerKey, closeAsset);
          const alreadyReserved = reservedCloseCredit(s, payerKey, closeAsset);
          const available = credit > alreadyReserved ? credit - alreadyReserved : 0n;
          if (available > 0n) {
            creditApplied = available > newBalB ? newBalB : available;
            newBalA = newBalA + creditApplied;
            newBalB = newBalB - creditApplied;
          }
        }
        // Nonce burn: strictly above every nonce the hub has ever signed for
        // this channel (payments AND prior close states), so no two hub
        // signatures can exist at the same nonce.
        const burnBase = Math.max(highestSignedNonce(rec), Number(ch.latestState.stateNonce) || 0);
        closeState = {
          channelId: ch.latestState.channelId,
          stateNonce: burnBase + 1,
          balA: newBalA.toString(),
          balB: newBalB.toString(),
          locksRoot: ch.latestState.locksRoot || ethers.constants.HashZero,
          stateExpiry: Math.floor(Date.now() / 1000) + 3600,
          contextHash: ch.latestState.contextHash || ethers.constants.HashZero
        };
        rec.closeStates.push({
          state: closeState,
          creditApplied: creditApplied.toString(),
          asset: closeAsset,
          issuedAt: now()
        });
      });
      if (closeRejected) {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", closeRejected));
      }
      // Hub signs the close state as sigB
      const TH = ethers.utils.keccak256(ethers.utils.toUtf8Bytes("ChannelState(bytes32 channelId,uint64 stateNonce,uint256 balA,uint256 balB,bytes32 locksRoot,uint64 stateExpiry,bytes32 contextHash)"));
      const s2 = ethers.utils.keccak256(ethers.utils.defaultAbiCoder.encode(
        ["bytes32","bytes32","uint64","uint256","uint256","bytes32","uint64","bytes32"],
        [TH, closeState.channelId, closeState.stateNonce, closeState.balA, closeState.balB, closeState.locksRoot, closeState.stateExpiry, closeState.contextHash]
      ));
      const dm = ethers.utils.keccak256(ethers.utils.defaultAbiCoder.encode(
        ["bytes32","bytes32","bytes32","uint256","address"],
        [ethers.utils.keccak256(ethers.utils.toUtf8Bytes("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)")),
         ethers.utils.keccak256(ethers.utils.toUtf8Bytes("X402StateChannel")),
         ethers.utils.keccak256(ethers.utils.toUtf8Bytes("1")),
         CHAIN_ID, CONTRACT_ADDRESS]
      ));
      const dg = ethers.utils.keccak256(ethers.utils.solidityPack(["string","bytes32","bytes32"],["\x19\x01", dm, s2]));
      const sigB = ethers.utils.joinSignature(hubSigner._signingKey().signDigest(dg));
      console.log("[close] issuing sigB for channel", channelId, "payer:", recovered, "nonce:", closeState.stateNonce, "creditApplied:", creditApplied.toString());
      return sendJson(res, 200, {
        channelId, state: closeState, sigB, creditApplied: creditApplied.toString(),
        message: "Sign this state as sigA then call cooperativeClose(state, sigA, sigB) on contract " + CONTRACT_ADDRESS
      });
    }

    // --- Confirm channel closed (client calls after on-chain tx succeeds) ---
    if (req.method === "POST" && pathname.startsWith("/v1/channels/") && pathname.endsWith("/confirm-close")) {
      const parts = pathname.split("/");
      const channelId = parts[parts.length - 2];
      if (!isHex32(channelId)) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "invalid channel id"));
      await parseBody(req); // consume body but ignore caller-supplied values
      // Verify on-chain that channel is actually closed
      const roConfirm = getReadOnlyContract();
      try {
        if (!roConfirm) return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE", "RPC not configured"));
        const onChainData = await roConfirm.getChannel(channelId);
        if (!onChainData.totalBalance.isZero()) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "channel still open on-chain"));
        }
      } catch (e) {
        return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE", "on-chain check failed"));
      }
      // Decide which credit fold (if any) was actually enforced on-chain.
      // A channel can close via a fold close state, but also via a plain
      // co-signed payment state, an expiry close at the funded split, or a
      // challenge war — in those cases NO fold was paid out and consuming the
      // recorded fold would silently confiscate the payer's credit. The
      // ChannelClosed event names the closing nonce; only an exact match to a
      // recorded close state consumes its fold.
      const ch = await store.getChannel(channelId);
      const closeStates = ch && Array.isArray(ch.closeStates) ? ch.closeStates : null;
      const legacyPcc = ch?.pendingCloseCredit;
      const legacyState = ch?.pendingCloseState;
      const hasFolds =
        (closeStates && closeStates.some((cs) => cs && BigInt(cs.creditApplied || "0") > 0n)) ||
        !!legacyPcc;
      let creditUsed = 0n;
      let creditAsset = normalizeAssetKey(ch?.asset || ethers.constants.AddressZero);
      if (hasFolds) {
        let finalNonce = null;
        try {
          finalNonce = await findChannelClosedNonce(roConfirm, channelId);
        } catch (e) {
          // Fail closed (retryable): guessing here either confiscates payer
          // credit or reopens a double collect. The caller retries once the
          // RPC can serve the event.
          console.warn("[close] confirm-close event scan failed:", e.message);
          return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE",
            "cannot determine the closing state from chain logs; retry"));
        }
        if (finalNonce != null) {
          const matched = closeStates
            ? closeStates.find((cs) => cs && cs.state && Number(cs.state.stateNonce) === finalNonce)
            : null;
          if (matched) {
            creditUsed = BigInt(matched.creditApplied || "0");
            creditAsset = normalizeAssetKey(matched.asset || ch?.asset || ethers.constants.AddressZero);
          } else if (legacyPcc && legacyState && Number(legacyState.stateNonce) === finalNonce) {
            creditUsed = BigInt(typeof legacyPcc === "object" ? legacyPcc.amount || "0" : legacyPcc);
            creditAsset = normalizeAssetKey(
              typeof legacyPcc === "object" && legacyPcc ? legacyPcc.asset : ch?.asset || ethers.constants.AddressZero
            );
          }
        } else if (legacyPcc && !legacyState) {
          // Very old records stored only the fold amount, not the state — no
          // nonce to match. Preserve the historical behavior for them.
          console.warn("[close] confirm-close: legacy fold without a stored state; consuming blindly:", channelId);
          creditUsed = BigInt(typeof legacyPcc === "object" ? legacyPcc.amount || "0" : legacyPcc);
          creditAsset = normalizeAssetKey(
            typeof legacyPcc === "object" && legacyPcc ? legacyPcc.asset : ch?.asset || ethers.constants.AddressZero
          );
        } else if (finalNonce == null) {
          // Folds exist but the close event is beyond the scan range. Retiring
          // the folds while consuming nothing would let a payer who enforced a
          // fold on-chain long ago free the reservation and withdraw the same
          // credit again. Keep the reservation (channel stays unconfirmed) and
          // let the operator raise the range.
          console.warn("[close] confirm-close: ChannelClosed event not found within",
            CONFIRM_CLOSE_SCAN_BLOCKS, "blocks for", channelId, "— refusing to guess");
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
            "close confirmed on-chain but the ChannelClosed event is outside the scan range; " +
            "raise CONFIRM_CLOSE_SCAN_BLOCKS or confirm closer to the close block", true));
        }
      }
      await store.tx((s) => {
        if (s.channels[channelId]) {
          s.channels[channelId].status = "closed";
          // Channel is closed on-chain — every outstanding close state is dead
          // (the contract deletes the channel), so all folds retire with it.
          delete s.channels[channelId].closeStates;
          delete s.channels[channelId].pendingCloseCredit;
          delete s.channels[channelId].pendingCloseState;
        }
        if (creditUsed > 0n && ch && ch.participantA) {
          const pk = ch.participantA.toLowerCase();
          const cur = getCredit(s, pk, creditAsset);
          const debit = cur > creditUsed ? creditUsed : cur;
          if (debit > 0n) subCredit(s, pk, creditAsset, debit);
          // SECURITY: mark payeeLedger entries as credit_consumed
          let rem = debit;
          const pe2 = s.payeeLedger?.[pk] || [];
          for (const e of pe2) {
            if (rem <= 0n) break;
            if (e.status !== "issued") continue;
            if (!entryMatchesAsset(e, creditAsset)) continue;
            const ea = BigInt(e.amount || "0");
            if (ea <= rem) { e.status = "credit_consumed"; e.creditConsumedAt = now(); rem -= ea; }
            else { e.amount = (ea - rem).toString(); rem = 0n; }
          }
        }
      });
      console.log("[close] confirmed closed:", channelId, "creditConsumed:", creditUsed.toString());
      return sendJson(res, 200, { ok: true, channelId, status: "closed" });
    }

    // --- Credit-only payment (no channel required) ---
    if (req.method === "POST" && pathname === "/v1/credit/pay") {
      const body = await parseBody(req);
      const { payer, payee, asset, amount, sig, invoiceId, nonce: cpNonce } = body;
      if (!isHexAddress(payer) || !isHexAddress(payee) || !amount || !sig || !asset) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "payer, payee, asset, amount, sig required"));
      }
      if (!isAssetId(asset)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "asset must be eth or 0x token address"));
      }
      if (!cpNonce || typeof cpNonce !== "string") {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "nonce required"));
      }
      let amt;
      try { amt = BigInt(amount); } catch (_e) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "amount must be a base-unit integer"));
      }
      if (amt <= 0n) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "amount must be > 0"));
      const assetKey = normalizeAssetKey(asset);
      // Verify signature (v2): payer signs a digest that binds this hub's chainId
      // + signing address, so the authorization cannot be replayed against another
      // hub instance where the payer also holds credit (see scp-common/credit-sig).
      let recovered;
      try {
        const msg = buildCreditPayMessage({
          chainId: CHAIN_ID, hubAddress: HUB_ADDRESS,
          payer, payee, asset: assetKey, amount, invoiceId: invoiceId || "", nonce: cpNonce
        });
        recovered = ethers.utils.verifyMessage(ethers.utils.arrayify(msg), sig);
      } catch (e) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "invalid signature"));
      }
      if (recovered.toLowerCase() !== payer.toLowerCase()) {
        return sendJson(res, 403, makeError("SCP_009_POLICY_VIOLATION", "sig does not match payer"));
      }
      // Atomic: check replay + check balance + transfer — all in one tx
      const payId = randomId("cpay");
      const payerKey = payer.toLowerCase();
      const payeeKey = payee.toLowerCase();
      let txResult = null;
      await store.tx((s) => {
        if (!s.spentCreditNonces) s.spentCreditNonces = {};
        // Retained forever by design — credit-pay signatures have no expiry, so
        // pruning would reopen old signatures for replay. Growth is bounded by
        // real payments (only recorded after the balance check passes).
        const creditReplayKey = `${payerKey}:${cpNonce}`;
        if (s.spentCreditNonces[creditReplayKey]) { txResult = "replay"; return; }
        // spendableCredit, not raw getCredit: credit already folded into an
        // on-chain-collectible close must not also be spent off-chain here.
        const pc = spendableCredit(s, payerKey, assetKey);
        if (pc < amt) { txResult = "insufficient"; return; }
        // Mark nonce spent + debit + credit + record — all atomic
        s.spentCreditNonces[creditReplayKey] = now();
        subCredit(s, payerKey, assetKey, amt);
        addCredit(s, payeeKey, assetKey, amt);
        if (!s.payments) s.payments = {};
        s.payments[payId] = {
          paymentId: payId, status: "issued", createdAt: now(),
          invoiceId: invoiceId || "", payee, payer,
          asset: assetKey, amount: amount, fee: "0", totalDebit: amount, type: "credit"
        };
        if (!s.payeeLedger) s.payeeLedger = {};
        if (!s.payeeLedger[payeeKey]) s.payeeLedger[payeeKey] = [];
        const seq = Number(s.nextSeq || 1);
        s.payeeLedger[payeeKey].push({
          seq, createdAt: now(), paymentId: payId,
          invoiceId: invoiceId || "", amount, asset: assetKey, status: "issued"
        });
        s.nextSeq = seq + 1;
        txResult = "ok";
      });
      if (txResult === "replay") {
        return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "nonce already used"));
      }
      if (txResult === "insufficient") {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION",
          "insufficient credit"));
      }
      console.log("[credit-pay]", payerKey, "->", payeeKey, amount, "asset:", assetKey, "payId:", payId);
      return sendJson(res, 200, { ok: true, paymentId: payId, amount, asset: assetKey, payer, payee, type: "credit" });
    }

    // --- Credit balance check ---
    if (req.method === "GET" && pathname === "/v1/credit/balance") {
      const { query } = url.parse(req.url, true);
      const addr = (query && query.address || "").toLowerCase();
      if (!addr) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "address required"));
      if (!isHexAddress(addr)) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "address must be 0x address"));
      if (!requireReadAuth(req, res, pathname, addr)) return;
      const creditState = await store.read((s) => ({
        creditsByAsset: getCreditsByAsset(s, addr),
        legacyScalarCredit: getLegacyScalarCredit(s, addr).toString()
      }));
      return sendJson(res, 200, {
        address: addr,
        creditsByAsset: creditState.creditsByAsset,
        legacyScalarCredit: creditState.legacyScalarCredit,
        credit: creditState.legacyScalarCredit
      });
    }

    // --- Credit withdrawal: hub sends ETH on-chain to the user ---
    if (req.method === "POST" && pathname === "/v1/credit/withdraw") {
      const body = await parseBody(req);
      const addr = (body.address || "").toLowerCase();
      if (!addr || !isHexAddress(addr)) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "valid address required"));
      const sig = body.sig;
      if (!sig) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "signature required"));
      if (!body.asset) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "asset required"));
      if (!isAssetId(body.asset)) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "asset must be eth or 0x token address"));
      const asset = normalizeAssetKey(body.asset);
      const amount = body.amount;
      let _wdAmt;
      try { _wdAmt = amount != null ? BigInt(amount) : 0n; } catch (_e) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "amount must be a base-unit integer"));
      }
      if (!amount || _wdAmt <= 0n) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "amount required"));
      const nonce = body.nonce;
      if (!nonce || typeof nonce !== "string") return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "nonce required"));
      // Verify signature (v2): binds this hub's chainId + signing address so a
      // withdraw authorization cannot be replayed against another hub instance
      // where the signer also holds credit (see scp-common/credit-sig).
      let recovered;
      try {
        const msgHash = buildWithdrawMessage({
          chainId: CHAIN_ID, hubAddress: HUB_ADDRESS, address: addr, asset, amount, nonce
        });
        recovered = ethers.utils.verifyMessage(ethers.utils.arrayify(msgHash), sig).toLowerCase();
      } catch (e) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "invalid signature"));
      }
      if (recovered !== addr) return sendJson(res, 403, makeError("SCP_009_POLICY_VIOLATION", "signature does not match address"));
      // Signer must exist BEFORE any state change — otherwise we debit and
      // immediately have to unwind.
      const wdSigner = getHubSigner();
      if (!wdSigner) {
        return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE", "hub has no on-chain provider (set RPC_URL)", true));
      }
      const isEthWithdrawal = asset === ethers.constants.AddressZero.toLowerCase();
      // SECURITY: a transfer() call to an address with no code "succeeds" as a
      // no-op (status 1, nothing moved) — the user's credits would be burned
      // with no payout. Reject non-contract assets BEFORE any state change.
      if (!isEthWithdrawal) {
        let assetCode;
        try {
          assetCode = await wdSigner.provider.getCode(asset);
        } catch (e) {
          return sendJson(res, 503, makeError("SCP_010_SETTLEMENT_UNAVAILABLE", "asset code lookup failed: " + e.message, true));
        }
        if (!assetCode || assetCode === "0x") {
          return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION",
            "asset has no contract code on this network — only ETH and deployed ERC20 tokens are withdrawable"));
        }
      }
      // SECURITY (double-payout guard): credit backed by an OPEN hub↔payee
      // channel must be collected via cooperative_close (which closes the channel
      // on-chain and retires the credit atomically), NOT paid out of the hot
      // wallet here. Otherwise the payee could withdraw the credit AND then
      // independently cooperativeClose the channel using the hub's already-issued
      // sigA (fetched from /v1/payee/channel-state) — collecting the same earning
      // twice. Mirrors the direct-settle guard that already refuses while balB>0.
      const hcForWithdraw = await store.getHubChannel(addr);
      if (hcForWithdraw && hcForWithdraw.channelId && hcForWithdraw.status !== "closed") {
        let hcBalB = 0n;
        try { hcBalB = BigInt(hcForWithdraw.balB || "0"); } catch (_e) { hcBalB = 0n; }
        if (hcBalB > 0n && normalizeAssetKey(hcForWithdraw.asset) === asset) {
          return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION",
            "credit for this asset is backed by an open hub-payee channel; settle it via cooperative_close before withdrawing"));
        }
      }
      // Spent nonces are retained FOREVER by design: withdraw signatures carry
      // no expiry, so pruning a nonce record would reopen that signature for
      // replay. Growth is bounded by real successful withdrawals (a nonce is
      // only recorded after the balance check passes), not by attacker spam.
      const withdrawReplayKey = `${addr.toLowerCase()}:${asset}:${nonce}`;
      // Atomic: check replay, check balance, debit credit — all in one tx BEFORE sending
      let debitOk = false;
      let wdInsufficientReason = "insufficient credit";
      // Snapshot of the payee ledger before we retire entries, so an outcome-aware
      // undo (never-broadcast / reverted tx) restores it exactly.
      let ledgerUndo = null;
      await store.tx((s) => {
        if (!s.spentWithdrawNonces) s.spentWithdrawNonces = {};
        if (s.spentWithdrawNonces[withdrawReplayKey]) return; // replay — debitOk stays false
        const cur = getCredit(s, addr, asset);
        // Exclude credit already folded into a pending (unconfirmed, unexpired)
        // channel close — collecting it here would double-pay against the close.
        const reserved = reservedCloseCredit(s, addr, asset);
        const available = cur > reserved ? cur - reserved : 0n;
        if (available < BigInt(amount)) {
          if (reserved > 0n && cur >= BigInt(amount)) {
            wdInsufficientReason = "credit is reserved for a pending channel close; confirm the close on-chain (or supersede it with a newer payment) before withdrawing";
          }
          return; // insufficient available — debitOk stays false
        }
        // Debit BEFORE sending (prevents TOCTOU)
        subCredit(s, addr, asset, BigInt(amount));
        s.spentWithdrawNonces[withdrawReplayKey] = now();
        // SECURITY: retire the payee's matching "issued" ledger entries too.
        // Credit and the payeeLedger are two views of the same earning; settle
        // pays out "issued" entries and debits credit afterward. If withdraw
        // took the credit but left the ledger entries "issued", a later
        // /v1/payee/settle would pay the SAME money out again on-chain (the
        // post-settle credit debit would be a no-op). Consuming them here closes
        // the withdraw→settle double-payout (mirrors the settle→withdraw guard).
        const existingLedger = (s.payeeLedger && s.payeeLedger[addr]) || null;
        if (existingLedger && existingLedger.length) {
          const undoLog = [];
          consumePayeeLedgerCredit(s, addr, asset, BigInt(amount), undoLog);
          if (undoLog.length) ledgerUndo = { payee: addr, entries: undoLog };
        }
        debitOk = true;
      });
      if (!debitOk) {
        // Distinguish replay from insufficient
        const isReplay = await store.tx((s) => !!(s.spentWithdrawNonces?.[withdrawReplayKey]));
        if (isReplay) return sendJson(res, 409, makeError("SCP_009_POLICY_VIOLATION", "nonce already used"));
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", wdInsufficientReason));
      }
      // Failure handling is outcome-aware:
      //  - never broadcast, or mined-and-reverted → definitively no payout:
      //    re-credit AND un-spend the nonce so the SAME signed request can retry
      //    (previously the nonce stayed burned, forcing a fresh signature).
      //  - broadcast but confirmation unknown (RPC drop/timeout) → the payout
      //    may have landed: keep the debit and the spent nonce, report the
      //    txHash. Re-crediting here would be a double-payout vector.
      const undoWithdrawal = () => store.tx((s) => {
        addCredit(s, addr, asset, amount);
        if (s.spentWithdrawNonces) delete s.spentWithdrawNonces[withdrawReplayKey];
        // Restore ONLY the specific entries this withdraw retired (by paymentId),
        // leaving any entry a concurrent tx touched during the on-chain window
        // (a new issue, or a settle marking OTHER entries settled) untouched. A
        // wholesale array restore here would resurrect those — reintroducing the
        // double-pay it is meant to prevent.
        if (ledgerUndo && s.payeeLedger && Array.isArray(s.payeeLedger[ledgerUndo.payee])) {
          const live = s.payeeLedger[ledgerUndo.payee];
          for (const u of ledgerUndo.entries) {
            const entry = live.find((e) => e.paymentId === u.paymentId);
            if (!entry) continue;
            // Only reverse if the entry is still in the state we left it in
            // (credit_consumed / reduced amount). If something else advanced it,
            // don't stomp that.
            if (entry.status === "credit_consumed" || entry.status === "issued") {
              entry.status = u.prevStatus;
              entry.amount = u.prevAmount;
              delete entry.creditConsumedAt;
            }
          }
        }
      });
      let wdTx = null;
      try {
        // No hard-coded gasLimit: 21000/60000 under-provisions contract-wallet
        // recipients and cold-slot ERC20 transfers (USDC ≈ 65k), turning valid
        // withdrawals into avoidable reverts. Let the node estimate; a recipient
        // or token that reverts fails estimation and lands in this catch (undo).
        if (isEthWithdrawal) {
          wdTx = await wdSigner.sendTransaction({ to: ethers.utils.getAddress(addr), value: ethers.BigNumber.from(amount) });
        } else {
          const erc20 = new ethers.Contract(
            asset,
            ["function transfer(address to, uint256 amount) returns (bool)"],
            wdSigner
          );
          wdTx = await erc20.transfer(ethers.utils.getAddress(addr), ethers.BigNumber.from(amount));
        }
      } catch (e) {
        await undoWithdrawal();
        console.error("[credit-withdraw] broadcast failed (re-credited, nonce reusable):", e.message);
        return sendJson(res, 502, makeError("SCP_011_SETTLEMENT_FAILED", "withdrawal tx failed to send: " + e.message, true));
      }
      let wdReceipt = null;
      try {
        wdReceipt = await wdTx.wait(1);
        if (!wdReceipt || Number(wdReceipt.status) !== 1) {
          await undoWithdrawal();
          console.error("[credit-withdraw] reverted (re-credited, nonce reusable):", wdTx.hash);
          return sendJson(res, 500, makeError("SCP_011_SETTLEMENT_FAILED", "withdrawal tx reverted: " + wdTx.hash, true));
        }
      } catch (e) {
        console.error("[credit-withdraw] confirmation unknown (NOT re-credited):", wdTx.hash, e.message);
        return sendJson(res, 502, makeError("SCP_011_SETTLEMENT_FAILED",
          "withdrawal broadcast but confirmation unknown — do not resubmit; check tx " + wdTx.hash, false));
      }
      // SECURITY: status 1 alone does not prove an ERC20 payout — non-reverting
      // tokens signal failure by returning false (no Transfer event, nothing
      // moved). Require a Transfer log from the asset contract hub→recipient in
      // this receipt; without one, undo so the same signed request can retry.
      if (!isEthWithdrawal) {
        const transferTopic = ethers.utils.id("Transfer(address,address,uint256)");
        const fromTopic = ethers.utils.hexZeroPad(HUB_ADDRESS, 32).toLowerCase();
        const toTopic = ethers.utils.hexZeroPad(ethers.utils.getAddress(addr), 32).toLowerCase();
        const transferred = (wdReceipt.logs || []).some((l) =>
          String(l.address || "").toLowerCase() === asset &&
          (l.topics || [])[0] === transferTopic &&
          String((l.topics || [])[1] || "").toLowerCase() === fromTopic &&
          String((l.topics || [])[2] || "").toLowerCase() === toTopic
        );
        if (!transferred) {
          await undoWithdrawal();
          console.error("[credit-withdraw] token transfer did not execute (re-credited, nonce reusable):", wdTx.hash);
          return sendJson(res, 500, makeError("SCP_011_SETTLEMENT_FAILED",
            "token transfer did not execute (token returned false): " + wdTx.hash, true));
        }
      }
      console.log("[credit-withdraw]", addr, amount, "asset:", asset, "tx:", wdTx.hash);
      return sendJson(res, 200, { ok: true, address: addr, asset, amount, txHash: wdTx.hash });
    }

    // --- Handle routes ---
    if (HANDLE_ENABLED && req.method === "GET" && pathname.startsWith("/handle/")) {
      const rawName = decodeURIComponent(pathname.slice("/handle/".length)).toLowerCase().replace(/^@/, "");
      if (!rawName || !/^[a-z0-9][a-z0-9_.-]{0,30}[a-z0-9]?$/.test(rawName)) {
        return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "invalid handle name"));
      }
      const handleDomain = HANDLE_DOMAIN;
      if (!handleDomain) return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", "HANDLE_DOMAIN not configured"));
      const handleId = rawName + "@" + handleDomain;
      const existing = await store.get("handles", handleId);
      // M3: verify Payment-Signature refers to a real issued payment that is
      // actually bound to THIS handle — not merely any valid paymentId. A
      // paymentId is discoverable via GET /v1/payments/:id, so without binding
      // the payee to the handle owner (existing handles) or the registration
      // invoice (pending), anyone could unlock a handle with an unrelated receipt.
      const payHeader = req.headers["payment-signature"] || req.headers["x-payment"];
      if (payHeader) {
        let payProof = null;
        try { payProof = typeof payHeader === "string" ? JSON.parse(payHeader) : payHeader; } catch (_e) { /* invalid */ }
        const paymentId = payProof?.paymentId;
        const verifiedPayment = paymentId ? await store.getPayment(paymentId) : null;
        const paymentOk = verifiedPayment &&
          (verifiedPayment.status === "issued" || verifiedPayment.status === "partially_refunded");
        if (paymentOk && existing) {
          // Existing handle: the payment must have been made to the handle owner.
          if (String(verifiedPayment.payee || "").toLowerCase() === String(existing.owner || "").toLowerCase()) {
            return sendJson(res, 200, { handle: handleId, owner: existing.owner, registered: true });
          }
        } else if (paymentOk && !existing) {
          // Pending registration: the payment must reference this handle's
          // registration invoice (created below with an inv_hr_ prefix).
          const reg = verifiedPayment.invoiceId
            ? await store.get("handleRegs", verifiedPayment.invoiceId)
            : null;
          if (reg && reg.handleId === handleId) {
            return sendJson(res, 200, { handle: handleId, registered: false, message: "Payment accepted — handle registration pending" });
          }
        }
        // Invalid, forged, or mismatched payment header — fall through to 402
      }
      const { query } = url.parse(req.url, true);
      const amt = (query && query.amount) || HANDLE_PRICE;
      const handleBase =
        process.env.HANDLE_PUBLIC_URL ||
        (handleDomain === "statechannel.org"
          ? "https://statechannel.org/heyeth"
          : `https://${handleDomain}`);
      const hubEp =
        process.env.HUB_PUBLIC_ENDPOINT ||
        process.env.HUB_ENDPOINT ||
        process.env.HUB_URL ||
        resolveHubEndpointForNetwork(CHAIN_ID);
      if (existing) {
        const payInv = randomId("inv_h");
        const mkOffer = (asset, label) => ({
          scheme: "statechannel-hub-v1", network: `eip155:${CHAIN_ID}`,
          asset, maxAmountRequired: amt, label,
          resource: `${handleBase}/handle/${encodeURIComponent(rawName)}`,
          extensions: { "statechannel-hub-v1": {
            intent: "pay_handle", handle: handleId,
            hubEndpoint: hubEp, hubName: HUB_NAME,
            payeeAddress: existing.owner,
            invoiceId: payInv,
            stream: { amount: amt, t: 1 }
          }}
        });
        return sendJson(res, 402, {
          handle: handleId, owner: existing.owner,
          accepts: [
            mkOffer(HANDLE_ASSET, "ETH"),
            mkOffer(DEFAULT_ASSET, "USDC")
          ]
        });
      }
      // Free registration: just create the handle directly
      if (HANDLE_PRICE === "0") {
        // Need a wallet address — check query param or require POST
        const ownerAddr = (query && query.owner) || null;
        if (!ownerAddr || !isHexAddress(ownerAddr)) {
          return sendJson(res, 402, {
            handle: handleId, message: "Handle @" + rawName + " is available — claim it free!",
            free: true,
            accepts: [{
              scheme: "free", network: `eip155:${CHAIN_ID}`,
              asset: HANDLE_ASSET, maxAmountRequired: "0",
              resource: `${handleBase}/handle/${encodeURIComponent(rawName)}`,
              extensions: { "statechannel-hub-v1": {
                intent: "register_handle_free", handle: handleId,
                hubEndpoint: hubEp, hubName: HUB_NAME
              }}
            }]
          });
        }
        await store.set("handles", handleId, {
          handleId, handleName: rawName, handleDomain,
          owner: ownerAddr, createdAt: now()
        });
        console.log("[handles] free registration:", handleId, "owner:", ownerAddr);
        return sendJson(res, 200, { handle: handleId, owner: ownerAddr, registered: true, free: true });
      }
      const regInv = randomId("inv_hr");
      await store.set("handleRegs", regInv, { handleId, handleName: rawName, handleDomain, createdAt: now() });
      return sendJson(res, 402, {
        handle: handleId, message: "Handle @" + rawName + " is available — pay to register",
        accepts: [{
          scheme: "statechannel-hub-v1", network: `eip155:${CHAIN_ID}`,
          asset: HANDLE_ASSET, maxAmountRequired: HANDLE_PRICE,
          resource: `${handleBase}/handle/${encodeURIComponent(rawName)}`,
          extensions: { "statechannel-hub-v1": {
            intent: "register_handle", handle: handleId,
            hubEndpoint: hubEp, hubName: HUB_NAME,
            payeeAddress: HUB_ADDRESS,
            invoiceId: regInv,
            stream: { amount: HANDLE_PRICE, t: 1 }
          }}
        }]
      });
    }

    if (HANDLE_ENABLED && req.method === "GET" && pathname.startsWith("/v1/handles/")) {
      const handleId = decodeURIComponent(pathname.slice("/v1/handles/".length)).toLowerCase();
      const existing = await store.get("handles", handleId);
      if (!existing) return sendJson(res, 404, makeError("SCP_009_POLICY_VIOLATION", "handle not found"));
      return sendJson(res, 200, existing);
    }

    return sendJson(res, 404, makeError("SCP_009_POLICY_VIOLATION", "route not found"));
  } catch (err) {
    if (err && err.statusCode === 413) {
      return sendJson(res, 413, makeError("SCP_009_POLICY_VIOLATION", "payload too large"));
    }
    if (err && err.statusCode === 400) {
      return sendJson(res, 400, makeError("SCP_009_POLICY_VIOLATION", err.message || "invalid request body"));
    }
    // A 500 is an unexpected server fault. The full stack (with request id) goes
    // to stderr for the operator; the client gets a generic message + the id in
    // production so an internal error string / path can't leak to callers.
    const reqId = req._reqId || "";
    console.error(`[hub] 500 requestId=${reqId} ${req.method} ${pathname}:`, (err && err.stack) || err);
    const clientMsg = IS_PRODUCTION ? "internal error" : ((err && err.message) || "internal error");
    return sendJson(res, 500, {
      errorCode: "SCP_009_POLICY_VIOLATION",
      message: clientMsg,
      retryable: true,
      ...(reqId ? { requestId: reqId } : {})
    });
  }
}

const SERVER_TIMEOUT_MS = Math.max(1000, Number(process.env.SERVER_TIMEOUT_MS || 30000));
const SERVER_HEADERS_TIMEOUT_MS = Math.max(1000, Number(process.env.SERVER_HEADERS_TIMEOUT_MS || 20000));

function createServer() {
  const server = http.createServer((req, res) => {
    handleRequest(req, res);
  });
  // Bound how long a single connection may stay open. Without this a hung RPC
  // (or a slow-loris client) keeps sockets alive indefinitely and can exhaust
  // the connection pool, taking the whole hub down.
  server.setTimeout(SERVER_TIMEOUT_MS);
  server.requestTimeout = SERVER_TIMEOUT_MS;
  server.headersTimeout = SERVER_HEADERS_TIMEOUT_MS;
  server.keepAliveTimeout = 5000;
  return server;
}

// --- Shutdown & crash safety ---

const SHUTDOWN_TIMEOUT_MS = Math.max(1000, Number(process.env.SHUTDOWN_TIMEOUT_MS || 15000));

// Drain on SIGTERM/SIGINT: stop accepting, let in-flight requests finish (up
// to a deadline), stop webhook retry timers, and flush/close storage so the
// last ledger write is durable before exit.
function installShutdownHandlers(server) {
  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[hub] ${signal} — draining (max ${SHUTDOWN_TIMEOUT_MS}ms)`);
    const deadline = setTimeout(() => {
      console.error("[hub] shutdown deadline exceeded — forcing exit");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    deadline.unref();
    try {
      await new Promise((resolve) => {
        server.close(resolve);
        // Drop idle keep-alive sockets so close() only waits on real work.
        if (typeof server.closeIdleConnections === "function") server.closeIdleConnections();
      });
      webhooks.close();
      await store.close();
      console.log("[hub] shutdown complete");
      process.exit(0);
    } catch (err) {
      console.error("[hub] shutdown error:", err && err.message ? err.message : err);
      process.exit(1);
    }
  }
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

// One-shot startup config review: hard-exit on config that guarantees broken
// or unsafe behavior, loud warnings for risky-but-legal production defaults.
// Runs before listen/fork so a bad deploy dies in CI/orchestration, not at 3am.
function validateStartupConfig() {
  const fatal = [];
  const warn = [];
  if (RPC_URL && !/^https?:\/\/|^wss?:\/\//.test(RPC_URL)) {
    fatal.push(`RPC_URL does not look like a URL: ${JSON.stringify(RPC_URL)}`);
  }
  if (CONTRACT_ADDRESS && !/^0x[0-9a-fA-F]{40}$/.test(CONTRACT_ADDRESS)) {
    fatal.push(`CONTRACT_ADDRESS is not a 0x address: ${JSON.stringify(CONTRACT_ADDRESS)}`);
  }
  if (!Number.isInteger(PORT) || PORT <= 0 || PORT > 65535) {
    fatal.push(`PORT must be 1-65535, got ${JSON.stringify(process.env.PORT)}`);
  }
  if (IS_PRODUCTION) {
    if (HUB_ADMIN_TOKEN && HUB_ADMIN_TOKEN.length < 16) {
      fatal.push("HUB_ADMIN_TOKEN is set but under 16 chars — use a long random token (or unset to disable admin routes)");
    }
    if (METRICS_ENABLED && !METRICS_TOKEN) {
      warn.push("METRICS_ENABLED=1 without METRICS_TOKEN — /metrics is publicly readable (activity volumes leak)");
    }
    if (CORS_ORIGIN === "*") {
      warn.push("CORS_ORIGIN is '*' — restrict to your frontend origin(s) in production");
    }
    if (!TRUST_PROXY) {
      warn.push("TRUST_PROXY unset — if the hub is behind a reverse proxy, rate limits key on the proxy IP (one bucket for everyone)");
    }
    if (!RPC_URL || !CONTRACT_ADDRESS) {
      warn.push("RPC_URL/CONTRACT_ADDRESS unset — on-chain verification and settlement endpoints are degraded to 503");
    }
    if (!HUB_ADMIN_TOKEN) {
      warn.push("HUB_ADMIN_TOKEN unset — admin/webhook management endpoints are disabled");
    }
    if (HUB_MIN_CHALLENGE_SEC <= 0) {
      warn.push("HUB_MIN_CHALLENGE_SEC unset — the hub will serve channels whose challenge window is too short for its watcher to dispute a stale/expiry close (recommend 3600+)");
    }
  }
  for (const w of warn) console.warn("[hub][config] WARNING:", w);
  if (fatal.length) {
    for (const f of fatal) console.error("[hub][config] FATAL:", f);
    process.exit(1);
  }
}

// Fail fast on programmer errors: state is persisted, the supervisor restarts
// us clean. Limping on after an uncaught throw risks corrupt ledger writes.
function installCrashGuards() {
  process.on("uncaughtException", (err) => {
    console.error("[hub] FATAL uncaught exception:", (err && err.stack) || err);
    process.exit(1);
  });
  process.on("unhandledRejection", (reason) => {
    console.error("[hub] FATAL unhandled rejection:", (reason && reason.stack) || reason);
    process.exit(1);
  });
}

// --- Cluster mode ---

function startCluster(numWorkers) {
  const cpus = os.cpus().length;
  const n = numWorkers > 0 ? numWorkers : cpus;

  if (cluster.isMaster) {
    console.log(`SCP hub master pid=${process.pid}, spawning ${n} workers`);
    let masterShuttingDown = false;
    for (let i = 0; i < n; i++) cluster.fork();
    cluster.on("exit", (w, code) => {
      if (masterShuttingDown) return;
      console.log(`worker ${w.process.pid} exited (${code}), restarting`);
      cluster.fork();
    });
    const stopAll = (signal) => {
      if (masterShuttingDown) return;
      masterShuttingDown = true;
      console.log(`[hub] master ${signal} — stopping workers`);
      for (const id of Object.keys(cluster.workers)) {
        try { cluster.workers[id].process.kill(signal); } catch (_e) { /* already gone */ }
      }
    };
    process.on("SIGTERM", () => stopAll("SIGTERM"));
    process.on("SIGINT", () => stopAll("SIGINT"));
  } else {
    installCrashGuards();
    const server = createServer();
    installShutdownHandlers(server);
    server.listen(PORT, HOST, () => {
      console.log(`SCP hub worker pid=${process.pid} on ${HOST}:${PORT} as ${HUB_NAME} (${HUB_ADDRESS})`);
    });
  }
}

if (require.main === module) {
  validateStartupConfig();
  if (WORKERS > 1 || process.env.HUB_CLUSTER === "1") {
    if (!REDIS_URL && STORE_PATH === ":memory:") {
      console.error(
        "FATAL: Cluster mode requires shared persistent storage. STORE_PATH=:memory: is process-local.\n" +
        "Set STORE_PATH to a filesystem path (or use a shared backend) before enabling cluster mode."
      );
      process.exit(1);
    }
    if (process.env.ALLOW_UNSAFE_CLUSTER !== "1") {
      console.error(
        "FATAL: Hub cluster mode is disabled by default because some in-memory subsystems are worker-local (for example webhook event logs).\n" +
        "Run single-process (default), or set ALLOW_UNSAFE_CLUSTER=1 to force this at your own risk."
      );
      process.exit(1);
    }
    startCluster(WORKERS);
  } else {
    installCrashGuards();
    const server = createServer();
    installShutdownHandlers(server);
    server.listen(PORT, HOST, () => {
      console.log(`SCP hub listening on ${HOST}:${PORT} as ${HUB_NAME} (${HUB_ADDRESS})`);
    });
  }
}

module.exports = {
  createServer,
  handleRequest,
  webhooks,
  // Exported for unit testing of the rate-limit identity/keying logic.
  resolveClientIp,
  rateKeyPath
};
