---
name: verify
description: Build/launch/drive recipe for verifying golem (the AI sticky-note app) end-to-end — seeded demo server plus raw-CDP browser driving.
---

# Verifying golem

No build step. Two handles: the HTTP surface and the real UI in a headless
chromium driven over raw CDP (no playwright driver needed).

## Seeded demo server

Run a script that imports `createServer` from `golem/server.js` with
`{ port: <free port>, dataDir: null, provider }` where provider wraps
`createMockProvider()` — delay `step()` ~10 min when the slip text contains
`[slow]` so one slip stays visibly `firing`. Seed through the real API
(signup mira/theo/pax, workshop, open+join, one visitor, slips in each lane,
fire one normal + one `crack!` + one `[slow]`). Print ids as JSON.
Port 4808 is often taken on this box — use 4823.

Notes: `runner.idle()` never resolves while a `[slow]` slip is firing —
fire the fast ones, await idle, then fire the slow one. The slow mock
ignores AbortSignal, so cancels of `[slow]` won't crack until the timer
ends (real anthropic provider aborts immediately).

## Browser over raw CDP

Binary: `~/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell`
Launch: `--headless --disable-gpu --no-sandbox --remote-debugging-port=9223 --user-data-dir=<tmp> about:blank`

- New tab: `PUT /json/new?about:blank` → `webSocketDebuggerUrl`; drive with
  node's native WebSocket (`Page.enable`, `Runtime.evaluate`,
  `Input.dispatchMouseEvent`, `Page.captureScreenshot`).
- Login: POST `/api/login` from node, take the `golem_session` cookie value,
  `Network.setCookie`, then navigate to `<base>/?authed#/w/<wid>` — the query
  param forces a real reload; a hash-only navigate will NOT re-boot the SPA.
- Click a slip = mousePressed+mouseReleased at its rect center (opens the
  firing-log panel). Drag = mousePressed → ~14 mouseMoved steps → mouseReleased
  over the target lane; confirm by reading the slip's lane title afterwards.
- The browser wedges after several runs of tab-creation (`Page.captureScreenshot:
  Internal error`) — kill and relaunch it fresh.

## Worth probing

- Mutations without the `x-golem: 1` header → 403.
- Visitor firing/creating (use pax) → 403 `the foreman shakes his head`.
- Artifact traversal `..%2f..%2f` → 404.
- Oversized body (>64 KB) → clean `413 note too long` (regression: used to
  reset the socket).
- Comment on a firing slip as artisan+ → `kind: "whisper"`, echoed in the
  final result by the mock.
