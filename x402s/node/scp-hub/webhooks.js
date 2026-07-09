/* eslint-disable no-console */
const crypto = require("crypto");
const http = require("http");
const https = require("https");
const dns = require("dns");

// ---- Event types ----
const EVENT = {
  CHANNEL_CLOSE_STARTED: "channel.close_started",
  CHANNEL_CHALLENGED: "channel.challenged",
  CHANNEL_CLOSED: "channel.closed",
  PAYMENT_RECEIVED: "payment.received",
  PAYMENT_REFUNDED: "payment.refunded",
  BALANCE_LOW: "balance.low"
};

// ---- Webhook manager ----

const MAX_RETRIES = 5;
const RETRY_BASE_MS = 2000;
const DELIVERY_TIMEOUT_MS = 5000;
const MAX_HOOKS_PER_CHANNEL = 10;
const EVENT_LOG_MAX = 1000;
const FAIL_THRESHOLD = 3;
// Backstop against a failing endpoint scheduling unbounded retry timers.
const MAX_PENDING_TIMERS = 1000;

function ipv4IsPrivate(a, b) {
  if (a === 127) return true;                        // 127.0.0.0/8 loopback
  if (a === 10) return true;                         // 10.0.0.0/8
  if (a === 172 && b >= 16 && b <= 31) return true;  // 172.16.0.0/12
  if (a === 192 && b === 168) return true;           // 192.168.0.0/16
  if (a === 169 && b === 254) return true;           // 169.254.0.0/16 link-local / cloud metadata
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 carrier-grade NAT
  if (a === 0) return true;                          // 0.0.0.0/8
  return false;
}

// True if the string is a private/loopback/link-local IP *literal*
// (IPv4, IPv6, or IPv4-mapped/embedded IPv6). Hostnames return false here —
// they are resolved to addresses and checked separately (see assertPublicHost).
function isPrivateIpLiteral(host) {
  let h = String(host || "").toLowerCase().trim();
  if (!h) return true;
  // Strip brackets from an IPv6 literal like [::1]
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  // Drop an IPv6 zone id (fe80::1%eth0)
  const pct = h.indexOf("%");
  if (pct !== -1) h = h.slice(0, pct);

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const parts = ipv4.slice(1).map(Number);
    if (parts.some((n) => n > 255)) return true; // malformed → treat as unsafe
    return ipv4IsPrivate(parts[0], parts[1]);
  }

  if (h.includes(":")) {
    // IPv6 (possibly IPv4-mapped/compat, e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (h === "::" || h === "::1") return true;            // unspecified / loopback
    // Extract a trailing embedded IPv4 (::ffff:a.b.c.d) and check it
    const embedded = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    if (embedded) {
      const p = embedded.slice(1).map(Number);
      if (p.some((n) => n > 255)) return true;
      if (ipv4IsPrivate(p[0], p[1])) return true;
    }
    // ::ffff:7f00:1 style (hex) — pull the last two hextets as an IPv4
    const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);
    if (mapped) {
      const hi = parseInt(mapped[1], 16);
      const lo = parseInt(mapped[2], 16);
      if (ipv4IsPrivate((hi >> 8) & 0xff, hi & 0xff)) return true;
    }
    const first = h.split(":")[0];
    const fw = parseInt(first || "0", 16);
    if (!Number.isNaN(fw)) {
      if ((fw & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
      if ((fw & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    }
    return false;
  }

  // Bare hostname — not an IP literal.
  return false;
}

function isPrivateHost(hostname) {
  const h = String(hostname || "").toLowerCase().trim();
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (h === "[::1]") return true;
  return isPrivateIpLiteral(h);
}

// Resolve a hostname and reject if *any* resolved address is private.
// Checking at delivery time (not just registration) defeats DNS rebinding,
// where a name resolves public at register and private at send.
function assertPublicHost(hostname) {
  return new Promise((resolve, reject) => {
    const h = String(hostname || "").toLowerCase().trim();
    if (isPrivateHost(h)) return reject(new Error(`blocked private host: ${h}`));
    // Already an IP literal that passed the private check — nothing to resolve.
    const bare = h.startsWith("[") && h.endsWith("]") ? h.slice(1, -1) : h;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(bare) || bare.includes(":")) return resolve();
    dns.lookup(bare, { all: true }, (err, addresses) => {
      // A name that fails to resolve can't reach an internal service, so treat
      // lookup failure as non-blocking (the actual request will just fail to
      // connect). We only block names that *do* resolve to a private address —
      // that is the SSRF/DNS-rebinding threat.
      if (err) return resolve();
      for (const a of addresses || []) {
        if (isPrivateIpLiteral(a.address)) {
          return reject(new Error(`host ${h} resolves to private address ${a.address}`));
        }
      }
      resolve();
    });
  });
}

function parseWebhookUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (isPrivateHost(u.hostname)) return null;
    return u;
  } catch (_e) {
    return null;
  }
}

