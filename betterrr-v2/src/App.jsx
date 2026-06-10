// Root: state, persistence, routing. Routing keeps v1's popstate contract —
// pushed screens live in history state under __betterBfRoute so back
// gestures (and test harnesses) drive navigation.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './styles.css';
import { loadState, saveState, deleteState, DEFAULT_STATE } from './storage.js';
import { applyFlavor } from './theme.js';
import { isScheduleExpired } from './lib/schedule.js';
import { AppCtx, Shell } from './ui.jsx';

import Onboarding from './screens/Onboarding.jsx';
import Home from './screens/Home.jsx';
import Calendar from './screens/Calendar.jsx';
import Ideas from './screens/Ideas.jsx';
import Memories from './screens/Memories.jsx';
import You from './screens/You.jsx';
import Detail from './screens/Detail.jsx';
import Swap from './screens/Swap.jsx';
import Plan from './screens/Plan.jsx';
import Special from './screens/Special.jsx';
import Streaks from './screens/Streaks.jsx';

const TAB_IDS = ['home', 'calendar', 'ideas', 'memories', 'you'];

export default function App() {
  const [state, setState] = useState(loadState);
  const [route, setRoute] = useState({ screen: 'home', args: {}, depth: 0 });

  // persist on every change
  useEffect(() => { saveState(state); }, [state]);
  useEffect(() => { applyFlavor(state.settings.accent); }, [state.settings.accent]);

  // promote queued plan / drop expired schedule on load
  useEffect(() => {
    setState(s => {
      if (s.schedule && isScheduleExpired(s.schedule) && s.nextSchedule) {
        return { ...s, schedule: s.nextSchedule, nextSchedule: null };
      }
      return s;
    });
  }, []);

  const set = useCallback(patch => {
    setState(s => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) }));
  }, []);

  // ── routing (v1 popstate contract) ─────────────────────────
  const nav = useCallback((screen, args = {}) => {
    setRoute(r => {
      const next = { screen, args, depth: (r.depth || 0) + 1 };
      window.history.pushState({ __betterBfRoute: next }, '', window.location.href);
      return next;
    });
  }, []);

  const back = useCallback(() => { window.history.back(); }, []);

  const routeRef = useRef(route);
  routeRef.current = route;

  useEffect(() => {
    const onPop = (e) => {
      const r = e.state?.__betterBfRoute;
      if (r) setRoute(r);
      else setRoute(cur => ({ screen: TAB_IDS.includes(cur.screen) ? cur.screen : 'home', args: {}, depth: 0 }));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const setTab = useCallback(tab => {
    // tabs are root screens: collapse any pushed depth first
    const depth = routeRef.current.depth || 0;
    if (depth > 0) window.history.go(-depth);
    setRoute({ screen: tab, args: {}, depth: 0 });
  }, []);

  const reset = useCallback(() => {
    deleteState();
    setState(structuredClone(DEFAULT_STATE));
    setRoute({ screen: 'home', args: {}, depth: 0 });
  }, []);

  const ctx = useMemo(() => ({ state, set, nav, back, setTab, reset }), [state, set, nav, back, setTab, reset]);

  if (!state.onboarded) {
    return (
      <AppCtx.Provider value={ctx}>
        <Shell dock={false}><Onboarding /></Shell>
      </AppCtx.Provider>
    );
  }

  const pushed = {
    detail: <Detail args={route.args} />,
    swap: <Swap args={route.args} />,
    plan: <Plan args={route.args} />,
    special: <Special args={route.args} />,
    streaks: <Streaks args={route.args} />,
  }[route.screen];

  const tabScreen = {
    home: <Home />,
    calendar: <Calendar />,
    ideas: <Ideas />,
    memories: <Memories />,
    you: <You />,
  }[route.screen] || <Home />;

  const activeTab = TAB_IDS.includes(route.screen) ? route.screen : null;

  return (
    <AppCtx.Provider value={ctx}>
      <Shell tab={activeTab} onTab={setTab} dock={!pushed}>
        {pushed || tabScreen}
      </Shell>
    </AppCtx.Provider>
  );
}
