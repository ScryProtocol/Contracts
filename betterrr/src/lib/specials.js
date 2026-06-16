// Date math and formatting for birthdays + anniversaries.
//
// Users enter these as full ISO dates ('1995-08-03') but we only care about
// the month and day — we roll forward to compute the next occurrence, which
// gives us a clean countdown. Year-over-year we can derive ages / anniversary
// milestones.

import { MS_DAY, parseDate } from './dates.js';
import { pronouns } from './pronouns.js';

// Returns a Date for the next occurrence of the given ISO date's MM-DD.
// Returns null for empty / unparseable input.
export function nextOccurrenceOf(isoDateStr, from = new Date()) {
  if (!isoDateStr) return null;
  const src = parseDate(isoDateStr);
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
  const src = parseDate(isoDateStr);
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
export function getUpcomingSpecials(profile, from = new Date()) {
  const items = [];
  const bday = nextOccurrenceOf(profile?.birthday, from);
  if (bday) items.push({
    kind: 'birthday', date: bday,
    daysUntil: daysUntil(bday, from),
    years: yearsOnNext(profile.birthday, bday),
    id: `bday_${bday.getFullYear()}`,
  });
  const anv = nextOccurrenceOf(profile?.anniversary, from);
  if (anv) items.push({
    kind: 'anniversary', date: anv,
    daysUntil: daysUntil(anv, from),
    years: yearsOnNext(profile.anniversary, anv),
    id: `anv_${anv.getFullYear()}`,
  });
  // Valentine's — Feb 14 every year. Reuse the same month-day rollover helper.
  const val = nextOccurrenceOf('2000-02-14', from);
  if (val) items.push({
    kind: 'valentines', date: val,
    daysUntil: daysUntil(val, from),
    years: null,
    id: `val_${val.getFullYear()}`,
  });
  items.sort((a, b) => a.daysUntil - b.daysUntil);
  return items;
}

export function specialLabel(evt, partnerName, profile) {
  const p = pronouns(profile);
  const name = partnerName || p.obj;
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

// Generates a prep checklist tailored to the special-event idea. Pulls from
// both title and tags so the items are specific (hotel, cake, letter, etc.)
// rather than generic reminders. If the idea ships a hand-authored
// `checklist` (array of strings), use that instead of inferring from tags.
export function specialPrepChecklist(idea, evt, profile) {
  const p = pronouns(profile);
  if (Array.isArray(idea?.checklist) && idea.checklist.length > 0) {
    return idea.checklist.map(label => ({ label, done: false }));
  }
  const t = (idea?.title || '').toLowerCase();
  const tags = (idea?.tags || []).map(x => x.toLowerCase());
  const has = (re) => re.test(t) || tags.some(tag => re.test(tag));
  const items = [];

  if (has(/\btrip\b|\bweekend\b|\bgetaway\b|\bb&b\b|\bovernight\b|\binn\b|\bcabin\b|\bglamping\b/)) {
    items.push('Book the hotel / inn');
    items.push('Plan transport and packing');
  }
  if (has(/restaurant|\bdinner\b|\bchef\b|omakase|tasting menu|rooftop|trattoria|\bsushi\b/))
    items.push('Make the reservation (and reconfirm a week out)');
  if (has(/concert|\bshow\b|\btheater\b|\bopera\b|artist|comedy|musical|ballet/))
    items.push('Buy tickets — check the seating');
  if (has(/workshop|\bclass\b|lesson|ceramic|pottery|cooking class/))
    items.push('Book the class (2 spots, pay deposit)');
  if (has(/scavenger|memory|letter|\bnote\b|\bbook\b|journal|photo album/))
    items.push('Write / prep the notes or mementos');
  if (has(/jewelry|necklace|commission|\bart\b|perfume|\bgift\b|custom/))
    items.push('Order / pick up the gift');
  if (has(/\bflower\b|flowers|peonies|tulips|roses|bouquet/))
    items.push('Order fresh flowers for day-of');
  if (has(/\bspa\b|massage/))
    items.push('Book spa or treatments');
  if (has(/picnic|\bhike\b|hiking|\bbeach\b|outdoors/))
    items.push('Check the forecast; pack the kit');
  if (has(/\bcook\b|\bbake\b|dinner at home/)) {
    items.push('Shop for ingredients ahead of time');
    items.push('Prep what you can the day before');
  }

  if (evt.kind === 'birthday') items.push('Order the cake');
  if (evt.kind === 'anniversary' && !has(/letter|note|photo/))
    items.push(`Write ${p.obj} a note about the year`);

  // Always-useful closers
  const d = idea?.prepDays || 14;
  items.push(`Start prep ~${d} days before`);
  items.push('Block the date on your calendar');

  // Fallback in case the idea matched nothing specific
  if (items.length <= 2) {
    items.unshift('Pick the exact spot and time');
    items.unshift('Clear the evening — no other plans');
  }

  return items.map(label => ({ label, done: false }));
}
