export const INITIAL_MMR = 1200;
export const MMR_FLOOR = 0;
export const K = 32;

const TIE_EPS = 0.005;

const RANK_DEFINITIONS = [
  ["iron-3", "Iron III", "I3", 0],
  ["iron-2", "Iron II", "I2", 200],
  ["iron-1", "Iron I", "I1", 400],
  ["bronze-3", "Bronze III", "B3", 600],
  ["bronze-2", "Bronze II", "B2", 800],
  ["bronze-1", "Bronze I", "B1", 1000],
  ["silver-3", "Silver III", "S3", 1200],
  ["silver-2", "Silver II", "S2", 1400],
  ["silver-1", "Silver I", "S1", 1600],
  ["gold-3", "Gold III", "G3", 1800],
  ["gold-2", "Gold II", "G2", 2000],
  ["gold-1", "Gold I", "G1", 2200],
  ["platinum-3", "Platinum III", "P3", 2400],
  ["platinum-2", "Platinum II", "P2", 2600],
  ["platinum-1", "Platinum I", "P1", 2800],
  ["diamond-3", "Diamond III", "D3", 3000],
  ["diamond-2", "Diamond II", "D2", 3200],
  ["diamond-1", "Diamond I", "D1", 3400],
  ["master", "Master", "M", 3600],
  ["grandmaster", "Grandmaster", "GM", 4000],
];

export const RANKS = Object.freeze(RANK_DEFINITIONS.map(([key, label, short, minMmr]) => (
  Object.freeze({ key, label, short, minMmr })
)));

function safeMmr(value) {
  return Math.max(MMR_FLOOR, Math.round(Number(value) || 0));
}

export function rankForMmr(value) {
  const mmr = safeMmr(value);
  let index = RANKS.length - 1;
  while (index > 0 && mmr < RANKS[index].minMmr) index--;
  const rank = RANKS[index];
  const next = RANKS[index + 1] ?? null;
  const progress = next
    ? Math.max(0, Math.min(100, Math.round(((mmr - rank.minMmr) / (next.minMmr - rank.minMmr)) * 100)))
    : 100;
  return {
    ...rank,
    maxMmr: next ? next.minMmr - 1 : null,
    nextLabel: next?.label ?? null,
    nextMmr: next?.minMmr ?? null,
    progress,
  };
}

export function expectedScore(mmrA, mmrB) {
  return 1 / (1 + 10 ** ((mmrB - mmrA) / 400));
}

export function drawerDeltas(mmrA, mmrB, winner) {
  const sa = winner === "A" ? 1 : winner === "B" ? 0 : 0.5;
  return {
    dA: Math.round(K * (sa - expectedScore(mmrA, mmrB))),
    dB: Math.round(K * (1 - sa - expectedScore(mmrB, mmrA))),
  };
}

export function pickWinner(scoreA, scoreB) {
  if (Math.abs(scoreA - scoreB) < TIE_EPS) return "tie";
  return scoreA > scoreB ? "A" : "B";
}

export function matchScores(ratings) {
  if (!ratings.length) return { scoreA: null, scoreB: null, winner: "unrated" };
  const n = ratings.length;
  const scoreA = +(ratings.reduce((sum, rating) => sum + rating.scoreA, 0) / n).toFixed(2);
  const scoreB = +(ratings.reduce((sum, rating) => sum + rating.scoreB, 0) / n).toFixed(2);
  return { scoreA, scoreB, winner: pickWinner(scoreA, scoreB) };
}

export function criticAccuracy(rating, final) {
  const err = +(
    (Math.abs(rating.scoreA - final.scoreA) + Math.abs(rating.scoreB - final.scoreB)) / 2
  ).toFixed(2);
  let delta = err <= 0.75 ? 10 : err <= 1.5 ? 4 : err <= 2.5 ? -4 : -12;
  const pick = pickWinner(rating.scoreA, rating.scoreB);
  const correctPick = pick === final.winner;
  delta += correctPick ? 5 : -5;
  return { err, pick, correctPick, delta };
}

export function applyMmr(current, delta) {
  return Math.max(MMR_FLOOR, Math.round(current + delta));
}

export function isValidScore(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 10 && (value * 2) % 1 === 0;
}
