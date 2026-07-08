# PvPaint — PvP Drawing + Critics Design Spec

**Date:** 2026-07-08  
**Name:** PvPaint  
**Tagline:** Draw. Get rated by 3 critics. Highest wins. Climb two Elos.

## Goals
- Fun, addictive real-time PvP creative game.
- Two drawers compete on a shared prompt using high-quality drawing tools.
- Three (human-first) critics rate both entries 0-10.
- Winner decided by average score.
- Persistent, separate Elo for **Drawer** skill and **Critic** accuracy.
- Critics are incentivized to be accurate and calibrated ("mid rate when deserved") via the accuracy model.
- Playable quickly via matchmaking queues. Real-time feel with WebSockets.
- Self-contained in `catpaint-pvp/` (or `pvpaint/`). Follows patterns from other workspace apps (Vite + React frontend + Node server).

## Non-Goals (MVP)
- No logins/passwords (guest identity via localStorage id + name).
- No persistent stroke replays beyond current match (images saved for results/history).
- No mobile-first (desktop + tablet comfortable).
- No AI image gen or auto-draw bots for main play (house critics only as fallback).
- No complex anti-cheat (trust + simple rate limits).

## Core Gameplay Loop

1. **Home/Lobby**
   - Display current user's **Drawer Elo** and **Critic Elo** (1500 base).
   - Big CTAs: "Queue as Drawer" | "Queue as Critic".
   - Mini live leaderboards (top 5 drawers + top 5 critics).
   - Recent match ticker or list.

2. **Matchmaking (real-time)**
   - Drawer queue: wait for 1 other → matched instantly when possible.
   - Critic queue: wait until needed.
   - On match found for drawers:
     - Server picks a prompt from curated list (or custom if we add later).
     - Both players assigned sides (A/B random or first joiner = A).
     - Transition to drawing phase.
   - Private per-match WS rooms used after match creation.

3. **Drawing Phase (Blind PvP)**
   - Shared prompt prominently displayed.
   - Two players draw simultaneously.
   - Each sees **only their own canvas** live (high quality local drawing).
   - Opponent side shows "Opponent drawing..." + subtle activity indicator (strokes received count or pulsing). **No visual of opponent's strokes**.
   - 3:00 minute timer (countdown, warning at 30s).
   - "Submit Drawing" button. Can keep drawing until the other also submits.
   - On submit: client captures `canvas.toDataURL('image/png')` and sends to server. Server stores it.
   - When **both** have submitted → server broadcasts "reveal" + the two image dataURLs to everyone connected to the match (drawers + any early critics).

4. **Rating Phase**
   - Both finished drawings shown side-by-side at good size.
   - Up to 3 critics are auto-matched from the critic queue (or filled after short grace period).
   - Each critic independently rates **both** drawings with 0-10 sliders (or clicky numbers + fine slider).
   - Optional 1-line comment per drawing.
   - Live status "2/3 critics have rated".
   - 75 second timer.
   - When all 3 (real or house) have submitted ratings, or on timeout:
     - Server computes averages, winner (or tie), Elo changes.
     - Broadcasts full results + per-critic accuracy notes.

5. **Results Screen**
   - Big "DRAWER A WINS" / "TIE" header with scores (e.g. 7.3 vs 6.1).
   - Show both images again.
   - Elo delta for the two drawers (big green/red numbers).
   - For the three critics: their individual ratings, error vs consensus, Elo delta for critic ladder.
   - "Queue again" buttons (as drawer or critic).
   - Option to view in history.

6. **House Critics (fallback)**
   - If after ~20s in rating phase fewer than 3 real critics are assigned, fill remaining slots with house critics.
   - House names: "Artbot 3000", "WhiskerJudge", "PixelPat".
   - House ratings: slightly noisy around the mean of submitted real ratings (or 5.0-7.5 band). House **do not** appear on leaderboards or earn Elo.
   - Goal: matches always complete and give feedback fast.

## Prompts (Curated Starter List)
Varied, visual, fun, and easy to compare quality:

1. A fluffy cat wearing a tiny crown
2. Manhattan skyline at sunset
3. A plate of perfectly crispy fried chicken
4. Robot barista making a latte
5. Dragon curled up reading a giant book
6. Bowl overflowing with fresh strawberries
7. Astronaut cat drifting past Earth
8. Snowy log cabin with warm glowing windows
9. Giant octopus sipping tea from a tiny cup
10. Tall stack of blueberry pancakes with butter
11. Steampunk fox wearing brass goggles
12. Palm tree hammock on a turquoise beach
13. Knight jousting a giant donut
14. Surreal floating islands with waterfalls
15. Wizard casting sparkly spells at night

