// Local notification scheduling.
//
// Three reminder types:
//   1. "Today" — every morning that has a scheduled item, ping with what's on
//   2. "Day before" — the evening before a big/biweekly date, ping if its
//      prep checklist isn't fully ticked
//   3. "Sunday" — Sunday afternoon, ping if fewer than 2 small gestures were
//      completed this week
//
// We re-sync on every state change: cancel previously-scheduled notifications
// and rebuild from the current schedule + completion state. That way, when
// the user finishes a checklist or logs a gesture, related reminders go away
// without waiting for the trigger.

import { registerPlugin } from '@capacitor/core';
import { isNativeShell } from './platform.js';
import { dateKey, parseDate, addDays, startOfWeek } from './dates.js';
import { ideaById } from './schedule.js';

const NativeNotifications = registerPlugin('BetterBfNotifications');

// Fallbacks if a user's stored settings predate the per-time picker.
const DEFAULT_TODAY_HOUR = 9;
const DEFAULT_PREP_HOUR = 18;
const DEFAULT_SUNDAY_HOUR = 17;

function clampHour(h, fallback) {
  const n = Number(h);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(23, Math.max(0, Math.floor(n)));
}

// 32-bit positive ints, partitioned by purpose so collisions can't cross
// notification types.
const ID_SUNDAY = 1;
const ID_TODAY_BASE   = 100_000_000;
const ID_PREP_BASE    = 200_000_000;

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) | 0;
  return Math.abs(h) % 50_000_000;
}

function ideaTitle(state, ideaId) {
  if (!ideaId) return 'a date';
  // ideaById covers seed + masc + special + custom ideas in one place,
  // so notifications resolve titles for bf-mode picks too.
  return ideaById(ideaId, state.customIdeas)?.title || 'a date';
}

function checklistItemDone(item) {
  if (item && typeof item === 'object') return !!item.done;
  return !!item;
}

function isFullyChecked(state, item, kind) {
  const overrideKey = kind === 'big' ? 'bigChecklist' : 'biweeklyChecklist';
  const override = state[overrideKey]?.[item.id];
  if (Array.isArray(override) && override.length > 0) return override.every(checklistItemDone);
  if (Array.isArray(item.checklist) && item.checklist.length > 0) {
    return item.checklist.every(checklistItemDone);
  }
  return false;
}

function smallsDoneThisWeek(state) {
  if (!state.schedule?.small) return 0;
  const wk = dateKey(startOfWeek(new Date()));
  return state.schedule.small.filter(item => {
    if (!state.completions?.[item.id]?.done) return false;
    return dateKey(startOfWeek(parseDate(item.date))) === wk;
  }).length;
}

function nextSunday(now, hour) {
  const d = new Date(now);
  const dow = d.getDay(); // 0=Sun
  let daysUntil;
  if (dow === 0) {
    daysUntil = d.getHours() < hour ? 0 : 7;
  } else {
    daysUntil = 7 - dow;
  }
  d.setDate(d.getDate() + daysUntil);
  d.setHours(hour, 0, 0, 0);
  return d;
}

async function getLocalNotificationsPlugin() {
  try {
    const mod = await import('@capacitor/local-notifications');
    return mod.LocalNotifications;
  } catch {
    return null;
  }
}

async function ensurePermission(LN) {
  const perm = await LN.checkPermissions();
  if (perm.display === 'granted') return true;
  if (perm.display === 'denied') return false;
  const req = await LN.requestPermissions();
  return req.display === 'granted';
}

