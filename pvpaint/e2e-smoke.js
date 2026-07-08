// Full-match smoke test against a live server: node server.js, then node e2e-smoke.js
const BASE = process.env.BASE || "http://localhost:8787";
const WS = BASE.replace(/^http/, "ws") + "/ws";

async function api(path, body, token) {
  const res = await fetch(`${BASE}/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS);
    const inbox = [];
    const waiters = [];
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      const i = waiters.findIndex((w) => w.type === msg.type);
      if (i !== -1) waiters.splice(i, 1)[0].resolve(msg);
      else inbox.push(msg);
    };
    ws.onerror = (e) => reject(new Error(`ws error: ${e.message ?? e}`));
    ws.onopen = () => ws.send(JSON.stringify({ type: "identify", token }));
    const client = {
      send: (m) => ws.send(JSON.stringify(m)),
      next(type, timeoutMs = 8000) {
        const i = inbox.findIndex((m) => m.type === type);
        if (i !== -1) return Promise.resolve(inbox.splice(i, 1)[0]);
        return new Promise((res, rej) => {
          const w = { type, resolve: res };
          waiters.push(w);
          setTimeout(() => {
            const j = waiters.indexOf(w);
            if (j !== -1) {
              waiters.splice(j, 1);
              rej(new Error(`timeout waiting for ${type}`));
            }
          }, timeoutMs);
        });
      },
      close: () => ws.close(),
    };
    client.next("identified").then((m) => resolve({ client, user: m.user }));
  });
}

const assert = (cond, msg) => {
  if (!cond) {
    console.error("E2E FAIL:", msg);
    process.exit(1);
  }
};

const suffix = Math.random().toString(36).slice(2, 7);
const names = ["d1", "d2", "c1", "c2", "c3"].map((n) => `${n}_${suffix}`);
const tokens = {};
for (const n of names) {
  const { status, data } = await api("register", { username: n, password: "test1" });
  assert(status === 201, `register ${n}: ${JSON.stringify(data)}`);
  tokens[n] = data.token;
}

const [d1, d2, c1, c2, c3] = await Promise.all(names.map((n) => connect(tokens[n])));

d1.client.send({ type: "queue:join", role: "drawer" });
d2.client.send({ type: "queue:join", role: "drawer" });
const start1 = await d1.client.next("match:start");
const start2 = await d2.client.next("match:start");
assert(start1.prompt === start2.prompt, "drawers share a prompt");
assert(start1.side !== start2.side, "drawers get different sides");
assert(start1.opponent.username === names[1], "opponent name visible");

const png = "data:image/png;base64,AAAA";
d1.client.send({ type: "draw:submit", imageDataUrl: png });
const oppSub = await d2.client.next("opponent:submitted");
assert(oppSub, "opponent notified of submit");
d2.client.send({ type: "draw:submit", imageDataUrl: png });
const reveal = await d1.client.next("reveal");
assert(reveal.images.A === png && reveal.images.B === png, "reveal carries both images");

for (const c of [c1, c2, c3]) c.client.send({ type: "queue:join", role: "critic" });
await Promise.all([c1, c2, c3].map((c) => c.client.next("reveal")));
c1.client.send({ type: "rate", scoreA: 8, scoreB: 4 });
c2.client.send({ type: "rate", scoreA: 7, scoreB: 5, commentA: "nice" });
c3.client.send({ type: "rate", scoreA: 6, scoreB: 3 });

const res = await d1.client.next("results");
assert(res.scoreA === 7 && res.scoreB === 4, `scores 7/4, got ${res.scoreA}/${res.scoreB}`);
assert(res.winner === "A", "A wins");
assert(res.a.eloDelta === 16 && res.b.eloDelta === -16, "drawer deltas ±16");
assert(res.critics.length === 3, "3 critic verdicts");
assert(
  res.critics.every((c) => typeof c.err === "number" && typeof c.eloDelta === "number"),
  "critic accuracy fields present"
);

const { data: boards } = await api("leaderboards");
assert(boards.drawers.length >= 2, "drawer leaderboard populated");
assert(boards.critics.length >= 3, "critic leaderboard populated");

const sideOfD1 = start1.side;
const { data: me } = await api("me", null, tokens[names[0]]);
const expected = sideOfD1 === "A" ? 1516 : 1484;
assert(me.user.drawerElo === expected, `d1 drawerElo ${expected}, got ${me.user.drawerElo}`);

const { data: recent } = await api("recent");
assert(recent.matches[0]?.prompt === start1.prompt, "recent shows the match");
assert(recent.matches[0]?.images === undefined, "no images persisted");

console.log(`E2E PASS ✔  ${res.winner} wins ${res.scoreA} — ${res.scoreB}`);
for (const p of [d1, d2, c1, c2, c3]) p.client.close();
process.exit(0);
