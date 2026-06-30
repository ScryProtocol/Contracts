# SCP Audit

Date: 2026-03-07

## Scope

Reviewed the `x402s/` SCP stack with emphasis on the on-chain channel contract, hub settlement/issue flows, storage backends, webhook/admin surfaces, and payee auth helpers.

## Method

- Read the Solidity contract and the hub/agent/storage/auth implementations.
- Ran `npm run scp:test:all` in `x402s/`.
- Reproduced targeted integration and helper behavior with small one-off Node checks where needed.

## Test Status

- `npm run scp:test:all` ended with `82 passing` and `2 failing`.
- The two failures are both in `test/test_scp_unit_webhooks.js` and look like expectation drift against the current hardened webhook validation path, not a fund-safety failure.

## Findings

### Medium: `/v1/hub/open-payee-channel` is wired to the wrong contract ABI

- `node/scp-hub/server.js:80-89` defines `openChannel(address,address,uint256,uint64,uint64,bytes32)`.
- The contract exports `openChannel(address,address,uint256,uint64,uint64,bytes32,uint8)` in `contracts/interfaces/IX402StateChannel.sol:57-64`.
- The route calls `contract.openChannel(..., salt, txOpts)` at `node/scp-hub/server.js:1391-1398`, so Ethers treats the last argument as overrides and sends selector `0x92adfa9f`, while the contract expects `0xc7301a74`.
- Impact: the documented hub onboarding path cannot open payee channels against the shipped contract. Because `cooperative_close` is the default settlement mode, this is a real availability break in a core advertised flow.
- Recommended fix: update the hub ABI, pass explicit `hubFlags` (likely `1` when the hub is `participantA`), and add an integration test that exercises `/v1/hub/open-payee-channel` end to end.

### Medium: The memory storage backend drops transaction return values, but hub code depends on them

- `MemoryBackend.tx()` in `node/scp-hub/storage.js:51-53` calls the mutator but does not return its result.
- The hub uses `await store.tx((s) => ...)` as a read path in multiple places, including `node/scp-hub/server.js:550-556`, `node/scp-hub/server.js:1221`, `node/scp-hub/server.js:1889`, `node/scp-hub/server.js:2045`, and `node/scp-hub/server.js:2086`.
- Reproduced locally: `createStorage(':memory:'); await store.tx((s) => s.foo.bar)` returns `undefined`.
- Impact: any deployment that selects `:memory:` for tests or perf mode will mis-handle credit lookups, payer balance reporting, close-credit application, and some replay-path distinctions. This is mode-specific and easy to miss because the JSON and Redis backends do return values.
- Recommended fix: return `mutator(this.state)` from `MemoryBackend.tx()` and add at least one hub-level test with `STORE_PATH=:memory:`.

### Low: Webhook SSRF filtering misses IPv6 private and IPv4-mapped loopback literals

- `node/scp-hub/webhooks.js:25-40` blocks IPv4 private ranges plus `localhost` and `[::1]`, but it does not reject IPv6 ULA/link-local ranges or IPv4-mapped loopback addresses.
- Reproduced locally: the current helper treats `[::ffff:7f00:1]` and `[fd00::1]` as public.
- Impact: admin endpoints are token-protected, so this is not an unauthenticated SSRF. Still, the defense-in-depth control is incomplete and can be bypassed if admin credentials are compromised or over-shared.
- Recommended fix: normalize IP literals, explicitly block IPv6 loopback/link-local/ULA/mapped-loopback ranges, and consider resolving hostnames before allow/deny decisions.

### Low: Credit-payment and withdrawal nonces are global, not signer-scoped

- `node/scp-hub/server.js:2003-2009` stores credit-payment replays in `spentCreditNonces[cpNonce]`.
- `node/scp-hub/server.js:2074-2081` stores withdrawal replays in `spentWithdrawNonces[nonce]`.
- Neither nonce map is namespaced by payer/address.
- Impact: one user can burn a nonce string and cause another user's otherwise valid request with the same nonce to fail as a replay. This is mainly a DoS/footgun issue if clients choose predictable nonces.
- Recommended fix: key both replay maps by signer address plus nonce, and document that nonces must be unique per signer.

## Notes

- I did not find a direct fund-draining issue in the reviewed Solidity close flow during this pass.
- The current suite does not appear to cover `/v1/hub/open-payee-channel`, which is why the ABI drift above can survive despite broad passing coverage elsewhere.
