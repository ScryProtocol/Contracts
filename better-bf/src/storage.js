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
    partnerKind: 'girlfriend', // 'girlfriend' | 'boyfriend' | 'neutral' — drives pronouns + which idea pool gets surfaced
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
  blacklist: [],         // idea ids the user never wants suggested again
  favorites: [],         // idea ids the user ❤️'d — +20 score, so the planner picks them more
  schedule: null,        // active output of generateSchedule()
  nextSchedule: null,    // queued plan, promoted after the active plan ends
  completions: {},       // keyed by schedule-item id or `sp_${eventId}` for specials
  bigChecklist: {},      // { scheduleItemId: [bool] } override per big date
  biweeklyChecklist: {}, // { scheduleItemId: [bool] } override per biweekly date
  specialPlans: {},      // { eventId: { ideaId, checklist, notes, locked } }
  plannedDates: [],      // user-authored dates: { id, title, date, time, place, notes, icon, checklist?, links? }
  memories: [],
  settings: {
    theme: 'coral', budget: 'relaxed', smallCadence: 'light',
    dateFreq: 'big_bw2',
    aiEnabled: true,
    notifications: {
      today: true, prep: true, sunday: true,
      // Hour-of-day (0–23) each reminder fires at — user-tunable in Settings.
      todayHour: 9, prepHour: 18, sundayHour: 17,
    },
  },
};

// Fills in category keys that got added after the user's last session so the
// profile editor doesn't crash accessing an undefined category.
function migrate(s) {
  if (!s) return { ...DEFAULT_STATE };
  const merged = { ...DEFAULT_STATE, ...s };
  merged.settings = {
    ...DEFAULT_STATE.settings,
    ...(s.settings || {}),
    notifications: {
      ...DEFAULT_STATE.settings.notifications,
      ...(s.settings?.notifications || {}),
    },
  };
  if (merged.profile) {
    merged.profile = { ...DEFAULT_STATE.profile, ...merged.profile };
    merged.profile.categories = {
      ...DEFAULT_STATE.profile.categories,
      ...(merged.profile.categories || {}),
    };
  }
  return merged;
}

export async function loadState() {
  try {
    if (typeof window !== 'undefined' && window.storage?.get) {
      const res = await window.storage.get(STORAGE_KEY);
      if (res?.value) return migrate(JSON.parse(res.value));
    } else if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) return migrate(JSON.parse(raw));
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
