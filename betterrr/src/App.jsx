// App root: owns state, persistence, world/ink theming, routing, and the
// schedule lifecycle. Screens get a single `ctx` object: { state, set, go,
// p, idea }. Routing mirrors v1/v2's popstate contract (history state under
// __betterBfRoute) so the Android back button and scripted navigation work.

import { useState, useEffect, useRef, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { DEFAULT_STATE, loadState, saveState } from './storage.js';
import { getWorld, getInk, getPalette } from './theme.js';
import { pronouns } from './lib/pronouns.js';
import {
  generateSchedule, ideaById, isScheduleExpired, getNextScheduleStartDate,
} from './lib/schedule.js';
import { Shell, TabBar, Toast } from './ui.jsx';

import { Onboarding } from './screens/Onboarding.jsx';
import { Home }       from './screens/Home.jsx';
import { Calendar }   from './screens/Calendar.jsx';
import { Ideas }      from './screens/Ideas.jsx';
import { Streaks }    from './screens/Streaks.jsx';
import { You }        from './screens/You.jsx';
import { Detail }     from './screens/Detail.jsx';
import { Swap }       from './screens/Swap.jsx';
import { Plan }       from './screens/Plan.jsx';
import { PlanAI }     from './screens/PlanAI.jsx';
import { Special }    from './screens/Special.jsx';
import { Memories }   from './screens/Memories.jsx';

const NAV_STATE_KEY = '__betterBfRoute';
const TAB_SCREENS = new Set(['home', 'calendar', 'ideas', 'streaks', 'you']);

/* Direction-aware screen change: pushes rise in, pops fall back, tab hops
   fade through (see the vt-* keyframes). Falls back to an instant swap when
   the View Transitions API is missing or the user prefers reduced motion. */
function withNav(kind, update) {
  const reduced = typeof matchMedia === 'function'
    && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduced) { update(); return; }
  document.documentElement.dataset.nav = kind;
  document.startViewTransition(() => { flushSync(update); });
}

export default function App() {
  const [state, setState] = useState(() => loadState());
  const [screen, setScreen] = useState('home');
  const [args, setArgs] = useState({});
  const [toastItem, setToastItem] = useState(null);
  const firstSave = useRef(true);
  const depthRef = useRef(0);
  const screenRef = useRef('home');

  /* persistence */
  useEffect(() => {
    if (firstSave.current) { firstSave.current = false; return; }
    saveState(state);
  }, [state]);

  /* schedule lifecycle: promote queued plan / regenerate when expired */
  useEffect(() => {
    if (!state.onboarded) return;
    if (state.schedule && !isScheduleExpired(state.schedule)) return;
    setState(s => {
      if (s.schedule && !isScheduleExpired(s.schedule)) return s;
      const start = s.schedule ? getNextScheduleStartDate(s.schedule) : new Date();
      const schedule = s.nextSchedule || generateSchedule(
        s.profile, s.customIdeas, start, s.blacklist,
        s.settings.budget, s.settings.smallCadence, s.favorites, s.settings.dateFreq,
      );
      return { ...s, schedule, nextSchedule: null };
    });
  }, [state.onboarded, state.schedule]);

  /* routing */
  const applyRoute = useCallback((r) => {
    screenRef.current = r.screen;
    setScreen(r.screen);
    setArgs(r.args || {});
  }, []);

  const go = useCallback((s, a = {}, opts = {}) => {
    const route = { screen: s, args: a };
    if (s === screenRef.current) applyRoute(route);
    else withNav(opts.replace && TAB_SCREENS.has(s) ? 'tab' : 'push', () => applyRoute(route));
    const replace = !!opts.replace;
    const depth = replace ? depthRef.current : depthRef.current + 1;
    depthRef.current = Math.max(0, depth);
    const hs = { ...(window.history.state || {}), [NAV_STATE_KEY]: { ...route, depth: depthRef.current } };
    if (replace) window.history.replaceState(hs, '', window.location.href);
    else window.history.pushState(hs, '', window.location.href);
  }, [applyRoute]);

  go.back = useCallback(() => {
    if (depthRef.current > 0) window.history.back();
    else go('home', {}, { replace: true });
  }, [go]);

  useEffect(() => {
    const onPop = (e) => {
      const r = e.state?.[NAV_STATE_KEY];
      const route = r?.screen ? r : { screen: 'home', args: {} };
      depthRef.current = r?.screen && Number.isFinite(r.depth) ? r.depth : 0;
      if (route.screen === screenRef.current) applyRoute(route);
      else withNav('pop', () => applyRoute(route));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [applyRoute]);

  const toast = useCallback((msg, opts = {}) => {
    setToastItem({ id: Date.now(), msg, undo: opts.undo });
  }, []);
  const closeToast = useCallback(() => setToastItem(null), []);

  const ctx = {
    state,
    set: setState,
    go,
    toast,
    p: pronouns(state.profile),
    idea: (id) => ideaById(id, state.customIdeas),
  };

  const active = state.onboarded ? screen : 'onboarding';
  const palette = getPalette(state.settings.palette);
  const world = getWorld(active, state.settings.palette);
  const ink = getInk(state.settings.accent);

  /* keep the browser chrome dipped in the app milk (mobile address bar) */
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette.app.bg);
  }, [palette.app.bg]);

  const SCREENS = {
    onboarding: Onboarding,
    home: Home, calendar: Calendar, ideas: Ideas, streaks: Streaks, you: You,
    detail: Detail, swap: Swap, plan: Plan, planai: PlanAI, special: Special, memories: Memories,
  };
  const Active = SCREENS[active] || Home;

  return (
    <Shell world={world} ink={ink} app={palette.app}>
      <Active ctx={ctx} args={args} />
      {state.onboarded && TAB_SCREENS.has(active) && <TabBar screen={active} go={go} />}
      <Toast item={toastItem} onClose={closeToast} />
    </Shell>
  );
}
