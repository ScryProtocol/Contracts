# 🎨 PvPaint v2

**The cutest, most colorful, painty, drippy art studio duels!** ✨

Full new V2 design: thick juicy paint drips, wooden easels, happy splats everywhere, real artist palettes, washi tape + staples, studio wall vibes.

Two players draw the same prompt **blind** in 3 minutes. Three human judges
score both drawings 0–10 (half-point steps). Highest average wins. Everyone
climbs two separate ladders: **Drawer Elo** (win matches) and **Critic Elo**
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
then queue the three critics and rate. Results + elo animate everywhere.

## Tests

```bash
npm test           # unit: auth, store, elo/scoring, game engine (node --test)
node server.js &   # then:
node e2e-smoke.js  # full REST+WS match, asserts scores/elo/leaderboards
```

## How scoring works

- Match score = mean of critic scores per drawing; higher mean wins.
- Drawer Elo: classic Elo, K=32, floor 100. Ties move nothing at equal elo.
- Critic Elo: accuracy vs the panel consensus — mean abs error ≤0.75 → +10,
  ≤1.5 → +4, ≤2.5 → −4, worse → −12; plus +5/−5 for picking the right winner.
  Needs ≥2 critics (no consensus of one). Fewer than 3 critics after ~2min →
  match resolves with whatever ratings exist; zero ratings → unrated, no elo.

## Layout

- `server.js` — express REST + `ws` router (thin wiring)
- `server/` — auth, store (JSON file in `data/`), elo math, game engine (all unit-tested)
- `src/` — React SPA: auth → lobby → queue → draw → rate → results
