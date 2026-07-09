# 🎨 PvPaint

**Cute colorful art studio duels!** ✨

Two players draw the same prompt **blind** in 3 minutes. Three human judges
score both drawings 0–10 (half-point steps). Highest average wins. Everyone
climbs two separate **MMR** ladders: Painter MMR (win matches) and Critic MMR
(judge accurately — close to consensus, right winner). No AI anywhere.

Super bright, painty, drippy, happy studio vibes. Lots of cute splats + drips.

## Run it

```bash
npm install
npm run dev        # vite on :5173 + game server on :8787
```

Open http://localhost:5173, sign up (username + password), and queue.

Production-ish: `npm run build && npm start` → everything on :8787.

## Playing locally with 5 users (one browser)

Identity is per-tab via the `?as=` query — each suffix keeps its own login:

- Drawer 1: http://localhost:5173/?as=d1
- Drawer 2: http://localhost:5173/?as=d2
- Critics:  http://localhost:5173/?as=c1 · ?as=c2 · ?as=c3

Sign up a fresh user in each tab, queue the two drawers, draw, submit both,
then queue the three critics and rate. Results + MMR and rank changes animate everywhere.

## Ranked ladder

New accounts begin at **1200 MMR / Silver III**. Both painter and critic MMR
use the same complete ladder:

- Iron III → Iron II → Iron I
- Bronze III → Bronze II → Bronze I
- Silver III → Silver II → Silver I
- Gold III → Gold II → Gold I
- Platinum III → Platinum II → Platinum I
- Diamond III → Diamond II → Diamond I
- Master → Grandmaster

Divisions are 200 MMR wide. Master starts at 3600 and Grandmaster at 4000.
Ranked painter matchmaking selects the closest available Painter MMR pair.

## Friend games

Choose **Host a friendly duel** in the lobby and share the generated six-character
code. One friend joins as the opposing painter; up to three other friends can
join the jury with that same code. Invited critics may join before the match or
while the artists are painting.

Friend games are private exhibitions: painter MMR, critic MMR, ranked match
counts, leaderboards, and the public recent feed are never changed. Public
ranked critics are also never pulled into a private friend game.

## Tests

```bash
npm test           # unit: auth, store, MMR/ranks, friend rooms, game engine
node server.js &   # then:
node e2e-smoke.js  # live ranked + friend-code matches with MMR isolation checks
```

## How scoring works

- Match score = mean of critic scores per drawing; higher mean wins.
- Painter MMR: Elo-style expected-score updates, K=32, floor 0. Ties move
  nothing when both painters have equal MMR.
- Critic MMR: accuracy vs the panel consensus — mean abs error ≤0.75 → +10,
  ≤1.5 → +4, ≤2.5 → −4, worse → −12; plus +5/−5 for picking the right winner.
  Needs ≥2 critics (no consensus of one). Fewer than 3 critics after ~2min →
  match resolves with whatever ratings exist; zero ratings → unrated, no MMR.
- All rating updates and ranked counters are bypassed for friend games.

## Layout

- `server.js` — express REST + `ws` router (thin wiring)
- `server/` — auth, store/migration, MMR + ranks, game and friend-room engine
- `src/` — React SPA: auth → lobby → queue → draw → rate → results
