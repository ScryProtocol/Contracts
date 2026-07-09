/* eslint-disable no-console */
const http = require("http");
const fs = require("fs");
const crypto = require("crypto");
const { URL } = require("url");
const { ScpAgentClient } = require("./agent-client");

const HOST = process.env.AGENT_HOST || "127.0.0.1";
const PORT = Number(process.env.AGENT_PORT || 4060);

// This API SPENDS FUNDS with no per-call user confirmation, so exposure control
// is a hard requirement, not a nicety.
//   * AGENT_API_TOKEN (or AGENT_API_TOKEN_FILE) — when set, every endpoint
//     except /health requires `Authorization: Bearer <token>`.
//   * Binding to a non-loopback interface is REFUSED unless a token is set —
//     otherwise anyone on the network could drain the wallet.
//   * CORS is closed by default: a `*` ACAO on a localhost money API lets any
//     website a victim visits drive payments from their browser. Set
//     AGENT_CORS_ORIGIN explicitly (exact origin) to opt into browser use.
//   * A Host-header allowlist blocks DNS-rebinding (a hostile page resolving its
//     own domain to 127.0.0.1 to reach a loopback-only server).
function readSecret(name) {
  const filePath = process.env[`${name}_FILE`];
  if (filePath) {
    try { return fs.readFileSync(filePath, "utf8").trim(); }
    catch (e) { console.error(`FATAL: ${name}_FILE unreadable (${filePath}): ${e.message}`); process.exit(1); }
  }
  return process.env[name];
}
const API_TOKEN = readSecret("AGENT_API_TOKEN") || "";
const CORS_ORIGIN = process.env.AGENT_CORS_ORIGIN || "";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost", "[::1]"]);
function isLoopbackHost(h) {
  const host = String(h || "").split(":")[0].replace(/^\[|\]$/g, "").toLowerCase();
  return LOOPBACK_HOSTS.has(host) || host === "127.0.0.1" || host.startsWith("127.");
}
const BIND_IS_LOOPBACK = isLoopbackHost(HOST);
// Extra Host values the operator vouches for (e.g. a reverse proxy's name).
const ALLOWED_HOSTS = new Set(
  (process.env.AGENT_ALLOWED_HOSTS || "")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
);

if (!BIND_IS_LOOPBACK && !API_TOKEN) {
  console.error(
    "FATAL: refusing to bind the agent API to a non-loopback address without AGENT_API_TOKEN.\n" +
    "This API spends funds with no auth. Set AGENT_API_TOKEN (or AGENT_API_TOKEN_FILE), " +
    "or bind AGENT_HOST to 127.0.0.1."
  );
  process.exit(1);
}

function timingSafeEq(a, b) {
  const ab = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function setCorsHeaders(res, reqOrigin) {
  // Only advertise CORS when explicitly configured, and only to the exact
  // configured origin (never "*", never a reflected arbitrary origin).
  if (CORS_ORIGIN && reqOrigin && reqOrigin === CORS_ORIGIN) {
    res.setHeader("Access-Control-Allow-Origin", CORS_ORIGIN);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
}

function sendJson(res, code, payload, reqOrigin) {
  const body = JSON.stringify(payload);
  setCorsHeaders(res, reqOrigin);
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

// DNS-rebinding guard: the Host the client used must be loopback (default) or an
// operator-allowlisted name. Blocks a hostile web page that points its own
// domain at 127.0.0.1 to reach a loopback-bound API from the victim's browser.
function hostAllowed(req) {
  const host = String(req.headers["host"] || "").toLowerCase();
  if (!host) return false;
  const bare = host.split(":")[0].replace(/^\[|\]$/g, "");
  if (isLoopbackHost(bare)) return true;
  if (ALLOWED_HOSTS.has(host) || ALLOWED_HOSTS.has(bare)) return true;
  return false;
}

function authorized(req) {
  if (!API_TOKEN) return true; // no token configured → loopback-only (enforced elsewhere)
  const auth = String(req.headers["authorization"] || "");
  const presented = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  return presented ? timingSafeEq(presented, API_TOKEN) : false;
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk.toString("utf8");
      if (data.length > 1024 * 1024) reject(new Error("payload too large"));
    });
    req.on("end", () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (_e) {
        reject(new Error("invalid json body"));
      }
    });
    req.on("error", reject);
  });
}

function buildAgent() {
  const options = {
    networkAllowlist: (process.env.NETWORKS || process.env.NETWORK || "eip155:11155111")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    maxFeeDefault: process.env.MAX_FEE || "5000",
    maxAmountDefault: process.env.MAX_AMOUNT || "5000000"
  };
  if (process.env.AGENT_PRIVATE_KEY) options.privateKey = process.env.AGENT_PRIVATE_KEY;
  if (process.env.ASSET_ALLOWLIST) {
    options.assetAllowlist = process.env.ASSET_ALLOWLIST.split(",").map((x) => x.trim()).filter(Boolean);
  }
  if (process.env.AGENT_STATE_DIR) options.stateDir = process.env.AGENT_STATE_DIR;
  return new ScpAgentClient(options);
}

