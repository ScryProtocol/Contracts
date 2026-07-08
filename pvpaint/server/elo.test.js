import test from "node:test";
import assert from "node:assert/strict";
import {
  expectedScore, drawerDeltas, matchScores, pickWinner,
  criticAccuracy, applyElo, isValidScore,
} from "./elo.js";
import { PROMPTS } from "./prompts.js";

test("expectedScore symmetry", () => {
  assert.equal(expectedScore(1500, 1500), 0.5);
  const e = expectedScore(1600, 1400);
  assert.ok(e > 0.75 && e < 0.77);
  assert.ok(Math.abs(expectedScore(1400, 1600) + e - 1) < 1e-9);
});

test("drawerDeltas equal elo: win +16/-16, tie 0", () => {
  assert.deepEqual(drawerDeltas(1500, 1500, "A"), { dA: 16, dB: -16 });
  assert.deepEqual(drawerDeltas(1500, 1500, "B"), { dA: -16, dB: 16 });
  assert.deepEqual(drawerDeltas(1500, 1500, "tie"), { dA: 0, dB: 0 });
});

test("underdog win pays more", () => {
  const { dA } = drawerDeltas(1400, 1600, "A");
  assert.ok(dA > 16, `expected >16, got ${dA}`);
});

test("matchScores means + winner + tie + unrated", () => {
  const r = [
    { scoreA: 7, scoreB: 5.5 },
    { scoreA: 8, scoreB: 6 },
    { scoreA: 6.5, scoreB: 6.5 },
  ];
  const f = matchScores(r);
  assert.equal(f.scoreA, 7.17);
  assert.equal(f.scoreB, 6);
  assert.equal(f.winner, "A");
  assert.equal(matchScores([{ scoreA: 5, scoreB: 5 }]).winner, "tie");
  assert.equal(matchScores([]).winner, "unrated");
});

test("pickWinner tie band", () => {
  assert.equal(pickWinner(7, 7), "tie");
  assert.equal(pickWinner(7.001, 7), "tie");
  assert.equal(pickWinner(7.5, 7), "A");
  assert.equal(pickWinner(6, 7), "B");
});

test("criticAccuracy tiers + pick bonus", () => {
  const final = { scoreA: 7, scoreB: 5, winner: "A" };
  // spot-on: err 0 -> +10, correct pick -> +5
  let r = criticAccuracy({ scoreA: 7, scoreB: 5 }, final);
  assert.deepEqual(r, { err: 0, pick: "A", correctPick: true, delta: 15 });
  // close: err 0.75 -> +10 +5
  r = criticAccuracy({ scoreA: 7.5, scoreB: 6 }, final);
  assert.equal(r.delta, 15);
  // mid: err 1.5 -> +4, correct -> +9
  r = criticAccuracy({ scoreA: 8.5, scoreB: 6.5 }, final);
  assert.equal(r.delta, 9);
  // wrong direction: err 2 -> -4, wrong pick -> -9
  r = criticAccuracy({ scoreA: 5, scoreB: 7 }, final);
  assert.equal(r.pick, "B");
  assert.equal(r.delta, -9);
  // way off but right direction: err 4 -> -12, correct pick A -> +5 => -7
  r = criticAccuracy({ scoreA: 3, scoreB: 1 }, final);
  assert.equal(r.err, 4);
  assert.equal(r.delta, -7);
});

test("applyElo floors at 100", () => {
  assert.equal(applyElo(1500, -20), 1480);
  assert.equal(applyElo(105, -20), 100);
});

test("isValidScore enforces 0-10 half steps", () => {
  assert.equal(isValidScore(7.5), true);
  assert.equal(isValidScore(0), true);
  assert.equal(isValidScore(10), true);
  assert.equal(isValidScore(7.3), false);
  assert.equal(isValidScore(-1), false);
  assert.equal(isValidScore(10.5), false);
  assert.equal(isValidScore("7"), false);
});

test("prompts: 18 distinct non-empty strings", () => {
  assert.equal(PROMPTS.length, 18);
  assert.equal(new Set(PROMPTS).size, 18);
  for (const p of PROMPTS) assert.ok(typeof p === "string" && p.length > 5);
});