function redactHook(hook) {
  if (!hook || typeof hook !== "object") return hook;
  const { secret, ...safe } = hook;
  return { ...safe, secretSet: !!secret };
}

function normalizeEvents(events) {
  const allowed = new Set(Object.values(EVENT));
  if (!events) return [...allowed];
  if (!Array.isArray(events) || events.length === 0) return null;
  const out = [];
  for (const ev of events) {
    if (!allowed.has(ev)) return null;
    if (!out.includes(ev)) out.push(ev);
  }
  return out;
}

class WebhookManager {
  constructor(store) {
    this.store = store;
    // { webhookId: { id, url, secret, events, channelId, status, createdAt, failCount } }
    this.hooks = {};
    // Ring buffer of recent events for polling
    this.eventLog = [];
    this.eventSeq = 0;
    // Active retry timers
    this._timers = new Set();
    // Delivery outcome counters (exposed via the hub's /metrics endpoint).
    this.stats = { delivered: 0, failed: 0, blocked: 0, dropped: 0 };
    // Load persisted hooks
    this._loadFromStore();
  }

  // ---- Persistence ----

  async _loadFromStore() {
    if (!this.store || !this.store._backend) return;
    try {
      const saved = await this.store._backend.get("webhooks", "_all");
      if (saved && typeof saved === "object") {
        for (const [id, hook] of Object.entries(saved)) {
          this.hooks[id] = hook;
        }
      }
    } catch (_e) { /* no persisted hooks */ }
  }

  _persist() {
    if (!this.store || !this.store._backend) return;
    this.store._backend.set("webhooks", "_all", this.hooks).catch(() => {});
  }

  // ---- CRUD ----

  register({ url, events, channelId, secret }) {
    const parsed = parseWebhookUrl(url);
    if (!parsed) {
      return { error: "invalid webhook url: must be absolute http(s) URL" };
    }
    const normalizedEvents = normalizeEvents(events);
    if (!normalizedEvents) {
      return { error: `events must be a non-empty subset of: ${Object.values(EVENT).join(", ")}` };
    }
    const count = Object.values(this.hooks).filter(
      (h) => h.channelId === channelId && h.status === "active"
    ).length;
    if (count >= MAX_HOOKS_PER_CHANNEL) {
      return { error: "max webhooks reached for this channel" };
    }
    const id = `wh_${crypto.randomBytes(8).toString("hex")}`;
    const hook = {
      id,
      url: parsed.toString(),
      secret: secret || crypto.randomBytes(16).toString("hex"),
      events: normalizedEvents,
      channelId: channelId || "*",
      status: "active",
      createdAt: Math.floor(Date.now() / 1000),
      failCount: 0
    };
    this.hooks[id] = hook;
    this._persist();
    return { webhookId: id, status: "active", secret: hook.secret };
  }

  update(id, patch) {
    const hook = this.hooks[id];
    if (!hook) return null;
    if (patch.url) {
      const parsed = parseWebhookUrl(patch.url);
      if (!parsed) return null;
      hook.url = parsed.toString();
    }
    if (patch.events) {
      const normalizedEvents = normalizeEvents(patch.events);
      if (!normalizedEvents) return null;
      hook.events = normalizedEvents;
    }
    if (patch.secret) hook.secret = patch.secret;
    if (patch.status === "active" || patch.status === "paused") {
      hook.status = patch.status;
      hook.failCount = 0;
    }
    this._persist();
    return hook;
  }

  remove(id) {
    if (!this.hooks[id]) return false;
    delete this.hooks[id];
    this._persist();
    return true;
  }

  get(id) {
    return this.hooks[id] || null;
  }

  list(channelId) {
    return Object.values(this.hooks).filter(
      (h) => !channelId || h.channelId === channelId || h.channelId === "*"
    );
  }

  // ---- Event emission ----

