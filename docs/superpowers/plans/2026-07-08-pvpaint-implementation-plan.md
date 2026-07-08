# PvPaint Implementation Plan

**Date:** 2026-07-08  
**Based on:** `docs/superpowers/specs/2026-07-08-pvpaint-design.md` (full spec read)  
**Target:** Self-contained `pvpaint/` folder (Vite + React frontend following `betterrr/` + `pay/` patterns exactly; simple Node `express` + `ws` server).  
**Folder choice:** `pvpaint/` (matches spec language; `catpaint-pvp/` is an empty sibling placeholder).  
**Priorities:** Runnable vertical slice (lobby + drawer queue + match creation + drawing + submit + reveal) as early as possible. Everything else layered on top. Small, ordered, verifiable steps.  
**Testing emphasis:** Multi-tab simulation (2 drawers + 3 critics) + explicit Elo/leaderboard checks + data file inspection.  
**Non-goals for this plan:** AI, persistent replays, auth, private rooms, sound (future per spec).

## Architecture & Decisions
- **Frontend:** Vite + React 18 (ESM). Tailwind via `@tailwindcss/vite` (follow `pay/`). `framer-motion` + `lucide-react` (follow `pay/`). Playful high-contrast paint theme (pastels + saturated accents, bold borders, splat accents). Fixed 512×512 canvas.
- **Backend:** Single `server.js` (ESM). `express` for REST + static (prod). `ws` for WebSockets. In-memory queues + rooms. `data/pvpaint.json` for persistence (atomic writes). No DB.
- **Communication:** Primary real-time via WS (per-match rooms after creation). REST for leaderboards/recent/user snapshots.
- **Identity:** Client-generated `userId` (via `crypto.randomUUID()`) + display name persisted in `localStorage`. Server upserts. No passwords (per non-goals).
- **Ports (dev):** Frontend 5173 (Vite), server 8787 (http + WS upgrade). Client hardcodes or uses `VITE_WS_URL`.
- **Drawing:** 100% local + instant for self. Opponent = activity only until reveal. Authoritative PNG `dataURL` on submit.
- **Matchmaking:** Drawer queue (pair when 2). Critic queue (assign up to 3 when rating phase begins or grace period). Simple arrays + cleanup on disconnect.
- **Elo:** Two independent ladders (drawer + critic), base 1500. K=32. Server-authoritative. Only real humans get deltas.
- **Timers:** Client-driven UI + server timestamps for enforcement. Grace on rating.
- **Vertical slice order:** Bootstrap → WS skeleton → lobby/identify → queue + drawer match → basic canvas + submit + reveal → then full tools/rating/Elo/persistence.
- **Dev UX:** `npm run dev` (concurrently). Two-terminal fallback documented. `npm run build && node server.js` for preview/prod-like.
- **Persistence:** Load on start. Atomic write (tmp + rename) on changes. Keep last ~200 matches.
- **Testing sim:** Multiple tabs (note: same-browser tabs share localStorage; use `?dev=drawer1`, reset button, or incognito/other browser for distinct users).

## Required New Packages (pvpaint/package.json)
**Runtime deps:**
- `react`, `react-dom`
- `framer-motion`
- `lucide-react`
- `express`
- `ws`

**Dev deps:**
- `@vitejs/plugin-react`
- `@tailwindcss/vite`
- `tailwindcss`
- `vite`
- `concurrently`

No other heavy deps. Use native `crypto.randomUUID()`, `URL`, etc.

**package.json scripts (exact):**
```json
"scripts": {
  "dev": "concurrently -k -n vite,server -c blue,green \"vite\" \"node server.js\"",
  "build": "vite build",
  "preview": "vite preview",
  "server": "node server.js",
  "start": "node server.js"
}
```

