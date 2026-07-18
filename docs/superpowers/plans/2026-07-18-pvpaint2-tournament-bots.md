# PvPaint 2 Tournament Bots Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npm run flood -- --code ABC123` fills the user's own hosted Grand
Tournament with doodle-painting bots so they can play a whole night themselves.

**Architecture:** A new dependency-free seeded PNG doodle painter
(`server/doodle.js`, node:zlib + hand-rolled CRC32) gives bots real little
paintings. `flood.js` grows a join mode: with `--code`, bots register and join
the human's room during gathering and only *react* (submit, rate) — the human
keeps config, start, and pacing. No server or client changes.

**Tech Stack:** Node ESM, node:test, node:zlib, ws client via global WebSocket.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-07-18-pvpaint2-tournament-bots-design.md`
- All paths below relative to `pvpaint2/`; run commands from `pvpaint2/`.
- Server protocol is fixed: errors arrive as `{type:"tourney:error", message}`;
  submits must start `data:image/png;base64,` and stay ≤ 2,500,000 chars;
  usernames match `[a-zA-Z0-9_]{3,20}`; joins only during phase `gathering`.
- Commit after every task; stage only the task's files (the repo working tree
  holds unrelated user changes — never `git add -A`).

---

### Task 1: Seeded doodle painter — `server/doodle.js`

**Files:**
- Create: `server/doodle.js`
- Test: `server/doodle.test.js` (picked up by `npm test` glob `server/*.test.js`)

**Interfaces:**
- Produces: `doodleDataUrl(seed: number) → string` (a `data:image/png;base64,…`
  URL), plus `DOODLE_W = 256`, `DOODLE_H = 192`. Task 2 imports
  `{ doodleDataUrl }` from `./server/doodle.js`.

- [ ] **Step 1: Write the failing test**

`server/doodle.test.js`:

```js
import test from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { doodleDataUrl, DOODLE_W, DOODLE_H } from "./doodle.js";

const PREFIX = "data:image/png;base64,";

function pngBuf(url) {
  assert.ok(url.startsWith(PREFIX), "data url prefix");
  return Buffer.from(url.slice(PREFIX.length), "base64");
}

/* Walk the chunk stream: [len u32][type ascii4][data][crc u32] after the
   8-byte signature. Returns the concatenated IDAT payload. */
function idat(buf) {
  let off = 8;
  const parts = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    if (type === "IDAT") parts.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
    if (type === "IEND") break;
  }
  return Buffer.concat(parts);
}

