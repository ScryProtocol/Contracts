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
    drawerElo: 1500, criticElo: 1500,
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

test("closest-elo pairing picks nearest pair when 3+ queued simultaneously", () => {
  const { game, last } = harness({
    users: {
      a: makeUser("a", { drawerElo: 1000 }),
      b: makeUser("b", { drawerElo: 1900 }),
      c: makeUser("c", { drawerElo: 1905 }),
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
