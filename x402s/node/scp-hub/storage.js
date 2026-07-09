const fs = require("fs");
const path = require("path");

const LEDGER_MAX = 10000;
// A JsonFileBackend write never takes anywhere near this long; a lockfile older
// than this was left by a crashed writer and may be safely stolen.
const LOCK_STALE_MS = 30000;

function emptyState() {
  return {
    quotes: {},
    payments: {},
    paymentsByTicketId: {},
    paymentIdsByChannel: {},
    paymentIdsByPayee: {},
    channels: {},
    hubChannels: {},
    payeeLedger: {},
    payerCredits: {},
    legacyScalarCredits: {},
    nextSeq: 1
  };
}

function normalizeCreditBuckets(rawBuckets, rawLegacy) {
  const payerCredits = {};
  const legacyScalarCredits = {};

  if (rawLegacy && typeof rawLegacy === "object" && !Array.isArray(rawLegacy)) {
    for (const [addr, amount] of Object.entries(rawLegacy)) {
      if (amount == null) continue;
      legacyScalarCredits[String(addr).toLowerCase()] = String(amount);
    }
  }

  if (rawBuckets && typeof rawBuckets === "object" && !Array.isArray(rawBuckets)) {
    for (const [addr, value] of Object.entries(rawBuckets)) {
      const normalizedAddr = String(addr).toLowerCase();
      if (!normalizedAddr) continue;
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const byAsset = {};
        for (const [asset, amount] of Object.entries(value)) {
          if (amount == null) continue;
          byAsset[String(asset).toLowerCase()] = String(amount);
        }
        payerCredits[normalizedAddr] = byAsset;
      } else if (value != null) {
        legacyScalarCredits[normalizedAddr] = String(value);
      }
    }
  }

  return { payerCredits, legacyScalarCredits };
}

// --- Memory backend (default for tests / perf mode) ---

class MemoryBackend {
  constructor() {
    this.state = emptyState();
    // Single-writer chain: serializes tx() calls so that even an *async*
    // mutator cannot interleave with another tx and corrupt shared state.
    // (Sync mutators are already safe under the JS run-to-completion model,
    // but this makes the guarantee hold if a mutator ever starts awaiting.)
    this._txChain = Promise.resolve();
  }
  async get(collection, key) {
    return (this.state[collection] || {})[key] || null;
  }
  async set(collection, key, value) {
    if (!this.state[collection]) this.state[collection] = {};
    this.state[collection][key] = value;
  }
  async incr(key) {
    const v = (this.state[key] || 0) + 1;
    this.state[key] = v;
    return v;
  }
  async getSeq() {
    return this.state.nextSeq || 1;
  }
  async getLedger(payee) {
    return (this.state.payeeLedger || {})[payee] || [];
  }
  async appendLedger(payee, entry) {
    if (!this.state.payeeLedger) this.state.payeeLedger = {};
    if (!this.state.payeeLedger[payee]) this.state.payeeLedger[payee] = [];
    this.state.payeeLedger[payee].push(entry);
    if (this.state.payeeLedger[payee].length > LEDGER_MAX) {
      this.state.payeeLedger[payee] = this.state.payeeLedger[payee].slice(-LEDGER_MAX);
    }
  }
  async tx(mutator) {
    // Chain onto the previous tx so mutators run one-at-a-time to completion.
    const run = this._txChain.then(() => mutator(this.state));
    // Keep the chain alive whether this tx resolves or rejects.
    this._txChain = run.then(() => undefined, () => undefined);
    return run;
  }
  // Read-only: run `fn(state)` and return its result WITHOUT persisting. `fn`
  // must not mutate. Cheaper than tx() on write-back backends (no SET/CAS).
  async read(fn) {
    return fn(this.state);
  }
  async listPayments() {
    return this.state.payments || {};
  }
  async close() {}
}

// --- JSON file backend (dev / single-instance) ---

class JsonFileBackend {
  constructor(filePath) {
    this.filePath = filePath;
    this.lockPath = `${filePath}.lock`;
    this._saveChain = Promise.resolve();
    this.state = emptyState();
    this._ensureDir();
    this._load();
  }