Server picks uniformly at random per match. (Later: recent prompt avoidance or voting.)

## Drawing Tools (High Quality, Modern)
Canvas: **512 × 512**, white background. Responsive container but fixed internal res.

Tools (nice toolbar, icons via emoji or simple SVG):
- **Brush / Pencil** — primary. Smooth continuous strokes. Round lineCap + lineJoin. Variable size.
- **Eraser** — draws with destination-out (true erase) or hard white. Size linked or separate.
- **Line** — click-drag to place straight line.
- **Rectangle** — drag, with outline/fill toggle.
- **Ellipse / Circle** — drag, outline/fill toggle.
- **Bucket (Flood Fill)** — click to fill contiguous area. Classic 4-connected, tolerance ~20-30 for anti-alias tolerance.
- **Eyedropper** — click canvas to sample color into current.
- **Size** — slider 1–48 px (or stepped nice values) + live preview circle.
- **Color** — 20 swatches (MS-inspired + cute palette: #000, #fff, #ff0000, #00ff00, #0000ff, #ffff00, #ff00ff, #00ffff, #ff8800, #8800ff, pastels, earths, etc.) + native `<input type="color">`.
- **Undo** (up to 25 strokes) / **Redo**.
- **Clear** (with confirm modal).

Stroke model (client local until submit):
```js
{
  id: uuid or index,
  tool: 'brush' | 'eraser' | 'line' | 'rect' | 'ellipse' | 'fill',
  color: '#hex',
  size: number,
  filled?: boolean,   // for shapes
  points: [{x,y}, ...]  // for freehand/line ; 2 points for shapes
}
```

Implementation notes:
- Freehand: mousedown → mousemove collect points → draw segments on a temp or direct ctx. On mouseup push completed stroke + redraw full from history (keeps quality).
- To make "as good as can": use high DPR, requestAnimationFrame, minimal redraws, perhaps offscreen canvas for history compositing.
- Bucket: getImageData, scanline or queue flood, putImageData. Push a "fill" stroke record for potential future replay (though we use snapshot primarily).
- Local undo is pure history pop + full redraw from strokes.
- On submit: always render final state to an offscreen/high quality 512x512 and send PNG data URL. This is authoritative for critics.

Real-time aspects:
- Your drawing = 100% local and instant.
- Opponent activity indicator only (no pixels).
- On reveal, the two PNG data URLs are injected into display `<img>` or drawn into visible canvases (read-only).

## Rating & Scoring

Critics see two labeled drawings (A / B or "Player 1" / "Player 2" + their names).

For each critic:
- Slider or buttons 0–10 for Drawing A
- Slider or buttons 0–10 for Drawing B
- (Optional) short text note

After 3 ratings collected:

1. **Average scores**
   - `scoreA = mean(ratingsA)`
   - `scoreB = mean(ratingsB)`
   - Winner = higher (tie if within 0.05)

2. **Critic Accuracy (for Elo)**
   - For each critic, compute **leave-one-out consensus**:
     - `consensusA = mean of the other two critics' A ratings`
     - Same for B.
   - `error = ( |myA - consensusA| + |myB - consensusB| ) / 2`
   - Prediction bonus: +1.5 if `(myA > myB) === (scoreA > scoreB)` (or handle ties).
   - Calibration / mid-rate incentive:
     - If `|myAvg - 5|` is high while the consensus avg is near 5 and scores close, apply small error penalty (encourages not spamming 0/10 when drawings are similar quality).
   - Final performance for critic: `perf = 5 - error + predictionBonus - calibrationPenalty`
     - Map to delta roughly: perf > 3 → +18..+25, perf 0 → 0, perf < -2 → -10..-18. Clamp reasonable.

3. **Drawer Elo**
   - Classic:
     ```js
     expectedA = 1 / (1 + Math.pow(10, (eloB - eloA) / 400))
     scoreForA = (winner === 'A' ? 1 : winner === 'B' ? 0 : 0.5)
     eloA += K * (scoreForA - expectedA)
     ```
   - K = 32. Same for B. Small bonus/penalty on ties.

4. **Apply updates**
   - Only real human participants get Elo changes.
   - Store new values + match summary.

## Data Model (server JSON file)

`data/pvpaint.json` (or in-memory + flush):
```json
{
  "users": {
    "u_abc123": {
      "id": "u_abc123",
      "name": "SketchyCat42",
      "drawerElo": 1532,
      "criticElo": 1488,
      "matchesPlayed": 27,
      "criticRatingsGiven": 14,
      "createdAt": "..."
    }
  },
  "matches": [
    {
      "id": "m_987",
      "prompt": "A fluffy cat wearing a tiny crown",
      "startedAt": "...",
      "endedAt": "...",
      "drawers": {
        "A": { "userId": "u_abc", "name": "SketchyCat42", "finalElo": 1532 },
        "B": { "userId": "...", "name": "...", "finalElo": 1491 }
      },
      "images": { "A": "data:image/png;base64,...", "B": "..." },
      "ratings": [
        { "criticId": "u_xyz", "name": "...", "scoreA": 8, "scoreB": 6, "commentA": "great whiskers" }
      ],
      "result": { "winner": "A", "scoreA": 7.67, "scoreB": 5.33 },
      "eloDeltas": { "drawers": {...}, "critics": {...} }
    }
  ],
  "leaderboardCache": { ... } // optional precomputed
}
```

Active rooms/matches/queues kept in server memory only (ephemeral across restarts — fine for MVP).

## Tech Architecture

**Frontend (Vite + React)**
- `src/main.jsx`, `src/App.jsx`
- Components: `Lobby.jsx`, `QueueScreen.jsx`, `DrawingCanvas.jsx` (core), `RatingPanel.jsx`, `Results.jsx`, `EloBadge.jsx`, `Leaderboard.jsx`
- Canvas logic: self-contained hook or class inside `DrawingCanvas` (mouse + touch, history, tools, render loop).
- WS client: single connection, simple message router. Reconnect with backoff.
- Styling: Tailwind CSS (via Vite plugin). Cute, high-contrast, playful. Paint splat accents, soft shadows.
- No heavy deps if possible. Add `framer-motion` for delightful results/confetti transitions if easy.

**Backend**
- `server.js` (ESM) or `server/index.js`
- Express: health, get leaderboards, get recent matches, get user.
- `ws` (npm) server on same http instance or separate port.
- Simple matchmaking queues + room manager.
- On WS connect: read or create user from payload name/id.
- Message types (JSON):
  - `identify`, `queue:join` (role: 'drawer'|'critic')
  - `queue:status`
  - `match:start` (with role, prompt, side, matchId)
  - `stroke` (optional; in blind MVP drawers do not receive opponent's strokes. Reserved for future "live preview" toggle.)
  - `submit` { imageDataUrl }
  - `reveal` { images }
  - `rate` { scoreA, scoreB, comment? }
  - `results`
  - `error`

**Running**
- `npm install`
- `npm run dev` (uses concurrently to run vite + node server, with proxy or ports 5173 frontend, 8787 server or similar).
- Or documented: two terminals.

**Persistence safety**
- Atomic-ish writes (write temp + rename).
- On startup load or seed defaults.

## UI/UX Polish Goals
- Cute + colorful (pastel + saturated accents, cat ear flourishes in chrome, paint drips).
- Clear turn/phase awareness.
- Satisfying submit + reveal (nice transition, perhaps brief "judges assembling" animation).
- Elo changes feel impactful (animated number changes, "+23" flying).
- Accessible labels, focus rings, keyboard for rating sliders possible.
- Export buttons: "Save my drawing" (PNG) on results.

## Open / Future
- Private room codes as opt-in (create with friends).
- Persistent full stroke history + "replay the match" animation.
- Profile pages, match history per user.
- Seasonal prompts or events.
- Spectator mode.
- Sound design (subtle brush sounds, ding on rating submit, fanfare).
- Anti-spam / rate limits per IP or simple.
- Better house critic simulation (use simple heuristics on stroke count + color variety if we raster analyze before house rating).

## Success Metrics (for later)
- Matches completed per day.
- Average rating variance (healthy spread, not all 10s).
- Critic Elo spread (shows differentiation).
- Retention: people play 3+ matches in a session.

## Implementation Order (high level)
1. Server skeleton + WS + basic queue + match creation + echo.
2. Frontend lobby + queue states + WS wiring.
3. DrawingCanvas component (excellent tools + undo + submit flow).
4. Reveal + image passing.
5. Rating UI + collection.
6. Elo math + results broadcast + persistence.
7. Leaderboards + history.
8. House critics + timers + polish.
9. Test with multiple tabs, error paths.

This spec is intentionally detailed enough to hand to an implementer (or execute-plan) while leaving small decisions (exact swatches, timer values) flexible during build.

---
**Status:** Design complete pending user review.

## Self-Review Notes (2026-07-08)
- No unresolved TBDs.
- Consistent across matchmaking, blind drawing, rating, dual-Elo, house fallback.
- Minor future items clearly marked in Open/Future.
- House critics explicitly do not affect leaderboards/Elo.
- Image transport via dataURL on submit keeps things simple and reliable for critics.
- Implementation order provided as guidance.
