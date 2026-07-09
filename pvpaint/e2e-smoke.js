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
assert(res.ranked === true, "public match is ranked");
assert(res.a.mmrDelta === 16 && res.b.mmrDelta === -16, "drawer MMR deltas ±16");
assert(res.a.rankAfter?.label, "drawer rank snapshot present");
assert(res.critics.length === 3, "3 critic verdicts");
assert(
  res.critics.every((c) => typeof c.err === "number" && typeof c.mmrDelta === "number"),
  "critic accuracy fields present"
);

const { data: boards } = await api("leaderboards");
assert(boards.drawers.length >= 2, "drawer leaderboard populated");
assert(boards.critics.length >= 3, "critic leaderboard populated");

const sideOfD1 = start1.side;
const { data: me } = await api("me", null, tokens[names[0]]);
const expected = sideOfD1 === "A" ? 1216 : 1184;
assert(me.user.drawerMmr === expected, `d1 drawerMmr ${expected}, got ${me.user.drawerMmr}`);
assert(me.user.drawerRank?.label, "profile includes painter rank");

const { data: recent } = await api("recent");
assert(recent.matches[0]?.prompt === start1.prompt, "recent shows the match");
assert(recent.matches[0]?.images === undefined, "no images persisted");

// Reuse the same five players for a private friend game. The code admits one
// opponent and three invited judges, and the entire result must be MMR-free.
d1.client.send({ type: "friend:create" });
const friendRoom = await d1.client.next("friend:status");
assert(/^[A-HJ-NP-Z2-9]{6}$/.test(friendRoom.code), `valid friend code ${friendRoom.code}`);
for (const critic of [c1, c2, c3]) {
  critic.client.send({ type: "friend:judge", code: friendRoom.code });
}
d2.client.send({ type: "friend:join", code: friendRoom.code.toLowerCase() });
const friendStart1 = await d1.client.next("match:start");
const friendStart2 = await d2.client.next("match:start");
assert(friendStart1.ranked === false && friendStart2.mode === "friend", "friend duel starts unranked");

d1.client.send({ type: "draw:submit", imageDataUrl: png });
d2.client.send({ type: "draw:submit", imageDataUrl: png });
await d1.client.next("reveal");
await Promise.all([c1, c2, c3].map((critic) => critic.client.next("reveal")));
c1.client.send({ type: "rate", scoreA: 8, scoreB: 4 });
c2.client.send({ type: "rate", scoreA: 7, scoreB: 5 });
c3.client.send({ type: "rate", scoreA: 6, scoreB: 3 });
const friendly = await d1.client.next("results");
assert(friendly.ranked === false && friendly.friendCode === friendRoom.code, "friend result keeps mode and code");
assert(friendly.a.mmrDelta === 0 && friendly.b.mmrDelta === 0, "friend painters gain no MMR");
assert(friendly.critics.every((critic) => critic.mmrDelta === 0), "friend judges gain no MMR");

const { data: afterFriend } = await api("me", null, tokens[names[0]]);
assert(afterFriend.user.drawerMmr === expected, "friend game did not change profile MMR");
const { data: recentAfterFriend } = await api("recent");
assert(recentAfterFriend.matches[0]?.id === res.matchId, "friend match stays out of public recent feed");

console.log(`E2E PASS ✔  ranked + friend-code matches, MMR isolation verified`);
for (const p of [d1, d2, c1, c2, c3]) p.client.close();
process.exit(0);
