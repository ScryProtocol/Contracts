// Builds the 4-week plan and resolves idea ids back to full objects.
//
// The schedule anchors on:
//   - big date: next Saturday that's at least 10 days out (Sat is a good
//     "date-night" default; 10+ days gives you time to actually book things)
//   - biweekly: two Fridays, roughly 1 and 3 weeks out
//   - small: cadence-driven — 3/week (Light), 5/week (Steady), or 7/week (Daily),
//     across 4 weeks. See lib/cadence.js for the offset patterns.
//
// We pick ideas from the ranked-by-profile pool, skipping already-used ones
// so the month feels varied. Custom ideas (user-added) go into the same pool.

import { SEED_IDEAS } from '../data/ideas.js';
import { SPECIAL_IDEAS } from '../data/specialIdeas.js';
import { rankIdeas } from './scoring.js';
import { getCadence } from './cadence.js';
import { MS_DAY, dateKey, addDays, monthKey, startOfWeek } from './dates.js';

export function generateSchedule(profile, customIdeas, startDate = new Date(), blacklist = [], budget = 'unlimited', smallCadence = 'light') {
  const pool = {
    big:      [...SEED_IDEAS.big,      ...(customIdeas?.big || [])],
    biweekly: [...SEED_IDEAS.biweekly, ...(customIdeas?.biweekly || [])],
    small:    [...SEED_IDEAS.small,    ...(customIdeas?.small || [])],
  };
  const ranked = {
    big:      rankIdeas(pool.big,      profile, blacklist, { budget, scope: 'big' }),
    biweekly: rankIdeas(pool.biweekly, profile, blacklist, { budget, scope: 'biweekly' }),
    small:    rankIdeas(pool.small,    profile, blacklist, { budget, scope: 'small' }),
  };

  const mk = monthKey(startDate);

  // Big date: next Saturday that's at least 10 days out
  const today = new Date(startDate); today.setHours(0, 0, 0, 0);
  let bigDay = new Date(today);
  const daysUntilSat = (6 - today.getDay() + 7) % 7;
  bigDay = addDays(bigDay, daysUntilSat || 7);
  if ((bigDay - today) / MS_DAY < 10) bigDay = addDays(bigDay, 7);

  const big = ranked.big[0] ? {
    id: `big_${Date.now()}`,
    ideaId: ranked.big[0].id,
    date: dateKey(bigDay),
    checklist: defaultChecklist(ranked.big[0]),
  } : null;

  // Biweekly: 2 Fridays (~1 week and ~3 weeks out)
  const biweekly = [];
  const daysUntilFri = (5 - today.getDay() + 7) % 7 || 7;
  const fri1 = addDays(today, daysUntilFri);
  const fri2 = addDays(fri1, 14);
  const used = new Set([big?.ideaId].filter(Boolean));
  for (const fri of [fri1, fri2]) {
    const pick = ranked.biweekly.find(i => !used.has(i.id)) || ranked.biweekly[0];
    if (!pick) break;
    used.add(pick.id);
    biweekly.push({ id: `bw_${fri.getTime()}`, ideaId: pick.id, date: dateKey(fri) });
  }

  // Small: cadence determines days/week — Light=3, Steady=5, Daily=7.
  const small = [];
  const thisMon = startOfWeek(today);
  const cadence = getCadence(smallCadence);
  const weekdays = cadence.offsets;
  const smallUsed = new Set();
  for (let w = 0; w < 4; w++) {
    for (const off of weekdays) {
      const day = addDays(thisMon, w * 7 + off);
      if (day < today) continue;
      const pick = ranked.small.find(i => !smallUsed.has(i.id)) || ranked.small[smallUsed.size % ranked.small.length];
      if (!pick) continue;
      smallUsed.add(pick.id);
      if (smallUsed.size >= ranked.small.length) smallUsed.clear();
      small.push({ id: `sm_${day.getTime()}`, ideaId: pick.id, date: dateKey(day) });
    }
  }

  return { monthKey: mk, big, biweekly, small, generatedAt: Date.now() };
}

// Derives a prep checklist for a big date from the idea's title keywords.
// Keeps the list short but useful — just the things you'd actually forget.
export function defaultChecklist(idea) {
  const base = [
    { label: 'Block the date on your calendar', done: false },
    { label: 'Confirm with her', done: false },
  ];
  const title = idea.title.toLowerCase();
  if (title.includes('class'))                          base.push({ label: 'Book the class (2 spots)', done: false });
  if (/jazz|music|comedy/.test(title))                  base.push({ label: 'Book tickets', done: false });
  if (/dinner|italian|sushi/.test(title))               base.push({ label: 'Make dinner reservation', done: false });
  if (/cook|pasta|pizza/.test(title))                   base.push({ label: 'Shop for ingredients', done: false });
  if (/picnic|hike|road trip/.test(title))              base.push({ label: 'Pack essentials + snacks', done: false });
  if (/spa|bath/.test(title))                           base.push({ label: 'Pick up supplies', done: false });
  base.push({ label: 'Pick up flowers or small gift', done: false });
  return base;
}

// Resolve an idea id back to the full idea object by searching every pool
// (seed ideas, special ideas, and the user's custom additions).
export function ideaById(id, customIdeas) {
  const pool = [
    ...SEED_IDEAS.big, ...SEED_IDEAS.biweekly, ...SEED_IDEAS.small,
    ...SPECIAL_IDEAS.birthday, ...SPECIAL_IDEAS.anniversary,
    ...(customIdeas?.big || []), ...(customIdeas?.biweekly || []), ...(customIdeas?.small || []),
  ];
  return pool.find(i => i.id === id);
}
