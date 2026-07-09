const { expect } = require("chai");
const {
  sanitizeRequestId,
  formatAccessLog,
  resolveLogConfig,
  scrub,
  REQ_ID_RE
} = require("../node/scp-hub/logger");

describe("SCP Logger Unit", function () {
  describe("sanitizeRequestId", function () {
    it("echoes a sane caller-supplied id", function () {
      expect(sanitizeRequestId("abc-123_45.67:xy")).to.eq("abc-123_45.67:xy");
    });
    it("mints one for missing / non-string input", function () {
      expect(sanitizeRequestId(undefined)).to.match(/^req_[0-9a-f]{24}$/);
      expect(sanitizeRequestId(123)).to.match(/^req_[0-9a-f]{24}$/);
    });
    it("rejects newline / control chars (log forging) and mints instead", function () {
      expect(sanitizeRequestId("a\nb")).to.match(/^req_/);
      expect(sanitizeRequestId("a b")).to.match(/^req_/);
    });
    it("rejects an over-long id", function () {
      expect(sanitizeRequestId("x".repeat(129))).to.match(/^req_/);
      expect("x".repeat(128)).to.match(REQ_ID_RE);
    });
  });

  describe("scrub", function () {
    it("replaces control chars with spaces", function () {
      expect(scrub("a\r\nb\tc")).to.eq("a  b c");
    });
  });

  describe("formatAccessLog", function () {
    const fields = {
      ts: "2026-07-07T00:00:00.000Z",
      level: "info",
      requestId: "req_abc",
      method: "POST",
      path: "/v1/tickets/issue",
      status: 200,
      durationMs: 12,
      ip: "203.0.113.9",
      bytes: 345
    };
    it("emits valid JSON in json mode", function () {
      const parsed = JSON.parse(formatAccessLog(fields, "json"));
      expect(parsed.status).to.eq(200);
      expect(parsed.path).to.eq("/v1/tickets/issue");
      expect(parsed.requestId).to.eq("req_abc");
    });
    it("emits a compact single line in text mode", function () {
      const line = formatAccessLog(fields, "text");
      expect(line).to.contain("POST /v1/tickets/issue 200 12ms");
      expect(line).to.contain("id=req_abc");
      expect(line.split("\n")).to.have.length(1);
    });
    it("scrubs control chars out of the path in text mode", function () {
      const line = formatAccessLog({ ...fields, path: "/x\n/y" }, "text");
      expect(line).to.not.contain("\n/y");
    });
  });

  describe("resolveLogConfig", function () {
    it("defaults to text + access-log-off in dev", function () {
      const cfg = resolveLogConfig({});
      expect(cfg.format).to.eq("text");
      expect(cfg.accessLog).to.eq(false);
    });
    it("defaults to json + access-log-on in production", function () {
      const cfg = resolveLogConfig({ NODE_ENV: "production" });
      expect(cfg.format).to.eq("json");
      expect(cfg.accessLog).to.eq(true);
    });
    it("honours explicit ACCESS_LOG / LOG_FORMAT overrides", function () {
      expect(resolveLogConfig({ ACCESS_LOG: "1" }).accessLog).to.eq(true);
      expect(resolveLogConfig({ NODE_ENV: "production", ACCESS_LOG: "0" }).accessLog).to.eq(false);
      expect(resolveLogConfig({ LOG_FORMAT: "json" }).format).to.eq("json");
    });
  });
});
