const { ethers } = require("ethers");
const { hashChannelState, recoverChannelStateSigner, setDomainDefaults } = require("./state-signing");

/**
 * Recompute a contextHash from unsigned wrapper fields.
 * Must match agent-client.js buildContextHash() exactly:
 *   keccak256(JSON.stringify(fields, sorted_keys))
 */
function buildContextHash(fields) {
  const canonical = JSON.stringify(fields, Object.keys(fields).sort());
  return ethers.utils.keccak256(ethers.utils.toUtf8Bytes(canonical));
}

const CHANNEL_ABI = [
  "function getChannel(bytes32 channelId) external view returns (tuple(address participantA, address participantB, address asset, uint64 challengePeriodSec, uint64 channelExpiry, uint256 totalBalance, bool isClosing, uint64 closeDeadline, uint64 latestNonce, uint8 hubFlags))"
];

function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === "object") {
    const out = {};
    Object.keys(value)
      .sort()
      .forEach((k) => {
        out[k] = canonicalize(value[k]);
      });
    return out;
  }
  return value;
}

function ticketDraftDigest(ticketDraft) {
  const canonical = canonicalize(ticketDraft);
  const encoded = JSON.stringify(canonical);
  return ethers.utils.keccak256(ethers.utils.toUtf8Bytes(encoded));
}

async function signTicketDraft(ticketDraft, signer) {
  const digest = ticketDraftDigest(ticketDraft);
  return signer.signMessage(ethers.utils.arrayify(digest));
}

function verifyTicket(ticket) {
  const { sig, ...ticketDraft } = ticket;
  if (!sig || typeof sig !== "string") return null;
  // A ticket signature is attacker-controlled header input. A malformed sig
  // string (bad length, bad hex, bad `v`) makes ethers THROW `INVALID_ARGUMENT`
  // — but this function is documented and used as "returns signer or null", so
  // every caller does `if (!signer)` and never catches. The throw surfaces as a
  // 500 leaking the ethers version + echoed input (or crashes a payee that
  // forgot a wrapper). Recover defensively and return null on any failure.
  try {
    const digest = ticketDraftDigest(ticketDraft);
    return ethers.utils.verifyMessage(ethers.utils.arrayify(digest), sig);
  } catch (_e) {
    return null;
  }
}

function parsePaymentHeader(header) {
  if (!header) return null;
  try { return typeof header === "string" ? JSON.parse(header) : header; } catch (_) { return null; }
}

function nowSec() { return Date.now() / 1000 | 0; }

function normalizeLowerAddress(value) {
  if (!value) return null;
  try {
    return ethers.utils.getAddress(String(value)).toLowerCase();
  } catch (_e) {
    const raw = String(value).trim();
    return /^0x[a-fA-F0-9]{40}$/.test(raw) ? raw.toLowerCase() : null;
  }
}

function resolveInvoiceRecord(invoiceStore, invoiceId, paymentProof) {
  if (!invoiceStore) return { ok: true, invoice: null };

  if (typeof invoiceStore === "function") {
    const result = invoiceStore(invoiceId, paymentProof);
    if (!result) return { ok: false, invoice: null };
    if (result === true) return { ok: true, invoice: null };
    return { ok: true, invoice: result && typeof result === "object" ? result : null };
  }

  let invoice;
  if (invoiceStore instanceof Map) {
    invoice = invoiceStore.get(invoiceId);
  } else if (typeof invoiceStore.get === "function") {
    invoice = invoiceStore.get(invoiceId);
  } else if (typeof invoiceStore === "object") {
    invoice = invoiceStore[invoiceId];
  } else if (typeof invoiceStore.has === "function") {
    return invoiceStore.has(invoiceId) ? { ok: true, invoice: null } : { ok: false, invoice: null };
  } else {
    return { ok: false, invoice: null };
  }

  if (!invoice) return { ok: false, invoice: null };
  if (paymentProof) {
    if (invoice.amount && paymentProof.amount !== invoice.amount) return { ok: false, invoice: null };
    if (invoice.asset && String(paymentProof.asset || "").toLowerCase() !== String(invoice.asset).toLowerCase()) {
      return { ok: false, invoice: null };
    }
    if (invoice.payee && String(paymentProof.payee || "").toLowerCase() !== String(invoice.payee).toLowerCase()) {
      return { ok: false, invoice: null };
    }
  }
  return { ok: true, invoice: invoice && typeof invoice === "object" ? invoice : null };
}

