// Budget tiers and cost filtering.
//
// Each tier defines per-scope spending caps (in dollars). Costs on ideas are
// display strings like "$180-220", "$40", "Free", or "Varies". We parse the
// upper bound — if it can't be parsed (e.g. "Varies"), we let the idea through
// rather than unfairly excluding it.
//
// rankIdeas in lib/scoring.js uses this to filter; generateSchedule passes
// the active tier in. If a strict budget would leave a scope with zero ideas,
// we gracefully fall back to ignoring the cap so the planner always has
// something to schedule.

export const BUDGETS = [
  { id: 'tight',     label: 'Tight',     emoji: '🪙', caps: { small: 10,  biweekly: 30,  big: 80  } },
  { id: 'moderate',  label: 'Moderate',  emoji: '💵', caps: { small: 25,  biweekly: 80,  big: 200 } },
  { id: 'relaxed',   label: 'Relaxed',   emoji: '💳', caps: { small: 50,  biweekly: 150, big: 400 } },
  { id: 'unlimited', label: 'Unlimited', emoji: '✨', caps: null /* no filter */ },
];

export const DEFAULT_BUDGET = 'relaxed';

export function getBudget(id) {
  return BUDGETS.find(b => b.id === id) || BUDGETS[2]; // fall back to relaxed
}

// Parse a display cost string into the upper-bound dollar amount.
// Returns null for things we can't interpret (e.g. "Varies") so callers can
// decide to include them anyway.
export function parseMaxCost(costStr) {
  if (!costStr) return null;
  const s = String(costStr).trim().toLowerCase();
  if (s === 'free' || s === '$0' || s === '0') return 0;
  // Ranges like "$180-220" or "180-220" — take the upper bound.
  const range = s.match(/\$?(\d+)\s*[-–]\s*\$?(\d+)/);
  if (range) return parseInt(range[2], 10);
  // Single amount like "$40" or "40".
  const single = s.match(/\$?(\d+)/);
  if (single) return parseInt(single[1], 10);
  return null; // "Varies", "Gift", etc.
}

// Does this idea fit the active budget for its scope?
// Ideas with unparseable cost are treated as a pass (don't punish vagueness).
export function fitsBudget(idea, budgetId, scope) {
  const b = getBudget(budgetId);
  if (!b.caps) return true;                // unlimited tier
  const cap = b.caps[scope];
  if (cap == null) return true;            // unknown scope (e.g. special events)
  const max = parseMaxCost(idea.cost);
  if (max == null) return true;            // "Varies" etc.
  return max <= cap;
}
