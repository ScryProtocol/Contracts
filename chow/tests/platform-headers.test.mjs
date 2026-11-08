import test from "node:test";
import assert from "node:assert/strict";
import { isPlatformHeader, trustsPlatformHeaders, withoutPlatformHeaders } from "../app/lib/platform-headers.ts";
import { clientAddress, requestOrigin } from "../app/lib/origin.ts";

// Self-hosted, the platform's identity headers can only have been written by the visitor, so the Worker drops them at
// its door, and the sign-in limiter trusts the address the reverse proxy appended, never one the visitor wrote.

test("a visitor's platform identity headers go, whatever their case; everything else stays, the body included", async () => {
  const request = new Request("https://pogchamp.tv/chow/api/auth?legacy=1", {
    method: "POST", body: "{}",
    headers: {
      "OAI-Authenticated-User-Id": "probe", "oai-authenticated-user-email": "probe@example.com",
      "oai-authenticated-user-full-name": "Probe", "oai-authenticated-user-full-name-encoding": "percent-encoded-utf-8",
      "content-type": "application/json", cookie: "chow_session=abc", origin: "https://pogchamp.tv",
    },
  });
  const clean = withoutPlatformHeaders(request);
  assert.notEqual(clean, request);
  assert.deepEqual([...clean.headers.keys()].filter(isPlatformHeader), []);
  assert.equal(clean.headers.get("cookie"), "chow_session=abc");
  assert.equal(clean.headers.get("origin"), "https://pogchamp.tv");
  assert.equal(clean.headers.get("content-type"), "application/json");
  assert.equal(clean.method, "POST");
  assert.equal(clean.url, request.url);
  assert.equal(await clean.text(), "{}");
});

test("a request without them is handed on as it is", () => {
  const request = new Request("https://pogchamp.tv/chow/api/chow", { headers: { cookie: "a=b" } });
  assert.equal(withoutPlatformHeaders(request), request);
});

test("only a deployment that says so, exactly, trusts its edge to set them", () => {
  assert.equal(trustsPlatformHeaders({}), false);
  assert.equal(trustsPlatformHeaders({ TRUST_PLATFORM_HEADERS: "true" }), false);
  assert.equal(trustsPlatformHeaders({ TRUST_PLATFORM_HEADERS: "1" }), true);
});

test("the visitor's address is the hop the proxy appended, else Cloudflare's, else unknown", () => {
  const at = (headers) => clientAddress(new Request("http://127.0.0.1:5174/chow/api/auth", { headers }));
  assert.equal(at({ "X-Forwarded-For": "1.1.1.1, 203.0.113.9" }), "203.0.113.9", "the visitor's own first entry doesn't count");
  assert.equal(at({ "X-Forwarded-For": "203.0.113.9" }), "203.0.113.9");
  assert.equal(at({ "X-Forwarded-For": " 203.0.113.9 ", "CF-Connecting-IP": "198.51.100.4" }), "203.0.113.9");
  assert.equal(at({ "CF-Connecting-IP": "198.51.100.4" }), "198.51.100.4");
  assert.equal(at({ "X-Forwarded-For": "" }), "unknown");
  assert.equal(at({}), "unknown");
});

test("the public origin follows the proxy's scheme", () => {
  assert.equal(requestOrigin(new Request("http://127.0.0.1:5174/chow/", { headers: { "X-Forwarded-Proto": "https", host: "pogchamp.tv" } })), "https://127.0.0.1:5174");
  assert.equal(requestOrigin(new Request("http://127.0.0.1:5174/chow/")), "http://127.0.0.1:5174");
});