function verifyDirectProgression(direct, state, { commit = true } = {}) {
  const channelId = direct.channelState.channelId;
  const prev = state.get(channelId) || { nonce: 0, balB: "0" };
  const nextNonce = Number(direct.channelState.stateNonce);
  if (nextNonce <= Number(prev.nonce)) return { ok: false, error: "stale direct nonce" };
  const delta = BigInt(direct.channelState.balB) - BigInt(prev.balB);
  if (delta !== BigInt(direct.amount)) {
    return { ok: false, error: `direct delta mismatch: expected ${direct.amount}, got ${delta}` };
  }
  if (direct.channelState.stateExpiry && Number(direct.channelState.stateExpiry) < nowSec()) {
    return { ok: false, error: "state expired" };
  }
  if (commit) {
    state.set(channelId, { nonce: nextNonce, balB: direct.channelState.balB });
  }
  return { ok: true };
}

/**
 * Verify a hub-routed payment header (ticket + channel proof).
 *
 *   const { ok, error, signer, ticket, paymentId } = verifyPayment(
 *     req.headers["payment-signature"],
 *     { hub: "0xHubAddr", payee: "0xMyAddr", amount: "1000000" }
 *   );
 */
function verifyPayment(header, expect) {
  const payload = parsePaymentHeader(header);
  if (!payload) return { ok: false, error: "missing or invalid header" };
  if (!payload.ticket) return { ok: false, error: "no ticket" };
  const signingOpts = expect && expect.signingOpts ? expect.signingOpts : undefined;

  const signer = verifyTicket(payload.ticket);
  if (!signer) return { ok: false, error: "bad ticket sig" };
  if (expect.hub && signer.toLowerCase() !== expect.hub.toLowerCase()) return { ok: false, error: "ticket signer mismatch", signer };
  if (expect.payee && String(payload.ticket.payee || "").toLowerCase() !== expect.payee.toLowerCase()) return { ok: false, error: "wrong payee", signer };
  if (expect.amount && payload.ticket.amount !== expect.amount) return { ok: false, error: "wrong amount", signer };
  if (payload.ticket.expiry && payload.ticket.expiry < nowSec()) return { ok: false, error: "expired", signer };

  // SECURITY: ensure wrapper paymentId matches signed ticket paymentId
  // Without this, a client could tamper the wrapper paymentId to confuse replay caches.
  if (payload.paymentId && payload.ticket.paymentId &&
      payload.paymentId !== payload.ticket.paymentId) {
    return { ok: false, error: "paymentId mismatch between wrapper and ticket", signer };
  }

  // Channel proof verification
  const cp = payload.channelProof;
  if (cp) {
    if (!cp.channelId || cp.stateNonce === undefined || !cp.stateHash || !cp.sigA) {
      return { ok: false, error: "incomplete channel proof", signer };
    }
    if (cp.channelState) {
      if (cp.channelState.channelId !== cp.channelId || Number(cp.channelState.stateNonce) !== Number(cp.stateNonce)) {
        return { ok: false, error: "channel proof mismatch", signer };
      }
      const expectedHash = hashChannelState(cp.channelState, signingOpts);
      if (String(expectedHash).toLowerCase() !== String(cp.stateHash).toLowerCase()) {
        return { ok: false, error: "state hash mismatch", signer };
      }
      try {
        recoverChannelStateSigner(cp.channelState, cp.sigA, signingOpts);
      } catch (_e) {
        return { ok: false, error: "invalid channel proof sig", signer };
      }
    }
  }

  return { ok: true, signer, ticket: payload.ticket, paymentId: payload.paymentId, channelProof: cp };
}

