// Persistence for v2. localStorage under bbf:state:v2; if a v1 state exists
// (bbf:state:v1) we import it once so upgraders keep their plan + history.

export const STORAGE_KEY = 'bbf:state:v2';
const V1_KEY = 'bbf:state:v1';

export const DEFAULT_STATE = {
  onboarded: false,
  profile: {
    partnerName: '',
    userName: '',
    partnerKind: 'girlfriend', // 'girlfriend' | 'boyfriend' | 'neutral'
    birthday: '',
    anniversary: '',
    city: '',
    bio: '',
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
  completions: {},        // keyed by schedule-item id or `sp_${eventId}`
  bigChecklist: {},       // { scheduleItemId: [bool] }
  biweeklyChecklist: {},
  specialPlans: {},       // { eventId: { ideaId, checklist, locked } }
  plannedDates: [],       // { id, title, date, time, place, notes, icon, checklist? }
  memories: [],           // { id, ts, date, title, icon, kind, note }
  settings: {
    accent: 'guava',      // see theme.js FLAVORS
    budget: 'relaxed',
    smallCadence: 'light',
    dateFreq: 'big_bw2',
  },
};

function migrate(s) {
  if (!s) return structuredClone(DEFAULT_STATE);
  const merged = { ...structuredClone(DEFAULT_STATE), ...s };
  merged.settings = { ...DEFAULT_STATE.settings, ...(s.settings || {}) };
  delete merged.settings.notifications;
  delete merged.settings.theme;
  delete merged.settings.aiEnabled;
  if (merged.profile) {
    merged.profile = { ...structuredClone(DEFAULT_STATE.profile), ...merged.profile };
    merged.profile.categories = {
      ...structuredClone(DEFAULT_STATE.profile.categories),
      ...(merged.profile.categories || {}),
    };
  }
  return merged;
}

export function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return migrate(JSON.parse(raw));
    const v1 = window.localStorage.getItem(V1_KEY);
    if (v1) return migrate(JSON.parse(v1));
  } catch (e) { /* fall through */ }
  return structuredClone(DEFAULT_STATE);
}

export function saveState(s) {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch (e) {}
}

export function deleteState() {
  try { window.localStorage.removeItem(STORAGE_KEY); } catch (e) {}
}
