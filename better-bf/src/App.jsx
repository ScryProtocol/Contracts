// App root: owns persistent state, updates the live theme before each render,
// and routes to screens by a simple string key. The active theme is written
// into a module-level ref in theme.js so every screen can grab it via
// useTheme() without prop-drilling.

import { useState, useEffect, useRef } from 'react';
import {
  useTheme, setThemeValue, C as themeFor,
} from './theme.js';
import {
  DEFAULT_STATE, loadState, saveState,
} from './storage.js';
import { generateSchedule } from './lib/schedule.js';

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

export default function App() {
  const [state, setStateRaw] = useState(DEFAULT_STATE);
  const [loaded, setLoaded] = useState(false);
  const [screen, setScreen] = useState('home');
  const [screenArgs, setScreenArgs] = useState({});
  const firstSave = useRef(true);

  // Load persisted state once on mount
  useEffect(() => {
    (async () => {
      const s = await loadState();
      setStateRaw(s);
      setLoaded(true);
      setScreen(s.onboarded ? 'home' : 'onboarding');
    })();
  }, []);

  // Persist on every change (skip the first render — nothing to save yet)
  useEffect(() => {
    if (!loaded) return;
    if (firstSave.current) { firstSave.current = false; return; }
    saveState(state);
  }, [state, loaded]);

  // Keep the live theme ref in sync with state before each render.
  setThemeValue(state.settings.theme || 'coral');

  const setState = (updater) => setStateRaw(prev => (
    typeof updater === 'function' ? updater(prev) : updater
  ));

  const go = (s, args = {}) => {
    setScreenArgs(args);
    setScreen(s);
  };

  const toggleDone = (id) => {
    setState(prev => {
      const c = { ...prev.completions };
      if (c[id]?.done) delete c[id];
      else             c[id] = { done: true, completedAt: Date.now() };
      return { ...prev, completions: c };
    });
  };

  const regenerate = () => {
    setState(prev => ({
      ...prev,
      schedule: generateSchedule(prev.profile, prev.customIdeas, new Date(), prev.blacklist || [], prev.settings?.budget, prev.settings?.smallCadence, prev.favorites || []),
    }));
    go('home');
  };

  const finishOnboarding = (profile) => {
    setState(prev => ({
      ...prev,
      profile,
      onboarded: true,
      schedule: generateSchedule(profile, prev.customIdeas, new Date(), prev.blacklist || [], prev.settings?.budget, prev.settings?.smallCadence, prev.favorites || []),
    }));
    setScreen('home');
  };

  // Splash while we wait for loadState()
  if (!loaded) {
    const t = themeFor('coral');
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: `radial-gradient(ellipse at 20% 10%, ${t.peach} 0%, transparent 55%), radial-gradient(ellipse at 80% 80%, ${t.rose}80 0%, transparent 55%), ${t.cream}`,
        fontFamily: 'Nunito, system-ui',
      }}>
        <div style={{ fontSize: 28 }}>💘</div>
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
  const currentThemeName = state.settings?.theme || 'coral';
  const currentBudgetId = state.settings?.budget || 'relaxed';
  const currentCadenceId = state.settings?.smallCadence || 'light';

  // ─── Routing ──────────────────────────────────────────────
  let content;
  if (screen === 'onboarding') {
    content = <Onboarding onDone={finishOnboarding}
      setTheme={setTheme} currentTheme={currentThemeName}
      setBudget={setBudget} currentBudget={currentBudgetId}
      setCadence={setCadence} currentCadence={currentCadenceId}/>;
  } else if (screen === 'onboarding_edit') {
    content = <Onboarding initial={state}
      setTheme={setTheme} currentTheme={currentThemeName}
      setBudget={setBudget} currentBudget={currentBudgetId}
      setCadence={setCadence} currentCadence={currentCadenceId}
      onDone={(profile) => {
        setState(prev => ({
          ...prev, profile,
          schedule: generateSchedule(profile, prev.customIdeas, new Date(), prev.blacklist || [], prev.settings?.budget, prev.settings?.smallCadence, prev.favorites || []),
        }));
        setScreen('profile');
      }}/>;
  } else if (screen === 'home') {
    content = <Home state={state} go={go} toggleDone={toggleDone}/>;
  } else if (screen === 'calendar') {
    content = <Calendar state={state} go={go} toggleDone={toggleDone}/>;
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
    content = <Settings state={state} setState={setState} go={go} regenerate={regenerate}/>;
  } else if (screen === 'planDate') {
    content = <PlanDate state={state} setState={setState} go={go} plannedId={screenArgs.plannedId}/>;
  } else if (screen === 'planAI') {
    content = <PlanAI state={state} setState={setState} go={go}/>;
  } else {
    content = <Home state={state} go={go} toggleDone={toggleDone}/>;
  }

  const showTabBar = [
    'home', 'streaks', 'profile', 'journal',
    'ideas_small', 'ideas_biweekly', 'ideas_big', 'ideas_small_ai',
  ].includes(screen);

  const t = useTheme();
  const stageBg = `radial-gradient(ellipse at 20% 10%, ${t.peach} 0%, transparent 55%), radial-gradient(ellipse at 80% 80%, ${t.rose}80 0%, transparent 55%), ${t.cream}`;

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display:ital@0;1&family=Nunito:wght@400;600;700;800;900&family=Caveat:wght@400;600;700&display=swap');
        * { box-sizing: border-box; -webkit-font-smoothing: antialiased; }
        input, textarea, button { font-family: 'Nunito', system-ui, sans-serif; }
        ::-webkit-scrollbar { width: 0; height: 0; }
        input[type="date"] { color: ${t.plum}; }
      `}</style>
      <div style={{
        minHeight: '100vh',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '24px 12px', background: stageBg,
        fontFamily: 'Nunito, system-ui, sans-serif',
      }}>
        <PhoneFrame>
          <div style={{ position: 'relative', height: '100%' }}>
            {content}
            {showTabBar && state.onboarded && <TabBar active={screen} go={go}/>}
          </div>
        </PhoneFrame>
      </div>
    </>
  );
}