  emit(event, data) {
    this.eventSeq++;
    const entry = {
      seq: this.eventSeq,
      event,
      timestamp: Math.floor(Date.now() / 1000),
      data
    };
    this.eventLog.push(entry);
    if (this.eventLog.length > EVENT_LOG_MAX) {
      this.eventLog = this.eventLog.slice(-EVENT_LOG_MAX);
    }

    const channelId = data.channelId || "*";
    for (const hook of Object.values(this.hooks)) {
      if (hook.status !== "active") continue;
      if (!hook.events.includes(event)) continue;
      if (hook.channelId !== "*" && hook.channelId !== channelId) continue;
      this._deliver(hook, entry, 0);
    }

    return entry;
  }

  // ---- Polling ----

  poll({ since, channelId, limit }) {
    const max = Math.min(limit || 50, 200);
    const sinceSeq = since || 0;
    const items = this.eventLog
      .filter(
        (e) =>
          e.seq > sinceSeq &&
          (!channelId || (e.data && e.data.channelId === channelId))
      )
      .slice(0, max);
    const nextCursor = items.length ? items[items.length - 1].seq : sinceSeq;
    return { since: sinceSeq, count: items.length, nextCursor, items };
  }

  // ---- Delivery ----

  _deliver(hook, entry, attempt) {
    const payload = JSON.stringify({
      event: entry.event,
      timestamp: entry.timestamp,
      webhookId: hook.id,
      seq: entry.seq,
      data: entry.data
    });

    const sig = crypto
      .createHmac("sha256", hook.secret)
      .update(payload)
      .digest("hex");

    let settled = false;
    const settle = (ok) => {
      if (settled) return;
      settled = true;
      if (ok) {
        hook.failCount = 0;
        this.stats.delivered += 1;
      } else {
        this.stats.failed += 1;
        this._retry(hook, entry, attempt);
      }
    };
    const u = parseWebhookUrl(hook.url);
    if (!u) {
      settle(false);
      return;
    }
    // SSRF guard: re-resolve the target at delivery time and abort if it now
    // points at a private/internal address (defeats DNS rebinding).
    assertPublicHost(u.hostname).then(
      () => this._send(u, payload, sig, entry, hook, attempt, settle),
      (err) => {
        console.warn(`[webhooks] delivery blocked for ${hook.id}: ${err.message}`);
        this.stats.blocked += 1;
        // Do not retry a target that resolves private — it will not become safe.
        if (!settled) { settled = true; hook.failCount = 0; }
      }
    );
  }

  _send(u, payload, sig, entry, hook, attempt, settle) {
    const client = u.protocol === "https:" ? https : http;

    const req = client.request(
      {
        method: "POST",
        hostname: u.hostname,
        port: u.port || (u.protocol === "https:" ? 443 : 80),
        path: `${u.pathname || "/"}${u.search || ""}`,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          "X-SCP-Signature": `sha256=${sig}`,
          "X-SCP-Event": entry.event,
          "X-SCP-Delivery-Attempt": String(attempt + 1)
        }
      },
      (res) => {
        res.resume();
        settle(res.statusCode >= 200 && res.statusCode < 300);
      }
    );

    req.setTimeout(DELIVERY_TIMEOUT_MS, () => {
      req.destroy();
      settle(false);
    });

    req.on("error", () => settle(false));

    req.write(payload);
    req.end();
  }

  _retry(hook, entry, attempt) {
    if (attempt >= MAX_RETRIES) {
      hook.failCount++;
      if (hook.failCount >= FAIL_THRESHOLD) {
        hook.status = "failing";
        this._persist();
        console.log(`[webhooks] hook ${hook.id} marked failing after ${hook.failCount} failed events`);
      }
      return;
    }
    // Backpressure: if too many retries are already queued (e.g. an endpoint is
    // down while events pour in), drop this one rather than growing unbounded.
    if (this._timers.size >= MAX_PENDING_TIMERS) {
      console.warn(`[webhooks] retry queue full (${this._timers.size}); dropping retry for ${hook.id}`);
      this.stats.dropped += 1;
      return;
    }
    const delay = RETRY_BASE_MS * Math.pow(2, attempt);
    const timer = setTimeout(() => {
      this._timers.delete(timer);
      this._deliver(hook, entry, attempt + 1);
    }, delay);
    this._timers.add(timer);
  }

  // ---- Cleanup ----

  close() {
    for (const t of this._timers) clearTimeout(t);
    this._timers.clear();
  }
}

module.exports = { WebhookManager, EVENT, isPrivateHost, isPrivateIpLiteral, assertPublicHost, redactHook };
