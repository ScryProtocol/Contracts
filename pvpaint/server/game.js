import { randomUUID } from "node:crypto";
import { PROMPTS } from "./prompts.js";
import {
  drawerDeltas, matchScores, criticAccuracy, applyMmr, isValidScore, rankForMmr,
} from "./mmr.js";

const MAX_IMAGE_CHARS = 2_500_000; // ~1.8MB PNG, plenty for 1120x1120
const FRIEND_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function createGame({
  store,
  send,
  now = Date.now,
  drawMs = 180_000,
  rateMs = 60_000,
  capMs = 120_000,
  random = Math.random,
}) {
  const drawerQueue = []; // userIds, join order
  const criticQueue = [];
  const matches = new Map(); // matchId -> match
  const byUser = new Map(); // userId -> matchId
  const friendRooms = new Map(); // code -> {code, hostId, criticIds, matchId}
  const friendWaitByUser = new Map(); // userId -> {code, role}

  const user = (id) => store.data.users[id];
  const err = (uid, message) => send(uid, { type: "error", message });
  const friendErr = (uid, message) => send(uid, { type: "friend:error", message });

  function publicUser(id) {
    const u = user(id);
    return {
      id: u.id, username: u.username,
      drawerMmr: u.drawerMmr, criticMmr: u.criticMmr,
      drawerRank: rankForMmr(u.drawerMmr), criticRank: rankForMmr(u.criticMmr),
      drawerMatches: u.drawerMatches, drawerWins: u.drawerWins,
      criticMatches: u.criticMatches,
    };
  }

  function queueOf(role) {
    return role === "drawer" ? drawerQueue : criticQueue;
  }

  function broadcastQueueStatus(role) {
    const q = queueOf(role);
    for (const uid of q) send(uid, { type: "queue:status", role, size: q.length });
  }

  function removeFromQueues(userId) {
    for (const q of [drawerQueue, criticQueue]) {
      const i = q.indexOf(userId);
      if (i !== -1) q.splice(i, 1);
    }
  }

  function joinQueue(userId, role) {
    if (byUser.has(userId)) return err(userId, "Already in a match");
    if (friendWaitByUser.has(userId)) return err(userId, "Leave your friend room first");
    if (role !== "drawer" && role !== "critic") return err(userId, "Bad role");
    removeFromQueues(userId);
    queueOf(role).push(userId);
    broadcastQueueStatus(role);
    if (role === "drawer") tryPair();
    else fillAllCritics();
  }

  function leaveQueue(userId) {
    removeFromQueues(userId);
    send(userId, { type: "queue:status", role: "drawer", size: 0 });
    broadcastQueueStatus("drawer");
    broadcastQueueStatus("critic");
  }

  function normalizeFriendCode(value) {
    const code = String(value ?? "").toUpperCase().replace(/[\s-]/g, "");
    if (code.length !== 6 || [...code].some((char) => !FRIEND_CODE_ALPHABET.includes(char))) return null;
    return code;
  }

  function nextFriendCode() {
    for (let attempt = 0; attempt < 12; attempt++) {
      let code = "";
      for (let i = 0; i < 6; i++) {
        code += FRIEND_CODE_ALPHABET[Math.floor(random() * FRIEND_CODE_ALPHABET.length)];
      }
      if (!friendRooms.has(code)) return code;
    }
    const entropy = randomUUID().replaceAll("-", "");
    return [...entropy.slice(0, 6)]
      .map((char) => FRIEND_CODE_ALPHABET[Number.parseInt(char, 16) % FRIEND_CODE_ALPHABET.length])
      .join("");
  }

  function sendFriendStatus(userId, source) {
    const active = Boolean(source.phase);
    const room = active ? friendRooms.get(source.friendCode) : source;
    const criticIds = active ? source.critics.map((critic) => critic.userId) : room.criticIds;
    const wait = friendWaitByUser.get(userId);
    const role = active
      ? (criticIds.includes(userId) ? "critic" : "drawer")
      : (userId === room.hostId ? "host" : wait?.role ?? "critic");
    send(userId, {
      type: "friend:status",
      code: active ? source.friendCode : room.code,
      status: active ? source.phase : "waiting",
      role,
      host: user(active ? source.a.userId : room.hostId).username,
      criticCount: criticIds.length,
      criticSlots: 3,
    });
  }

  function broadcastFriendRoom(room) {
    for (const userId of [room.hostId, ...room.criticIds]) sendFriendStatus(userId, room);
  }

  function removeFromPublicQueues(userId) {
    removeFromQueues(userId);
    broadcastQueueStatus("drawer");
    broadcastQueueStatus("critic");
  }

  function createFriendRoom(userId) {
    if (byUser.has(userId)) return friendErr(userId, "Finish your current match first");
    if (friendWaitByUser.has(userId)) return friendErr(userId, "You are already in a friend room");
    removeFromPublicQueues(userId);
    const code = nextFriendCode();
    const room = { code, hostId: userId, criticIds: [], matchId: null };
    friendRooms.set(code, room);
    friendWaitByUser.set(userId, { code, role: "host" });
    sendFriendStatus(userId, room);
  }

  function joinFriendRoom(userId, rawCode) {
    if (byUser.has(userId)) return friendErr(userId, "Finish your current match first");
    if (friendWaitByUser.has(userId)) return friendErr(userId, "Leave your current friend room first");
    const code = normalizeFriendCode(rawCode);
    const room = code && friendRooms.get(code);
    if (!room || room.matchId) return friendErr(userId, "That friend code is not waiting for a painter");
    if (room.hostId === userId || room.criticIds.includes(userId)) {
      return friendErr(userId, "You cannot paint against yourself");
    }
    removeFromPublicQueues(userId);
    friendWaitByUser.delete(room.hostId);
    for (const criticId of room.criticIds) friendWaitByUser.delete(criticId);
    const match = createMatch(room.hostId, userId, {
      mode: "friend",
      friendCode: code,
      invitedCritics: room.criticIds,
    });
    room.matchId = match.id;
  }

  function joinFriendRoomAsCritic(userId, rawCode) {
    if (byUser.has(userId)) return friendErr(userId, "Finish your current match first");
    if (friendWaitByUser.has(userId)) return friendErr(userId, "Leave your current friend room first");
    const code = normalizeFriendCode(rawCode);
    const room = code && friendRooms.get(code);
    if (!room) return friendErr(userId, "That friend code does not exist");
    if (room.hostId === userId) return friendErr(userId, "The host is already painting");

    if (!room.matchId) {
      if (room.criticIds.length >= 3) return friendErr(userId, "That friend jury is full");
      removeFromPublicQueues(userId);
      room.criticIds.push(userId);
      friendWaitByUser.set(userId, { code, role: "critic" });
      broadcastFriendRoom(room);
      return;
    }

    const match = matches.get(room.matchId);
    if (!match || match.phase === "done") return friendErr(userId, "That friend game has finished");
    if (match.critics.length >= 3) return friendErr(userId, "That friend jury is full");
    removeFromPublicQueues(userId);
    match.critics.push({ userId, rating: null });
    byUser.set(userId, match.id);
    if (match.phase === "rating") {
      send(userId, revealPayload(match, { role: "critic" }));
      broadcastProgress(match);
    } else {
      sendFriendStatus(userId, match);
    }
  }

  function leaveFriendRoom(userId) {
    const waiting = friendWaitByUser.get(userId);
    if (waiting) {
      const room = friendRooms.get(waiting.code);
      friendWaitByUser.delete(userId);
      if (!room) return;
      if (waiting.role === "host") {
        for (const criticId of room.criticIds) {
          friendWaitByUser.delete(criticId);
          send(criticId, { type: "friend:cancelled", message: "The host closed the friend room" });
        }
        friendRooms.delete(room.code);
      } else {
        room.criticIds = room.criticIds.filter((id) => id !== userId);
        broadcastFriendRoom(room);
      }
      send(userId, { type: "friend:cancelled", message: "You left the friend room" });
      return;
    }

    const match = matchOf(userId);
    if (match?.mode === "friend" && !sideOf(match, userId)) {
      disconnect(userId);
      send(userId, { type: "friend:cancelled", message: "You left the friend room" });
      return;
    }
    friendErr(userId, "You are not waiting in a friend room");
  }

  function tryPair() {
    while (drawerQueue.length >= 2) {
      // Pick the pair with minimum MMR difference; ties go to earliest joiners.
      let best = null;
      for (let i = 0; i < drawerQueue.length; i++) {
        for (let j = i + 1; j < drawerQueue.length; j++) {
          const diff = Math.abs(user(drawerQueue[i]).drawerMmr - user(drawerQueue[j]).drawerMmr);
          if (!best || diff < best.diff) best = { i, j, diff };
        }
      }
      const uidA = drawerQueue[best.i]; // earlier joiner = A
      const uidB = drawerQueue[best.j];
      drawerQueue.splice(best.j, 1);
      drawerQueue.splice(best.i, 1);
      createMatch(uidA, uidB, { mode: "ranked" });
      broadcastQueueStatus("drawer");
    }
  }

  function createMatch(uidA, uidB, { mode, friendCode = null, invitedCritics = [] }) {
    const id = randomUUID().slice(0, 8);
    const match = {
      id,
      mode,
      friendCode,
      prompt: PROMPTS[Math.floor(random() * PROMPTS.length)],
      phase: "drawing",
      endsAt: now() + drawMs,
      ratingEndsAt: null,
      a: { userId: uidA, image: null, submitted: false },
      b: { userId: uidB, image: null, submitted: false },
      critics: invitedCritics.map((userId) => ({ userId, rating: null })),
      timers: {},
    };
    matches.set(id, match);
    byUser.set(uidA, id);
    byUser.set(uidB, id);
    for (const critic of match.critics) byUser.set(critic.userId, id);
    for (const [side, self, opp] of [["A", uidA, uidB], ["B", uidB, uidA]]) {
      send(self, {
        type: "match:start",
        matchId: id, side, prompt: match.prompt, endsAt: match.endsAt,
        mode, ranked: mode === "ranked", friendCode,
        opponent: {
          username: user(opp).username,
          drawerMmr: user(opp).drawerMmr,
          rank: rankForMmr(user(opp).drawerMmr),
        },
      });
    }
    for (const critic of match.critics) sendFriendStatus(critic.userId, match);
    match.timers.draw = setTimeout(() => onDrawTimeout(match), drawMs);
    match.timers.draw.unref?.();
    return match;
  }

  function matchOf(userId) {
    const id = byUser.get(userId);
    return id ? matches.get(id) : undefined;
  }

  function sideOf(match, userId) {
    if (match.a.userId === userId) return "A";
    if (match.b.userId === userId) return "B";
    return null;
  }

  function submitDrawing(userId, imageDataUrl) {
    const match = matchOf(userId);
    const side = match && sideOf(match, userId);
    if (!match || !side) return err(userId, "Not in a match");
    if (match.phase !== "drawing") return err(userId, "Not in drawing phase");
    if (
      typeof imageDataUrl !== "string" ||
      !imageDataUrl.startsWith("data:image/png;base64,") ||
      imageDataUrl.length > MAX_IMAGE_CHARS
    ) return err(userId, "Bad image");
    const slot = side === "A" ? match.a : match.b;
    const opp = side === "A" ? match.b : match.a;
    slot.image = imageDataUrl;
    if (!slot.submitted) {
      slot.submitted = true;
      send(opp.userId, { type: "opponent:submitted" });
    }
    if (match.a.submitted && match.b.submitted) startRating(match);
  }

  function onDrawTimeout(match) {
    if (match.phase !== "drawing") return;
    match.a.submitted = true;
    match.b.submitted = true;
    startRating(match);
  }

  function activity(userId, strokes) {
    const match = matchOf(userId);
    const side = match && sideOf(match, userId);
    if (!match || !side || match.phase !== "drawing") return;
    const opp = side === "A" ? match.b : match.a;
    const n = Math.max(0, Math.min(99_999, Math.floor(Number(strokes) || 0)));
    send(opp.userId, { type: "opponent:activity", strokes: n });
  }

  function revealPayload(match, { role, side = null, alreadyRated = false }) {
    return {
      type: "reveal",
      matchId: match.id, prompt: match.prompt, role, side,
      mode: match.mode, ranked: match.mode === "ranked", friendCode: match.friendCode,
      images: { A: match.a.image, B: match.b.image },
      ratingEndsAt: match.ratingEndsAt,
      alreadyRated,
    };
  }

  function startRating(match) {
    clearTimeout(match.timers.draw);
    match.phase = "rating";
    match.ratingEndsAt = now() + rateMs;
    match.capAt = now() + capMs;
    send(match.a.userId, revealPayload(match, { role: "drawer", side: "A" }));
    send(match.b.userId, revealPayload(match, { role: "drawer", side: "B" }));
    if (match.mode === "ranked") {
      fillCritics(match);
    } else {
      for (const critic of match.critics) {
        send(critic.userId, revealPayload(match, { role: "critic" }));
      }
      broadcastProgress(match);
    }
    match.timers.rate = setTimeout(() => onRateTimer(match), rateMs);
    match.timers.rate.unref?.();
    match.timers.cap = setTimeout(() => finalize(match), capMs);
    match.timers.cap.unref?.();
  }

  function ratingsDone(match) {
    return match.critics.filter((c) => c.rating);
  }

  function broadcastProgress(match) {
    const msg = {
      type: "rating:progress",
      count: ratingsDone(match).length,
      needed: 3,
      ratingEndsAt: match.ratingEndsAt,
    };
    for (const uid of roomUsers(match)) send(uid, msg);
  }

  function fillCritics(match) {
    if (match.phase !== "rating" || match.mode !== "ranked") return;
    let added = false;
    while (match.critics.length < 3 && criticQueue.length) {
      const uid = criticQueue.shift();
      if (uid === match.a.userId || uid === match.b.userId) continue;
      match.critics.push({ userId: uid, rating: null });
      byUser.set(uid, match.id);
      send(uid, revealPayload(match, { role: "critic" }));
      added = true;
    }
    if (added) {
      broadcastQueueStatus("critic");
      broadcastProgress(match);
    }
  }

  function fillAllCritics() {
    for (const match of matches.values()) {
      if (match.mode === "ranked" && match.phase === "rating" && match.critics.length < 3) fillCritics(match);
    }
  }

  function onRateTimer(match) {
    if (match.phase !== "rating") return;
    if (ratingsDone(match).length >= 1) return finalize(match);
    match.ratingEndsAt = match.capAt; // extend to hard cap, wait for critics
    broadcastProgress(match);
  }

  function rate(userId, { scoreA, scoreB, commentA, commentB } = {}) {
    const match = matchOf(userId);
    if (!match || match.phase !== "rating") return err(userId, "Not rating a match");
    const critic = match.critics.find((c) => c.userId === userId);
    if (!critic) return err(userId, "Not a critic of this match");
    if (critic.rating) return err(userId, "Already rated");
    if (!isValidScore(scoreA) || !isValidScore(scoreB))
      return err(userId, "Scores must be 0-10 in 0.5 steps");
    critic.rating = {
      scoreA, scoreB,
      commentA: typeof commentA === "string" ? commentA.slice(0, 120) : "",
      commentB: typeof commentB === "string" ? commentB.slice(0, 120) : "",
    };
    broadcastProgress(match);
    if (ratingsDone(match).length >= 3) finalize(match);
  }

  function finalize(match) {
    if (match.phase === "done") return;
    match.phase = "done";

    const done = ratingsDone(match);
    const final = matchScores(done.map((c) => c.rating));

    const uA = user(match.a.userId);
    const uB = user(match.b.userId);
    const aBefore = uA.drawerMmr;
    const bBefore = uB.drawerMmr;
    let aDelta = 0;
    let bDelta = 0;
    if (match.mode === "ranked" && final.winner !== "unrated") {
      const { dA, dB } = drawerDeltas(uA.drawerMmr, uB.drawerMmr, final.winner);
      aDelta = dA;
      bDelta = dB;
      uA.drawerMmr = applyMmr(uA.drawerMmr, dA);
      uB.drawerMmr = applyMmr(uB.drawerMmr, dB);
      uA.drawerMatches++;
      uB.drawerMatches++;
      if (final.winner === "A") uA.drawerWins++;
      if (final.winner === "B") uB.drawerWins++;
    }

    const criticResults = done.map((c) => {
      const cu = user(c.userId);
      const mmrBefore = cu.criticMmr;
      const acc = criticAccuracy(c.rating, final);
      let delta = 0;
      if (match.mode === "ranked" && done.length >= 2) {
        delta = acc.delta;
        cu.criticMmr = applyMmr(cu.criticMmr, delta);
      }
      if (match.mode === "ranked") cu.criticMatches++;
      return {
        userId: c.userId, username: cu.username,
        scoreA: c.rating.scoreA, scoreB: c.rating.scoreB,
        commentA: c.rating.commentA, commentB: c.rating.commentB,
        err: acc.err, pick: acc.pick, correctPick: acc.correctPick,
        mmrDelta: delta, mmrBefore, mmrAfter: cu.criticMmr,
        rankBefore: rankForMmr(mmrBefore), rankAfter: rankForMmr(cu.criticMmr),
      };
    });

    const base = {
      type: "results",
      matchId: match.id, prompt: match.prompt,
      mode: match.mode, ranked: match.mode === "ranked", friendCode: match.friendCode,
      images: { A: match.a.image, B: match.b.image },
      scoreA: final.scoreA, scoreB: final.scoreB, winner: final.winner,
      a: {
        userId: uA.id, username: uA.username,
        mmrDelta: aDelta, mmrBefore: aBefore, mmrAfter: uA.drawerMmr,
        rankBefore: rankForMmr(aBefore), rankAfter: rankForMmr(uA.drawerMmr),
      },
      b: {
        userId: uB.id, username: uB.username,
        mmrDelta: bDelta, mmrBefore: bBefore, mmrAfter: uB.drawerMmr,
        rankBefore: rankForMmr(bBefore), rankAfter: rankForMmr(uB.drawerMmr),
      },
      critics: criticResults,
    };
    for (const uid of roomUsers(match)) {
      const side = sideOf(match, uid);
      send(uid, { ...base, you: { role: side ? "drawer" : "critic", side } });
    }

    store.addMatch({
      id: match.id, prompt: match.prompt, endedAt: new Date(now()).toISOString(),
      mode: match.mode,
      winner: final.winner, scoreA: final.scoreA, scoreB: final.scoreB,
      a: base.a, b: base.b,
      critics: criticResults.map(({ commentA, commentB, ...keep }) => keep),
    });
    store.save();

    cleanupMatch(match);
  }

  function cleanupMatch(match) {
    for (const t of Object.values(match.timers)) clearTimeout(t);
    for (const uid of roomUsers(match)) byUser.delete(uid);
    matches.delete(match.id);
    if (match.friendCode) friendRooms.delete(match.friendCode);
  }

  function roomUsers(match) {
    return [match.a.userId, match.b.userId, ...match.critics.map((c) => c.userId)];
  }

  function disconnect(userId) {
    removeFromQueues(userId);
    broadcastQueueStatus("drawer");
    broadcastQueueStatus("critic");
    if (friendWaitByUser.has(userId)) {
      leaveFriendRoom(userId);
      return;
    }
    const match = matchOf(userId);
    if (!match) return;
    const side = sideOf(match, userId);
    if (side && match.phase === "drawing") {
      for (const uid of roomUsers(match)) {
        if (uid !== userId) send(uid, { type: "match:aborted", reason: "Opponent disconnected" });
      }
      cleanupMatch(match);
      return;
    }
    if (!side) {
      // A critic leaving before rating is dropped; ranked matches backfill publicly.
      const i = match.critics.findIndex((c) => c.userId === userId && !c.rating);
      if (i !== -1) {
        match.critics.splice(i, 1);
        byUser.delete(userId);
        if (match.mode === "ranked") fillCritics(match);
        else if (match.phase === "rating") broadcastProgress(match);
      }
    }
    // drawer leaving during rating: match continues, results still apply
  }

  function identifySnapshot(userId) {
    const waiting = friendWaitByUser.get(userId);
    if (waiting) {
      const room = friendRooms.get(waiting.code);
      if (room) sendFriendStatus(userId, room);
      return;
    }
    const match = matchOf(userId);
    if (!match) return;
    const side = sideOf(match, userId);
    if (match.phase === "drawing" && side) {
      const opp = side === "A" ? match.b : match.a;
      send(userId, {
        type: "match:start",
        matchId: match.id, side, prompt: match.prompt, endsAt: match.endsAt,
        mode: match.mode, ranked: match.mode === "ranked", friendCode: match.friendCode,
        opponent: {
          username: user(opp.userId).username,
          drawerMmr: user(opp.userId).drawerMmr,
          rank: rankForMmr(user(opp.userId).drawerMmr),
        },
      });
    } else if (match.phase === "drawing" && match.mode === "friend") {
      sendFriendStatus(userId, match);
    } else if (match.phase === "rating") {
      const critic = match.critics.find((c) => c.userId === userId);
      send(userId, revealPayload(match, {
        role: side ? "drawer" : "critic",
        side,
        alreadyRated: Boolean(critic?.rating),
      }));
    }
  }

  function _testEnqueue(userIds) {
    drawerQueue.push(...userIds);
  }

  return {
    joinQueue, leaveQueue, submitDrawing, activity, rate,
    createFriendRoom, joinFriendRoom, joinFriendRoomAsCritic, leaveFriendRoom,
    disconnect, identifySnapshot, publicUser, tryPair, _testEnqueue,
  };
}