## High-Level Project Structure (files created)
```
pvpaint/
├── package.json
├── vite.config.js
├── index.html
├── README.md
├── .gitignore
├── public/
│   ├── icon.svg          # simple paintbrush / splat
│   └── manifest.webmanifest
├── src/
│   ├── main.jsx
│   ├── App.jsx
│   ├── styles.css        # @import "tailwindcss"; + paint theme
│   ├── lib/
│   │   ├── elo.js        # pure calc functions
│   │   └── wsClient.js   # reconnecting WS wrapper
│   └── components/
│       ├── Lobby.jsx
│       ├── QueueScreen.jsx
│       ├── DrawingCanvas.jsx   # core (tools, history, submit)
│       ├── RatingPanel.jsx
│       ├── Results.jsx
│       ├── Leaderboard.jsx
│       └── EloBadge.jsx
├── server.js             # express + WebSocketServer + queues + logic
├── data/                 # created at runtime; .gitignore *.json
└── dist/                 # build output
```

## WS Message Protocol (JSON, bidirectional)
**Client → Server:**
- `identify` `{ userId?, name }`
- `queue:join` `{ role: 'drawer' | 'critic' }`
- `queue:leave`
- `submit` `{ matchId, imageDataUrl }`
- `rate` `{ matchId, scoreA: number, scoreB: number, commentA?, commentB? }`

**Server → Client:**
- `identified` `{ user: {id, name, drawerElo, criticElo, ...} }`
- `queue:status` `{ role, inQueue: bool, position?, waitingFor? }`
- `match:start` `{ matchId, role, side: 'A'|'B', prompt, opponentName?, timeLimit }`
- `reveal` `{ matchId, images: {A: dataURL, B: dataURL}, prompt }`
- `rating:progress` `{ matchId, ratedCount, totalCritics: 3 }`
- `results` `{ matchId, winner, scoreA, scoreB, eloDeltas, ratings[], ... }`
- `error` `{ message }`
- (Optional future) `opponent:activity` (stroke count)

Rooms keyed by `matchId`. Broadcast to all sockets in room (drawers + assigned critics).

## Elo & Scoring (concrete, implement in `server.js` + `src/lib/elo.js`)
```js
const K = 32;
const BASE = 1500;

function expected(eloA, eloB) {
  return 1 / (1 + Math.pow(10, (eloB - eloA) / 400));
}

function updateDrawerElo(eloA, eloB, outcome /* 1 | 0.5 | 0 */) {
  return Math.round(eloA + K * (outcome - expected(eloA, eloB)));
}

function computeMatchScores(ratings /* array of {scoreA, scoreB} */) {
  const n = ratings.length || 1;
  const scoreA = ratings.reduce((s,r)=>s+r.scoreA,0)/n;
  const scoreB = ratings.reduce((s,r)=>s+r.scoreB,0)/n;
  const winner = Math.abs(scoreA - scoreB) < 0.05 ? 'tie' : (scoreA > scoreB ? 'A' : 'B');
  return { scoreA: +scoreA.toFixed(2), scoreB: +scoreB.toFixed(2), winner };
}

function criticDelta(criticRating, final) {
  const err = (Math.abs(criticRating.scoreA - final.scoreA) + Math.abs(criticRating.scoreB - final.scoreB)) / 2;
  if (err <= 1) return +12;
  if (err <= 2) return 0;
  return -16;
}
```
Apply only to real human participants. Update `users`, `matchesPlayed`, `criticRatingsGiven`. Store deltas in match.

## Data Model (data/pvpaint.json)
Follows spec exactly + `matchesPlayed` etc. In-memory active state (queues, activeMatches) is ephemeral.

## Implementation Steps (Ordered DAG — small & verifiable)

**Phase 0: Bootstrap & Vertical Slice Foundation**

1. **Create `pvpaint/` skeleton + package + basic Vite/React + Tailwind** (no server yet).  
   - `package.json`, `vite.config.js` (plugins + port 5173), `index.html` (like pay/betterrr), `src/main.jsx`, `src/App.jsx` (stub "PvPaint" + fake elos + two queue buttons), `src/styles.css` (`@import "tailwindcss";` + cute paint vars).  
   - Add public/ icon + manifest.  
   - `npm install` in folder.  
   - **Verify:** `npm run dev` → localhost:5173 renders styled lobby. (Depends: none)

2. **Add server skeleton + concurrently + basic WS + REST health.**  
   - `server.js`: express app, http server, WebSocketServer on 8787. Basic connect log + echo.  
   - Update package scripts. Add `data/` handling stubs.  
   - `vite.config` optional proxy notes.  
   - **Verify:** `npm run dev` (or two terminals). Server logs connections. Frontend can manually `new WebSocket('ws://localhost:8787')` in console. (Depends: 1)

