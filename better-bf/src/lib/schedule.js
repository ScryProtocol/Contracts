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

import { SEED_IDEAS, MASC_IDEAS, NEUTRAL_IDEAS, MASC_IDEAS_EXTRA, ideasFor } from '../data/ideas.js';
import { LIKE_GESTURES, LIKE_DATES } from '../data/likeGestures.js';
import { SPECIAL_IDEAS } from '../data/specialIdeas.js';
import { rankIdeas } from './scoring.js';
import { getCadence } from './cadence.js';
import { getDateFreq } from './dateFreq.js';
import { pronouns } from './pronouns.js';
import { MS_DAY, dateKey, addDays, monthKey, startOfWeek, parseDate } from './dates.js';

const NEXT_PLAN_THRESHOLD_DAYS = 14;

function normalizeDay(d) {
  const day = typeof d === 'string' ? parseDate(d) : new Date(d);
  day.setHours(0, 0, 0, 0);
  return day;
}

function scheduleDates(schedule) {
  const dates = [];
  if (schedule?.big?.date) dates.push(schedule.big.date);
  schedule?.biweekly?.forEach(item => item?.date && dates.push(item.date));
  schedule?.small?.forEach(item => item?.date && dates.push(item.date));
  return dates
    .map(date => normalizeDay(date))
    .filter(date => !Number.isNaN(date.getTime()));
}

export function getScheduleFirstDate(schedule) {
  const dates = scheduleDates(schedule);
  if (dates.length === 0) return null;
  return new Date(Math.min(...dates.map(date => date.getTime())));
}

export function getScheduleLastDate(schedule) {
  const dates = scheduleDates(schedule);
  if (dates.length === 0) return null;
  return new Date(Math.max(...dates.map(date => date.getTime())));
}

export function getScheduleDaysRemaining(schedule, from = new Date()) {
  const last = getScheduleLastDate(schedule);
  if (!last) return null;
  const today = normalizeDay(from);
  return Math.round((last - today) / MS_DAY);
}

export function canQueueNextSchedule(schedule, from = new Date()) {
  const daysRemaining = getScheduleDaysRemaining(schedule, from);
  return daysRemaining == null || daysRemaining < NEXT_PLAN_THRESHOLD_DAYS;
}

export function isScheduleExpired(schedule, from = new Date()) {
  const daysRemaining = getScheduleDaysRemaining(schedule, from);
  return daysRemaining != null && daysRemaining < 0;
}

export function getNextScheduleStartDate(schedule, from = new Date()) {
  const today = normalizeDay(from);
  const last = getScheduleLastDate(schedule);
  if (!last || last < today) return today;
  return addDays(last, 1);
}

