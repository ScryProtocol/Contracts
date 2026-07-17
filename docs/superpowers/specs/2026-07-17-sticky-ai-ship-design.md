# Sticky AI — ship pass: simple start, prod ready, dope

**Date:** 2026-07-17
**Request:** "check sticky-ai. make simple to start. prod ready. make it dope."
**Mode:** autonomous session — design decisions documented here instead of asked interactively.

## Current state (verified)

- Vite 8 + React 19 SPA with a dependency-free Node production server (`server.mjs`).
- `npm run check` passes: build clean, 5/5 server smoke tests green.
- App drives clean in Chromium: board, note approval envelope, control room, runtime modal, mobile — zero console errors.
- Docker multi-stage image (non-root, healthcheck), hardened compose file, GitHub Actions CI (build + tests + docker build).
- `npm audit --omit=dev`: 0 vulnerabilities. Production server has zero npm dependencies.
- Visual design is coherent and strong (sticky-note board, dark control room, approval envelopes).

## Problems found

1. **Git history contains node_modules.** The repo has exactly one commit ("tt") which committed `node_modules/` (~145 MB repo). A `git rm -r --cached node_modules` (592k deletions) is staged but uncommitted. Every real asset — server, tests, CI, Docker, public/ — is uncommitted or untracked. There is **no remote**.
2. **Server crash path.** In `createAppServer`, `statSync(result.filePath)` runs outside any try/catch. A file deleted between route resolution and stat throws in the request listener and kills the process.
3. **Health endpoints answer any method** (POST /healthz → 200). Method gate runs after the probe routes.
4. **Test gaps:** no tests for path traversal, null-byte paths, response compression, or probe method handling.
5. **CI never boots the built image** — `docker build` only.
6. **Leftovers:** `scale_fonts.py` (one-off font bump script, already applied to styles.css).
7. **Node version friction:** engines field exists but nothing enforces it — wrong Node fails late with a confusing Vite error instead of a clear engines error.
8. **Missing signature moment:** work landing in "Made it" does nothing. The sample data itself contains the note "A tiny celebration after every win."

## Approaches considered

- **A. Minimal ship pass (chosen).** Fix the crash path, close test gaps, boot the image in CI, clean the git history, enforce engines, delete the leftover script, add one disciplined celebration moment. Small diff, preserves the already-good design system, hits all three asks directly.
- **B. Deep frontend upgrade.** A + dark mode, command palette, OG image pipeline. Rejected: large scope, risks destabilizing a coherent design, and none of it was asked for.
- **C. Start PLAN.md Milestone 1 (real backend).** Rejected: PLAN.md explicitly gates that behind product decisions; "prod ready" for this repo means the deployable demo, which the README already scopes honestly.

## Design

### 1. Git history rebuild (prod ready)
The one existing commit is a junk snapshot (its only content is superseded files plus node_modules) and there is no remote, so rebuild history: re-init, single clean initial commit containing the full current tree minus ignored files. Result: repo drops from ~145 MB to a few MB and `git status` is clean. Verify first that nothing in the old commit is absent from the working tree.

### 2. Server hardening (prod ready)
- Wrap the static-serve section of the request handler so filesystem races return `500 {"error":"internal_error"}` instead of crashing the process.
- Move the GET/HEAD method gate **before** `/healthz` and `/readyz` so probes are GET/HEAD-only (405 + Allow otherwise). Docker healthcheck uses GET — unaffected.

### 3. Tests (prod ready)
New cases in `test/server.test.mjs`:
- encoded traversal (`/%2e%2e/%2e%2e/etc/passwd`) → 400/404, never file contents;
- null byte path → 400;
- brotli and gzip negotiation on the main JS asset (Content-Encoding + Vary);
- `POST /healthz` → 405.

### 4. CI (prod ready)
After `docker build`: run the container, poll `/healthz` until healthy (timeout), curl `/` for 200, then stop. Proves the shipped artifact boots.

### 5. Simple to start
- `.npmrc` with `engine-strict=true` → old Node fails `npm ci` immediately with the engines message.
- README start path stays `npm ci && npm start` (already minimal); no new tooling.

### 6. Dope: the delivery celebration
When a note lands in the **Made it** column (`column.id === "done"`) — by drag, by status change, or by an Auto AI run moving it — fire a small confetti burst: ~14 paper squares in the note palette colors, ~900 ms, from the drop point when known, otherwise from the top-center of the board. Implementation: one `celebrate()` helper using Web Animations API on transient DOM nodes (no state, no deps), removed on finish. Skipped entirely under `prefers-reduced-motion: reduce`. No sound.

### 7. Cleanup
Delete `scale_fonts.py`. Its output is already committed in `styles.css`.

## Out of scope
Dark mode, real provider execution, frontend unit tests (needs a DOM test stack; PLAN.md's verification strategy covers the real product), LICENSE choice (legal decision — flagged to the user), og:image (needs a deploy domain).

## Verification plan
- `npm run check` (build + full test suite) green.
- Playwright drive: board renders, drag a note to Made it → confetti nodes appear and clean up; reduced-motion context → no confetti nodes.
- Boot the built Docker image locally: `/healthz` 200 from the container.
- Fresh-clone simulation: clone the cleaned repo to a temp dir, `npm ci && npm start` works.
- Repo size after history rebuild ≪ 145 MB; `git status` clean.
