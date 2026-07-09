import test from "node:test";
import assert from "node:assert/strict";
import {
  RANKS, expectedScore, drawerDeltas, matchScores, pickWinner,
  criticAccuracy, applyMmr, isValidScore, rankForMmr,
} from "./mmr.js";
import { PROMPTS } from "./prompts.js";

test("rank ladder runs from Iron III through Diamond I, Master, and Grandmaster", () => {
  assert.equal(RANKS.length, 20);
  assert.deepEqual(RANKS.map((rank) => rank.label), [
    "Iron III", "Iron II", "Iron I",
    "Bronze III", "Bronze II", "Bronze I",
    "Silver III", "Silver II", "Silver I",
    "Gold III", "Gold II", "Gold I",
    "Platinum III", "Platinum II", "Platinum I",
    "Diamond III", "Diamond II", "Diamond I",
    "Master", "Grandmaster",
  ]);
  assert.equal(rankForMmr(0).label, "Iron III");
  assert.equal(rankForMmr(1200).label, "Silver III");
  assert.equal(rankForMmr(3599).label, "Diamond I");
  assert.equal(rankForMmr(3600).label, "Master");
  assert.equal(rankForMmr(4000).label, "Grandmaster");
});

test("rank progress points to the next division", () => {
  const silver = rankForMmr(1300);
  assert.equal(silver.progress, 50);
  assert.equal(silver.nextLabel, "Silver II");
  assert.equal(silver.nextMmr, 1400);
  assert.equal(rankForMmr(9999).progress, 100);
  assert.equal(rankForMmr(9999).nextLabel, null);
});

test("expectedScore symmetry", () => {
  assert.equal(expectedScore(1500, 1500), 0.5);
  const expected = expectedScore(1600, 1400);
  assert.ok(expected > 0.75 && expected < 0.77);
  assert.ok(Math.abs(expectedScore(1400, 1600) + expected - 1) < 1e-9);
});

test("drawerDeltas equal MMR: win +16/-16, tie 0", () => {
  assert.deepEqual(drawerDeltas(1500, 1500, "A"), { dA: 16, dB: -16 });
  assert.deepEqual(drawerDeltas(1500, 1500, "B"), { dA: -16, dB: 16 });
  assert.deepEqual(drawerDeltas(1500, 1500, "tie"), { dA: 0, dB: 0 });
});

test("underdog win pays more", () => {
  const { dA } = drawerDeltas(1400, 1600, "A");
  assert.ok(dA > 16, `expected >16, got ${dA}`);
});

test("matchScores means + winner + tie + unrated", () => {
  const ratings = [
    { scoreA: 7, scoreB: 5.5 },
    { scoreA: 8, scoreB: 6 },
    { scoreA: 6.5, scoreB: 6.5 },
  ];
  const final = matchScores(ratings);
  assert.equal(final.scoreA, 7.17);
  assert.equal(final.scoreB, 6);
  assert.equal(final.winner, "A");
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
  let rating = criticAccuracy({ scoreA: 7, scoreB: 5 }, final);
  assert.deepEqual(rating, { err: 0, pick: "A", correctPick: true, delta: 15 });
  rating = criticAccuracy({ scoreA: 7.5, scoreB: 6 }, final);
  assert.equal(rating.delta, 15);
  rating = criticAccuracy({ scoreA: 8.5, scoreB: 6.5 }, final);
  assert.equal(rating.delta, 9);
  rating = criticAccuracy({ scoreA: 5, scoreB: 7 }, final);
  assert.equal(rating.pick, "B");
  assert.equal(rating.delta, -9);
  rating = criticAccuracy({ scoreA: 3, scoreB: 1 }, final);
  assert.equal(rating.err, 4);
  assert.equal(rating.delta, -7);
});

test("applyMmr floors at zero", () => {
  assert.equal(applyMmr(1500, -20), 1480);
  assert.equal(applyMmr(5, -20), 0);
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
  for (const prompt of PROMPTS) assert.ok(typeof prompt === "string" && prompt.length > 5);
});
