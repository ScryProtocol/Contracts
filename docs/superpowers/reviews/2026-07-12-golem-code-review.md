# golem — max-effort code review findings

**Date:** 2026-07-12 · **Reviewed at:** `eeb54a8` (v1 `5907bf3..988f843` + v2 paper-wall commits)
**Method:** multi-agent review (6 finder angles → 60 candidates → 44 independent
verifiers → 59 verified, 1 refuted → 15 kept under the severity cap).
**Status:** *not yet fixed* — the golem working tree was cleared before fixes
landed. If golem is restored (`git checkout -- golem`), fix these first.
Line numbers refer to `eeb54a8`.

## The fifteen (all CONFIRMED, ranked)

1. **Restart bricks in-flight runs** — `server.js:30`, `runner/runner.js:122`.
   Replay restores `runState: queued/firing`, but the runner boots empty; `fire`
   409s ("already in the kiln") and `cancel` 409s ("nothing to pull"), forever.
   Fix: boot reconciliation — crack (or requeue) any slip left queued/firing.
2. **Deletes never cancel runs** — `lib/api.js:404–407`. Deleting a slip (or its
   lane/workshop) leaves the agent loop running: real tokens spent on a deleted
   note, and its `log.entry` events recreate orphan log arrays replayed forever.
   Fix: `runner.cancel()` on every delete path + guard `log.entry` reducer on
   slip existence.
3. **120 s whole-request timeout kills healthy long generations** —
   `runner/anthropic.js:79`. `AbortSignal.timeout(120s)` covers streaming body
   consumption; long outputs crack at 120 s every time. Fix: connect timeout +
   per-chunk idle watchdog instead of wall-clock.
4. **Truncated stream reported as success** — `runner/anthropic.js:10,51`.
   `stopReason` defaults to `end_turn`; a clean early FIN (proxy restart) returns
   partial text as a cooled run. Fix: require `message_delta.stop_reason` or throw.
5. **Compose box wiped on every render** — `public/thread.js:194` (v2 too).
   Any SSE event → `sync()` → compose replaced with an empty textarea; typing a
   whisper during a run is near-impossible. Fix: carry draft value/focus across
   re-render (same for the board slip composer).
6. **SSE reconnect never resyncs** — `public/app.js:109` + server ignores
   `Last-Event-ID`. Events missed while disconnected are silently lost; stale
   board until an unrelated event. Fix: `hello` → full `sync()` client-side;
   optionally server-side replay ring / `resync` event.
7. **Whispers leak from cancelled queued runs** — `runner/runner.js:131`.
   Queued-cancel skips `whispers.delete`; a stale whisper steers the slip's next
   firing days later. Fix: clear pending whispers on queued-cancel.
8. **`GOLEM_CONCURRENCY` misparse silently kills the kiln** — `server.js:34`.
   `Number('two')`→NaN, `'0'` is truthy: `active < concurrency` never true; every
   fire queues forever with no error. Fix: `parseInt` + validate ≥1 else default 2.
9. **Mid-drag re-render orphans the drag** — `public/board.js:143`. Drag
   listeners bind to the card; `root.replaceChildren()` detaches it mid-drag —
   ghost frozen on screen, drop lost. Fix: bind move/up to `window`, re-resolve
   state by id at drop.
10. **Unauthenticated signup = scrypt DoS + unbounded event log** —
    `lib/api.js:206`. No rate limit; synchronous scrypt (~50–100 ms) per request
    stalls the loop and appends irrevocable `user.created` events. Fix: per-IP
    signup rate limit + async `crypto.scrypt`.
11. **413 fix drains unbounded bodies** — `lib/api.js:48` (commit `988f843`).
    Removing `req.destroy()` means a never-ending body is read and discarded for
    up to 300 s per connection. Fix: respond 413, allow a small grace, then
    destroy (e.g. >256 KB past the cap).
12. **Artifact filenames can 500 every download** — `lib/api.js:448`. Only `"`
    is stripped from `content-disposition`; a model-chosen `report\n1.bin` makes
    `writeHead` throw `ERR_INVALID_CHAR` → permanent 500. Fix: sanitize basename
    (`[^\w.\- ]`→`_`) and reject control chars in `toolbox.safeJoin`.
13. **Live comments attributed to "the golem"** — `public/thread.js:32` +
    `lib/api.js:132`. SSE `log.entry` carries only `authorId`; the client falls
    back to "the golem" for human comments until reopen. Fix: enrich the SSE
    payload with `authorName` server-side.
14. **fan() computes audiences post-apply** — `lib/api.js:127–130`. Three
    defects: `workshop.deleted` broadcast to strangers (id leak), removed member
    never told (`member.removed` audience already gone), open→closed flip
    invisible to outsiders (hall keeps a dead "open" door). Fix: capture audience
    before append (embed in event) instead of the `toEveryone` special case.
15. **Thread history double-renders raced entries** — `public/thread.js:166`.
    `open()` appends fetched history without checking `seen`; an SSE entry that
    lands during the GET renders twice, out of order. Fix: skip ids already seen.

**Refuted (1):** store `append()` notifying subscribers synchronously — claimed
one throwing subscriber turns a persisted mutation into a 500; verifier refuted.

**Below the cap (noted, unranked):** `null` JSON body → 500 instead of 400;
malformed percent-escapes in paths throw on `decodeURIComponent`; unbounded
growth of sessions / `loginFails` / artifact dirs / mkdtemp dirs; logged-out
users see a 401 toast loop on the gate; duplicate `artifact.added` entries;
session cookie never re-sent on sliding refresh (cookie expiry ≠ session
expiry); sole-foreman self-demotion locks a workshop; assorted dead code.

Full machine-readable report (with verifier evidence) was produced by workflow
`wf_f08bea97-a85` in-session; this document is the durable summary.