/**
 * Verify a direct peer-to-peer payment header.
 * `state` tracks per-channel nonce/balance progression: Map<channelId, { nonce, balB }>.
 */
function verifyDirectPayment(header, expect, state) {
  const payload = parsePaymentHeader(header);
  if (!payload) return { ok: false, error: "missing or invalid header" };
  if (payload.scheme !== "statechannel-direct-v1") return { ok: false, error: "wrong scheme" };
  const signingOpts = expect && expect.signingOpts ? expect.signingOpts : undefined;

  const dp = payload.direct;
  if (!dp || !dp.channelState || !dp.sigA || !dp.payer || !dp.amount || !dp.payee) {
    return { ok: false, error: "missing direct payment fields" };
  }
  if (expect.payee && dp.payee.toLowerCase() !== expect.payee.toLowerCase()) {
    return { ok: false, error: "direct payee mismatch" };
  }
  if (expect.asset && String(dp.asset || "").toLowerCase() !== String(expect.asset).toLowerCase()) {
    return { ok: false, error: "direct asset mismatch" };
  }
  if (dp.invoiceId !== payload.invoiceId || dp.paymentId !== payload.paymentId) {
    return { ok: false, error: "direct id mismatch" };
  }
  if (dp.expiry < nowSec()) return { ok: false, error: "direct payment expired" };
  if (expect.amount && dp.amount !== expect.amount) return { ok: false, error: "wrong amount" };

  const recovered = recoverChannelStateSigner(dp.channelState, dp.sigA, signingOpts);
  if (recovered.toLowerCase() !== dp.payer.toLowerCase()) {
    return { ok: false, error: "payer sig mismatch" };
  }

  const requireContextHash = expect.requireContextHash !== false;
  if (requireContextHash && !dp.channelState.contextHash) {
    return { ok: false, error: "missing contextHash" };
  }

  // SECURITY: require contextHash to bind the signed state to stored offer fields.
  // The verifier must derive this from trusted invoice metadata when available rather
  // than trusting unsigned wrapper fields alone.
  if (dp.channelState.contextHash) {
    const expectedCtx = buildContextHash({
      payee: expect.payee || dp.payee,
      ...(expect.resource ? { resource: expect.resource } : {}),
      ...(expect.method ? { method: String(expect.method).toUpperCase() } : {}),
      invoiceId: dp.invoiceId,
      paymentId: dp.paymentId,
      amount: expect.amount || dp.amount,
      asset: expect.asset || dp.asset
    });
    if (dp.channelState.contextHash.toLowerCase() !== expectedCtx.toLowerCase()) {
      return { ok: false, error: "contextHash mismatch: signed state does not match payment fields" };
    }
  }

  if (state) {
    const progression = verifyDirectProgression(dp, state);
    if (!progression.ok) return progression;
  }

  return { ok: true, paymentId: payload.paymentId, direct: dp };
}

/**
 * Async wrapper for verifyDirectPayment that adds optional on-chain channel checks.
 * Without on-chain verification, direct payments may be "uncollectible" — the signed
 * state is valid cryptographically but the channel may not exist, may have wrong
 * participants, or may have insufficient funded balance on-chain.
 *
 * @param {string} header - PAYMENT-SIGNATURE header value
 * @param {object} expect - { payee, asset, amount }
 * @param {Map} state - per-channel nonce/balance tracker
 * @param {object} [opts] - { getChannel: async (channelId) => onChainData }
 * @returns {Promise<object>} verification result
 */
