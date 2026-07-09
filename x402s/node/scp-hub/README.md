# SCP Node Hub (Reference)

Minimal Node.js reference service for `statechannel-hub-v1`.

## Run

```bash
node node/scp-hub/server.js
```

Optional env vars:

- `HOST` (default `127.0.0.1`)
- `PORT` (default `4021`)
- `HUB_NAME` (default `pay.eth`)
- `NETWORK` (`sepolia|base|mainnet|eip155:<id>`, recommended over `CHAIN_ID`)
- `CHAIN_ID` (default `11155111` when `NETWORK` is unset)
- `HUB_PRIVATE_KEY` (required, no default)
- `DEFAULT_ASSET` (default Base USDC)
- `FEE_BASE` (default `10`)
- `FEE_BPS` (default `30`)
- `GAS_SURCHARGE` (default `0`)
- `STORE_PATH` (default `node/scp-hub/data/store.json`)
- `REDIS_URL` (optional; if set, hub storage uses Redis instead of `STORE_PATH`, requires `npm install redis`)
- `ALLOW_UNSAFE_PROD_STORAGE` (default unset; set `1` to allow non-Redis storage when `NODE_ENV=production`)
- `HUB_ADMIN_TOKEN` (optional; required for `POST /v1/events/emit` when set)
- `PAYEE_AUTH_MAX_SKEW_SEC` (default `300`, allowed timestamp skew for payee-signed admin routes)
- `SETTLEMENT_MODE` (default `cooperative_close`; one of `cooperative_close|direct`)
- `REQUIRE_READ_AUTH` (default `1` in production: payee-signature auth on financial read endpoints)
- `METRICS_ENABLED` / `METRICS_TOKEN` (Prometheus `/metrics`; see Operations below)
- `LOG_FORMAT` (`json|text`) / `ACCESS_LOG` (`1|0`) — per-request access logging (see Operations)
- `TRUST_PROXY` / `TRUST_PROXY_HOPS` — client-IP resolution behind a reverse proxy

### Secrets from files (Docker / Kubernetes)

Each of `HUB_PRIVATE_KEY`, `HUB_ADMIN_TOKEN`, and `METRICS_TOKEN` can instead be
supplied via a `*_FILE` variable pointing at a mounted secret file (e.g.
`HUB_PRIVATE_KEY_FILE=/run/secrets/hub_private_key`). The file form keeps the raw
value out of the process environment and takes precedence over the inline value.

Full hardening/tuning knobs (CORS, TRUST_PROXY, rate limits, timeouts):
see the annotated `x402s/.env.example`.

## Endpoints

- `GET /.well-known/x402`
- `POST /v1/tickets/quote`
- `POST /v1/tickets/issue`
- `POST /v1/refunds`
- `GET /v1/payments/:paymentId`
- `GET /v1/channels/:channelId`

### Operations

- `GET /healthz`, `GET /livez` — liveness (never rate-limited)
- `GET /readyz` — readiness: storage round-trip, plus RPC when `READYZ_CHECK_RPC=1`
- `GET /metrics` — Prometheus text format; enable with `METRICS_ENABLED=1`,
  gate with `METRICS_TOKEN` (`Authorization: Bearer …`). Counters are
  per-process — in cluster mode scrape each worker. Exposes request/response
  counters, a `scp_hub_request_duration_seconds` latency histogram, webhook
  delivery counters (`scp_hub_webhook_deliveries_total`), and process gauges.
- `GET /v1/admin/credits` — admin-token gated; outstanding credit liability per
  asset + holder count, for reconciling against the hub wallet's on-chain funds.
- **Request ids & access logs** — every response carries an `X-Request-Id`
  header (a benign caller-supplied id is echoed, else one is minted). With
  access logging on (`ACCESS_LOG=1`, default in production) each request emits
  one line — `LOG_FORMAT=json` for machine ingestion, `text` for humans. A `500`
  logs the full stack (with request id) to stderr but returns only a generic
  message + the id to the client, so internal detail never leaks.

### Read-endpoint authorization