  _ensureDir() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  _normalize(parsed) {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return emptyState();
    }
    const { payerCredits, legacyScalarCredits } = normalizeCreditBuckets(
      parsed.payerCredits,
      parsed.legacyScalarCredits
    );
    return {
      ...parsed,
      quotes: parsed.quotes || {},
      payments: parsed.payments || {},
      paymentsByTicketId: parsed.paymentsByTicketId || {},
      paymentIdsByChannel: parsed.paymentIdsByChannel || {},
      paymentIdsByPayee: parsed.paymentIdsByPayee || {},
      channels: parsed.channels || {},
      hubChannels: parsed.hubChannels || {},
      payeeLedger: parsed.payeeLedger || {},
      payerCredits,
      legacyScalarCredits,
      nextSeq: parsed.nextSeq || 1
    };
  }

  // Parse the on-disk state into a FRESH object without touching this.state.
  // Returns null ONLY when the file is absent. Throws when the file exists but
  // cannot be read/parsed — callers on the write path MUST NOT treat a corrupt
  // store as "empty", or the subsequent flush would persist {} over the ledger.
  _parseDiskStrict() {
    if (!fs.existsSync(this.filePath)) return null;
    const raw = fs.readFileSync(this.filePath, "utf8");
    return this._normalize(JSON.parse(raw));
  }

  // Tolerant variant for lock-free reads: never throws; a corrupt/mid-rotation
  // file falls back to null so the caller can use in-memory state.
  _parseDisk() {
    try {
      return this._parseDiskStrict();
    } catch (_err) {
      return null;
    }
  }

  _reloadFromDisk() {
    // Strict: on the write path a corrupt store must abort the write (throw),
    // never be silently replaced by empty state. Absent file → start empty.
    this.state = this._parseDiskStrict() || emptyState();
  }

  // Lock-free snapshot for the read paths. Reads MUST NOT reassign this.state:
  // a _withWrite in flight owns this.state between mutate and flush, and a
  // concurrent read that reloaded into this.state would silently discard the
  // mutation (the flush would then persist the pre-mutation reload). Falls back
  // to the in-memory state when the file is missing or mid-rotation.
  _readSnapshot() {
    return this._parseDisk() || this.state;
  }

  _load() {
    if (!fs.existsSync(this.filePath)) {
      fs.writeFileSync(this.filePath, JSON.stringify(this.state), "utf8");
      return;
    }
    try {
      this._reloadFromDisk();
    } catch (err) {
      // Fail fast rather than start on (and later overwrite) a corrupt ledger.
      throw new Error(
        `storage: existing store at ${this.filePath} is unreadable/corrupt (${err.message}). ` +
        `Refusing to start so the file is not overwritten — inspect or move it, then restart.`
      );
    }
  }

  async _flushUnlocked() {
    const payload = JSON.stringify(this.state);
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    // fsync before the atomic rename: this file is the payments ledger, and a
    // crash must never make a partially-written file the live store.
    const fh = await fs.promises.open(tmpPath, "w");
    try {
      await fh.writeFile(payload, "utf8");
      await fh.sync();
    } finally {
      await fh.close();
    }
    await fs.promises.rename(tmpPath, this.filePath);
    // Durability: fsync the containing directory so the rename entry itself
    // survives power loss (the file fsync above does not cover directory
    // metadata). Best-effort — some platforms/filesystems disallow dir fsync.
    try {
      const dh = await fs.promises.open(path.dirname(this.filePath), "r");
      try { await dh.sync(); } finally { await dh.close(); }
    } catch (_e) { /* dir fsync unsupported here; the file fsync still holds */ }
  }

  async _acquireLock(timeoutMs = 5000, retryMs = 10) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      try {
        const fh = await fs.promises.open(this.lockPath, "wx");
        return fh;
      } catch (err) {
        if (err && err.code !== "EEXIST") throw err;
        // Steal a stale lock: a writer killed mid-write (SIGKILL/power loss)
        // leaves the lockfile behind, which would otherwise block every future
        // write until an operator deletes it by hand. A lock older than
        // LOCK_STALE_MS cannot belong to a live write.
        try {
          const st = await fs.promises.stat(this.lockPath);
          if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
            await fs.promises.unlink(this.lockPath).catch(() => {});
            continue;
          }
        } catch (_e) { /* lock vanished between open and stat — just retry */ }
        await new Promise((r) => setTimeout(r, retryMs));
      }
    }
    throw new Error(`storage lock timeout (${this.lockPath})`);
  }

  async _releaseLock(handle) {
    try {
      await handle.close();
    } catch (_e) { /* ignore */ }
    try {
      await fs.promises.unlink(this.lockPath);
    } catch (_e) { /* ignore */ }
  }

  async _withWrite(mutator) {
    // Return the run to THIS caller (so it sees its own result/error), but keep
    // _saveChain itself non-rejected. Chaining `_saveChain.then()` directly onto
    // a rejected promise would skip every future onFulfilled callback, silently
    // dropping all subsequent writes (payments!) after one lock timeout or disk
    // error. This split mirrors MemoryBackend._txChain.
    const run = this._saveChain.then(async () => {
      const lock = await this._acquireLock();
      try {
        this._reloadFromDisk();
        const result = await mutator(this.state);
        await this._flushUnlocked();
        return result;
      } finally {
        await this._releaseLock(lock);
      }
    });
    this._saveChain = run.then(() => undefined, () => undefined);
    return run;
  }

  async get(collection, key) {
    const snap = this._readSnapshot();
    return (snap[collection] || {})[key] || null;
  }
  async set(collection, key, value) {
    return this._withWrite((state) => {
      if (!state[collection]) state[collection] = {};
      state[collection][key] = value;
    });
  }
  async incr(key) {
    return this._withWrite((state) => {
      const v = (state[key] || 0) + 1;
      state[key] = v;
      return v;
    });
  }
  async getSeq() {
    const snap = this._readSnapshot();
    return snap.nextSeq || 1;
  }
  async getLedger(payee) {
    const snap = this._readSnapshot();
    return (snap.payeeLedger || {})[payee] || [];
  }
  async appendLedger(payee, entry) {
    return this._withWrite((state) => {
      if (!state.payeeLedger) state.payeeLedger = {};
      if (!state.payeeLedger[payee]) state.payeeLedger[payee] = [];
      state.payeeLedger[payee].push(entry);
      if (state.payeeLedger[payee].length > LEDGER_MAX) {
        state.payeeLedger[payee] = state.payeeLedger[payee].slice(-LEDGER_MAX);
      }
    });
  }
  async tx(mutator) {
    return this._withWrite((state) => mutator(state));
  }
  async read(fn) {
    // Snapshot read — never acquires the write lock or rewrites the file.
    return fn(this._readSnapshot());
  }
  async listPayments() {
    const snap = this._readSnapshot();
    return snap.payments || {};
  }
  async close() {
    // Wait for any queued writes to land before shutdown.
    try {
      await this._saveChain;
    } catch (_e) { /* last write's error already surfaced to its caller */ }
  }
}