async function verifyDirectPaymentAsync(header, expect, state, opts = {}) {
  const result = verifyDirectPayment(header, expect, null);
  if (!result.ok) return result;

  const requireOnChain = opts.requireOnChain === true;
  if (requireOnChain && typeof opts.getChannel !== "function") {
    return { ok: false, error: "direct on-chain verification unavailable" };
  }

  // On-chain verification
  if (typeof opts.getChannel === "function" && result.direct && result.direct.channelState) {
    const channelId = result.direct.channelState.channelId;
    try {
      const ch = await opts.getChannel(channelId);
      if (!ch || !ch.participantA || ch.participantA === "0x0000000000000000000000000000000000000000") {
        return { ok: false, error: "channel does not exist on-chain" };
      }
      const pA = normalizeLowerAddress(ch.participantA);
      const pB = normalizeLowerAddress(ch.participantB);
      const payerAddr = normalizeLowerAddress(result.direct.payer);
      const payeeAddr = normalizeLowerAddress(result.direct.payee);
      if (!pA || !pB || !payerAddr || !payeeAddr) {
        return { ok: false, error: "invalid on-chain participants" };
      }
      if (pA !== payerAddr) {
        return { ok: false, error: "payer must be channel participantA" };
      }
      if (pB !== payeeAddr) {
        return { ok: false, error: "payee must be channel participantB (collectible direct channel required)" };
      }
      if (ch.isClosing) {
        return { ok: false, error: "channel is closing" };
      }
      const chainExpiry = Number(ch.channelExpiry || 0);
      if (chainExpiry > 0 && chainExpiry <= nowSec()) {
        return { ok: false, error: "channel expired on-chain" };
      }
      const chainAsset = normalizeLowerAddress(ch.asset) || ethers.constants.AddressZero.toLowerCase();
      const expectedAsset = normalizeLowerAddress(expect.asset || result.direct.asset) || ethers.constants.AddressZero.toLowerCase();
      if (chainAsset !== expectedAsset) {
        return { ok: false, error: "direct asset does not match on-chain channel asset" };
      }
      const onChainTotal = BigInt(ch.totalBalance.toString());
      const stateTotal = BigInt(result.direct.channelState.balA) + BigInt(result.direct.channelState.balB);
      if (stateTotal !== onChainTotal) {
        return { ok: false, error: "state total != on-chain totalBalance" };
      }
    } catch (e) {
      return { ok: false, error: "on-chain check failed: " + (e.message || "unknown") };
    }
  }

  if (state) {
    const progression = verifyDirectProgression(result.direct, state);
    if (!progression.ok) return progression;
  }

  return result;
}

/**
 * Full async verification — ticket + channel proof + hub confirmation.
 * Options: { hub, payee, amount, hubUrl, httpClient, invoiceStore, seenPayments, directChannels }
 */