function buildReminderNotifications(state) {
  const prefs = state.settings?.notifications || {};
  const wantToday  = prefs.today  !== false;
  const wantPrep   = prefs.prep   !== false;
  const wantSunday = prefs.sunday !== false;
  const todayHour  = clampHour(prefs.todayHour,  DEFAULT_TODAY_HOUR);
  const prepHour   = clampHour(prefs.prepHour,   DEFAULT_PREP_HOUR);
  const sundayHour = clampHour(prefs.sundayHour, DEFAULT_SUNDAY_HOUR);

  const notifs = [];
  if (!wantToday && !wantPrep && !wantSunday) return notifs;

  const now = new Date();
  const today0 = new Date(now); today0.setHours(0, 0, 0, 0);
  const horizon = addDays(today0, 30);

  const dated = [];
  if (state.schedule?.big) dated.push({ ...state.schedule.big, kind: 'big' });
  state.schedule?.biweekly?.forEach(it => dated.push({ ...it, kind: 'biweekly' }));
  state.schedule?.small?.forEach(it => dated.push({ ...it, kind: 'small' }));

  const byDay = new Map();

  for (const item of dated) {
    const date = parseDate(item.date);
    if (!(date >= today0) || date > horizon) continue;
    if (state.completions?.[item.id]?.done) continue;

    const title = ideaTitle(state, item.ideaId);
    const dk = dateKey(date);
    if (!byDay.has(dk)) byDay.set(dk, []);
    byDay.get(dk).push({ kind: item.kind, title });

    if (wantPrep && (item.kind === 'big' || item.kind === 'biweekly') && !isFullyChecked(state, item, item.kind)) {
      const prepAt = addDays(date, -1);
      prepAt.setHours(prepHour, 0, 0, 0);
      if (prepAt > now) {
        notifs.push({
          id: ID_PREP_BASE + hashStr(item.id),
          title: `Tomorrow: ${title}`,
          body: 'Prep checklist isn\'t done yet — tap to finish up.',
          at: prepAt,
        });
      }
    }
  }

  if (wantToday) {
    for (const [dk, items] of byDay.entries()) {
      const at = parseDate(dk);
      at.setHours(todayHour, 0, 0, 0);
      if (!(at > now)) continue;

      const big = items.find(i => i.kind === 'big');
      const bw  = items.find(i => i.kind === 'biweekly');
      const sm  = items.filter(i => i.kind === 'small');

      let title, body;
      if (big) { title = 'Big date today ❤️'; body = big.title; }
      else if (bw) { title = 'Date night today 💫'; body = bw.title; }
      else if (sm.length) {
        title = sm.length > 1 ? 'Small gestures today 🌷' : 'Small gesture today 🌷';
        body = sm.map(s => s.title).join(' · ');
      } else continue;

      notifs.push({
        id: ID_TODAY_BASE + hashStr(dk),
        title, body, at,
      });
    }
  }

  if (wantSunday) {
    const sun = nextSunday(now, sundayHour);
    if (smallsDoneThisWeek(state) < 2 && sun > now) {
      notifs.push({
        id: ID_SUNDAY,
        title: 'Week wrap-up 🌅',
        body: 'You haven\'t logged 2 small gestures yet — there\'s still time today.',
        at: sun,
      });
    }
  }

  return notifs;
}

async function syncNativeNotifications(notifs) {
  try {
    if (!notifs.length) {
      await NativeNotifications.sync({ notifications: [] });
      return true;
    }

    const checked = await NativeNotifications.checkPermissions();
    let display = checked?.display;
    if (display !== 'granted' && display !== 'denied') {
      const requested = await NativeNotifications.requestPermissions();
      display = requested?.display;
    }

    if (display !== 'granted') {
      await NativeNotifications.sync({ notifications: [] });
      return true;
    }

    await NativeNotifications.sync({
      notifications: notifs.map(n => ({
        id: n.id,
        title: n.title,
        body: n.body,
        at: n.at.getTime(),
      })),
    });
    return true;
  } catch {
    return false;
  }
}

async function syncCapacitorLocalNotifications(notifs) {
  const LN = await getLocalNotificationsPlugin();
  if (!LN) return;

  try {
    const pending = await LN.getPending();
    if (pending?.notifications?.length) {
      await LN.cancel({
        notifications: pending.notifications.map(n => ({ id: n.id })),
      });
    }

    if (!notifs.length) return;

    const granted = await ensurePermission(LN);
    if (!granted) return;

    await LN.schedule({
      notifications: notifs.map(n => ({
        id: n.id,
        title: n.title,
        body: n.body,
        schedule: { at: n.at, allowWhileIdle: true },
      })),
    });
  } catch {
    // best-effort
  }
}

export async function syncNotifications(state) {
  if (!isNativeShell()) return;

  const notifs = buildReminderNotifications(state);
  if (await syncNativeNotifications(notifs)) return;
  await syncCapacitorLocalNotifications(notifs);
}
