// Persistence for v3. localStorage under a new key; if a v2 (or v1) state
// exists and no v3 state does, we import it so existing users keep their
// plan, points, and profile.

import { INKS, PALETTES } from './theme.js';

export const STORAGE_KEY = 'bbf:state:v3';
const OLD_KEYS = ['bbf:state:v2', 'bbf:state:v1'];

export const DEFAULT_STATE = {
  onboarded: false,
  profile: {
    partnerName: '',
    userName: '',
    partnerKind: 'girlfriend', // 'girlfriend' | 'boyfriend' | 'neutral'
    birthday: '',
    anniversary: '',
    city: '',
    bio: '',               // freeform "about them" — the AI planner reads this

    loveLanguages: [],
    categories: {
      Food:       { loves: [], likes: [], dislikes: [] },
      Activities: { loves: [], likes: [], dislikes: [] },
      Gaming:     { loves: [], likes: [], dislikes: [] },
      Anime:      { loves: [], likes: [], dislikes: [] },
      Movies:     { loves: [], likes: [], dislikes: [] },
      Music:      { loves: [], likes: [], dislikes: [] },
      Places:     { loves: [], likes: [], dislikes: [] },
      Gifts:      { loves: [], likes: [], dislikes: [] },
      Vibes:      { loves: [], likes: [], dislikes: [] },
    },
  },
  customIdeas: { big: [], biweekly: [], small: [] },
  blacklist: [],
  favorites: [],
  schedule: null,
  nextSchedule: null,
  completions: {},       // { itemId: { done, at } } — sp_${eventId} for specials
  specialPlans: {},      // { eventId: { ideaId, checklist, notes } }
  plannedDates: [],      // { id, title, date, time, place, notes, icon, checklist }
  memories: [],          // { id, date, title, note, icon }
  settings: {
    accent: 'plum',      // ink flavor — see theme.js INKS
    palette: 'gumdrop',  // candy set — see theme.js PALETTES
    budget: 'relaxed',
    smallCadence: 'light',
    dateFreq: 'big_bw2',
  },
};

function migrate(s) {
  if (!s) return structuredClone(DEFAULT_STATE);
  const d = structuredClone(DEFAULT_STATE);
  const merged = { ...d, ...s };
  merged.settings = { ...d.settings, ...(s.settings || {}) };
  // v1/v2 accents (raspberry, mint…) aren't ink flavors — fall back to plum.
  if (!INKS.some(i => i.id === merged.settings.accent)) merged.settings.accent = 'plum';
  if (!PALETTES.some(p => p.id === merged.settings.palette)) merged.settings.palette = 'gumdrop';
  merged.profile = { ...d.profile, ...(s.profile || {}) };
  merged.profile.categories = { ...d.profile.categories, ...(s.profile?.categories || {}) };
  return merged;
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return migrate(JSON.parse(raw));
    for (const key of OLD_KEYS) {
      const old = localStorage.getItem(key);
      if (old) return migrate(JSON.parse(old));
    }
  } catch (e) { /* fall through */ }
  return structuredClone(DEFAULT_STATE);
}

export function saveState(s) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch (e) {}
}

export function deleteState() {
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
}
