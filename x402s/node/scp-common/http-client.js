const http = require("http");
const https = require("https");

// Headers that authorize or authenticate the request and must never follow a
// redirect to a different origin — a payee/hub that answers 302 to an attacker
// host would otherwise receive the signed channel state / ticket (PAYMENT-*),
// bearer tokens, or cookies. Matched case-insensitively; `x-scp-*` covers the
// payee-auth signature/timestamp headers.
const SENSITIVE_HEADER_RE = /^(authorization|cookie|payment-signature|x-payment|x-scp-.*)$/i;

function stripSensitiveHeaders(headers) {
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) {
    if (!SENSITIVE_HEADER_RE.test(k)) out[k] = v;
  }
  return out;
}

class HttpJsonClient {
  constructor(options = {}) {
    this.agent = new http.Agent({
      keepAlive: true,
      maxSockets: options.maxSockets || 256,
      keepAliveMsecs: options.keepAliveMsecs || 15000
    });
    this.secureAgent = new https.Agent({
      keepAlive: true,
      maxSockets: options.maxSockets || 256,
      keepAliveMsecs: options.keepAliveMsecs || 15000
    });
    this.defaultTimeoutMs = options.timeoutMs || 10000;
    this.maxRedirects = options.maxRedirects || 5;
    // Bound response buffering so a hostile/large endpoint cannot OOM the
    // process (the hub fetches attacker-influenced URLs during verification).
    this.maxResponseBytes = options.maxResponseBytes || 10 * 1024 * 1024;
  }

  request(method, endpoint, body, headers = {}, timeoutMs = this.defaultTimeoutMs, redirectCount = 0) {
    const u = new URL(endpoint);
    const isHttps = u.protocol === "https:";
    if (!isHttps && u.protocol !== "http:") {
      return Promise.reject(new Error(`unsupported protocol: ${u.protocol}`));
    }
    const transport = isHttps ? https : http;
    const payload = body ? JSON.stringify(body) : "";
    return new Promise((resolve, reject) => {
      const req = transport.request(
        {
          method,
          protocol: u.protocol,
          hostname: u.hostname,
          port: u.port || (isHttps ? 443 : 80),
          path: `${u.pathname}${u.search}`,
          agent: isHttps ? this.secureAgent : this.agent,
          headers: {
            "content-type": "application/json",
            ...headers,
            ...(payload ? { "content-length": Buffer.byteLength(payload) } : {})
          }
        },
        (res) => {
          const chunks = [];
          let received = 0;
          let aborted = false;
          res.on("data", (chunk) => {
            if (aborted) return;
            // Accumulate raw Buffers with a running byte count (O(n) total).
            // The previous `data += chunk.toString()` re-measured a growing
            // string each chunk (O(n²), pinnable by a trickle of 1-byte writes)
            // and could corrupt a multi-byte UTF-8 char split across a chunk
            // boundary. Decode once, at the end, over the concatenated bytes.
            received += chunk.length;
            if (received > this.maxResponseBytes) {
              aborted = true;
              res.destroy();
              reject(new Error(`response exceeds max size (${this.maxResponseBytes} bytes)`));
              return;
            }
            chunks.push(chunk);
          });
          res.on("end", () => {
            if (aborted) return;
            const data = Buffer.concat(chunks).toString("utf8");
            const statusCode = Number(res.statusCode || 0);
            const location = res.headers.location ? String(res.headers.location) : "";
            if (
              location &&
              [301, 302, 303, 307, 308].includes(statusCode) &&
              redirectCount < this.maxRedirects
            ) {
              const redirectedUrlObj = new URL(location, u);
              const redirectedUrl = redirectedUrlObj.toString();
              const shouldSwitchToGet =
                statusCode === 303 || ((statusCode === 301 || statusCode === 302) && method === "POST");
              const redirectedMethod = shouldSwitchToGet ? "GET" : method;
              // Drop auth/payment headers when the redirect crosses origins.
              const crossOrigin = redirectedUrlObj.origin !== u.origin;
              // 307/308 preserve the method AND body. On a cross-origin hop that
              // would re-POST the original (possibly sensitive) request body to an
              // attacker-chosen host — headers are already stripped, so drop the
              // body too rather than leak the payload.
              let redirectedBody = redirectedMethod === "GET" || redirectedMethod === "HEAD" ? null : body;
              if (crossOrigin) redirectedBody = null;
              const redirectedHeaders = crossOrigin ? stripSensitiveHeaders(headers) : headers;
              resolve(
                this.request(
                  redirectedMethod,
                  redirectedUrl,
                  redirectedBody,
                  redirectedHeaders,
                  timeoutMs,
                  redirectCount + 1
                )
              );
              return;
            }
            try {
              const ctype = String(res.headers["content-type"] || "").toLowerCase();
              const isJson =
                ctype.includes("application/json") ||
                ctype.includes("+json") ||
                data.trim().startsWith("{") ||
                data.trim().startsWith("[");
              resolve({
                statusCode,
                headers: res.headers,
                body: data
                  ? isJson
                    ? JSON.parse(data)
                    : { raw: data }
                  : {}
              });
            } catch (err) {
              reject(err);
            }
          });
        }
      );

      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`http timeout after ${timeoutMs}ms`));
      });
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  close() {
    this.agent.destroy();
    this.secureAgent.destroy();
  }
}

module.exports = { HttpJsonClient };