function summarizePayments(payments) {
  const rows = Object.entries(payments || {})
    .map(([paymentId, p]) => ({ paymentId, ...p }))
    .sort((a, b) => Number(b.paidAt || 0) - Number(a.paidAt || 0));
  const byApi = {};
  for (const p of rows) {
    if (!p.resourceUrl || !p.amount) continue;
    let key = p.resourceUrl;
    try {
      const u = new URL(p.resourceUrl);
      key = `${u.origin}${u.pathname}`;
    } catch (_e) {
      // keep raw url
    }
    if (!byApi[key]) byApi[key] = { api: key, payments: 0, earned: "0", lastPaidAt: 0 };
    byApi[key].payments += 1;
    byApi[key].earned = (BigInt(byApi[key].earned) + BigInt(p.amount)).toString();
    byApi[key].lastPaidAt = Math.max(byApi[key].lastPaidAt, Number(p.paidAt || 0));
  }
  const api = Object.values(byApi).sort((a, b) => {
    const ae = BigInt(a.earned);
    const be = BigInt(b.earned);
    if (ae !== be) return ae > be ? -1 : 1;
    return b.payments - a.payments;
  });
  return { rows, api };
}

function createAgentServer(options = {}) {
  const agent = options.agent || buildAgent();

  const server = http.createServer((req, res) => {
    const reqOrigin = req.headers["origin"];

    // CORS preflight
    if (req.method === "OPTIONS") {
      setCorsHeaders(res, reqOrigin);
      res.writeHead(204);
      return res.end();
    }

    (async () => {
      const u = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`);

      // Liveness probe stays open (no host/auth gate) for process managers.
      if (req.method === "GET" && u.pathname === "/health") {
        return sendJson(res, 200, { ok: true, wallet: agent.wallet.address, authRequired: !!API_TOKEN }, reqOrigin);
      }

      if (!hostAllowed(req)) {
        return sendJson(res, 403, { error: "host not allowed" }, reqOrigin);
      }
      if (!authorized(req)) {
        res.setHeader("WWW-Authenticate", "Bearer");
        return sendJson(res, 401, { error: "authorization required" }, reqOrigin);
      }

      if (req.method === "GET" && u.pathname === "/v1/channels") {
        return sendJson(res, 200, { items: agent.listChannels() }, reqOrigin);
      }

      if (req.method === "GET" && u.pathname === "/v1/payments") {
        const summary = summarizePayments(agent.state.payments || {});
        return sendJson(res, 200, { count: summary.rows.length, items: summary.rows }, reqOrigin);
      }

      if (req.method === "GET" && u.pathname === "/v1/payments/api-summary") {
        const summary = summarizePayments(agent.state.payments || {});
        return sendJson(res, 200, { count: summary.api.length, items: summary.api }, reqOrigin);
      }

      if (req.method === "POST" && u.pathname === "/v1/pay-resource") {
        const body = await parseBody(req);
        if (!body.url) return sendJson(res, 400, { error: "url is required" }, reqOrigin);
        const result = await agent.payResource(body.url, {
          route: body.route || "auto",
          network: body.network,
          asset: body.asset,
          method: body.method || "GET",
          requestHeaders: body.requestHeaders || {},
          requestBody: body.requestBody !== undefined ? body.requestBody : body.body,
          maxFee: body.maxFee,
          maxAmount: body.maxAmount,
          paymentId: body.paymentId
        });
        return sendJson(res, 200, result, reqOrigin);
      }

      if (req.method === "POST" && u.pathname === "/v1/call-api") {
        const body = await parseBody(req);
        if (!body.url) return sendJson(res, 400, { error: "url is required" }, reqOrigin);
        const response = await agent.callApi(body.url, {
          route: body.route || "auto",
          network: body.network,
          asset: body.asset,
          method: body.method || "GET",
          requestHeaders: body.requestHeaders || {},
          requestBody: body.requestBody !== undefined ? body.requestBody : body.body,
          maxFee: body.maxFee,
          maxAmount: body.maxAmount,
          paymentId: body.paymentId
        });
        return sendJson(res, 200, response, reqOrigin);
      }

      if (req.method === "POST" && u.pathname === "/v1/pay-channel") {
        const body = await parseBody(req);
        if (!body.channelId || !body.amount) {
          return sendJson(res, 400, { error: "channelId and amount are required" }, reqOrigin);
        }
        const result = await agent.payChannel(body.channelId, body.amount, {
          payee: body.payee,
          hubEndpoint: body.hubEndpoint,
          asset: body.asset,
          maxAmount: body.maxAmount
        });
        return sendJson(res, 200, result, reqOrigin);
      }

      return sendJson(res, 404, { error: "route not found" }, reqOrigin);
    })().catch((err) => {
      sendJson(res, 500, { error: err.message || "internal error" }, reqOrigin);
    });
  });

  server.on("close", () => {
    agent.close();
  });

  return { server, agent };
}

if (require.main === module) {
  const { server } = createAgentServer();
  server.listen(PORT, HOST, () => {
    console.log(`SCP agent API listening on ${HOST}:${PORT}`);
    if (API_TOKEN) console.log("  auth: Bearer token required (AGENT_API_TOKEN)");
    else console.log("  auth: none — loopback-only, CORS closed (set AGENT_API_TOKEN to expose)");
  });
}

module.exports = { createAgentServer };