export function generateSchedule(profile, customIdeas, startDate = new Date(), blacklist = [], budget = 'unlimited', smallCadence = 'light', favorites = [], dateFreq = 'big_bw2') {
  const base = ideasFor(profile?.partnerKind);
  const pool = {
    big:      [...base.big,      ...(customIdeas?.big || [])],
    biweekly: [...base.biweekly, ...(customIdeas?.biweekly || [])],
    small:    [...base.small,    ...(customIdeas?.small || [])],
  };
  const ranked = {
    big:      rankIdeas(pool.big,      profile, blacklist, { budget, scope: 'big',      favorites }),
    biweekly: rankIdeas(pool.biweekly, profile, blacklist, { budget, scope: 'biweekly', favorites }),
    small:    rankIdeas(pool.small,    profile, blacklist, { budget, scope: 'small',    favorites }),
  };

  const mk = monthKey(startDate);

  // Big date: next Saturday that's at least 10 days out
  const today = new Date(startDate); today.setHours(0, 0, 0, 0);
  let bigDay = new Date(today);
  const daysUntilSat = (6 - today.getDay() + 7) % 7;
  bigDay = addDays(bigDay, daysUntilSat || 7);
  if ((bigDay - today) / MS_DAY < 10) bigDay = addDays(bigDay, 7);

  const bigPick = pickScoredRandom(ranked.big, new Set());
  const big = bigPick ? {
    id: `big_${Date.now()}`,
    ideaId: bigPick.id,
    date: dateKey(bigDay),
    checklist: defaultChecklist(bigPick, profile),
  } : null;

  // Biweekly: up to 2 Fridays (~1 week and ~3 weeks out), driven by dateFreq
  const biweekly = [];
  const bwCount = getDateFreq(dateFreq).biweekly;
  const daysUntilFri = (5 - today.getDay() + 7) % 7 || 7;
  const fri1 = addDays(today, daysUntilFri);
  const fri2 = addDays(fri1, 14);
  const used = new Set([big?.ideaId].filter(Boolean));
  for (const fri of [fri1, fri2].slice(0, bwCount)) {
    const pick = pickScoredRandom(ranked.biweekly, used);
    if (!pick) break;
    used.add(pick.id);
    biweekly.push({
      id: `bw_${fri.getTime()}`,
      ideaId: pick.id,
      date: dateKey(fri),
      checklist: defaultChecklist(pick, profile),
    });
  }

  // Small: cadence determines days/week — Light=3, Steady=5, Daily=7.
  const small = [];
  const thisMon = startOfWeek(today);
  const cadence = getCadence(smallCadence);
  const weekdays = cadence.offsets;
  let smallUsed = new Set();
  for (let w = 0; w < 4; w++) {
    for (const off of weekdays) {
      const day = addDays(thisMon, w * 7 + off);
      if (day < today) continue;
      let pick = pickScoredRandom(ranked.small, smallUsed);
      if (!pick) { smallUsed = new Set(); pick = pickScoredRandom(ranked.small, smallUsed); }
      if (!pick) continue;
      smallUsed.add(pick.id);
      small.push({ id: `sm_${day.getTime()}`, ideaId: pick.id, date: dateKey(day) });
    }
  }

  return { monthKey: mk, big, biweekly, small, generatedAt: Date.now() };
}

// Weighted random pick: higher-scored ideas (favorites, strong profile matches)
// get picked more often, but not overwhelmingly. Weight = score + 1 so a
// favorited idea (+20) is ~21× more likely than an unmatched one (+0), and a
// strong profile match (+6) is ~7× more likely. Gentle enough that the plan
// still feels varied across regenerations.
function pickScoredRandom(ranked, used) {
  const matched = ranked.filter(i => !used.has(i.id) && i._score > 0);
  if (matched.length > 0) return weightedPick(matched);
  const anyUnused = ranked.filter(i => !used.has(i.id));
  if (anyUnused.length > 0) return anyUnused[Math.floor(Math.random() * anyUnused.length)];
  return null;
}

