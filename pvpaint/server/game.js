import { randomUUID } from "node:crypto";
import { PROMPTS } from "./prompts.js";
import { drawerDeltas, matchScores, criticAccuracy, applyElo, isValidScore } from "./elo.js";

const MAX_IMAGE_CHARS = 2_500_000; // ~1.8MB PNG, plenty for 1120x1120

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

  const user = (id) => store.data.users[id];
  const err = (uid, message) => send(uid, { type: "error", message });

  function publicUser(id) {
    const u = user(id);
    return {
      id: u.id, username: u.username,
      drawerElo: u.drawerElo, criticElo: u.criticElo,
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

  function tryPair() {
    while (drawerQueue.length >= 2) {
      // pick the pair with minimum |drawerElo| difference; ties -> earliest joiners
      let best = null;
      for (let i = 0; i < drawerQueue.length; i++) {
        for (let j = i + 1; j < drawerQueue.length; j++) {
          const diff = Math.abs(user(drawerQueue[i]).drawerElo - user(drawerQueue[j]).drawerElo);
          if (!best || diff < best.diff) best = { i, j, diff };
        }
      }
      const uidA = drawerQueue[best.i]; // earlier joiner = A
      const uidB = drawerQueue[best.j];
      drawerQueue.splice(best.j, 1);
      drawerQueue.splice(best.i, 1);
      createMatch(uidA, uidB);
      broadcastQueueStatus("drawer");
    }
  }

  function createMatch(uidA, uidB) {
    const id = randomUUID().slice(0, 8);
    const match = {
      id,
      prompt: PROMPTS[Math.floor(random() * PROMPTS.length)],
      phase: "drawing",
      endsAt: now() + drawMs,
      ratingEndsAt: null,
      a: { userId: uidA, image: null, submitted: false },
      b: { userId: uidB, image: null, submitted: false },
      critics: [], // {userId, rating: null | {scoreA, scoreB, commentA, commentB}}
      timers: {},
    };
    matches.set(id, match);
    byUser.set(uidA, id);
    byUser.set(uidB, id);
    for (const [side, self, opp] of [["A", uidA, uidB], ["B", uidB, uidA]]) {
      send(self, {
        type: "match:start",
        matchId: id, side, prompt: match.prompt, endsAt: match.endsAt,
        opponent: { username: user(opp).username, drawerElo: user(opp).drawerElo },
      });
    }
    match.timers.draw = setTimeout(() => onDrawTimeout(match), drawMs);
    match.timers.draw.unref?.();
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
    fillCritics(match);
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
    if (match.phase !== "rating") return;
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
      if (match.phase === "rating" && match.critics.length < 3) fillCritics(match);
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
    let aDelta = 0;
    let bDelta = 0;
    if (final.winner !== "unrated") {
      const { dA, dB } = drawerDeltas(uA.drawerElo, uB.drawerElo, final.winner);
      aDelta = dA;
      bDelta = dB;
      uA.drawerElo = applyElo(uA.drawerElo, dA);
      uB.drawerElo = applyElo(uB.drawerElo, dB);
      uA.drawerMatches++;
      uB.drawerMatches++;
      if (final.winner === "A") uA.drawerWins++;
      if (final.winner === "B") uB.drawerWins++;
    }

    const criticResults = done.map((c) => {
      const cu = user(c.userId);
      const acc = criticAccuracy(c.rating, final);
      let delta = 0;
      if (done.length >= 2) {
        delta = acc.delta;
        cu.criticElo = applyElo(cu.criticElo, delta);
      }
      cu.criticMatches++;
      return {
        userId: c.userId, username: cu.username,
        scoreA: c.rating.scoreA, scoreB: c.rating.scoreB,
        commentA: c.rating.commentA, commentB: c.rating.commentB,
        err: acc.err, pick: acc.pick, correctPick: acc.correctPick,
        eloDelta: delta, eloAfter: cu.criticElo,
      };
    });

    const base = {
      type: "results",
      matchId: match.id, prompt: match.prompt,
      images: { A: match.a.image, B: match.b.image },
      scoreA: final.scoreA, scoreB: final.scoreB, winner: final.winner,
      a: { userId: uA.id, username: uA.username, eloDelta: aDelta, eloAfter: uA.drawerElo },
      b: { userId: uB.id, username: uB.username, eloDelta: bDelta, eloAfter: uB.drawerElo },
      critics: criticResults,
    };
    for (const uid of roomUsers(match)) {
      const side = sideOf(match, uid);
      send(uid, { ...base, you: { role: side ? "drawer" : "critic", side } });
    }

    store.addMatch({
      id: match.id, prompt: match.prompt, endedAt: new Date(now()).toISOString(),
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
  }

  function roomUsers(match) {
    return [match.a.userId, match.b.userId, ...match.critics.map((c) => c.userId)];
  }

  function disconnect(userId) {
    removeFromQueues(userId);
    broadcastQueueStatus("drawer");
    broadcastQueueStatus("critic");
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
      // critic leaving: drop if they haven't rated, then backfill
      const i = match.critics.findIndex((c) => c.userId === userId && !c.rating);
      if (i !== -1) {
        match.critics.splice(i, 1);
        byUser.delete(userId);
        fillCritics(match);
      }
    }
    // drawer leaving during rating: match continues, results still apply
  }

  function identifySnapshot(userId) {
    const match = matchOf(userId);
    if (!match) return;
    const side = sideOf(match, userId);
    if (match.phase === "drawing" && side) {
      const opp = side === "A" ? match.b : match.a;
      send(userId, {
        type: "match:start",
        matchId: match.id, side, prompt: match.prompt, endsAt: match.endsAt,
        opponent: { username: user(opp.userId).username, drawerElo: user(opp.userId).drawerElo },
      });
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
    disconnect, identifySnapshot, publicUser, tryPair, _testEnqueue,
  };
}