3. **Client WS wiring + identify + persisted user + basic Lobby UI.**  
   - `src/lib/wsClient.js` (connect, send, onmessage router, simple backoff reconnect).  
   - `App.jsx`: connect on mount, send `identify`, receive/store user, render `EloBadge` + name input (editable).  
   - `components/Lobby.jsx`, `EloBadge.jsx`. Mini static leaderboards stub.  
   - **Verify:** Refresh shows saved name/1500 elos. WS "identified" roundtrip. (Depends: 1-2)

4. **Queue flow + server matchmaking (drawer pair) + match:start broadcast.**  
   - Server: `drawerQueue`, `criticQueue`, `activeMatches` maps. `identify` user creation (1500 base). On 2 drawers: pick random prompt, assign sides, create match, move to active, send `match:start` to both.  
   - Client: Queue buttons → `queue:join`, `QueueScreen.jsx` (waiting + cancel + status). On `match:start` transition (role-aware).  
   - **Verify (vertical start):** Two tabs → enter distinct names → both "Queue as Drawer" → both receive match + prompt. Status updates. (Depends: 2-3)

5. **Basic DrawingCanvas (brush only) + submit + reveal vertical slice.**  
   - `DrawingCanvas.jsx`: 512×512 canvas (pointer events), brush tool, color swatches + native picker, size slider, clear. Local stroke history (array). `submit` button → `canvas.toDataURL` → WS `submit`.  
   - Server: on submit store image per side. When both submitted → broadcast `reveal` + images to room.  
   - `App.jsx` or new screen: on reveal show two `<img>` side-by-side (labeled A/B).  
   - **Verify (core vertical slice complete):** 2 tabs queue drawers → draw (different things) → submit → both see opponent's image on reveal screen. Opponent side shows "drawing..." activity during phase. (Depends: 4)

**Phase 1: Complete Core Gameplay**

6. **Full drawing tools + undo/redo + quality rendering.**  
   - Extend DrawingCanvas: eraser (destination-out), line/rect/ellipse (drag preview + commit), bucket (simple 4-connected flood fill on ImageData), eyedropper.  
   - History replay function. Undo/Redo (max 25). Offscreen/final render on submit.  
   - **Verify:** Draw complex prompt (e.g. "fluffy cat..."), use all tools, undo works, submit produces clean PNG. (Depends: 5)

7. **Rating phase + collection + live progress.**  
   - Server: on reveal move phase → pull up to 3 from criticQueue (or allow late joins). Track `ratings[]`. On `rate` store + broadcast `rating:progress`. Timeout (60s) or 3 ratings → compute → `results`.  
   - `RatingPanel.jsx`: two 0-10 controls (buttons + slider) + optional comments. Only shown for critic role.  
   - **Verify:** 3 more tabs queue as critic during/after drawing → assigned → see images + rate independently → progress updates. (Depends: 5-6)

8. **Elo calculations, results screen, deltas, persistence.**  
   - Implement `elo.js` + server apply logic (drawers + critics).  
   - `Results.jsx`: big winner header, images, deltas (animated via framer), critic breakdown, "Queue again" buttons.  
   - Wire results → update local user → persist match + users.  
   - **Verify:** After full match, re-lobby shows updated Elo numbers. `data/pvpaint.json` has match + deltas. (Depends: 7)

**Phase 2: Polish, Leaderboards, Robustness, Testing**

9. **Leaderboards + recent matches + REST endpoints.**  
   - Server: `GET /api/leaderboards`, `/api/recent`, `/api/user/:id`. Compute sorted top-10.  
   - `Leaderboard.jsx` (mini in lobby + optional full). Recent ticker/list.  
   - **Verify:** After 1-2 matches, lobby shows correct top users. (Depends: 8)

10. **Timers (client + server), phase enforcement, disconnect handling, error paths.**  
    - Send `endsAt` ts on phase start. Client countdowns + warnings. Server forces on expiry.  
    - Clean queues/rooms on WS close. Reconnect resumes by userId + matchId if possible.  
    - Grace periods + house-critic fallback (neutral 5.0 ratings, no Elo for house).  
    - **Verify:** Timer runs out → auto behavior. Disconnect mid-drawing → clean. (Depends: 5,8)