function weightedPick(items) {
  const weights = items.map(i => i._score > 0 ? i._score + 1 : 0);
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return items[Math.floor(Math.random() * items.length)];
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

// Derives a prep checklist tailored to the specific idea — matches against
// both the title and the tag pool so items reflect what the idea actually
// requires (book the class vs. shop ingredients vs. pack a blanket), not
// just generic "confirm with her" filler. If the idea ships a hand-authored
// `checklist` (array of strings), use that instead of inferring from tags.
export function defaultChecklist(idea, profile = null) {
  const p = pronouns(profile);
  if (Array.isArray(idea?.checklist) && idea.checklist.length > 0) {
    return idea.checklist.map(label => ({ label, done: false }));
  }
  const t = (idea?.title || '').toLowerCase();
  const tags = (idea?.tags || []).map(x => x.toLowerCase());
  const has = (re) => re.test(t) || tags.some(tag => re.test(tag));
  // Is this idea happening at home? Judge from the title — tags like
  // "quiet nights in" and "cooking together" can be profile-match signals
  // rather than activity-location markers.
  const atHome =
    /\bat home\b|homemade|\bnight in\b|\bdiy\b|\bin bed\b|takeout|brunch-in|pizza night|pancake/.test(t)
    || tags.includes('takeout')
    || tags.includes('homemade pizza');
  // Is the activity itself a cooking activity?
  const cookIdea =
    /\bcook\b|\bbake\b|homemade|cook-off|brunch-in|pancake|pizza night|\bjam\b|shortcake|dumpling-making|cooking class|sourdough/.test(t)
    || (tags.includes('cook') && /make|cook|bake|prep/.test(t))
    || tags.includes('homemade pizza');
  const items = [];

  // Venue / booking tasks
  if (has(/workshop|\bclass\b|lesson|paint[- ]your[- ]own|pottery|ceramic|candle[- ]making|arrangement|dumpling-making|sourdough|cooking class|tea ceremony|perfume|framing/))
    items.push('Book the class — pay the deposit, confirm 2 spots');
  if (!atHome && has(/jazz|concert|\btheater\b|opera|comedy|improv|karaoke|musical|bollywood|live music|\bshow\b/))
    items.push('Buy the tickets (check the seating)');
  if (!atHome && has(/omakase|tasting menu|trattoria|sushi|thali|ramen|taqueria|rooftop dinner|\bdinner\b|\bbrunch\b|\blunch\b/))
    items.push('Make the reservation');
  if (has(/\bspa\b|massage/))
    items.push('Book the spa passes');
  if (has(/\bweekend\b|\bovernight\b|\bglamping\b|\bb&b\b|\binn\b|\bcabin\b|\bgetaway\b|\broad trip\b|\bday trip\b/)) {
    items.push('Book the place to stay');
    items.push('Plan the drive + a playlist');
    items.push('Pack the overnight bag');
  }
  if (has(/winery|vineyard|\bfarm\b|u[- ]pick|\bberry\b|berries|flower farm|farmer's market|\bmarket\b/))
    items.push('Check hours and directions before heading out');
  if (has(/museum|gallery|observatory|botanical|exhibit/))
    items.push('Check hours / book timed-entry tickets');

  // Active day prep
  if (has(/\bhike\b|hiking|kayak|snorkel|\bbike\b|horseback|\byoga\b|\btrail\b|\bsunrise\b|outdoors/))
    items.push('Check the weather and dress for it');
  if (has(/picnic|\bhike\b|hiking|\bbeach\b|snorkel|stargaz|kayak/))
    items.push('Pack blanket, water, and snacks');
  if (has(/\broad trip\b|long drive|\bday trip\b/))
    items.push('Fill the tank, grab road snacks');

  // Cooking / at-home — only when the idea actually involves cooking, not
  // just when a tag like "pasta" appears as a preference signal
  if (cookIdea) {
    items.push('Shop for ingredients the day before');
    items.push('Do the prep chopping ahead of time');
  }

  // Atmosphere & drinks
  if (has(/\bwine\b|cocktail|mezcal|\bsake\b|margarita/))
    items.push(`Pick up a bottle ${p.subj}'ll like`);
  if (has(/cheese plates|\bcheese\b|charcuterie/))
    items.push('Build the cheese / charcuterie board');
  if (has(/\bcandle\b|candlelit|vinyl|board game|\bmovie\b|quiet nights in|\bbath\b|puzzle/))
    items.push('Set the mood — playlist, lights, phones away');

  // Flowers or gift
  if (has(/\bflower\b|flowers|peonies|tulips|roses|bouquet/))
    items.push('Grab fresh flowers on the way');
  else if (has(/\bgift\b|perfume|commission|jewelry|silk|art print/))
    items.push('Pick up the gift and write a note');

  // Fallback if the idea didn't match anything concrete
  if (items.length === 0) {
    items.push('Pick the exact spot and time');
    items.push('Clear the evening — no other plans');
    items.push(`Grab something small ${p.subj}'ll love on the way`);
  }

  return items.map(label => ({ label, done: false }));
}

// Builds a 4-week schedule straight from pre-chosen ideas (produced by the AI
// planner). Unlike generateSchedule, there's no ranking — the caller picked
// the exact big/biweekly/small ideas and we just place them on the calendar
// using the same anchoring rules.
export function buildScheduleFromPicks({ bigIdea, biweeklyIdeas, smallIdeas, smallCadence = 'light', dateFreq = 'big_bw2', startDate = new Date(), profile = null }) {
  const mk = monthKey(startDate);
  const today = new Date(startDate); today.setHours(0, 0, 0, 0);

  let bigDay = new Date(today);
  const daysUntilSat = (6 - today.getDay() + 7) % 7;
  bigDay = addDays(bigDay, daysUntilSat || 7);
  if ((bigDay - today) / MS_DAY < 10) bigDay = addDays(bigDay, 7);

  const big = bigIdea ? {
    id: `big_${Date.now()}`,
    ideaId: bigIdea.id,
    date: dateKey(bigDay),
    checklist: defaultChecklist(bigIdea, profile),
  } : null;

  const biweekly = [];
  const bwCount = getDateFreq(dateFreq).biweekly;
  const daysUntilFri = (5 - today.getDay() + 7) % 7 || 7;
  const fri1 = addDays(today, daysUntilFri);
  const fri2 = addDays(fri1, 14);
  const friDates = [fri1, fri2];
  biweeklyIdeas.slice(0, bwCount).forEach((idea, i) => {
    if (!idea) return;
    biweekly.push({
      id: `bw_${friDates[i].getTime()}`,
      ideaId: idea.id,
      date: dateKey(friDates[i]),
      checklist: defaultChecklist(idea, profile),
    });
  });

  const small = [];
  const thisMon = startOfWeek(today);
  const cadence = getCadence(smallCadence);
  const offsets = cadence.offsets;
  let idx = 0;
  for (let w = 0; w < 4; w++) {
    for (const off of offsets) {
      const day = addDays(thisMon, w * 7 + off);
      if (day < today) continue;
      const idea = smallIdeas[idx % smallIdeas.length];
      if (!idea) continue;
      small.push({ id: `sm_${day.getTime()}`, ideaId: idea.id, date: dateKey(day) });
      idx++;
    }
  }

  return { monthKey: mk, big, biweekly, small, generatedAt: Date.now() };
}

// Resolve an idea id back to the full idea object by searching every pool
// (seed ideas, special ideas, and the user's custom additions).
export function ideaById(id, customIdeas) {
  const pool = [
    ...SEED_IDEAS.big, ...SEED_IDEAS.biweekly, ...SEED_IDEAS.small,
    ...MASC_IDEAS.big, ...MASC_IDEAS.biweekly, ...MASC_IDEAS.small,
    ...MASC_IDEAS_EXTRA.big, ...MASC_IDEAS_EXTRA.biweekly, ...MASC_IDEAS_EXTRA.small,
    ...NEUTRAL_IDEAS.big, ...NEUTRAL_IDEAS.biweekly, ...NEUTRAL_IDEAS.small,
    ...LIKE_GESTURES.neutral, ...LIKE_GESTURES.fem, ...LIKE_GESTURES.masc,
    ...LIKE_DATES.big.neutral, ...LIKE_DATES.big.fem, ...LIKE_DATES.big.masc,
    ...LIKE_DATES.biweekly.neutral, ...LIKE_DATES.biweekly.fem, ...LIKE_DATES.biweekly.masc,
    ...SPECIAL_IDEAS.birthday, ...SPECIAL_IDEAS.anniversary,
    ...(SPECIAL_IDEAS.birthdayMasc || []), ...(SPECIAL_IDEAS.anniversaryMasc || []),
    ...(SPECIAL_IDEAS.valentines || []), ...(SPECIAL_IDEAS.valentinesMasc || []),
    ...(customIdeas?.big || []), ...(customIdeas?.biweekly || []), ...(customIdeas?.small || []),
  ];
  return pool.find(i => i.id === id);
}
