// App root: owns persistent state, updates the live theme before each render,
// and routes to screens by a simple string key. The active theme is written
// into a module-level ref in theme.js so every screen can grab it via
// useTheme() without prop-drilling.

import { useState, useEffect, useRef, useCallback } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import {
  useTheme, setThemeValue, C as themeFor,
} from './theme.js';
import {
  DEFAULT_STATE, loadState, saveState,
} from './storage.js';
import {
  generateSchedule,
  canQueueNextSchedule,
  getNextScheduleStartDate,
  isScheduleExpired,
} from './lib/schedule.js';
import { isNativeShell, useFillsViewport } from './lib/platform.js';
import { syncNotifications } from './lib/notifications.js';
import { PhoneFrame } from './components/PhoneFrame.jsx';
import { TabBar } from './components/TabBar.jsx';

import { Onboarding }          from './screens/Onboarding.jsx';
import { Home }                from './screens/Home.jsx';
import { Calendar }            from './screens/Calendar.jsx';
import { BigDateScreen }       from './screens/BigDate.jsx';
import { SwapPicker }          from './screens/SwapPicker.jsx';
import { SpecialEventScreen }  from './screens/SpecialEvent.jsx';
import { ItemDetail }          from './screens/ItemDetail.jsx';
import { IdeasScreen }         from './screens/Ideas.jsx';
import { Streaks }             from './screens/Streaks.jsx';
import { Profile }             from './screens/Profile.jsx';
import { Journal }             from './screens/Journal.jsx';
import { Settings }            from './screens/Settings.jsx';
import { PlanDate }            from './screens/PlanDate.jsx';
import { PlanAI }              from './screens/PlanAI.jsx';

const NAV_STATE_KEY = '__betterBfRoute';
const ROOT_SCREENS = new Set(['home', 'onboarding']);

function makeRoute(screen, args = {}) {
  return { screen, args: args || {} };
}

function sameRoute(a, b) {
  return a?.screen === b?.screen
    && JSON.stringify(a?.args || {}) === JSON.stringify(b?.args || {});
}

function routeFromHistoryState(state) {
  const route = state?.[NAV_STATE_KEY];
  if (!route?.screen) return null;
  return {
    screen: route.screen,
    args: route.args || {},
    depth: Number.isFinite(route.depth) ? route.depth : 0,
  };
}

