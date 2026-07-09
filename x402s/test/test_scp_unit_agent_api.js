const http = require("http");
const { expect } = require("chai");

// The agent HTTP API spends funds; these tests pin its exposure controls:
// bearer-token auth (when configured), an open liveness probe, and a
// DNS-rebinding Host allowlist.
describe("SCP Agent API exposure controls", function () {
  const TOKEN = "test-agent-token-0123456789";
  let server;
  let port;

  function stubAgent() {
    return {
      wallet: { address: "0x1111111111111111111111111111111111111111" },
      state: { payments: {} },
      listChannels: () => [],
      payResource: async () => ({ ok: true, paid: true }),
      callApi: async () => ({ ok: true }),
      payChannel: async () => ({ ok: true }),
      close: () => {}
    };
  }

  function req(method, path, { token, host } = {}) {
    return new Promise((resolve, reject) => {
      const headers = {};
      if (token) headers["authorization"] = `Bearer ${token}`;
      if (host) headers["host"] = host;
      const r = http.request({ method, hostname: "127.0.0.1", port, path, headers }, (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : {} }));
      });
      r.on("error", reject);
      r.end();
    });
  }

  before(function (done) {
    process.env.AGENT_API_TOKEN = TOKEN;
    delete require.cache[require.resolve("../node/scp-agent/server.js")];
    const { createAgentServer } = require("../node/scp-agent/server.js");
    ({ server } = createAgentServer({ agent: stubAgent() }));
    server.listen(0, "127.0.0.1", () => {
      port = server.address().port;
      done();
    });
  });

  after(function (done) {
    delete process.env.AGENT_API_TOKEN;
    delete require.cache[require.resolve("../node/scp-agent/server.js")];
    if (server) server.close(done); else done();
  });

  it("serves /health without auth", async function () {
    const r = await req("GET", "/health");
    expect(r.status).to.eq(200);
    expect(r.body.ok).to.eq(true);
    expect(r.body.authRequired).to.eq(true);
  });

  it("rejects money/read endpoints without a bearer token (401)", async function () {
    expect((await req("GET", "/v1/channels")).status).to.eq(401);
    expect((await req("POST", "/v1/pay-resource")).status).to.eq(401);
  });

  it("rejects a wrong bearer token (401)", async function () {
    expect((await req("GET", "/v1/channels", { token: "nope" })).status).to.eq(401);
  });

  it("accepts a correct bearer token", async function () {
    const r = await req("GET", "/v1/channels", { token: TOKEN });
    expect(r.status).to.eq(200);
    expect(r.body.items).to.deep.eq([]);
  });

  it("blocks non-loopback Host headers (DNS-rebinding guard)", async function () {
    const r = await req("GET", "/v1/channels", { token: TOKEN, host: "evil.example.com" });
    expect(r.status).to.eq(403);
  });
});
