// How often small gestures get scheduled per week.
//
// Offsets are relative to Monday as day 0 (matches startOfWeek helper).
//   Mon=0, Tue=1, Wed=2, Thu=3, Fri=4, Sat=5, Sun=6
//
// generateSchedule picks one idea per offset per week. Pool recycling
// handles cases where daily × 4 weeks (28 slots) exceeds the idea pool.

export const SMALL_CADENCES = [
  { id: 'light',  label: 'Light',  emoji: '🌱', perWeek: 3, offsets: [0, 2, 5],             blurb: 'Mon, Wed, Sat' },
  { id: 'steady', label: 'Steady', emoji: '🌿', perWeek: 5, offsets: [0, 1, 2, 3, 4],       blurb: 'Every weekday' },
  { id: 'daily',  label: 'Daily',  emoji: '🌳', perWeek: 7, offsets: [0, 1, 2, 3, 4, 5, 6], blurb: 'Every day' },
];

export const DEFAULT_CADENCE = 'light';

export function getCadence(id) {
  return SMALL_CADENCES.find(c => c.id === id) || SMALL_CADENCES[0];
}