export default function App() {
  const [state, setStateRaw] = useState(DEFAULT_STATE);
  const [loaded, setLoaded] = useState(false);
  const [screen, setScreen] = useState('home');
  const [screenArgs, setScreenArgs] = useState({});
  const firstSave = useRef(true);
  const loadedRef = useRef(false);
  const routeRef = useRef(makeRoute('home'));
  const navDepthRef = useRef(0);

  const applyRoute = useCallback((route) => {
    const next = makeRoute(route.screen, route.args);
    routeRef.current = next;
    setScreenArgs(next.args);
    setScreen(next.screen);
  }, []);

  const writeBrowserRoute = useCallback((route, { replace = false, depth } = {}) => {
    if (typeof window === 'undefined') return;

    const currentRoute = routeFromHistoryState(window.history.state);
    const nextDepth = Number.isFinite(depth)
      ? depth
      : replace
        ? (currentRoute?.depth ?? navDepthRef.current)
        : (currentRoute?.depth ?? navDepthRef.current) + 1;

    navDepthRef.current = Math.max(0, nextDepth);
    const nextState = {
      ...(window.history.state || {}),
      [NAV_STATE_KEY]: { screen: route.screen, args: route.args || {}, depth: navDepthRef.current },
    };

    if (replace) window.history.replaceState(nextState, '', window.location.href);
    else window.history.pushState(nextState, '', window.location.href);
  }, []);

  const go = useCallback((s, args = {}, options = {}) => {
    const route = makeRoute(s, args);
    const replacing = !!options.replace || sameRoute(routeRef.current, route);
    applyRoute(route);
    if (loadedRef.current) {
      writeBrowserRoute(route, { replace: replacing });
    }
  }, [applyRoute, writeBrowserRoute]);

  const goBack = useCallback((fallbackScreen = 'home', fallbackArgs = {}) => {
    if (typeof window !== 'undefined' && navDepthRef.current > 0) {
      window.history.back();
      return;
    }

    if (!ROOT_SCREENS.has(routeRef.current.screen)) {
      go(fallbackScreen, fallbackArgs, { replace: true });
    }
  }, [go]);

  go.back = goBack;
  go.replace = (s, args = {}) => go(s, args, { replace: true });

  // Load persisted state once on mount
  useEffect(() => {
    (async () => {
      const s = await loadState();
      setStateRaw(s);
      setLoaded(true);
      setScreen(s.onboarded ? 'home' : 'onboarding');
    })();
  }, []);

  useEffect(() => {
    loadedRef.current = loaded;
  }, [loaded]);

  useEffect(() => {
    if (!loaded) return;
    const initialRoute = makeRoute(screen, screenArgs);
    routeRef.current = initialRoute;
    writeBrowserRoute(initialRoute, { replace: true, depth: 0 });
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onPopState = (event) => {
      const route = routeFromHistoryState(event.state);
      if (!route) return;
      navDepthRef.current = Math.max(0, route.depth);
      applyRoute(route);
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyRoute]);

  useEffect(() => {
    if (!loaded) return;

    let cancelled = false;
    let listenerHandle;

    CapacitorApp.addListener('backButton', () => {
      if (navDepthRef.current > 0) {
        window.history.back();
        return;
      }

      if (!ROOT_SCREENS.has(routeRef.current.screen)) {
        go('home', {}, { replace: true });
        return;
      }

      CapacitorApp.exitApp();
    }).then((handle) => {
      if (cancelled) handle.remove();
      else listenerHandle = handle;
    }).catch(() => {});

    return () => {
      cancelled = true;
      listenerHandle?.remove?.();
    };
  }, [go, loaded]);

  useEffect(() => {
    if (!loaded || typeof window === 'undefined' || !isNativeShell()) return;

    let tracking = false;
    let startX = 0;
    let startY = 0;

    const onTouchStart = (event) => {
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (touch.clientX > 24) return;
      if (ROOT_SCREENS.has(routeRef.current.screen) && navDepthRef.current <= 0) return;
      if (event.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;

      tracking = true;
      startX = touch.clientX;
      startY = touch.clientY;
    };

    const onTouchMove = (event) => {
      if (!tracking) return;
      const touch = event.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (dx > 8 && dx > Math.abs(dy)) event.preventDefault();
    };

    const onTouchEnd = (event) => {
      if (!tracking) return;
      tracking = false;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (dx > 70 && Math.abs(dy) < 60) goBack('home');
    };

    const stopTracking = () => {
      tracking = false;
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', stopTracking, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', stopTracking);
    };
  }, [goBack, loaded]);

  // Persist on every change (skip the first render — nothing to save yet)
  useEffect(() => {
    if (!loaded) return;
    if (firstSave.current) { firstSave.current = false; return; }
    saveState(state);
  }, [state, loaded]);

  // Keep a queued next plan from replacing the active one until every active
  // scheduled item is in the past.
  useEffect(() => {
    if (!loaded || !state.nextSchedule || !isScheduleExpired(state.schedule)) return;
    setStateRaw(prev => {
      if (!prev.nextSchedule || !isScheduleExpired(prev.schedule)) return prev;
      return { ...prev, schedule: prev.nextSchedule, nextSchedule: null };
    });
  }, [loaded, state.schedule, state.nextSchedule]);

  // Re-sync local notifications whenever the schedule or completions change.
  // Debounced so rapid edits (typing in onboarding, toggling checklist items)
  // don't thrash the OS scheduler.
  useEffect(() => {
    if (!loaded || !state.onboarded) return;
    const t = setTimeout(() => { syncNotifications(state); }, 600);
    return () => clearTimeout(t);
  }, [loaded, state.onboarded, state.schedule, state.completions, state.bigChecklist, state.biweeklyChecklist, state.settings?.notifications]);

  // Keep the live theme ref in sync with state before each render.
  setThemeValue(state.settings.theme || 'coral');
  const t = useTheme();
  const fillsViewport = useFillsViewport();

  const setState = (updater) => setStateRaw(prev => (
    typeof updater === 'function' ? updater(prev) : updater
  ));

  const toggleDone = (id) => {
    setState(prev => {
      const c = { ...prev.completions };
      if (c[id]?.done) delete c[id];
      else             c[id] = { ...(c[id] || {}), done: true, completedAt: Date.now() };
      return { ...prev, completions: c };
    });
  };

  const regenerate = () => {
    setState(prev => ({
      ...prev,
      schedule: generateSchedule(prev.profile, prev.customIdeas, new Date(), prev.blacklist || [], prev.settings?.budget, prev.settings?.smallCadence, prev.favorites || [], prev.settings?.dateFreq),
      nextSchedule: null,
    }));
    go('home');
  };

  const queueNextSeedPlan = () => {
    setState(prev => {
      if (!prev.schedule || isScheduleExpired(prev.schedule)) {
        return {
          ...prev,
          schedule: generateSchedule(prev.profile, prev.customIdeas, new Date(), prev.blacklist || [], prev.settings?.budget, prev.settings?.smallCadence, prev.favorites || [], prev.settings?.dateFreq),
          nextSchedule: null,
        };
      }
      if (!canQueueNextSchedule(prev.schedule) && !prev.nextSchedule) return prev;
      const startDate = getNextScheduleStartDate(prev.schedule);
      return {
        ...prev,
        nextSchedule: generateSchedule(prev.profile, prev.customIdeas, startDate, prev.blacklist || [], prev.settings?.budget, prev.settings?.smallCadence, prev.favorites || [], prev.settings?.dateFreq),
      };
    });
  };

  const finishOnboarding = (profile) => {
    const useAI = profile.aiEnabled !== false;
    setState(prev => ({
      ...prev,
      profile,
      onboarded: true,
      settings: { ...prev.settings, aiEnabled: useAI },
      schedule: generateSchedule(profile, prev.customIdeas, new Date(), prev.blacklist || [], prev.settings?.budget, prev.settings?.smallCadence, prev.favorites || [], prev.settings?.dateFreq),
      nextSchedule: null,
    }));
    go(useAI ? 'planAI' : 'home', {}, { replace: true });
  };

  // Splash while we wait for loadState()
  if (!loaded) {
    const splashTheme = themeFor('coral');
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background:
          `radial-gradient(ellipse at 22% 14%, ${splashTheme.peach} 0%, transparent 58%), ` +
          `radial-gradient(ellipse at 82% 86%, ${splashTheme.rose}88 0%, transparent 55%), ` +
          `radial-gradient(ellipse at 50% 50%, ${splashTheme.butter}33 0%, transparent 65%), ` +
          splashTheme.cream,
        fontFamily: 'Quicksand, system-ui',
      }}>
        <div className="bf-shimmer" style={{
          fontSize: 32,
          filter: `drop-shadow(0 4px 16px ${splashTheme.coral}66)`,
        }}>💘</div>
      </div>
    );
  }

  const setTheme = (name) => setState(prev => ({
    ...prev, settings: { ...prev.settings, theme: name },
  }));
  const setBudget = (id) => setState(prev => ({
    ...prev, settings: { ...prev.settings, budget: id },
  }));
  const setCadence = (id) => setState(prev => ({
    ...prev, settings: { ...prev.settings, smallCadence: id },
  }));
  const setDateFreq = (id) => setState(prev => ({
    ...prev, settings: { ...prev.settings, dateFreq: id },
  }));
  const setAiEnabled = (on) => setState(prev => ({
    ...prev, settings: { ...prev.settings, aiEnabled: !!on },
  }));
  const currentThemeName = state.settings?.theme || 'coral';
  const currentBudgetId = state.settings?.budget || 'relaxed';
  const currentCadenceId = state.settings?.smallCadence || 'light';
  const currentDateFreqId = state.settings?.dateFreq || 'big_bw2';
  const currentAiEnabled = state.settings?.aiEnabled !== false;

  // ─── Routing ──────────────────────────────────────────────
  let content;
  if (screen === 'onboarding') {
    content = <Onboarding onDone={finishOnboarding}
      setTheme={setTheme} currentTheme={currentThemeName}
      setBudget={setBudget} currentBudget={currentBudgetId}
      setCadence={setCadence} currentCadence={currentCadenceId}
      setDateFreq={setDateFreq} currentDateFreq={currentDateFreqId}
      setAiEnabled={setAiEnabled} currentAiEnabled={currentAiEnabled}/>;
  } else if (screen === 'onboarding_edit') {
    content = <Onboarding initial={state}
      setTheme={setTheme} currentTheme={currentThemeName}
      setBudget={setBudget} currentBudget={currentBudgetId}
      setCadence={setCadence} currentCadence={currentCadenceId}
      setDateFreq={setDateFreq} currentDateFreq={currentDateFreqId}
      setAiEnabled={setAiEnabled} currentAiEnabled={currentAiEnabled}
      onDone={(profile) => {
        setState(prev => ({
          ...prev, profile,
          settings: { ...prev.settings, aiEnabled: profile.aiEnabled !== false },
          schedule: generateSchedule(profile, prev.customIdeas, new Date(), prev.blacklist || [], prev.settings?.budget, prev.settings?.smallCadence, prev.favorites || [], prev.settings?.dateFreq),
          nextSchedule: null,
        }));
        go('profile', {}, { replace: true });
      }}/>;
  } else if (screen === 'home') {
    content = <Home state={state} go={go} toggleDone={toggleDone}/>;
  } else if (screen === 'calendar') {
    content = <Calendar state={state} go={go} toggleDone={toggleDone} queueNextSeedPlan={queueNextSeedPlan}/>;
  } else if (screen === 'bigdate') {
    content = <BigDateScreen state={state} setState={setState} go={go}/>;
  } else if (screen === 'swapPicker') {
    content = <SwapPicker state={state} setState={setState} go={go}
      scope={screenArgs.scope} currentIdeaId={screenArgs.currentIdeaId}
      swapId={screenArgs.swapId} bigId={screenArgs.bigId}/>;
  } else if (screen === 'specialEvent') {
    content = <SpecialEventScreen state={state} setState={setState} go={go}
      eventId={screenArgs.eventId} kind={screenArgs.kind}/>;
  } else if (screen === 'biweeklyDetail') {
    content = <ItemDetail state={state} setState={setState} go={go} itemId={screenArgs.id} kind="biweekly"/>;
  } else if (screen === 'smallDetail') {
    content = <ItemDetail state={state} setState={setState} go={go} itemId={screenArgs.id} kind="small"/>;
  } else if (screen === 'ideas_big') {
    content = <IdeasScreen state={state} setState={setState} go={go} scope="big"/>;
  } else if (screen === 'ideas_biweekly') {
    content = <IdeasScreen state={state} setState={setState} go={go} scope="biweekly" swapId={screenArgs.swapId}/>;
  } else if (screen === 'ideas_small') {
    content = <IdeasScreen state={state} setState={setState} go={go} scope="small" swapId={screenArgs.swapId}/>;
  } else if (screen === 'ideas_small_ai') {
    content = <IdeasScreen state={state} setState={setState} go={go} scope="small" aiMode/>;
  } else if (screen === 'streaks') {
    content = <Streaks state={state} go={go}/>;
  } else if (screen === 'profile') {
    content = <Profile state={state} setState={setState} go={go}/>;
  } else if (screen === 'journal') {
    content = <Journal state={state} setState={setState} go={go}/>;
  } else if (screen === 'settings') {
    content = <Settings state={state} setState={setState} go={go} regenerate={regenerate} queueNextSeedPlan={queueNextSeedPlan}/>;
  } else if (screen === 'planDate') {
    content = <PlanDate state={state} setState={setState} go={go} plannedId={screenArgs.plannedId}/>;
  } else if (screen === 'planAI') {
    content = <PlanAI state={state} setState={setState} go={go} queueNext={!!screenArgs.queueNext}/>;
  } else {
    content = <Home state={state} go={go} toggleDone={toggleDone}/>;
  }

  const showTabBar = [
    'home', 'streaks', 'profile', 'journal',
    'ideas_small', 'ideas_biweekly', 'ideas_big', 'ideas_small_ai',
  ].includes(screen);

  // Sniff dark from the page background (cream), matching getGlass/PhoneFrame —
  // so every dark palette (dark, midnight, …) flips the stage + glass tokens.
  const isDarkTheme = /^#0|^#1/.test(String(t.cream || '').toLowerCase());
  const stageBg = isDarkTheme
    ? `radial-gradient(ellipse at 20% 10%, ${t.cardElevated} 0%, transparent 60%), radial-gradient(ellipse at 80% 80%, ${t.plumBg} 0%, transparent 60%), ${t.cream}`
    : `radial-gradient(ellipse at 20% 10%, ${t.peach} 0%, transparent 55%), radial-gradient(ellipse at 80% 80%, ${t.rose}80 0%, transparent 55%), ${t.cream}`;
  const inputBg = isDarkTheme ? t.cardElevated : '#ffffff';
  const inputBorder = isDarkTheme ? `2px solid ${t.sand}` : `2px solid ${t.sand}`;
  const shellBackground = t.cream;

  // Glass surface tokens — exposed as CSS vars so screens that hand-roll glass
  // cards (chips, inputs, option rows) adapt to dark mode without per-screen
  // theme branching. Light fallback is the historical white-translucent.
  const glassVars = isDarkTheme ? {
    fill:         'rgba(46,40,56,0.62)',
    fillSoft:     'rgba(46,40,56,0.42)',
    fillStrong:   'rgba(56,48,66,0.78)',
    fillDim:      'rgba(255,255,255,0.06)',
    edge:         'rgba(255,255,255,0.10)',
    edgeSoft:     'rgba(255,255,255,0.07)',
    edgeStrong:   'rgba(255,255,255,0.14)',
    inset:        'rgba(255,255,255,0.08)',
    insetSoft:    'rgba(255,255,255,0.05)',
    shadowTint:   'rgba(0,0,0,0.5)',
  } : {
    // Clay surfaces — opaque white faces with white rims; screens that hand-roll
    // cards via these vars read as puffy clay, matching getGlass().
    fill:         '#ffffff',
    fillSoft:     'rgba(255,255,255,0.74)',
    fillStrong:   '#ffffff',
    fillDim:      'rgba(255,255,255,0.5)',
    edge:         '#ffffff',
    edgeSoft:     'rgba(255,255,255,0.7)',
    edgeStrong:   '#ffffff',
    inset:        'rgba(255,255,255,0.95)',
    insetSoft:    'rgba(255,255,255,0.6)',
    shadowTint:   `rgba(${t.shadow || '238,61,127'},0.28)`,
  };

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fredoka:wght@400;500;600;700&family=Quicksand:wght@400;500;600;700&family=Shantell+Sans:ital,wght@0,400;0,500;0,600;0,700;1,500;1,600&display=swap');
        :root {
          --bf-input-bg: ${inputBg};
          --bf-input-border: ${inputBorder};
          --bf-input-color: ${t.plum};
          --bf-clay: ${t.shadow || '238,61,127'};
          --bf-sand: ${t.sand};
          --bf-danger: ${t.danger};
          --bf-danger-soft: ${t.dangerSoft};
          --bf-fill: ${glassVars.fill};
          --bf-fill-soft: ${glassVars.fillSoft};
          --bf-fill-strong: ${glassVars.fillStrong};
          --bf-fill-dim: ${glassVars.fillDim};
          --bf-edge: ${glassVars.edge};
          --bf-edge-soft: ${glassVars.edgeSoft};
          --bf-edge-strong: ${glassVars.edgeStrong};
          --bf-inset: ${glassVars.inset};
          --bf-inset-soft: ${glassVars.insetSoft};
          --bf-shadow-tint: ${glassVars.shadowTint};
          --bf-safe-top: env(safe-area-inset-top, 0px);
          --bf-safe-bottom: env(safe-area-inset-bottom, 0px);
          --bf-safe-left: env(safe-area-inset-left, 0px);
          --bf-safe-right: env(safe-area-inset-right, 0px);
        }
        html, body, #root {
          min-height: 100%;
          margin: 0;
          background: ${shellBackground};
          overscroll-behavior: none;
          /* Prevent horizontal scroll from any stray absolute children */
          overflow-x: hidden;
          max-width: 100%;
        }
        body {
          touch-action: manipulation;
          -webkit-text-size-adjust: 100%;
          -webkit-tap-highlight-color: transparent;
          -webkit-user-select: none;
          user-select: none;
        }
        /* Let users select actual text content where it matters */
        input, textarea, [contenteditable="true"] { -webkit-user-select: text; user-select: text; }
        * { box-sizing: border-box; -webkit-font-smoothing: antialiased; -webkit-tap-highlight-color: transparent; }
        input, textarea, select, button { font-family: 'Quicksand', system-ui, sans-serif; }
        /* 16px minimum on form controls prevents iOS from auto-zooming when focused */
        input, textarea, select { font-size: 16px; }
        ::-webkit-scrollbar { width: 0; height: 0; }
        input[type="date"] { color: ${t.plum}; }
        input::placeholder, textarea::placeholder { color: ${t.plumLight}; opacity: 0.75; }
        /* Subtle press feedback on buttons */
        button { transition: transform 0.08s ease, opacity 0.15s ease; }
        button:active:not(:disabled) { transform: scale(0.97); }
        /* iOS momentum scrolling on every scroll container in the app */
        [style*="overflow-y: auto"], [style*="overflow-y:auto"],
        [style*="overflow-x: auto"], [style*="overflow-x:auto"],
        [style*="overflow: auto"],   [style*="overflow:auto"] {
          -webkit-overflow-scrolling: touch;
          overscroll-behavior: contain;
        }
        /* Ensure interactive primitives have minimum 44px tap area without
           redesigning each screen — applied via small helper classes the
           primitives can opt into. */
        .bf-tap { min-width: 44px; min-height: 44px; }
        /* Mobile type tweaks: keep long titles from wrapping into tight cards */
        @media (max-width: 360px) {
          h1, h2, h3 { word-break: break-word; }
        }
      `}</style>
      <div style={{
        minHeight: '100vh',
        height: fillsViewport ? '100dvh' : undefined,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: fillsViewport ? 0 : '24px 12px',
        background: shellBackground,
        overflow: fillsViewport ? 'hidden' : undefined,
        fontFamily: 'Quicksand, system-ui, sans-serif',
      }}>
        <PhoneFrame>
          <div style={{ position: 'relative', height: '100%' }}>
            {content}
            {showTabBar && state.onboarded && <TabBar active={screen} go={go} profile={state.profile}/>}
          </div>
        </PhoneFrame>
      </div>
    </>
  );
}
