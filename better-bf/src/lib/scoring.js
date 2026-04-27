// Scoring logic that ranks ideas against a partner profile.
//
// Tag matching is deliberately fuzzy (substring, both directions) so that
// "Italian pasta" in her loves matches the "italian" tag on an idea, and vice
// versa. Love-language matches count double-ish, dislikes are penalized hard
// so they reliably bury things she hates.

import { fitsBudget } from './budget.js';

export function flattenProfile(profile) {
  const loves = [], likes = [], dislikes = [];
  if (!profile?.categories) return { loves, likes, dislikes };
  Object.values(profile.categories).forEach(c => {
    loves.push(...(c.loves || []));
    likes.push(...(c.likes || []));
    dislikes.push(...(c.dislikes || []));
  });
  return { loves, likes, dislikes };
}

export function matchCount(tags, list) {
  let n = 0;
  for (const l of list) {
    const lowL = l.toLowerCase();
    for (const t of tags) {
      const lowT = t.toLowerCase();
      if (lowL.includes(lowT) || lowT.includes(lowL)) { n++; break; }
    }
  }
  return n;
}

export function scoreIdea(idea, profile, favorites = []) {
  const { loves, likes, dislikes } = flattenProfile(profile);
  const ll = profile.loveLanguages || [];
  let score = 0;
  score += matchCount(idea.tags, loves) * 3;
  score += matchCount(idea.tags, likes) * 1;
  score -= matchCount(idea.tags, dislikes) * 5;
  score += matchCount(idea.tags, ll) * 2;
  if (favorites.includes(idea.id)) score += 20;
  // Surface audience-coded ideas ahead of pure unisex picks when the
  // partner kind matches. Without this the planner draws mostly from the
  // larger unisex SEED pool and users see generic copy instead of the
  // gender-coded picks that fit their relationship best.
  if (profile?.partnerKind === 'boyfriend'  && idea.audience === 'masc') score += 4;
  if (profile?.partnerKind === 'girlfriend' && idea.audience === 'fem')  score += 4;
  return score;
}

// Returns ideas with score >= 0 (blacklisted filtered out), sorted descending.
// Ties are randomized so the plan doesn't feel too deterministic.
//
// If `opts.budget` + `opts.scope` are provided, ideas exceeding the budget
// cap get filtered out — with a graceful fallback: if filtering leaves
// nothing at all, we return the unfiltered ranking so the planner still has
// something to schedule (better a pricey idea than no idea).
export function rankIdeas(ideas, profile, blacklist = [], opts = {}) {
  const bl = new Set(blacklist);
  const favs = opts.favorites || [];
  const scored = ideas
    .filter(i => !bl.has(i.id))
    .map(i => ({ ...i, _score: scoreIdea(i, profile, favs) }))
    .filter(i => i._score >= 0)
    .sort((a, b) => b._score - a._score || (Math.random() - 0.5));

  if (!opts.budget || !opts.scope) return scored;

  const inBudget = scored.filter(i => fitsBudget(i, opts.budget, opts.scope));
  return inBudget.length > 0 ? inBudget : scored;
}
