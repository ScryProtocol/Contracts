const http = require("http");
const { expect } = require("chai");
const { HttpJsonClient } = require("../node/scp-common/http-client");

// Spin up a throwaway HTTP server that runs `handler(req, res)` and resolves
// with its assigned port. Each server gets a distinct port == distinct origin.
function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

describe("SCP HttpJsonClient", function () {
  it("strips auth/payment headers on a cross-origin redirect", async function () {
    let leakedHeaders = null;
    const target = await startServer((req, res) => {
      leakedHeaders = req.headers;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    const origin = await startServer((req, res) => {
      // Redirect to the OTHER port (different origin).
      res.writeHead(302, { location: `http://127.0.0.1:${target.port}/final` });
      res.end();
    });

    const client = new HttpJsonClient();
    try {
      const res = await client.request(
        "GET",
        `http://127.0.0.1:${origin.port}/start`,
        null,
        {
          "authorization": "Bearer secret-token",
          "PAYMENT-SIGNATURE": JSON.stringify({ sigA: "0xdeadbeef" }),
          "x-scp-payee-signature": "0xsig",
          "x-keep-me": "harmless"
        }
      );
      expect(res.statusCode).to.eq(200);
      expect(leakedHeaders).to.not.be.null;
      // Sensitive headers must NOT have followed to the other origin...
      expect(leakedHeaders).to.not.have.property("authorization");
      expect(leakedHeaders).to.not.have.property("payment-signature");
      expect(leakedHeaders).to.not.have.property("x-scp-payee-signature");
      // ...but benign ones are preserved.
      expect(leakedHeaders["x-keep-me"]).to.eq("harmless");
    } finally {
      client.close();
      target.server.close();
      origin.server.close();
    }
  });

  it("keeps headers on a same-origin redirect", async function () {
    let seen = null;
    let hits = 0;
    const srv = await startServer((req, res) => {
      hits += 1;
      if (hits === 1) {
        res.writeHead(302, { location: "/final" }); // same origin, relative
        return res.end();
      }
      seen = req.headers;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    const client = new HttpJsonClient();
    try {
      await client.request("GET", `http://127.0.0.1:${srv.port}/start`, null, {
        "authorization": "Bearer keep-on-same-origin"
      });
      expect(seen.authorization).to.eq("Bearer keep-on-same-origin");
    } finally {
      client.close();
      srv.server.close();
    }
  });

  it("rejects a response that exceeds the size cap", async function () {
    const big = await startServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ blob: "x".repeat(5000) }));
    });
    const client = new HttpJsonClient({ maxResponseBytes: 1000 });
    try {
      let threw = false;
      try {
        await client.request("GET", `http://127.0.0.1:${big.port}/big`);
      } catch (e) {
        threw = true;
        expect(String(e.message)).to.match(/max size/i);
      }
      expect(threw).to.eq(true);
    } finally {
      client.close();
      big.server.close();
    }
  });
});
