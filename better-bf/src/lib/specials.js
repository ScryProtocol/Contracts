// Date math and formatting for birthdays + anniversaries.
//
// Users enter these as full ISO dates ('1995-08-03') but we only care about
// the month and day — we roll forward to compute the next occurrence, which
// gives us a clean countdown. Year-over-year we can derive ages / anniversary
// milestones.

import { MS_DAY } from './dates.js';

// Returns a Date for the next occurrence of the given ISO date's MM-DD.
// Returns null for empty / unparseable input.
export function nextOccurrenceOf(isoDateStr, from = new Date()) {
  if (!isoDateStr) return null;
  const src = new Date(isoDateStr);
  if (isNaN(src.getTime())) return null;
  const base = new Date(from); base.setHours(0, 0, 0, 0);
  const candidate = new Date(base.getFullYear(), src.getMonth(), src.getDate());
  if (candidate < base) candidate.setFullYear(base.getFullYear() + 1);
  return candidate;
}

export function daysUntil(d, from = new Date()) {
  if (!d) return null;
  const a = new Date(from); a.setHours(0, 0, 0, 0);
  const b = new Date(d); b.setHours(0, 0, 0, 0);
  return Math.round((b - a) / MS_DAY);
}

// How many years from the original date to the next occurrence
// (so a 1995 birthday celebrated in 2026 returns 31).
export function yearsOnNext(isoDateStr, nextOccur) {
  if (!isoDateStr || !nextOccur) return null;
  const src = new Date(isoDateStr);
  if (isNaN(src.getTime())) return null;
  const diff = nextOccur.getFullYear() - src.getFullYear();
  return diff >= 0 ? diff : null;
}

export function ordinal(n) {
  if (n == null) return '';
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);
}

// Returns special events sorted by days until. Valentine's Day is always
// included (no profile data required — Feb 14 is Feb 14). Birthday /
// anniversary are only added if the user provided those dates.
export function getUpcomingSpecials(profile) {
  const items = [];
  const bday = nextOccurrenceOf(profile?.birthday);
  if (bday) items.push({
    kind: 'birthday', date: bday,
    daysUntil: daysUntil(bday),
    years: yearsOnNext(profile.birthday, bday),
    id: `bday_${bday.getFullYear()}`,
  });
  const anv = nextOccurrenceOf(profile?.anniversary);
  if (anv) items.push({
    kind: 'anniversary', date: anv,
    daysUntil: daysUntil(anv),
    years: yearsOnNext(profile.anniversary, anv),
    id: `anv_${anv.getFullYear()}`,
  });
  // Valentine's — Feb 14 every year. Reuse the same month-day rollover helper.
  const val = nextOccurrenceOf('2000-02-14');
  if (val) items.push({
    kind: 'valentines', date: val,
    daysUntil: daysUntil(val),
    years: null,
    id: `val_${val.getFullYear()}`,
  });
  items.sort((a, b) => a.daysUntil - b.daysUntil);
  return items;
}

export function specialLabel(evt, partnerName) {
  const name = partnerName || 'her';
  if (evt.kind === 'birthday') {
    if (evt.years && evt.years > 0) return `${name}'s ${ordinal(evt.years)} birthday`;
    return `${name}'s birthday`;
  }
  if (evt.kind === 'valentines') return "Valentine's Day";
  if (evt.years && evt.years > 0) return `${ordinal(evt.years)} anniversary`;
  return 'Anniversary';
}

export function specialCompletionId(eventId) {
  return eventId ? `sp_${eventId}` : '';
}

// Generates a prep checklist from the idea's title keywords. This is a
// heuristic — if the idea mentions a hotel, remind to book it, etc.
export function specialPrepChecklist(idea, evt) {
  const base = [
    { label: 'Block the date; don\'t schedule anything else', done: false },
    { label: 'Pick the main idea (you\'re here)', done: false },
  ];
  const t = (idea?.title || '').toLowerCase();
  const d = idea?.prepDays || 14;

  if (/trip|weekend|getaway|b&b|overnight|inn/.test(t)) {
    base.push({ label: 'Book the hotel / inn', done: false });
    base.push({ label: 'Plan transport', done: false });
  }
  if (/restaurant|dinner|chef|omakase/.test(t))           base.push({ label: 'Make the reservation', done: false });
  if (/concert|show|theater|artist/.test(t))              base.push({ label: 'Buy tickets (check seating)', done: false });
  if (/scavenger|memory|letter|note|book/.test(t))        base.push({ label: 'Write / prep the notes', done: false });
  if (/jewelry|gift|necklace|commission|art/.test(t))     base.push({ label: 'Order / pick up the gift', done: false });
  if (evt.kind === 'birthday')                            base.push({ label: 'Order the cake', done: false });

  base.push({ label: 'Confirm day-of timing with her (or keep it a surprise)', done: false });
  base.push({ label: `Plan to start prep ~${d} days before`, done: false });
  return base;
}