// --- Redis backend (production / multi-instance) ---

class RedisBackend {
  constructor(redisClient, readyPromise) {
    this.r = redisClient;
    this.ready = Promise.resolve(readyPromise || null);
    this.stateKey = "scp:state";
    // Serialize tx() in-process. WATCH/MULTI/EXEC state is per-connection, and
    // every tx() shares this one client: two concurrent transactions would
    // interleave on the wire (WATCH t1, WATCH t2, GET t1, GET t2, EXEC t1 —
    // which clears the connection's WATCH — then EXEC t2 commits unconditionally
    // over t1's write). A single-writer chain makes them run one-at-a-time; the
    // WATCH/MULTI CAS still guards against *other processes* in cluster mode.
    this._txChain = Promise.resolve();
  }
  async _ensureReady() {
    await this.ready;
  }
  _normalizeState(parsed) {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return emptyState();
    }
    const { payerCredits, legacyScalarCredits } = normalizeCreditBuckets(
      parsed.payerCredits,
      parsed.legacyScalarCredits
    );
    const out = {
      ...parsed,
      quotes: parsed.quotes || {},
      payments: parsed.payments || {},
      paymentsByTicketId: parsed.paymentsByTicketId || {},
      paymentIdsByChannel: parsed.paymentIdsByChannel || {},
      paymentIdsByPayee: parsed.paymentIdsByPayee || {},
      channels: parsed.channels || {},
      hubChannels: parsed.hubChannels || {},
      payeeLedger: parsed.payeeLedger || {},
      payerCredits,
      legacyScalarCredits,
      nextSeq: Number(parsed.nextSeq || 1)
    };
    if (!Number.isInteger(out.nextSeq) || out.nextSeq < 1) out.nextSeq = 1;
    return out;
  }
  async _loadState() {
    await this._ensureReady();
    const raw = await this.r.get(this.stateKey);
    if (!raw) return emptyState();
    try {
      return this._normalizeState(JSON.parse(raw));
    } catch (_e) {
      return emptyState();
    }
  }
  async tx(mutator, maxRetries = 25) {
    // Chain onto the previous tx so the shared connection is never mid-WATCH for
    // two transactions at once. Keep the chain alive across rejections.
    const run = this._txChain.then(() => this._txInner(mutator, maxRetries));
    this._txChain = run.then(() => undefined, () => undefined);
    return run;
  }
  async _txInner(mutator, maxRetries) {
    await this._ensureReady();
    let lastErr = null;
    for (let i = 0; i < maxRetries; i++) {
      await this.r.watch(this.stateKey);
      try {
        const state = await this._loadState();
        const mutatorResult = await mutator(state);
        const multi = this.r.multi();
        multi.set(this.stateKey, JSON.stringify(state));
        const result = await multi.exec();
        if (result !== null) return mutatorResult;
      } catch (err) {
        lastErr = err;
        try {
          await this.r.unwatch();
        } catch (_e) { /* ignore */ }
        throw err;
      }
    }
    throw lastErr || new Error("redis tx conflict");
  }
  async get(collection, key) {
    const state = await this._loadState();
    return (state[collection] || {})[key] || null;
  }
  // Read-only: load once and run `fn(state)` with NO WATCH/MULTI/SET. Using tx()
  // for a pure read would rewrite the whole state blob on every request (write
  // amplification) and manufacture CAS contention against real writers.
  async read(fn) {
    return fn(await this._loadState());
  }
  async set(collection, key, value) {
    return this.tx((state) => {
      if (!state[collection] || typeof state[collection] !== "object") state[collection] = {};
      state[collection][key] = value;
    });
  }
  async incr(key) {
    let next = 0;
    await this.tx((state) => {
      const current = Number(state[key] || 0);
      next = current + 1;
      state[key] = next;
    });
    return next;
  }
  async getSeq() {
    const state = await this._loadState();
    return Number(state.nextSeq || 1);
  }
  async getLedger(payee) {
    const state = await this._loadState();
    return (state.payeeLedger || {})[payee] || [];
  }
  async appendLedger(payee, entry) {
    return this.tx((state) => {
      if (!state.payeeLedger) state.payeeLedger = {};
      if (!state.payeeLedger[payee]) state.payeeLedger[payee] = [];
      state.payeeLedger[payee].push(entry);
      if (state.payeeLedger[payee].length > LEDGER_MAX) {
        state.payeeLedger[payee] = state.payeeLedger[payee].slice(-LEDGER_MAX);
      }
    });
  }
  async listPayments() {
    const state = await this._loadState();
    return state.payments || {};
  }
  async close() {
    await this._ensureReady();
    await this.r.quit();
  }
}