test("doodle: a real PNG the wall can hang", () => {
  const buf = pngBuf(doodleDataUrl(7));
  assert.deepEqual(
    [...buf.subarray(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    "png signature",
  );
  assert.equal(buf.toString("ascii", 12, 16), "IHDR");
  assert.equal(buf.readUInt32BE(16), DOODLE_W, "width");
  assert.equal(buf.readUInt32BE(20), DOODLE_H, "height");
  assert.equal(buf[24], 8, "bit depth");
  assert.equal(buf[25], 6, "color type RGBA");
  const raw = inflateSync(idat(buf));
  assert.equal(raw.length, (DOODLE_W * 4 + 1) * DOODLE_H, "filtered scanlines");
  for (let y = 0; y < DOODLE_H; y++) {
    assert.equal(raw[y * (DOODLE_W * 4 + 1)], 0, `row ${y} filter byte`);
  }
});

test("doodle: seeded — same seed same painting, new seed new wall", () => {
  assert.equal(doodleDataUrl(42), doodleDataUrl(42));
  const distinct = new Set([1, 2, 3, 4, 5].map((s) => doodleDataUrl(s)));
  assert.equal(distinct.size, 5);
});

test("doodle: fits the tournament submit rules", () => {
  for (const seed of [1, 999, 8191 * 64 + 131 * 11]) {
    const url = doodleDataUrl(seed);
    assert.ok(url.startsWith(PREFIX));
    assert.ok(url.length < 200_000, `payload ${url.length} stays tiny`);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/doodle.test.js`
Expected: FAIL — `Cannot find module … server/doodle.js`

- [ ] **Step 3: Write the implementation**

`server/doodle.js`:

```js
// Seeded doodle painter: a dependency-free PNG encoder over an RGBA raster,
// so flood bots hang real little paintings instead of blank squares.
import { deflateSync } from "node:zlib";

export const DOODLE_W = 256;
export const DOODLE_H = 192;

/* mulberry32 — tiny deterministic PRNG so a seed is a painting. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The candy-gouache shelf.
const PALETTE = [
  [255, 93, 143], [255, 154, 60], [255, 205, 74], [96, 211, 148],
  [84, 160, 255], [178, 132, 255], [255, 118, 188], [64, 192, 183],
  [255, 92, 92], [126, 217, 87],
];

function stamp(px, cx, cy, r, [cr, cg, cb]) {
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(DOODLE_W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(DOODLE_H - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy > r * r) continue;
      const i = (y * DOODLE_W + x) * 4;
      px[i] = cr;
      px[i + 1] = cg;
      px[i + 2] = cb;
      px[i + 3] = 255;
    }
  }
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePng(px) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(DOODLE_W, 0);
  ihdr.writeUInt32BE(DOODLE_H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  const stride = DOODLE_W * 4;
  const raw = Buffer.alloc((stride + 1) * DOODLE_H); // filter byte 0 per row
  for (let y = 0; y < DOODLE_H; y++) {
    px.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export function doodleDataUrl(seed) {
  const rand = rng(seed);
  const px = Buffer.alloc(DOODLE_W * DOODLE_H * 4);
  const tint = Math.floor(rand() * 8);
  for (let i = 0; i < px.length; i += 4) {
    px[i] = 252 - tint;
    px[i + 1] = 249 - tint;
    px[i + 2] = 242;
    px[i + 3] = 255;
  }
  const strokes = 3 + Math.floor(rand() * 4);
  for (let s = 0; s < strokes; s++) {
    const color = PALETTE[Math.floor(rand() * PALETTE.length)];
    let x = 20 + rand() * (DOODLE_W - 40);
    let y = 20 + rand() * (DOODLE_H - 40);
    let dir = rand() * Math.PI * 2;
    const r = 4 + rand() * 6;
    const steps = 24 + Math.floor(rand() * 40);
    for (let t = 0; t < steps; t++) {
      stamp(px, x, y, r, color);
      dir += (rand() - 0.5) * 0.9;
      x = Math.max(8, Math.min(DOODLE_W - 8, x + Math.cos(dir) * 4));
      y = Math.max(8, Math.min(DOODLE_H - 8, y + Math.sin(dir) * 4));
    }
  }
  const splats = 1 + Math.floor(rand() * 3);
  for (let s = 0; s < splats; s++) {
    const color = PALETTE[Math.floor(rand() * PALETTE.length)];
    const cx = 20 + rand() * (DOODLE_W - 40);
    const cy = 20 + rand() * (DOODLE_H - 40);
    const R = 6 + rand() * 10;
    stamp(px, cx, cy, R, color);
    const drops = 4 + Math.floor(rand() * 5);
    for (let d = 0; d < drops; d++) {
      const a = rand() * Math.PI * 2;
      const dist = R + 4 + rand() * 14;
      stamp(px, cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, 1.5 + rand() * 2.5, color);
    }
  }
  return `data:image/png;base64,${encodePng(px).toString("base64")}`;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/doodle.test.js` → 3 pass.
Then the whole suite: `npm test` → 151 pass, 0 fail.

- [ ] **Step 5: Eyeball one doodle** (agent: decode a sample to
`/tmp/…/scratchpad/doodle.png` and view it — it should read as colorful
strokes + splats on warm paper, not noise)

```bash
node -e 'import("./server/doodle.js").then(m => {
  const b64 = m.doodleDataUrl(7).split(",")[1];
  require("node:fs").writeFileSync(process.argv[1], Buffer.from(b64, "base64"));
})' /tmp/claude-1000/-workspaces-Contracts/fcfbdea9-4a1f-4e12-9d83-7b67bbff3816/scratchpad/doodle.png
```

- [ ] **Step 6: Commit**

```bash
git add server/doodle.js server/doodle.test.js
git commit -m "feat: seeded doodle painter — bots hang real pics"
```

---

### Task 2: Flood join mode — bots fill your wall

**Files:**
- Modify: `flood.js` (207 lines — options block, names, `play()`, new join
  branch before the bot-night host section)

**Interfaces:**
- Consumes: `doodleDataUrl(seed)` from Task 1.
- Produces: CLI contract `npm run flood -- --code ABC123 [--painters N]
  [--judges N] [--base URL]`; exit 0 + `FLOOD OK` on a finished night, exit 0 +
  a note on host cancel, exit 1 + `FLOOD FAIL: <server message>` on rejected
  join, exit 1 after a silent hour.

- [ ] **Step 1: Rework the header — options, mode, names, doodle import**

Replace the option/const block at the top (keep `parseArgs` import, add the
doodle import) so it reads:

```js
import { parseArgs } from "node:util";
import { doodleDataUrl } from "./server/doodle.js";

const { values: args } = parseArgs({
  options: {
    painters: { type: "string" },                 // bot night: 16 · join: 7
    judges: { type: "string" },                   // bot night: 4 · join: 2
    format: { type: "string", default: "swiss" }, // single | double | swiss
    jury: { type: "string", default: "pool" },    // crowd | panel | pool
    code: { type: "string" },                     // fill YOUR wall instead
    base: { type: "string", default: process.env.BASE || "http://localhost:8788" },
  },
});
const JOIN = args.code?.trim().toUpperCase() || null;
const PAINTERS = JOIN ? Math.max(0, Number(args.painters ?? 7))
  : Math.max(3, Number(args.painters ?? 16));
const JUDGES = Math.max(0, Number(args.judges ?? (JOIN ? 2 : 4)));
const BASE = args.base;
const WS = BASE.replace(/^http/, "ws") + "/ws";

const fail = (msg) => {
  console.error("FLOOD FAIL:", msg);
  process.exit(1);
};
if (JOIN && PAINTERS + JUDGES < 1) fail("bring at least one bot (--painters / --judges)");
```

(The `const PNG = …` line is deleted — doodles replace it everywhere.)

Replace the `f${i}_${suffix}` names with the painterly pool (suffix keeps
cross-run uniqueness; numeric tail past 32 bots; all ≤ 20 chars):

```js
/* Paint-flavoured roster — walls you play on deserve better than f7_x9k2p. */
const POOL = [
  "Bristle", "Smudge", "Ochre", "Doodle", "Splat", "Fresco", "Glaze",
  "Stipple", "Dapple", "Scribble", "Swatch", "Palette", "Crimson", "Indigo",
  "Umber", "Sienna", "Viridian", "Cobalt", "Magenta", "Saffron", "Pigment",
  "Gesso", "Impasto", "Varnish", "Easel", "Tempera", "Mural", "Sketch",
  "Blotch", "Drip", "Speckle", "Marble",
];
const suffix = Math.random().toString(36).slice(2, 7);
console.log(JOIN
  ? `🚪 ${PAINTERS} painter bots + ${JUDGES} judge bots headed for wall ${JOIN}`
  : `🌊 the flood: ${PAINTERS} painters + ${JUDGES} judges · ${args.format} · ${args.jury} jury`);
console.log("   registering bots…");

const names = Array.from({ length: PAINTERS + JUDGES }, (_, i) =>
  `${POOL[i % POOL.length]}${i < POOL.length ? "" : Math.floor(i / POOL.length) + 1}_${suffix}`);
```

- [ ] **Step 2: Teach `play()` patience and painting**

New signature `play(bot, index, { waitMs = 120_000, onState } = {})`; call
`onState?.(s)` right after each state arrives; submit doodles:

```js
async function play(bot, index, { waitMs = 120_000, onState } = {}) {
  const rated = new Set();
  for (;;) {
    const s = await bot.client.next("tourney:state", waitMs);
    onState?.(s);
    if (s.phase === "champion") return s;
    if (s.phase === "cancelled") return null;
    const suddenDrawing = s.phase === "sudden" && s.suddenStage === "drawing";
    if ((s.phase === "drawing" || suddenDrawing) && s.you.duelId && !s.you.submitted
      && s.you.duelStatus !== "done") {
      bot.client.send({
        type: "tourney:submit",
        imageDataUrl: doodleDataUrl(index * 8191 + s.roundIndex * 131 + (suddenDrawing ? 7 : 0)),
      });
    }
    if (s.phase === "judging" || s.phase === "sudden") {
      for (const duelId of s.you.judgeQueue) {
        const key = `${s.roundIndex}:${duelId}:${s.suddenStage ?? ""}`;
        if (rated.has(key)) continue;
        rated.add(key);
        const a = 4 + ((index * 7 + rated.size * 3) % 9) * 0.5;
        const b = 4 + ((index * 5 + rated.size * 7) % 9) * 0.5;
        bot.client.send({ type: "tourney:rate", duelId, scoreA: a, scoreB: b });
      }
    }
  }
}
```

In the bot-night `hostRun` loop, replace `imageDataUrl: PNG` with
`imageDataUrl: doodleDataUrl(4099 + s.roundIndex * 131)`.

- [ ] **Step 3: The join branch** — insert after the bots connect
(`console.log(`   ${bots.length} bots at the studio door`)`), before
`const host = bots[0];`:

```js
if (JOIN) {
  for (let i = 0; i < PAINTERS; i++) bots[i].client.send({ type: "tourney:join", code: JOIN });
  for (let i = PAINTERS; i < bots.length; i++) bots[i].client.send({ type: "tourney:judge", code: JOIN });
  const oops = await bots[0].client.next("tourney:error", 2500).catch(() => null);
  if (oops) fail(oops.message);
  for (let tries = 0; tries < 200; tries++) {
    const s = await bots[0].client.next("tourney:state", 15_000).catch(() => null);
    if (!s) break;
    if ((s.counts?.seats ?? s.roster?.length ?? 0) >= bots.length + 1) break;
  }
  console.log(`   ${bots.length} bots seated — the clipboard, the bell, and the pace are yours`);

  let lastWave = "";
  const narrate = (s) => {
    const wave = s.wave?.name ?? "";
    if (wave && wave !== lastWave) {
      lastWave = wave;
      console.log(`   🌊 ${wave} · ${s.counts?.duels ?? "?"} duels`);
    }
  };
  const settled = await Promise.allSettled(bots.map((b, i) =>
    play(b, i + 1, { waitMs: 3_600_000, onState: i === 0 ? narrate : undefined })));
  const vals = settled.map((r) => (r.status === "fulfilled" ? r.value : undefined));
  const final = vals.find((s) => s?.phase === "champion");
  if (!final) {
    for (const b of bots) b.client.close();
    if (vals.includes(null)) {
      console.log("🫧 the host tore the tape down — bots headed home");
      process.exit(0);
    }
    fail("the wall stayed quiet for an hour — bots headed home");
  }
  const { data: full } = await api(`tourneys/${final.tourneyId}`);
  const archive = full.tourney ?? {};
  console.log(`\n🏆 ${final.champion.username} takes "${archive.title ?? "the night"}"!`);
  if (archive.standings) {
    for (const r of archive.standings.slice(0, 5)) {
      console.log(`   ${r.rank}. ${r.username} — ${r.points} pts (bhz ${r.buchholz}, 🎨 ${r.freshCoat})`);
    }
  }
  for (const b of bots) b.client.close();
  console.log("FLOOD OK");
  process.exit(0);
}
```

The bot-night path below stays byte-for-byte except the two doodle swaps from
Step 2 (`others` still runs `play(b, i + 1)` with default opts).

- [ ] **Step 4: Syntax check + regression bot night**

```bash
node --check flood.js
node server.js &        # or reuse a running one
npm run flood -- --painters 8 --judges 3 --format single --jury crowd
npm run flood            # default 16-painter swiss + pool
```

Expected: both end `FLOOD OK`; painterly names (`Bristle_…`) in the wave logs.

- [ ] **Step 5: Bad-code + already-started guards**

```bash
npm run flood -- --code NOPE12 --painters 1 --judges 0
```

Expected: exit 1 with the server's own message (e.g. `FLOOD FAIL: No
tournament with that code`). (Kill the background server when done.)

- [ ] **Step 6: Commit**

```bash
git add flood.js
git commit -m "feat: flood join mode — bots fill your wall while you keep the bell"
```

---

### Task 3: Live verification with a scripted human + README recipe

**Files:**
- Create (scratchpad only, not committed): `<scratchpad>/host-sim.js`
- Modify: `README.md` — add a "Fill your own wall" subsection under "The
  flood, live"

**Interfaces:**
- Consumes: Task 2's CLI contract; `doodleDataUrl` (absolute import path).
- Produces: proof the join mode works end-to-end; committed README recipe.

- [ ] **Step 1: Write the host simulator** — it plays *you*: registers, hosts
a wall, prints `CODE XXXXXX`, waits for `EXPECT` bots, configures
single-elim + crowd on autopilot, starts, paints and judges, expects a
champion, checks the archive keeps real pics.

`<scratchpad>/host-sim.js` (env: `BASE`, `EXPECT`, `FORMAT`, `JURY`):

```js
// Simulates the human host so join mode can be verified headlessly.
const BASE = process.env.BASE || "http://localhost:8788";
const WSURL = BASE.replace(/^http/, "ws") + "/ws";
const EXPECT = Number(process.env.EXPECT || 9);
const FORMAT = process.env.FORMAT || "single";
const JURY = process.env.JURY || "crowd";
const { doodleDataUrl } = await import("/workspaces/Contracts/pvpaint2/server/doodle.js");

const fail = (m) => { console.error("HOSTSIM FAIL:", m); process.exit(1); };
const api = async (path, body, token) => {
  const res = await fetch(`${BASE}/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
};

const suffix = Math.random().toString(36).slice(2, 7);
const { status, data } = await api("register", { username: `Maestro_${suffix}`, password: "hostsim" });
if (status !== 201) fail(`register: ${JSON.stringify(data)}`);

const inbox = [];
const waiters = [];
const ws = new WebSocket(WSURL);
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  const i = waiters.findIndex((w) => w.type === msg.type);
  if (i !== -1) waiters.splice(i, 1)[0].resolve(msg);
  else if (inbox.length < 500) inbox.push(msg);
};
ws.onopen = () => ws.send(JSON.stringify({ type: "identify", token: data.token }));
const send = (m) => ws.send(JSON.stringify(m));
const next = (type, timeoutMs = 120_000) => {
  const i = inbox.findIndex((m) => m.type === type);
  if (i !== -1) return Promise.resolve(inbox.splice(i, 1)[0]);
  return new Promise((res, rej) => {
    const w = { type, resolve: res };
    waiters.push(w);
    setTimeout(() => {
      const j = waiters.indexOf(w);
      if (j !== -1) { waiters.splice(j, 1); rej(new Error(`timeout waiting for ${type}`)); }
    }, timeoutMs);
  });
};

await next("identified");
send({ type: "tourney:create" });
let s = await next("tourney:state");
console.log("CODE " + s.code);

while ((s.counts?.seats ?? s.roster?.length ?? 0) < EXPECT + 1) s = await next("tourney:state");
console.log(`HOSTSIM seats ${s.counts?.seats ?? s.roster?.length}`);

send({ type: "tourney:config", patch: {
  title: `Bot Try Night ${suffix}`, format: FORMAT, jury: JURY,
  drawSeconds: 45, judgingPace: 30, pacing: "autopilot", interludeSeconds: 5,
} });
await next("tourney:state");
send({ type: "tourney:start" });

const rated = new Set();
for (;;) {
  s = await next("tourney:state");
  if (s.phase === "champion") break;
  if (s.phase === "cancelled") fail("night cancelled");
  const suddenDrawing = s.phase === "sudden" && s.suddenStage === "drawing";
  if ((s.phase === "drawing" || suddenDrawing) && s.you.duelId && !s.you.submitted
    && s.you.duelStatus !== "done") {
    send({ type: "tourney:submit", imageDataUrl: doodleDataUrl(777 + s.roundIndex) });
  }
  if (s.phase === "judging" || s.phase === "sudden") {
    for (const duelId of s.you.judgeQueue) {
      const key = `${s.roundIndex}:${duelId}:${s.suddenStage ?? ""}`;
      if (rated.has(key)) continue;
      rated.add(key);
      send({ type: "tourney:rate", duelId, scoreA: 7, scoreB: 4.5 });
    }
  }
}

console.log("HOSTSIM CHAMPION " + s.champion.username);
const { data: full } = await api(`tourneys/${s.tourneyId}`);
if (!full.tourney) fail("no archive");
const pic = full.tourney.rounds.flatMap((r) => r.duels).map((d) => d.a?.picUrl || d.b?.picUrl).find(Boolean);
if (!pic) fail("archive kept no pics");
const res = await fetch(BASE + pic);
const head = Buffer.from(await res.arrayBuffer()).subarray(0, 4);
if (res.status !== 200 || head[1] !== 0x50) fail(`pic fetch ${res.status}`);
console.log("HOSTSIM OK");
process.exit(0);
```

(If the archive's duel shape differs — check `server/tourney.js`'s archive
builder for the pic field name before assuming; adjust the two `pic` lines.)

- [ ] **Step 2: Run the full live night** — server + host-sim + two stacked
flood joins (covers re-running into the same wall AND `--painters 0`):

```bash
cd /workspaces/Contracts/pvpaint2 && node server.js > /tmp/…/server.log 2>&1 &
EXPECT=10 node <scratchpad>/host-sim.js > /tmp/…/host.log 2>&1 &
# wait for the code line, then:
CODE=$(grep -m1 '^CODE ' /tmp/…/host.log | cut -d' ' -f2)
npm run flood -- --code "$CODE" --painters 7 --judges 0 &
npm run flood -- --code "$CODE" --painters 0 --judges 3
wait  # all three
grep "HOSTSIM OK" /tmp/…/host.log
```

Expected: host-sim prints seats 11, a champion, `HOSTSIM OK`; both flood
processes print the 🏆 line and `FLOOD OK`. 8 painters (7 bots + Maestro) →
Wave of 4 → semis → final, ~1 min on autopilot.

- [ ] **Step 3: Full checks** — `npm test` (151 pass) and, with the server
still up, `node e2e-smoke.js` (ends `SMOKE OK`). Kill the background server.

- [ ] **Step 4: README recipe** — under "### The flood, live", after the
existing multi-tab paragraph, add:

```markdown
### Fill your own wall (play a night against bots)

```bash
npm run dev        # browser: sign up → Tape up a wall → note the code
npm run flood -- --code ABC123                     # 7 painter bots + 2 judges
npm run flood -- --code ABC123 --painters 15 --judges 4
npm run flood -- --code ABC123 --painters 0 --judges 5   # bots as jury only
```

With `--code`, the swarm joins **your** room instead of hosting its own: you
keep the House Rules clipboard, the bell, and the pace. Bots wait out the
gathering (up to an hour), paint a fresh seeded doodle every wave, clear
their dealt clipboards with plausible wobble, ride chutes and sudden-death,
and the terminal narrates waves through the ceremony. Run it again mid-
gathering to add more bots; painterly names (`Bristle_x9k2p`) on the wall.
```

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: fill-your-own-wall — play a tournament against the flood"
```
