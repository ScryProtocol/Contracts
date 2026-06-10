// Streak + points logic. Points are earned by completing scheduled items;
// levels are named tiers derived from total points.

import { dateKey, addDays, startOfWeek, parseDate } from './dates.js';

export const POINTS = {
  big: 300,
  biweekly: 100,
  small: 20,
  special: 500,
};

// Consecutive weeks (ending this week) where at least one small gesture
// was completed. Walks backward from today's week.
export function computeStreakWeeks(state) {
  if (!state.schedule) return 0;

  const byWeek = {};
  state.schedule.small?.forEach(item => {
    if (state.completions[item.id]?.done) {
      const wk = dateKey(startOfWeek(parseDate(item.date)));
      byWeek[wk] = (byWeek[wk] || 0) + 1;
    }
  });

  const now = new Date();
  let weeks = 0;
  let cursor = startOfWeek(now);

  while (true) {
    const key = dateKey(cursor);
    if (byWeek[key] > 0) {
      weeks++;
      cursor = addDays(cursor, -7);
    } else if (key === dateKey(startOfWeek(now)) && weeks === 0) {
      // current week hasn't started; check last week instead of breaking
      cursor = addDays(cursor, -7);
      if (byWeek[dateKey(cursor)] > 0) continue;
      else break;
    } else {
      break;
    }
    if (weeks > 52) break; // safety cap
  }
  return weeks;
}

export function computePoints(state) {
  let pts = 0;
  Object.entries(state.completions || {}).forEach(([id, c]) => {
    if (!c.done) return;
    if (id.startsWith('big_'))      pts += POINTS.big;
    else if (id.startsWith('bw_'))  pts += POINTS.biweekly;
    else if (id.startsWith('sm_'))  pts += POINTS.small;
    else if (id.startsWith('sp_'))  pts += POINTS.special;
  });
  return pts;
}

export const LEVELS = [
  { pts: 0,    name: 'Starter',    emoji: '🌱' },
  { pts: 300,  name: 'Thoughtful', emoji: '☕' },
  { pts: 800,  name: 'Attentive',  emoji: '💘' },
  { pts: 1600, name: 'Devoted',    emoji: '🌹' },
  { pts: 3000, name: 'Legendary',  emoji: '🔥' },
  { pts: 5000, name: 'Iconic',     emoji: '👑' },
];

export function getLevel(pts) {
  let lvl = LEVELS[0], next = LEVELS[1], idx = 0;
  for (let i = 0; i < LEVELS.length; i++) {
    if (pts >= LEVELS[i].pts) {
      lvl = LEVELS[i];
      idx = i;
      next = LEVELS[i + 1] || LEVELS[i];
    }
  }
  return {
    lvl, next, idx,
    pct: next.pts > lvl.pts ? (pts - lvl.pts) / (next.pts - lvl.pts) : 1,
  };
}