When `REQUIRE_READ_AUTH=1` (default in production), endpoints that expose a
subject address's financial data require a payee-signature from that address:
`/v1/payee/{inbox,balance,receipts}`, `/v1/credit/balance`, `/v1/payments/:id`
(when the payment is payee-bound), and `/v1/agent/summary`. `/v1/agent/receipts`
scopes by filter — `?payee=` needs that payee's signature, `?channelId=` the
channel's participantA, and an **unfiltered full-ledger dump requires the admin
token**. Signatures use the same `x-scp-payee-signature` / `x-scp-payee-timestamp`
scheme as the protected write routes below.

### Production checklist

- [ ] `NODE_ENV=production` and either `REDIS_URL` (recommended) or a conscious
      `ALLOW_UNSAFE_PROD_STORAGE=1`
- [ ] `HUB_PRIVATE_KEY` (or `_FILE`) from a secret store, never a literal in a
      compose file
- [ ] `HUB_ADMIN_TOKEN` set (long random) — otherwise admin/webhook routes are
      disabled
- [ ] `RPC_URL` + `CONTRACT_ADDRESS` set (on-chain verification/settlement)
- [ ] `CORS_ORIGIN` restricted to your frontend origin(s)
- [ ] `TRUST_PROXY=1` (+ correct `TRUST_PROXY_HOPS`) if behind a load balancer
- [ ] `METRICS_ENABLED=1` + `METRICS_TOKEN` if scraping metrics
- [ ] Startup config validation passes (the hub logs `[hub][config]` warnings
      for risky-but-legal settings and hard-exits on broken ones)

Shutdown: SIGTERM/SIGINT drains in-flight requests (deadline
`SHUTDOWN_TIMEOUT_MS`, default 15s), stops webhook retry timers, and flushes
storage before exit.

### Protected Routes

- `POST /v1/hub/open-payee-channel`
- `POST /v1/hub/register-payee-channel`
- `POST /v1/payee/settle`

These require payee-signed headers:

- `x-scp-payee-signature`
- `x-scp-payee-timestamp`

Signature must recover to the `payee` address in request body and is bound to method + path + canonical JSON body.

`POST /v1/payee/settle` supports two settlement modes:

- `cooperative_close` (default): closes hub↔payee channel on-chain with `cooperativeClose`
- `direct`: sends ETH/ERC20 directly from hub wallet to payee

For `cooperative_close`, include `sigB` in request body:

- Body: `{ "payee":"0x...", "asset":"0x...", "sigB":"0x...", "mode":"cooperative_close" }`
- `sigB` must be payee signature over the latest `GET /v1/payee/channel-state` `latestState`.
- Hub validates `sigB` signer and requires channel `balB == unsettled ledger amount` to avoid over/under payout.

`POST /v1/payee/settle` also supports idempotency keys to prevent duplicate payouts on retries:

- Header: `Idempotency-Key: <key>`
- Body: `{ "idempotencyKey": "<key>" }`
- Key format: `[A-Za-z0-9:_-]{6,128}`

When an idempotency key is reused for the same `(payee, asset, mode)` scope:

- completed settlement returns the original settlement response (`idempotentReplay: true`)
- pending or failed settlement returns `409`

Settlement transactions wait for 1 confirmation and require successful receipt status.

- When `HUB_ADMIN_TOKEN` is configured, admin routes require `Authorization: Bearer <HUB_ADMIN_TOKEN>` (or `x-scp-admin-token`):
  - `POST /v1/events/emit`
  - `GET /v1/events`
  - `GET /v1/webhooks` (list registered hooks; secrets redacted)
  - `POST /v1/webhooks`
  - `GET|PATCH|DELETE /v1/webhooks/:id`

## No-Bind Self Test

In environments that block socket binding (EPERM), run:

```bash
node node/scp-hub/http-selftest.js
```

## Notes

- Persistent JSON store on disk (`STORE_PATH`) or shared Redis store (`REDIS_URL`).
- In production (`NODE_ENV=production`), hub requires `REDIS_URL` by default. Override only with `ALLOW_UNSAFE_PROD_STORAGE=1`.
- Strict JSON Schema validation via Ajv using:
  - `docs/schemas/scp.quote-request.v1.schema.json`
  - `docs/schemas/scp.quote-response.v1.schema.json`
  - `docs/schemas/scp.ticket.v1.schema.json`
  - `docs/schemas/scp.channel-state.v1.schema.json`
- Signature format is `eth_sign` over JSON digest for ticket draft.
- Uses artifacts from `docs/openapi/pay-eth-scp-v1.yaml` and `docs/schemas/*`.
