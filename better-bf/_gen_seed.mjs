// Throwaway: generate a realistic seeded app state for screenshots.
import { generateSchedule } from './src/lib/schedule.js';
import { writeFileSync } from 'node:fs';

const profile = {
  partnerName: 'Mia',
  userName: 'Alex',
  partnerKind: 'girlfriend',
  birthday: '2026-06-20',
  anniversary: '2026-07-14',
  city: 'Lisbon',
  bio: 'Loves sunset walks, matcha, and cozy bookshops.',
  loveLanguages: ['Quality Time', 'Words of Affirmation', 'Acts of Service'],
  categories: {
    Food:       { loves: ['Sushi', 'Matcha', 'Ramen'], likes: ['Tapas'], dislikes: ['Olives'] },
    Activities: { loves: ['Hiking', 'Pottery'], likes: ['Museums', 'Picnics'], dislikes: [] },
    Gaming:     { loves: [], likes: ['Stardew Valley'], dislikes: [] },
    Anime:      { loves: ['Studio Ghibli'], likes: [], dislikes: [] },
    Movies:     { loves: ['Rom-coms'], likes: ['A24'], dislikes: ['Horror'] },
    Music:      { loves: ['Indie pop', 'Lo-fi'], likes: ['Jazz'], dislikes: [] },
    Places:     { loves: ['Beaches', 'Bookshops'], likes: ['Rooftops'], dislikes: [] },
    Gifts:      { loves: ['Flowers', 'Handwritten notes'], likes: ['Candles'], dislikes: [] },
    Vibes:      { loves: ['Cozy', 'Spontaneous'], likes: [], dislikes: [] },
  },
};

const schedule = generateSchedule(profile, { big: [], biweekly: [], small: [] }, new Date('2026-06-02'), [], 'relaxed', 'steady', [], 'big_bw2');

// Mark a couple of small gestures done so streaks/Home show progress.
const completions = {};
(schedule.small || []).slice(0, 3).forEach((s, i) => {
  completions[s.id] = { done: true, completedAt: Date.now() - i * 86400000 };
});

const state = {
  onboarded: true,
  profile,
  customIdeas: { big: [], biweekly: [], small: [] },
  blacklist: [],
  favorites: [],
  schedule,
  nextSchedule: null,
  completions,
  bigChecklist: {},
  biweeklyChecklist: {},
  specialPlans: {},
  plannedDates: [],
  memories: [
    { id: 'm1', text: 'She lit up at the rooftop dinner — said it was the best date in months.', date: '2026-05-24', mood: '🥰' },
    { id: 'm2', text: 'Left a note in her bag before work. Got a photo of her smiling at lunch.', date: '2026-05-19', mood: '💌' },
  ],
  settings: {
    theme: 'coral', budget: 'relaxed', smallCadence: 'steady', dateFreq: 'big_bw2', aiEnabled: true,
    notifications: { today: true, prep: true, sunday: true, todayHour: 9, prepHour: 18, sundayHour: 17 },
  },
};

writeFileSync('/tmp/bbf_seed.json', JSON.stringify(state));
console.log('big:', schedule.big?.ideaId, '| biweekly:', (schedule.biweekly||[]).length, '| small:', (schedule.small||[]).length, '| completions:', Object.keys(completions).length);
console.log('seed written to /tmp/bbf_seed.json');
