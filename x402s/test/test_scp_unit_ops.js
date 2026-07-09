const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { expect } = require("chai");

// Operational surface: secret-from-file indirection (Docker/K8s secret mounts)
// and the admin webhook inventory endpoint.
describe("SCP Ops Unit", function () {
  this.timeout(15000);
  const HUB_HOST = "127.0.0.1";
  const HUB_PORT = 4366;
  const HUB_URL = `http://${HUB_HOST}:${HUB_PORT}`;
  const HUB_KEY = "0x59c6995e998f97a5a0044976f5d81f39bcb8c4f7f2d1b6c2c9f6f2c7d4b6f001";
  const ADMIN_TOKEN = "ops-admin-token-0123456789abcdef";
  let hub;
  let keyFile;
  const savedKey = process.env.HUB_PRIVATE_KEY;

  function req(method, pathname, { headers, body } = {}) {
    const payload = body ? JSON.stringify(body) : "";
    return new Promise((resolve, reject) => {
      const r = http.request(
        {
          method,
          host: HUB_HOST,
          port: HUB_PORT,
          path: pathname,
          headers: {
            "content-type": "application/json",
            ...(payload ? { "content-length": Buffer.byteLength(payload) } : {}),
            ...(headers || {})
          }
        },
        (res) => {
          let data = "";
          res.on("data", (c) => (data += c.toString("utf8")));
          res.on("end", () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : {} }));
        }
      );
      r.on("error", reject);
      if (payload) r.write(payload);
      r.end();
    });
  }

  before(async function () {
    // Provide the hub key ONLY via a file to exercise readSecret("HUB_PRIVATE_KEY").
    keyFile = path.join(os.tmpdir(), `scp-hubkey-${process.pid}.txt`);
    fs.writeFileSync(keyFile, HUB_KEY + "\n", "utf8"); // trailing newline must be trimmed
    delete process.env.HUB_PRIVATE_KEY;
    process.env.HUB_PRIVATE_KEY_FILE = keyFile;
    process.env.HOST = HUB_HOST;
    process.env.PORT = String(HUB_PORT);
    process.env.STORE_PATH = ":memory:";
    process.env.NETWORK = "base";
    process.env.HUB_ADMIN_TOKEN = ADMIN_TOKEN;
    delete require.cache[require.resolve("../node/scp-hub/server")];
    const { createServer } = require("../node/scp-hub/server");
    hub = createServer();
    await new Promise((resolve) => hub.listen(HUB_PORT, HUB_HOST, resolve));
  });

  after(async function () {
    if (hub) await new Promise((resolve) => hub.close(resolve));
    if (keyFile && fs.existsSync(keyFile)) fs.rmSync(keyFile, { force: true });
    delete process.env.HUB_PRIVATE_KEY_FILE;
    delete process.env.HUB_ADMIN_TOKEN;
    if (savedKey) process.env.HUB_PRIVATE_KEY = savedKey;
  });

  it("boots with the hub key supplied only via HUB_PRIVATE_KEY_FILE", async function () {
    const res = await req("GET", "/healthz");
    expect(res.status).to.eq(200);
    expect(res.body.ok).to.eq(true);
  });

  it("GET /v1/webhooks requires the admin token", async function () {
    const res = await req("GET", "/v1/webhooks");
    expect(res.status).to.be.oneOf([401, 403]);
  });

  it("GET /v1/webhooks lists registered hooks (secret redacted)", async function () {
    const reg = await req("POST", "/v1/webhooks", {
      headers: { "x-scp-admin-token": ADMIN_TOKEN },
      body: { url: "https://example.com/hook", events: ["payment.received"] }
    });
    expect(reg.status).to.eq(201);
    const list = await req("GET", "/v1/webhooks", { headers: { "x-scp-admin-token": ADMIN_TOKEN } });
    expect(list.status).to.eq(200);
    expect(list.body.count).to.be.greaterThan(0);
    const hook = list.body.webhooks.find((h) => h.id === reg.body.webhookId);
    expect(hook, "registered hook present in list").to.be.an("object");
    expect(hook.secret, "secret must not be echoed").to.eq(undefined);
    expect(hook.secretSet).to.eq(true);
  });
});
