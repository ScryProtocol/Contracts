const { expect } = require("chai");

// resolveClientIp + rateKeyPath are the rate-limiter's identity and keying
// primitives. Two regressions this pins:
//   1. X-Forwarded-For must be read from the RIGHT (trusted proxy hop), never
//      the client-forgeable left, or clients mint unlimited limit identities.
//   2. Dynamic path segments (ids, handles) must collapse to a route template
//      so per-route limits bind and the bucket map can't be exploded.
describe("SCP Rate-limit identity unit", function () {
  function loadFresh(env) {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    // HUB_PRIVATE_KEY is required at module load.
    process.env.HUB_PRIVATE_KEY =
      process.env.HUB_PRIVATE_KEY || "0x59c6995e998f97a5a0044976f5d81f39bcb8c4f7f2d1b6c2c9f6f2c7d4b6f001";
    process.env.NETWORK = process.env.NETWORK || "base";
    delete require.cache[require.resolve("../node/scp-hub/server")];
    return require("../node/scp-hub/server");
  }

  function fakeReq(headers, remoteAddress) {
    return { headers: headers || {}, socket: { remoteAddress } };
  }

  describe("resolveClientIp", function () {
    it("ignores X-Forwarded-For entirely when TRUST_PROXY is off", function () {
      const { resolveClientIp } = loadFresh({ TRUST_PROXY: undefined, TRUST_PROXY_HOPS: undefined });
      const ip = resolveClientIp(fakeReq({ "x-forwarded-for": "1.2.3.4" }, "9.9.9.9"));
      expect(ip).to.eq("9.9.9.9");
    });

    it("takes the rightmost (proxy-observed) entry with one trusted hop", function () {
      const { resolveClientIp } = loadFresh({ TRUST_PROXY: "1", TRUST_PROXY_HOPS: "1" });
      // Attacker prepends a fake client IP; our proxy appended the real one.
      const ip = resolveClientIp(fakeReq({ "x-forwarded-for": "6.6.6.6, 5.5.5.5, 203.0.113.9" }, "10.0.0.1"));
      expect(ip).to.eq("203.0.113.9");
    });

    it("counts hops in from the right for a 2-proxy chain", function () {
      const { resolveClientIp } = loadFresh({ TRUST_PROXY: "1", TRUST_PROXY_HOPS: "2" });
      const ip = resolveClientIp(fakeReq({ "x-forwarded-for": "spoof, 203.0.113.9, 10.0.0.2" }, "10.0.0.1"));
      expect(ip).to.eq("203.0.113.9");
    });

    it("does not underflow when the header has fewer entries than hops", function () {
      const { resolveClientIp } = loadFresh({ TRUST_PROXY: "1", TRUST_PROXY_HOPS: "3" });
      const ip = resolveClientIp(fakeReq({ "x-forwarded-for": "203.0.113.9" }, "10.0.0.1"));
      expect(ip).to.eq("203.0.113.9");
    });

    it("falls back to the socket address when XFF is empty", function () {
      const { resolveClientIp } = loadFresh({ TRUST_PROXY: "1", TRUST_PROXY_HOPS: "1" });
      const ip = resolveClientIp(fakeReq({ "x-forwarded-for": "   " }, "8.8.8.8"));
      expect(ip).to.eq("8.8.8.8");
    });
  });

  describe("rateKeyPath", function () {
    it("collapses dynamic segments to stable route templates", function () {
      const { rateKeyPath } = loadFresh({});
      expect(rateKeyPath("/v1/payments/pay_abc123")).to.eq("/v1/payments/:id");
      expect(rateKeyPath("/v1/payments/pay_def999")).to.eq("/v1/payments/:id");
      expect(rateKeyPath("/handle/alice")).to.eq("/handle/:name");
      expect(rateKeyPath("/v1/handles/alice@pay.eth")).to.eq("/v1/handles/:id");
      expect(rateKeyPath("/v1/webhooks/wh_deadbeef")).to.eq("/v1/webhooks/:id");
      expect(rateKeyPath("/v1/channels/0xabc")).to.eq("/v1/channels/:id");
      expect(rateKeyPath("/v1/channels/0xabc/close")).to.eq("/v1/channels/:id/close");
      expect(rateKeyPath("/v1/channels/0xabc/confirm-close")).to.eq("/v1/channels/:id/confirm-close");
    });

    it("preserves fixed routes verbatim (incl. lookup, which shares a prefix)", function () {
      const { rateKeyPath } = loadFresh({});
      expect(rateKeyPath("/v1/channels/lookup")).to.eq("/v1/channels/lookup");
      expect(rateKeyPath("/v1/tickets/quote")).to.eq("/v1/tickets/quote");
      expect(rateKeyPath("/v1/tickets/issue")).to.eq("/v1/tickets/issue");
      expect(rateKeyPath("/healthz")).to.eq("/healthz");
    });

    it("makes two distinct ids collide on one bucket template", function () {
      const { rateKeyPath } = loadFresh({});
      expect(rateKeyPath("/v1/payments/A")).to.eq(rateKeyPath("/v1/payments/B"));
    });
  });
});