11. **UI/UX polish + accessibility + extras.**  
    - Full theme (colors, buttons with paint feel, framer transitions on reveal/results). Export PNG buttons. Responsive canvas container. Keyboard for ratings. Status messages.  
    - Prompt list (15 from spec) in server.  
    - **Verify:** Feels delightful; works on touch. (Depends: 6,8)

12. **Persistence hardening, README, .gitignore, final wiring.**  
    - Atomic writes, startup seeding (prompts, empty state).  
    - README with exact run instructions, multi-tab test script, troubleshooting.  
    - **Verify:** Restart server → data survives. Clean `npm run build`. (Depends: 8-9)

13. **Full end-to-end verification & iteration.**  
    - See dedicated section below.

## Testing / Verification Steps (mandatory)
1. `cd pvpaint && npm install && npm run dev`
2. Open 5 browser tabs/windows to `http://localhost:5173` (use `?dev=d1` etc. or reset-identity button for distinct users).
3. Tab1 (Drawer1): set name, Queue as Drawer.
4. Tab2 (Drawer2): set name, Queue as Drawer → both transition to drawing with same prompt.
5. Draw (different quality), Submit on both → reveal.
6. Tab3/4/5 (Critic1-3): Queue as Critic → assigned → rate both (use variety of scores) → submit.
7. Observe results (winner, scores, animated Elo deltas).
8. Return to lobby: confirm personal Elo changed, mini-leaderboards updated.
9. Inspect `data/pvpaint.json` (users have new drawerElo/criticElo/matchesPlayed; match record complete with images + ratings + eloDeltas).
10. Repeat for tie, low/high variance critic scores. Check recent matches list.
11. Kill/restart server mid-flow; reconnect; verify state recovery where possible.
12. Test edge: one drawer submits early, timer expiry, disconnect during rating.

All steps must pass before marking complete.

## Potential Challenges & Mitigations
- Shared localStorage in tabs → dev suffix or explicit "New Identity" button.
- Canvas coords / DPR / touch → normalize with `getBoundingClientRect`, pointer events, scale factor.
- Flood fill correctness/performance → unit-test the fill fn; tolerance 20-30.
- Race in queues → simple sequential processing + per-user "inMatch" guard.
- Large dataURLs → 512×512 PNG is fine; compress if needed later.
- WS reconnect mid-phase → client re-identify + server can rejoin room by matchId.
- House critics → only real users get Elo; document fallback clearly.

## Post-MVP / Open Items (not in this plan)
Per spec (private codes, stroke replay, profiles, sound, anti-spam).

---

**First 3-5 concrete actions to take immediately (after saving this plan):**

1. `mkdir -p pvpaint && cd pvpaint` — create the folder.
2. Create `package.json` + run `npm install` (all listed packages).
3. Scaffold `vite.config.js`, `index.html`, `src/main.jsx`, basic `src/App.jsx` + `styles.css` (Tailwind import + lobby stub) and `public/` assets. Run `npm run dev` to confirm.
4. Implement Step 2 (server.js + concurrently script) and verify basic WS connectivity from browser console.
5. Wire identify + persisted user (Step 3) so you have a working lobby with real WS roundtrip before touching queues/canvas.

This plan is a complete, executable DAG. Each step produces visible progress and an early playable vertical slice after Step 5.

### Critical Files for Implementation
- `pvpaint/server.js` — Core logic: queues, matchmaking, WS protocol, persistence, Elo math, match lifecycle, timers.
- `pvpaint/src/components/DrawingCanvas.jsx` — Canvas engine: all tools, stroke history, undo, submit flow, final PNG capture (the creative heart).
- `pvpaint/src/App.jsx` — Phase state machine, WS client integration, top-level screen routing (lobby/queue/drawing/rating/results).
- `pvpaint/package.json` + `vite.config.js` — Dependencies, scripts (concurrently), build config, Tailwind setup (establishes the runnable environment).
- `pvpaint/src/components/Lobby.jsx` + `Results.jsx` + `lib/elo.js` — Elo display/leaderboards, results rendering, and pure calculation functions (critical for persistent progression + verification).