async function verifyPaymentFull(header, options) {
  const payload = parsePaymentHeader(header);
  if (!payload) return { ok: false, error: "missing or invalid header" };

  // Direct route
  if (payload.scheme === "statechannel-direct-v1") {
    const invoiceCheck = resolveInvoiceRecord(options.invoiceStore, payload.invoiceId, payload.direct || null);
    if (!invoiceCheck.ok) {
      return { ok: false, error: "unknown invoice" };
    }
    const invoice = invoiceCheck.invoice || null;
    const result = await verifyDirectPaymentAsync(header, {
      ...options,
      payee: invoice?.payee || options.payee,
      amount: invoice?.amount || options.amount,
      asset: invoice?.asset || options.asset,
      ...(invoice?.resource ? { resource: invoice.resource } : {}),
      ...(invoice?.method ? { method: invoice.method } : {}),
      requireContextHash: options.requireDirectContextHash !== false,
      signingOpts: options.signingOpts
    }, options.directChannels, {
      getChannel: options.getChannel,
      requireOnChain: options.requireDirectOnChain
    });
    if (!result.ok) return result;
    const seen = options.seenPayments;
    if (seen && seen.has(result.paymentId)) {
      return { ok: true, replayed: true, paymentId: result.paymentId, direct: result.direct, response: seen.get(result.paymentId) };
    }
    return { ok: true, replayed: false, paymentId: result.paymentId, direct: result.direct, scheme: "direct" };
  }

  // Hub route — ticket + channel proof
  if (payload.scheme && payload.scheme !== "statechannel-hub-v1") {
    return { ok: false, error: "wrong scheme" };
  }
  let hub = options.hub;
  if (!hub && options.hubUrl && options.httpClient) {
    const info = await options.httpClient.request("GET", `${options.hubUrl}/.well-known/x402`);
    if (info.statusCode !== 200 || !info.body.address) return { ok: false, error: "hub metadata unavailable" };
    hub = info.body.address;
  }

  const result = verifyPayment(header, {
    hub,
    payee: options.payee,
    amount: options.amount,
    signingOpts: options.signingOpts
  });
  if (!result.ok) return result;

  if (!hasInvoice(options.invoiceStore, result.ticket.invoiceId, result.ticket)) {
    return { ok: false, error: "unknown invoice" };
  }

  const seen = options.seenPayments;
  if (seen && seen.has(result.paymentId)) {
    return { ok: true, replayed: true, paymentId: result.paymentId, ticket: result.ticket, response: seen.get(result.paymentId) };
  }

  // Hub confirmation
  if (options.hubUrl && options.httpClient) {
    const status = await options.httpClient.request("GET", `${options.hubUrl}/v1/payments/${encodeURIComponent(result.paymentId)}`);
    if (status.statusCode !== 200) return { ok: false, error: "hub payment unknown" };
    if (status.body.status !== "issued") return { ok: false, error: "hub payment not issued" };
    if (status.body.ticketId !== result.ticket.ticketId) return { ok: false, error: "ticket id mismatch at hub" };
  }

  return { ok: true, replayed: false, signer: result.signer, ticket: result.ticket, paymentId: result.paymentId, scheme: "hub" };
}

function hasInvoice(invoiceStore, invoiceId, paymentProof) {
  return resolveInvoiceRecord(invoiceStore, invoiceId, paymentProof).ok;
}

/**
 * High-level helper for payee handlers.
 * Performs ticket verification + optional replay/invoice checks.
 */
function verifyPaymentSimple(header, options = {}) {
  const out = verifyPayment(header, options);
  if (!out.ok) return { ok: false, status: 402, body: { error: out.error } };

  const { ticket, paymentId } = out;
  const seen = options.seenPayments;
  if (seen && typeof seen.has === "function" && seen.has(paymentId)) {
    return {
      ok: true,
      replayed: true,
      paymentId,
      ticket,
      response: seen.get(paymentId)
    };
  }

  if (!hasInvoice(options.invoiceStore, ticket.invoiceId, ticket)) {
    return { ok: false, status: 402, body: { error: "unknown invoice" } };
  }

  return { ok: true, replayed: false, paymentId, ticket };
}

/**
 * Create a stateful verifier — manages its own replay cache, direct channel state, and HTTP client.
 *
 * Single hub:
 *   const verify = createVerifier({ payee: "0xMyAddr", hubUrl: "http://159.223.150.70/hub/sepolia" });
 *
 * Multiple hubs:
 *   const verify = createVerifier({ payee: "0xMyAddr", hubs: ["http://hub1:4021", "http://hub2:4021"] });
 *
 *   const result = await verify(header, invoiceStore);
 */
