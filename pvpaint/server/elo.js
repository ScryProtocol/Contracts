export const K = 32;
export const ELO_FLOOR = 100;
const TIE_EPS = 0.005;

export function expectedScore(eloA, eloB) {
  return 1 / (1 + 10 ** ((eloB - eloA) / 400));
}

export function drawerDeltas(eloA, eloB, winner) {
  const sa = winner === "A" ? 1 : winner === "B" ? 0 : 0.5;
  return {
    dA: Math.round(K * (sa - expectedScore(eloA, eloB))),
    dB: Math.round(K * (1 - sa - expectedScore(eloB, eloA))),
  };
}

export function pickWinner(scoreA, scoreB) {
  if (Math.abs(scoreA - scoreB) < TIE_EPS) return "tie";
  return scoreA > scoreB ? "A" : "B";
}

export function matchScores(ratings) {
  if (!ratings.length) return { scoreA: null, scoreB: null, winner: "unrated" };
  const n = ratings.length;
  const scoreA = +(ratings.reduce((s, r) => s + r.scoreA, 0) / n).toFixed(2);
  const scoreB = +(ratings.reduce((s, r) => s + r.scoreB, 0) / n).toFixed(2);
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

export function applyElo(current, delta) {
  return Math.max(ELO_FLOOR, Math.round(current + delta));
}

export function isValidScore(v) {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 10 && (v * 2) % 1 === 0;
}
