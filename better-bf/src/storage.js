// Persistence layer.
//
// Tries Anthropic's `window.storage` first (used when this app runs inside a
// Claude artifact, where localStorage isn't available). Falls back to
// browser localStorage for standalone use. Async-everywhere so swapping to
// IndexedDB or a remote backend later is a one-file change.

export const STORAGE_KEY = 'bbf:state:v1';

export const DEFAULT_STATE = {
  onboarded: false,
  profile: {
    partnerName: '',
    userName: '',
    birthday: '',
    anniversary: '',
    bio: '',
    loveLanguages: [],
    categories: {
      Food:       { loves: [], likes: [], dislikes: [] },
      Activities: { loves: [], likes: [], dislikes: [] },
      Gifts:      { loves: [], likes: [], dislikes: [] },
      Vibes:      { loves: [], likes: [], dislikes: [] },
    },
  },
  customIdeas: { big: [], biweekly: [], small: [] },
  blacklist: [],         // idea ids the user never wants suggested again
  favorites: [],         // idea ids the user ❤️'d — +20 score, so the planner picks them more
  schedule: null,        // output of generateSchedule()
  completions: {},       // keyed by schedule-item id or `sp_${eventId}` for specials
  bigChecklist: {},      // { scheduleItemId: [bool] } override per big date
  specialPlans: {},      // { eventId: { ideaId, checklist, notes, locked } }
  plannedDates: [],      // user-authored dates: { id, title, date, time, place, notes, icon }
  memories: [],
  settings: { theme: 'coral', budget: 'relaxed', smallCadence: 'light' },
};

export async function loadState() {
  try {
    if (typeof window !== 'undefined' && window.storage?.get) {
      const res = await window.storage.get(STORAGE_KEY);
      if (res?.value) return { ...DEFAULT_STATE, ...JSON.parse(res.value) };
    } else if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) return { ...DEFAULT_STATE, ...JSON.parse(raw) };
    }
  } catch (e) { /* swallow — fall through to default */ }
  return { ...DEFAULT_STATE };
}

export async function saveState(s) {
  try {
    if (typeof window !== 'undefined' && window.storage?.set) {
      await window.storage.set(STORAGE_KEY, JSON.stringify(s));
    } else if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    }
  } catch (e) {}
}

export async function deleteState() {
  try {
    if (typeof window !== 'undefined' && window.storage?.delete) {
      await window.storage.delete(STORAGE_KEY);
    } else if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch (e) {}
}
