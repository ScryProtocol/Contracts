const { expect } = require("chai");

const {
  isPrivateHost,
  isPrivateIpLiteral,
  assertPublicHost,
  redactHook,
  parseWebhookUrl
} = require("../node/scp-hub/webhooks");
// parseWebhookUrl is not exported directly; exercise it via WebhookManager.register.
const { WebhookManager } = require("../node/scp-hub/webhooks");
const { MemoryBackend } = require("../node/scp-hub/storage");

function storeStub() {
  const mem = {};
  return {
    _backend: {
      async get(c, k) { return mem[`${c}:${k}`] || null; },
      async set(c, k, v) { mem[`${c}:${k}`] = v; }
    }
  };
}

describe("SCP Hardening Unit", function () {
  this.timeout(10000);

  describe("webhook SSRF host checks", function () {
    it("blocks IPv4 private / loopback / metadata literals", function () {
      for (const h of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0"]) {
        expect(isPrivateIpLiteral(h), h).to.eq(true);
      }
    });

    it("blocks IPv6 loopback, mapped-IPv4, ULA and link-local", function () {
      for (const h of ["::1", "[::1]", "::ffff:127.0.0.1", "[::ffff:7f00:1]", "fc00::1", "fd12:3456::1", "fe80::1"]) {
        expect(isPrivateIpLiteral(h), h).to.eq(true);
      }
    });

    it("allows ordinary public literals", function () {
      for (const h of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"]) {
        expect(isPrivateIpLiteral(h), h).to.eq(false);
      }
    });

    it("treats localhost + *.localhost as private", function () {
      expect(isPrivateHost("localhost")).to.eq(true);
      expect(isPrivateHost("api.localhost")).to.eq(true);
      expect(isPrivateHost("example.com")).to.eq(false);
    });

    it("assertPublicHost rejects a private literal and resolves a public one", async function () {
      let rejected = false;
      try { await assertPublicHost("10.0.0.5"); } catch (_e) { rejected = true; }
      expect(rejected).to.eq(true);
      // public IP literal — no DNS needed, must resolve
      await assertPublicHost("8.8.8.8");
    });

    it("WebhookManager.register refuses private and mapped-loopback URLs", function () {
      const mgr = new WebhookManager(storeStub());
      expect(mgr.register({ url: "http://127.0.0.1/hook", channelId: "*" }).error).to.contain("invalid webhook url");
      expect(mgr.register({ url: "http://[::ffff:127.0.0.1]/hook", channelId: "*" }).error).to.contain("invalid webhook url");
      expect(mgr.register({ url: "http://169.254.169.254/latest/meta", channelId: "*" }).error).to.contain("invalid webhook url");
      mgr.close();
    });
  });

  describe("webhook secret redaction", function () {
    it("redactHook removes the secret and reports secretSet", function () {
      const red = redactHook({ id: "wh_1", url: "http://example.com/h", secret: "s3cr3t", events: [] });
      expect(red.secret).to.eq(undefined);
      expect(red.secretSet).to.eq(true);
      expect(red.id).to.eq("wh_1");
    });

    it("registered hook read-back does not leak the secret", function () {
      const mgr = new WebhookManager(storeStub());
      const reg = mgr.register({ url: "http://example.com:8080/hook", channelId: "*", secret: "top-secret" });
      const stored = mgr.get(reg.webhookId);
      // manager.get returns the raw hook (server redacts on the wire); ensure redactHook hides it
      expect(redactHook(stored).secret).to.eq(undefined);
      mgr.close();
    });
  });

  describe("MemoryBackend.tx single-writer serialization", function () {
    it("does not lose updates when async mutators interleave", async function () {
      const backend = new MemoryBackend();
      await backend.tx((s) => { s.counter = 0; });
      // 50 concurrent read-modify-write txs, each awaiting inside the mutator.
      // Without serialization these would race and lose increments.
      await Promise.all(
        Array.from({ length: 50 }, () =>
          backend.tx(async (s) => {
            const cur = s.counter;
            await new Promise((r) => setTimeout(r, 1));
            s.counter = cur + 1;
          })
        )
      );
      expect(backend.state.counter).to.eq(50);
    });

    it("keeps the tx chain alive after a throwing mutator", async function () {
      const backend = new MemoryBackend();
      await backend.tx((s) => { s.n = 1; });
      let threw = false;
      try {
        await backend.tx(async () => { throw new Error("boom"); });
      } catch (_e) { threw = true; }
      expect(threw).to.eq(true);
      // Subsequent tx must still run.
      await backend.tx((s) => { s.n = s.n + 1; });
      expect(backend.state.n).to.eq(2);
    });
  });
});
