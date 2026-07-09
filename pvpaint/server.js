import express from "express";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createStore } from "./server/store.js";
import { hashPassword, verifyPassword, validateUsername, validatePassword } from "./server/auth.js";
import { createGame } from "./server/game.js";
import { INITIAL_MMR, rankForMmr } from "./server/mmr.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8787;

const store = createStore(join(__dirname, "data", "pvpaint.json"));
const sockets = new Map(); // userId -> ws

const game = createGame({
  store,
  send(userId, msg) {
    const ws = sockets.get(userId);
    if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  },
});

const app = express();
app.use(express.json({ limit: "3mb" }));

function findUserByName(username) {
  const lower = String(username).toLowerCase();
  return Object.values(store.data.users).find((u) => u.username.toLowerCase() === lower);
}

function issueToken(userId) {
  const token = randomUUID();
  store.data.tokens[token] = userId;
  store.save();
  return token;
}

function userFromReq(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  const userId = store.data.tokens[token];
  return userId ? store.data.users[userId] : undefined;
}

app.post("/api/register", (req, res) => {
  const { username, password } = req.body ?? {};
  const vu = validateUsername(username);
  if (!vu.ok) return res.status(400).json({ error: vu.error });
  const vp = validatePassword(password);
  if (!vp.ok) return res.status(400).json({ error: vp.error });
  if (findUserByName(username)) return res.status(409).json({ error: "Username taken" });
  const id = randomUUID();
  store.data.users[id] = {
    id, username, passHash: hashPassword(password),
    drawerMmr: INITIAL_MMR, criticMmr: INITIAL_MMR,
    drawerMatches: 0, drawerWins: 0, criticMatches: 0,
    createdAt: new Date().toISOString(),
  };
  const token = issueToken(id);
  res.status(201).json({ token, user: game.publicUser(id) });
});

app.post("/api/login", (req, res) => {
  const { username, password } = req.body ?? {};
  const u = findUserByName(username ?? "");
  if (!u || !verifyPassword(password ?? "", u.passHash))
    return res.status(401).json({ error: "Wrong username or password" });
  const token = issueToken(u.id);
  res.json({ token, user: game.publicUser(u.id) });
});

app.get("/api/me", (req, res) => {
  const u = userFromReq(req);
  if (!u) return res.status(401).json({ error: "Not logged in" });
  res.json({ user: game.publicUser(u.id) });
});

app.get("/api/leaderboards", (_req, res) => {
  const all = Object.values(store.data.users);
  const drawers = all
    .filter((u) => u.drawerMatches > 0)
    .sort((x, y) => y.drawerMmr - x.drawerMmr)
    .slice(0, 10)
    .map((u) => ({ username: u.username, mmr: u.drawerMmr, rank: rankForMmr(u.drawerMmr), matches: u.drawerMatches, wins: u.drawerWins }));
  const critics = all
    .filter((u) => u.criticMatches > 0)
    .sort((x, y) => y.criticMmr - x.criticMmr)
    .slice(0, 10)
    .map((u) => ({ username: u.username, mmr: u.criticMmr, rank: rankForMmr(u.criticMmr), matches: u.criticMatches }));
  res.json({ drawers, critics });
});

app.get("/api/recent", (_req, res) => {
  res.json({ matches: store.data.matches.filter((match) => match.mode !== "friend").slice(0, 10) });
});

const dist = join(__dirname, "dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|ws).*/, (_req, res) => res.sendFile(join(dist, "index.html")));
}

const server = createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws) => {
  let userId = null;
  ws.on("message", (buf) => {
    let msg;
    try {
      msg = JSON.parse(buf.toString());
    } catch {
      return;
    }
    if (msg.type === "identify") {
      const uid = store.data.tokens[msg.token];
      if (!uid || !store.data.users[uid]) {
        ws.send(JSON.stringify({ type: "error", message: "Bad token" }));
        return ws.close();
      }
      userId = uid;
      const old = sockets.get(userId);
      if (old && old !== ws) old.close();
      sockets.set(userId, ws);
      ws.send(JSON.stringify({ type: "identified", user: game.publicUser(userId) }));
      game.identifySnapshot(userId);
      return;
    }
    if (!userId) return ws.send(JSON.stringify({ type: "error", message: "Identify first" }));
    switch (msg.type) {
      case "queue:join": return game.joinQueue(userId, msg.role);
      case "queue:leave": return game.leaveQueue(userId);
      case "friend:create": return game.createFriendRoom(userId);
      case "friend:join": return game.joinFriendRoom(userId, msg.code);
      case "friend:judge": return game.joinFriendRoomAsCritic(userId, msg.code);
      case "friend:leave": return game.leaveFriendRoom(userId);
      case "draw:submit": return game.submitDrawing(userId, msg.imageDataUrl);
      case "activity": return game.activity(userId, msg.strokes);
      case "rate": return game.rate(userId, msg);
      default: return ws.send(JSON.stringify({ type: "error", message: "Unknown message" }));
    }
  });
  ws.on("close", () => {
    if (userId && sockets.get(userId) === ws) {
      sockets.delete(userId);
      game.disconnect(userId);
    }
  });
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    store.flush();
    process.exit(0);
  });
}

server.listen(PORT, () => {
  console.log(`pvpaint server on http://localhost:${PORT}`);
});
