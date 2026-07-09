const http = require("http");
const { expect } = require("chai");

// Boots the hub in-memory and pins the observability surface: X-Request-Id on
// every response, the Prometheus latency histogram, and webhook delivery
// counters. These are load-bearing for production monitoring/alerting.
describe("SCP Observability Unit", function () {
  this.timeout(15000);
  const HUB_HOST = "127.0.0.1";
  const HUB_PORT = 4344;
  const HUB_URL = `http://${HUB_HOST}:${HUB_PORT}`;
  const HUB_KEY = "0x59c6995e998f97a5a0044976f5d81f39bcb8c4f7f2d1b6c2c9f6f2c7d4b6f001";
  let hub;

  function get(pathname, headers) {
    return new Promise((resolve, reject) => {
      const req = http.get(
        { host: HUB_HOST, port: HUB_PORT, path: pathname, headers: headers || {} },
        (res) => {
          let data = "";
          res.on("data", (c) => (data += c.toString("utf8")));
          res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
        }
      );
      req.on("error", reject);
    });
  }

  before(async function () {
    process.env.HOST = HUB_HOST;
    process.env.PORT = String(HUB_PORT);
    process.env.STORE_PATH = ":memory:";
    process.env.NETWORK = "base";
    process.env.HUB_PRIVATE_KEY = HUB_KEY;
    process.env.METRICS_ENABLED = "1";
    delete process.env.METRICS_TOKEN;
    delete require.cache[require.resolve("../node/scp-hub/server")];
    const { createServer } = require("../node/scp-hub/server");
    hub = createServer();
    await new Promise((resolve) => hub.listen(HUB_PORT, HUB_HOST, resolve));
  });

  after(async function () {
    if (hub) await new Promise((resolve) => hub.close(resolve));
    delete process.env.METRICS_ENABLED;
  });

  it("echoes a caller-supplied X-Request-Id", async function () {
    const res = await get("/healthz", { "x-request-id": "abc-123" });
    expect(res.status).to.eq(200);
    expect(res.headers["x-request-id"]).to.eq("abc-123");
  });

  it("mints an X-Request-Id when the caller omits one", async function () {
    const res = await get("/livez");
    expect(res.headers["x-request-id"]).to.match(/^req_[0-9a-f]{24}$/);
  });

  it("exposes a Prometheus latency histogram at /metrics", async function () {
    const res = await get("/metrics");
    expect(res.status).to.eq(200);
    expect(res.body).to.contain("# TYPE scp_hub_request_duration_seconds histogram");
    expect(res.body).to.contain('scp_hub_request_duration_seconds_bucket{le="+Inf"}');
    expect(res.body).to.contain("scp_hub_request_duration_seconds_sum");
    expect(res.body).to.contain("scp_hub_request_duration_seconds_count");
  });

  it("exposes webhook delivery counters at /metrics", async function () {
    const res = await get("/metrics");
    expect(res.body).to.contain('scp_hub_webhook_deliveries_total{result="delivered"}');
    expect(res.body).to.contain('scp_hub_webhook_deliveries_total{result="failed"}');
    expect(res.body).to.contain('scp_hub_webhook_deliveries_total{result="blocked"}');
    expect(res.body).to.contain('scp_hub_webhook_deliveries_total{result="dropped"}');
  });

  it("counts requests by response class", async function () {
    await get("/does-not-exist");
    const res = await get("/metrics");
    expect(res.body).to.match(/scp_hub_responses_total\{class="4xx"\} [1-9]/);
  });
});