function createVerifier({
  payee,
  hubUrl,
  hub,
  hubs,
  chainId,
  rpcUrl,
  contractAddress,
  getChannel: extGetChannel,
  confirmHub = true,
  requireDirectOnChain = true,
  seenPayments: extSeenPayments,
  directChannels: extDirectChannels
} = {}) {
  const { HttpJsonClient } = require("../scp-common/http-client");
  const httpClient = new HttpJsonClient();
  const seenPayments = extSeenPayments || new Map();
  const directChannels = extDirectChannels || new Map();
  if (contractAddress) {
    setDomainDefaults(chainId, contractAddress);
  }
  const signingOpts = {};
  if (Number.isInteger(Number(chainId))) {
    signingOpts.chainId = Number(chainId);
  }
  if (contractAddress) {
    signingOpts.contractAddress = contractAddress;
  }
  let getChannel = typeof extGetChannel === "function" ? extGetChannel : null;
  if (!getChannel && rpcUrl && contractAddress) {
    const provider = new ethers.providers.JsonRpcProvider(rpcUrl);
    const contract = new ethers.Contract(contractAddress, CHANNEL_ABI, provider);
    getChannel = async (channelId) => contract.getChannel(channelId);
  }

  // address → url cache for all known hubs
  const hubMap = new Map(); // lowercase address → hubUrl
  if (hub && hubUrl) hubMap.set(hub.toLowerCase(), hubUrl);

  const hubUrls = hubs || (hubUrl ? [hubUrl] : []);

  async function resolveHubs() {
    for (const url of hubUrls) {
      if ([...hubMap.values()].includes(url)) continue;
      try {
        const info = await httpClient.request("GET", `${url}/.well-known/x402`);
        if (info.statusCode === 200 && info.body.address) {
          hubMap.set(info.body.address.toLowerCase(), url);
        }
      } catch (_e) { /* hub unreachable — skip */ }
    }
  }

  const verify = async (header, invoiceStore) => {
    // For direct payments, no hub needed
    const payload = parsePaymentHeader(header);
    if (payload && payload.scheme === "statechannel-direct-v1") {
      return verifyPaymentFull(header, {
        payee,
        invoiceStore,
        seenPayments,
        directChannels,
        getChannel,
        requireDirectOnChain,
        signingOpts
      });
    }

    // Resolve hub addresses on first call (or if new hubs added)
    if (hubMap.size < hubUrls.length) await resolveHubs();

    // Try ticket signer against known hubs
    const quickCheck = verifyPayment(header, { payee, signingOpts });
    if (quickCheck.ok && quickCheck.signer) {
      const matchedUrl = hubMap.get(quickCheck.signer.toLowerCase());
      if (matchedUrl) {
        return verifyPaymentFull(header, {
          payee, hub: quickCheck.signer, hubUrl: confirmHub ? matchedUrl : null,
          httpClient, invoiceStore, seenPayments, directChannels, getChannel, requireDirectOnChain, signingOpts
        });
      }
    }

    // Fallback: single hub path (backward compat)
    const fallbackUrl = hubUrls[0];
    const fallbackAddr = hubMap.size === 1 ? [...hubMap.keys()][0] : null;

    if (!fallbackUrl && !fallbackAddr && !hub) {
      return { ok: false, error: "no hub verification source configured" };
    }
    if (!confirmHub && !fallbackAddr && !hub) {
      return { ok: false, error: "hub signer unknown while confirmHub=false" };
    }

    return verifyPaymentFull(header, {
      payee, hub: fallbackAddr, hubUrl: confirmHub ? fallbackUrl : null,
      httpClient, invoiceStore, seenPayments, directChannels, getChannel, requireDirectOnChain, signingOpts
    });
  };

  verify.close = () => {
    httpClient.close();
    if (seenPayments && typeof seenPayments.close === "function") {
      seenPayments.close();
    }
  };
  verify.seenPayments = seenPayments;
  verify.directChannels = directChannels;
  verify.hubMap = hubMap;
  return verify;
}

module.exports = {
  ticketDraftDigest,
  signTicketDraft,
  verifyTicket,
  verifyPayment,
  verifyDirectPayment,
  verifyDirectPaymentAsync,
  verifyPaymentFull,
  verifyPaymentSimple,
  createVerifier
};
