import test from "node:test";
import assert from "node:assert/strict";
import { createGame } from "./game.js";
import { PROMPTS } from "./prompts.js";

function makeStore(users = {}) {
  return {
    data: { users, tokens: {}, matches: [] },
    save() {},
    flush() {},
    addMatch(m) { this.data.matches.unshift(m); },
  };
}

function makeUser(id, over = {}) {
  return {
    id, username: id, passHash: "x",
    drawerMmr: 1500, criticMmr: 1500,
    drawerMatches: 0, drawerWins: 0, criticMatches: 0,
    ...over,
  };
}

function harness(opts = {}) {
  const sent = new Map(); // userId -> [msg]
  const send = (uid, msg) => {
    if (!sent.has(uid)) sent.set(uid, []);
    sent.get(uid).push(msg);
  };
  const store = makeStore(opts.users ?? {
    d1: makeUser("d1"), d2: makeUser("d2"), d3: makeUser("d3"),
    c1: makeUser("c1"), c2: makeUser("c2"), c3: makeUser("c3"),
  });
  const game = createGame({ store, send, drawMs: 60, rateMs: 60, capMs: 120, ...opts });
  const of = (uid, type) => (sent.get(uid) ?? []).filter((m) => m.type === type);
  const last = (uid, type) => of(uid, type).at(-1);
  return { game, store, sent, of, last };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("two drawers pair: sides, same prompt, endsAt, opponent info", () => {
  const { game, of, last } = harness();
  game.joinQueue("d1", "drawer");
  assert.equal(last("d1", "queue:status").size, 1);
  game.joinQueue("d2", "drawer");
  const s1 = last("d1", "match:start");
  const s2 = last("d2", "match:start");
  assert.ok(s1 && s2);
  assert.equal(s1.side, "A"); // first joiner = A
  assert.equal(s2.side, "B");
  assert.equal(s1.matchId, s2.matchId);
  assert.equal(s1.prompt, s2.prompt);
  assert.ok(PROMPTS.includes(s1.prompt));
  assert.ok(s1.endsAt > Date.now() && s1.endsAt <= Date.now() + 60);
  assert.equal(s1.opponent.username, "d2");
  assert.equal(s2.opponent.username, "d1");
  assert.equal(of("d1", "match:start").length, 1);
});

test("closest-MMR pairing picks nearest pair when 3+ queued simultaneously", () => {
  const { game, last } = harness({
    users: {
      a: makeUser("a", { drawerMmr: 1000 }),
      b: makeUser("b", { drawerMmr: 1900 }),
      c: makeUser("c", { drawerMmr: 1905 }),
    },
  });
  game._testEnqueue(["a", "b", "c"]); // enqueue without pairing
  game.tryPair();
  // nearest pair is b(1900)+c(1905); b joined before c -> b is A
  assert.equal(last("b", "match:start").side, "A");
  assert.equal(last("c", "match:start").side, "B");
  assert.equal(last("a", "match:start"), undefined); // a still waiting
});

test("blind until both submit, then reveal to both; resubmit allowed", () => {
  const { game, of, last } = harness();
  game.joinQueue("d1", "drawer");
  game.joinQueue("d2", "drawer");
  game.submitDrawing("d1", "data:image/png;base64,AAAA");
  assert.equal(last("d2", "opponent:submitted").type, "opponent:submitted");
  assert.equal(of("d2", "reveal").length, 0); // no pixels leaked
  game.submitDrawing("d1", "data:image/png;base64,BBBB"); // resubmit overwrites
  game.submitDrawing("d2", "data:image/png;base64,CCCC");
  const r1 = last("d1", "reveal");
  const r2 = last("d2", "reveal");
  assert.equal(r1.images.A, "data:image/png;base64,BBBB");
  assert.equal(r1.images.B, "data:image/png;base64,CCCC");
  assert.equal(r1.role, "drawer");
  assert.equal(r1.side, "A");
  assert.equal(r2.side, "B");
  assert.ok(r1.ratingEndsAt > Date.now());
  // after reveal, further submits are rejected
  game.submitDrawing("d1", "data:image/png;base64,DDDD");
  assert.equal(last("d1", "error").message, "Not in drawing phase");
  assert.equal(last("d2", "reveal").images.A, "data:image/png;base64,BBBB");
});

test("submit validation: must be png dataURL, capped size", () => {
  const { game, last } = harness();
  game.joinQueue("d1", "drawer");
  game.joinQueue("d2", "drawer");
  game.submitDrawing("d1", "javascript:alert(1)");
  assert.equal(last("d1", "error").message, "Bad image");
  game.submitDrawing("d1", "data:image/png;base64," + "A".repeat(2_600_000));
  assert.equal(last("d1", "error").message, "Bad image");
});

test("activity relays stroke count to opponent only", () => {
  const { game, of, last } = harness();
  game.joinQueue("d1", "drawer");
  game.joinQueue("d2", "drawer");
  game.activity("d1", 17);
  assert.equal(last("d2", "opponent:activity").strokes, 17);
  assert.equal(of("d1", "opponent:activity").length, 0);
});

test("draw timeout force-reveals with null for missing image", async () => {
  const { game, last } = harness();
  game.joinQueue("d1", "drawer");
  game.joinQueue("d2", "drawer");
  game.submitDrawing("d1", "data:image/png;base64,AAAA");
  await sleep(90); // > drawMs=60
  const r = last("d2", "reveal");
  assert.ok(r, "reveal fired on timeout");
  assert.equal(r.images.A, "data:image/png;base64,AAAA");
  assert.equal(r.images.B, null);
});

test("drawer disconnect mid-drawing aborts match for opponent", () => {
  const { game, last } = harness();
  game.joinQueue("d1", "drawer");
  game.joinQueue("d2", "drawer");
  game.disconnect("d1");
  assert.equal(last("d2", "match:aborted").reason, "Opponent disconnected");
  // both can queue again
  game.joinQueue("d2", "drawer");
  assert.equal(last("d2", "queue:status").size, 1);
});

test("cannot queue while in a match; queue:leave works", () => {
  const { game, of, last } = harness();
  game.joinQueue("d1", "drawer");
  game.leaveQueue("d1");
  assert.equal(last("d1", "queue:status").size, 0);
  game.joinQueue("d1", "drawer");
  game.joinQueue("d2", "drawer");
  game.joinQueue("d1", "critic");
  assert.equal(last("d1", "error").message, "Already in a match");
  assert.equal(of("d1", "match:start").length, 1);
});

test("identifySnapshot resends current phase", () => {
  const { game, of } = harness();
  game.joinQueue("d1", "drawer");
  game.joinQueue("d2", "drawer");
  game.identifySnapshot("d1");
  assert.equal(of("d1", "match:start").length, 2); // original + snapshot
});

test("friend code match uses invited critics and never changes MMR", () => {
  const h = harness({ random: () => 0 });
  h.game.createFriendRoom("d1");
  const created = h.last("d1", "friend:status");
  assert.equal(created.code, "AAAAAA");
  assert.equal(created.role, "host");
  assert.equal(created.status, "waiting");

  for (const critic of ["c1", "c2", "c3"]) {
    h.game.joinFriendRoomAsCritic(critic, "aaa-aaa");
  }
  assert.equal(h.last("d1", "friend:status").criticCount, 3);
  h.game.joinFriendRoom("d2", "aaaaaa");

  const start = h.last("d1", "match:start");
  assert.equal(start.mode, "friend");
  assert.equal(start.ranked, false);
  assert.equal(start.friendCode, "AAAAAA");
  assert.equal(h.last("c1", "friend:status").status, "drawing");

  h.game.submitDrawing("d1", "data:image/png;base64,AAAA");
  h.game.submitDrawing("d2", "data:image/png;base64,BBBB");
  assert.equal(h.last("c1", "reveal").mode, "friend");
  h.game.rate("c1", { scoreA: 8, scoreB: 4 });
  h.game.rate("c2", { scoreA: 7, scoreB: 5 });
  h.game.rate("c3", { scoreA: 6, scoreB: 3 });

  const result = h.last("d1", "results");
  assert.equal(result.ranked, false);
  assert.equal(result.a.mmrDelta, 0);
  assert.equal(result.b.mmrDelta, 0);
  assert.ok(result.critics.every((critic) => critic.mmrDelta === 0));
  assert.equal(h.store.data.users.d1.drawerMmr, 1500);
  assert.equal(h.store.data.users.d2.drawerMmr, 1500);
  assert.equal(h.store.data.users.d1.drawerMatches, 0);
  assert.equal(h.store.data.users.c1.criticMatches, 0);
  assert.equal(h.store.data.matches[0].mode, "friend");
});

test("friend host can cancel a waiting room for everyone", () => {
  const h = harness({ random: () => 0 });
  h.game.createFriendRoom("d1");
  h.game.joinFriendRoomAsCritic("c1", "AAAAAA");
  h.game.leaveFriendRoom("d1");
  assert.match(h.last("c1", "friend:cancelled").message, /host closed/);
  h.game.joinFriendRoom("d2", "AAAAAA");
  assert.match(h.last("d2", "friend:error").message, /not waiting/);
});

test("public critics are not pulled into friend games; late invited critic can join", () => {
  const h = harness({ random: () => 0 });
  h.game.joinQueue("c1", "critic");
  h.game.createFriendRoom("d1");
  h.game.joinFriendRoom("d2", "AAAAAA");
  h.game.submitDrawing("d1", "data:image/png;base64,AAAA");
  h.game.submitDrawing("d2", "data:image/png;base64,BBBB");
  assert.equal(h.last("c1", "reveal"), undefined);

  h.game.joinFriendRoomAsCritic("c2", "AAAAAA");
  const reveal = h.last("c2", "reveal");
  assert.equal(reveal.role, "critic");
  assert.equal(reveal.ranked, false);
});

test("identifySnapshot restores a waiting friend code", () => {
  const h = harness({ random: () => 0 });
  h.game.createFriendRoom("d1");
  h.game.identifySnapshot("d1");
  assert.equal(h.of("d1", "friend:status").length, 2);
  assert.equal(h.last("d1", "friend:status").code, "AAAAAA");
});

function toRating(h) {
  h.game.joinQueue("d1", "drawer");
  h.game.joinQueue("d2", "drawer");
  h.game.submitDrawing("d1", "data:image/png;base64,AAAA");
  h.game.submitDrawing("d2", "data:image/png;base64,BBBB");
}

test("queued critics are assigned on reveal and locked to the match", () => {
  const h = harness();
  h.game.joinQueue("c1", "critic");
  toRating(h);
  const r = h.last("c1", "reveal");
  assert.equal(r.role, "critic");
  assert.equal(r.side, null);
  assert.equal(r.images.A, "data:image/png;base64,AAAA");
  assert.equal(r.alreadyRated, false);
  h.game.joinQueue("c1", "critic");
  assert.equal(h.last("c1", "error").message, "Already in a match");
});

test("late critic is pulled into a waiting rating phase", () => {
  const h = harness();
  toRating(h);
  h.game.joinQueue("c1", "critic");
  assert.ok(h.last("c1", "reveal"));
  const p = h.last("d1", "rating:progress");
  assert.equal(p.count, 0);
  assert.equal(p.needed, 3);
});

test("rate validation: steps, membership, double-rate", () => {
  const h = harness();
  h.game.joinQueue("c1", "critic");
  toRating(h);
  h.game.rate("c1", { scoreA: 7.3, scoreB: 5 });
  assert.equal(h.last("c1", "error").message, "Scores must be 0-10 in 0.5 steps");
  h.game.rate("d1", { scoreA: 7, scoreB: 5 });
  assert.equal(h.last("d1", "error").message, "Not a critic of this match");
  h.game.rate("c1", { scoreA: 7, scoreB: 5, commentA: "nice" });
  h.game.rate("c1", { scoreA: 7, scoreB: 5 });
  assert.equal(h.last("c1", "error").message, "Already rated");
});

test("three ratings finalize: scores, MMR, ranks, store, cleanup", () => {
  const h = harness();
  for (const c of ["c1", "c2", "c3"]) h.game.joinQueue(c, "critic");
  toRating(h);
  h.game.rate("c1", { scoreA: 8, scoreB: 4, commentA: "bold lines" });
  h.game.rate("c2", { scoreA: 7, scoreB: 5 });
  assert.equal(h.last("d1", "rating:progress").count, 2);
  h.game.rate("c3", { scoreA: 6, scoreB: 3 });

  const res = h.last("d1", "results");
  assert.equal(res.scoreA, 7);
  assert.equal(res.scoreB, 4);
  assert.equal(res.winner, "A");
  assert.equal(res.a.mmrDelta, 16);
  assert.equal(res.b.mmrDelta, -16);
  assert.equal(res.a.rankBefore.label, "Silver II");
  assert.equal(res.a.rankAfter.label, "Silver II");
  assert.equal(res.you.role, "drawer");
  assert.equal(res.you.side, "A");
  assert.equal(h.last("c2", "results").you.role, "critic");

  // users mutated
  assert.equal(h.store.data.users.d1.drawerMmr, 1516);
  assert.equal(h.store.data.users.d2.drawerMmr, 1484);
  assert.equal(h.store.data.users.d1.drawerWins, 1);
  assert.equal(h.store.data.users.d1.drawerMatches, 1);
  // critic accuracy: c1 err .5 -> +10+5; c2 err .5 -> +15; c3 err 1 -> +4+5
  assert.equal(h.store.data.users.c1.criticMmr, 1515);
  assert.equal(h.store.data.users.c2.criticMmr, 1515);
  assert.equal(h.store.data.users.c3.criticMmr, 1509);
  assert.equal(h.store.data.users.c3.criticMatches, 1);

  // critic detail in results
  const c1r = res.critics.find((c) => c.userId === "c1");
  assert.equal(c1r.err, 0.5);
  assert.equal(c1r.correctPick, true);
  assert.equal(c1r.mmrDelta, 15);
  assert.equal(c1r.commentA, "bold lines");

  // store summary: no images, no comments
  const m = h.store.data.matches[0];
  assert.equal(m.winner, "A");
  assert.equal(m.images, undefined);
  assert.equal(m.critics[0].commentA, undefined);
  assert.ok(m.endedAt.includes("T"));

  // cleaned up: everyone can queue again
  h.game.joinQueue("d1", "drawer");
  assert.equal(h.last("d1", "queue:status").size, 1);
});

test("rate timer finalizes with partial ratings; single critic gets no MMR change", async () => {
  const h = harness();
  h.game.joinQueue("c1", "critic");
  toRating(h);
  h.game.rate("c1", { scoreA: 9, scoreB: 2 });
  await sleep(90); // > rateMs=60
  const res = h.last("c1", "results");
  assert.equal(res.winner, "A");
  assert.equal(res.critics[0].mmrDelta, 0); // no consensus with 1 rating
  assert.equal(h.store.data.users.c1.criticMmr, 1500);
  assert.equal(h.store.data.users.c1.criticMatches, 1);
  assert.equal(h.store.data.users.d1.drawerMmr, 1516); // drawers still rated
});

test("no critics at all: cap timer -> unrated, nothing changes", async () => {
  const h = harness();
  toRating(h);
  await sleep(150); // > capMs=120 (rate timer at 60 extends, cap finalizes)
  const res = h.last("d1", "results");
  assert.equal(res.winner, "unrated");
  assert.equal(res.a.mmrDelta, 0);
  assert.equal(h.store.data.users.d1.drawerMmr, 1500);
  assert.equal(h.store.data.users.d1.drawerMatches, 0);
  assert.equal(h.store.data.matches[0].winner, "unrated");
});

test("tie: equal means, zero deltas, no wins", () => {
  const h = harness();
  for (const c of ["c1", "c2", "c3"]) h.game.joinQueue(c, "critic");
  toRating(h);
  h.game.rate("c1", { scoreA: 5, scoreB: 5 });
  h.game.rate("c2", { scoreA: 6, scoreB: 6 });
  h.game.rate("c3", { scoreA: 7, scoreB: 7 });
  const res = h.last("d1", "results");
  assert.equal(res.winner, "tie");
  assert.equal(res.a.mmrDelta, 0);
  assert.equal(h.store.data.users.d1.drawerWins, 0);
  assert.equal(h.store.data.users.d1.drawerMatches, 1);
});

test("critic disconnect before rating is backfilled from queue", () => {
  const h = harness({
    users: {
      d1: makeUser("d1"), d2: makeUser("d2"),
      c1: makeUser("c1"), c2: makeUser("c2"), c3: makeUser("c3"), c4: makeUser("c4"),
    },
  });
  for (const c of ["c1", "c2", "c3"]) h.game.joinQueue(c, "critic");
  toRating(h);
  h.game.joinQueue("c4", "critic"); // waits in queue (match already has 3)
  assert.equal(h.last("c4", "reveal"), undefined);
  h.game.disconnect("c1");
  assert.ok(h.last("c4", "reveal")); // backfilled
  h.game.rate("c2", { scoreA: 8, scoreB: 4 });
  h.game.rate("c3", { scoreA: 8, scoreB: 4 });
  h.game.rate("c4", { scoreA: 8, scoreB: 4 });
  assert.equal(h.last("d1", "results").winner, "A");
});
