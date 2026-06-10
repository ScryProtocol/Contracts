// How many planned dates per month — one big date is always scheduled,
// biweekly count varies. Mirrors the cadence shape so UI can render
// the same kind of picker in Onboarding / Settings.

export const DATE_FREQUENCIES = [
  { id: 'big',     label: '1 big',          emoji: '🌹', biweekly: 0, blurb: 'Just the monthly highlight' },
  { id: 'big_bw1', label: '1 big · 1 bi',   emoji: '💖', biweekly: 1, blurb: 'Big date + one biweekly' },
  { id: 'big_bw2', label: '1 big · 2 bi',   emoji: '💞', biweekly: 2, blurb: 'Big date + two biweeklies' },
];

export const DEFAULT_DATE_FREQ = 'big_bw2';

export function getDateFreq(id) {
  return DATE_FREQUENCIES.find(f => f.id === id) || DATE_FREQUENCIES[2];
}