// --- Storage (unified API, wraps any backend) ---

class Storage {
  constructor(backend) {
    if (typeof backend === "string") {
      if (backend === ":memory:") {
        this._backend = new MemoryBackend();
      } else {
        this._backend = new JsonFileBackend(backend);
      }
    } else if (backend && typeof backend.get === "function") {
      this._backend = backend;
    } else {
      this._backend = new MemoryBackend();
    }

    // Expose state for backward compat (json/memory backends)
    Object.defineProperty(this, "state", {
      enumerable: true,
      get: () => this._backend.state || {}
    });
  }

  getQuote(key) {
    return this._backend.get("quotes", key);
  }
  setQuote(key, value) {
    return this._backend.set("quotes", key, value);
  }
  getPayment(paymentId) {
    return this._backend.get("payments", paymentId);
  }
  setPayment(paymentId, value) {
    return this._backend.set("payments", paymentId, value);
  }
  async getPaymentByTicketId(ticketId) {
    const paymentId = await this._backend.get("paymentsByTicketId", ticketId);
    if (!paymentId) return null;
    return this.getPayment(paymentId);
  }
  async listPaymentsByChannel(channelId) {
    return this._listPaymentsByIndex("paymentIdsByChannel", channelId);
  }
  async listPaymentsByPayee(payee) {
    return this._listPaymentsByIndex("paymentIdsByPayee", String(payee || "").toLowerCase());
  }
  getChannel(channelId) {
    return this._backend.get("channels", channelId);
  }
  setChannel(channelId, value) {
    return this._backend.set("channels", channelId, value);
  }

  get(collection, key) {
    return this._backend.get(collection, key);
  }
  set(collection, key, value) {
    return this._backend.set(collection, key, value);
  }

  async tx(mutator) {
    if (typeof this._backend.tx === "function") {
      return this._backend.tx(mutator);
    }
    throw new Error("tx() not supported on this backend");
  }

  // Read-only snapshot access. `fn` MUST NOT mutate — on write-back backends the
  // result is discarded. Falls back to tx() if a backend lacks read().
  async read(fn) {
    if (typeof this._backend.read === "function") {
      return this._backend.read(fn);
    }
    return this._backend.tx(fn);
  }

  async nextSeq() {
    return this._backend.incr("nextSeq");
  }
  getHubChannel(payee) {
    return this._backend.get("hubChannels", payee.toLowerCase());
  }
  setHubChannel(payee, value) {
    return this._backend.set("hubChannels", payee.toLowerCase(), value);
  }
  getLedger(payee) {
    return this._backend.getLedger(payee);
  }
  appendLedger(payee, entry) {
    return this._backend.appendLedger(payee, entry);
  }
  listPayments() {
    if (typeof this._backend.listPayments === "function") {
      return this._backend.listPayments();
    }
    return Promise.resolve((this.state && this.state.payments) || {});
  }
  async _listPaymentsByIndex(indexCollection, indexKey) {
    const index = await this._backend.get(indexCollection, indexKey);
    if (!index || typeof index !== "object") return [];
    const payments = await this.listPayments();
    const out = [];
    for (const paymentId of Object.keys(index)) {
      const item = payments[paymentId];
      if (item) out.push(item);
    }
    return out;
  }
  close() {
    return this._backend.close();
  }
}

function createStorage(config) {
  if (!config || config === ":memory:") return new Storage(":memory:");
  if (typeof config === "string") return new Storage(config);
  if (config.redis) return new Storage(new RedisBackend(config.redis, config.ready));
  if (config.redisUrl) {
    let createClient;
    try {
      ({ createClient } = require("redis"));
    } catch (_err) {
      throw new Error(
        "REDIS_URL is set but the 'redis' package is not installed. Run: npm install redis"
      );
    }
    const client = createClient({ url: config.redisUrl });
    let connectError = null;
    const connectPromise = typeof client.connect === "function" ? client.connect() : Promise.resolve();
    const ready = connectPromise.catch((err) => {
      connectError = err;
    });
    const guardedReady = (async () => {
      await ready;
      if (connectError) {
        throw new Error(`redis connection failed: ${connectError.message || String(connectError)}`);
      }
    })();
    return new Storage(new RedisBackend(client, guardedReady));
  }
  return new Storage(config.path || ":memory:");
}

module.exports = { Storage, MemoryBackend, JsonFileBackend, RedisBackend, createStorage };
