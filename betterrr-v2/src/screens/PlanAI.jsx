// AI plan-my-month flow. One model call authors every custom idea for the
// next 4 weeks — 3 options for the big date, 5 for the biweekly slots, 3 per
// upcoming special, plus a full set of small gestures. The user picks one
// option per slot; small gestures auto-fill the calendar.
//
// On confirm, the picks become the active schedule (or the queued next one
// with args.queueNext): chosen ideas are saved into customIdeas so ideaById
// can resolve them, the schedule is rebuilt from the picks, and special picks
// land in specialPlans[] the same way the Special screen writes them.

import { useState, useEffect, useRef } from 'react';
import { Header, Tile } from '../ui.jsx';
import { generateAIPlan } from '../lib/ai.js';
import { spotMapsUrl } from '../lib/spots.js';
import { buildScheduleFromPicks, getNextScheduleStartDate } from '../lib/schedule.js';
import { getUpcomingSpecials, specialLabel, specialPrepChecklist } from '../lib/specials.js';
import { DEFAULT_BUDGET } from '../lib/budget.js';
import { DEFAULT_CADENCE } from '../lib/cadence.js';
import { DEFAULT_DATE_FREQ, getDateFreq } from '../lib/dateFreq.js';
import { fmtDate, fmtDayShort } from '../lib/dates.js';

const SPECIAL_EMOJI = { birthday: '🎂', anniversary: '💍', valentines: '🌹' };

export function PlanAI({ ctx, args }) {
  const { state, set, go, p } = ctx;
  const { profile } = state;
  const queueNext = !!args.queueNext;
  const [planStartDate] = useState(() => queueNext ? getNextScheduleStartDate(state.schedule) : new Date());

  const budget = state.settings?.budget || DEFAULT_BUDGET;
  const smallCadence = state.settings?.smallCadence || DEFAULT_CADENCE;
  const dateFreq = state.settings?.dateFreq || DEFAULT_DATE_FREQ;
  const bwCount = getDateFreq(dateFreq).biweekly;
  const city = (profile?.city || '').trim();
  const specials = getUpcomingSpecials(profile, planStartDate).filter(e => e.daysUntil >= 0 && e.daysUntil <= 30);

  const [status, setStatus] = useState('loading');  // 'loading' | 'picking' | 'saving' | 'error'
  const [error, setError] = useState(null);
  const [plan, setPlan] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const requestRef = useRef(null);
  // picks = { big: {idea, spot}, bw0: {idea, spot}, bw1: {...}, special_<id>: {...} }
  // spot is null when the idea has no spots; otherwise one of idea.spots.
  const [picks, setPicks] = useState({});

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setError(null);
    setPlan(null);

    if (!requestRef.current || requestRef.current.key !== attempt) {
      requestRef.current = {
        key: attempt,
        promise: generateAIPlan({ profile, budget, smallCadence, specials }),
      };
    }

    requestRef.current.promise
      .then(({ plan, error }) => {
        if (!active) return;
        if (error) { setError(error); setStatus('error'); return; }
        setPlan(plan);
        setStatus('picking');
      })
      .catch((err) => {
        if (!active) return;
        setError(`Couldn't reach the AI — ${err?.message || 'network error'}.`);
        setStatus('error');
      });

    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const name = profile?.partnerName || p.objCap;

  const biweeklyKeys = ['bw0', 'bw1'].slice(0, bwCount);
  const requiredKeys = ['big', ...biweeklyKeys, ...specials.map(s => `special_${s.id}`)];
  const isComplete = (pick) => {
    if (!pick?.idea) return false;
    const spots = Array.isArray(pick.idea.spots) ? pick.idea.spots : [];
    return spots.length === 0 || !!pick.spot;
  };
  const allPicked = requiredKeys.every(k => isComplete(picks[k]));
  const remaining = requiredKeys.filter(k => !isComplete(picks[k])).length;

  // Picking an idea defaults its spot to the first option (kept if re-picked).
  const selectIdea = (key, idea) => setPicks(prev => {
    const spots = Array.isArray(idea?.spots) ? idea.spots : [];
    const keepSpot = spots.find(s => s.name === prev[key]?.spot?.name);
    return { ...prev, [key]: { idea, spot: keepSpot || spots[0] || null } };
  });
  const selectSpot = (key, spot) => setPicks(prev =>
    prev[key]?.idea ? { ...prev, [key]: { ...prev[key], spot } } : prev);

  // Merge the chosen spot into the saved idea so Detail / Calendar can render it.
  const ideaWithSpot = (pick) => {
    if (!pick?.idea) return null;
    return pick.spot ? { ...pick.idea, spot: pick.spot } : pick.idea;
  };

  const confirm = () => {
    if (!plan || !allPicked) return;
    setStatus('saving');

    const bigIdea = ideaWithSpot(picks.big);
    const biweeklyIdeas = biweeklyKeys.map(k => ideaWithSpot(picks[k])).filter(Boolean);
    const smallIdeas = plan.small;

    set(prev => {
      const customBig = [...(prev.customIdeas?.big || []), bigIdea];
      const customBi = [...(prev.customIdeas?.biweekly || []), ...biweeklyIdeas];
      const customSm = [...(prev.customIdeas?.small || []), ...smallIdeas];

      const schedule = buildScheduleFromPicks({
        bigIdea, biweeklyIdeas, smallIdeas, smallCadence, dateFreq,
        startDate: planStartDate,
        profile,
      });

      // Specials: picked idea → specialPlans with a tailored prep checklist.
      // The idea itself is stashed in customIdeas so ideaById resolves it.
      const newSpecialPlans = { ...(prev.specialPlans || {}) };
      for (const s of specials) {
        const pick = ideaWithSpot(picks[`special_${s.id}`]);
        if (!pick) continue;
        customSm.push(pick);
        newSpecialPlans[s.id] = {
          ideaId: pick.id,
          checklist: specialPrepChecklist(pick, s, profile),
          notes: newSpecialPlans[s.id]?.notes || '',
        };
      }

      return {
        ...prev,
        customIdeas: { big: customBig, biweekly: customBi, small: customSm },
        ...(queueNext ? { nextSchedule: schedule } : { schedule, nextSchedule: null }),
        specialPlans: newSpecialPlans,
      };
    });
    go('home', {}, { replace: true });
  };

  return (
    <div className="scr noTab rise">
      <Header
        kicker={`✨ ai plan · ${queueNext ? 'queued next' : 'next 4 weeks'}`}
        title={`Made for ${name} 🧠`}
        onBack={go.back}
      />

      {status === 'loading' && <LoadingBlock name={name} p={p} city={city} />}
      {status === 'error' && <ErrorBlock error={error} onRetry={() => setAttempt(n => n + 1)} onBack={go.back} />}

      {status === 'picking' && plan && (
        <>
          <div className="card glow" style={{ padding: '12px 14px' }}>
            <div className="row" style={{ gap: 10 }}>
              <Tile jelly size={38}>🧠</Tile>
              <span className="sub" style={{ fontSize: 13, lineHeight: 1.35 }}>
                Pick one per slot — {plan.small.length} small gestures fill in automatically{queueNext ? ', without touching the active plan' : ''}.
              </span>
            </div>
          </div>

          {!city && (
            <div className="card tap mt8" style={{ padding: '10px 14px', borderStyle: 'dashed' }}
              onClick={() => go('you')}>
              <div className="row" style={{ gap: 8 }}>
                <span style={{ fontSize: 16 }}>📍</span>
                <span className="tiny" style={{ flex: 1, lineHeight: 1.35 }}>
                  Add your city in You → ✏️ to get real venue picks instead of generic types.
                </span>
                <span style={{ color: 'var(--acc-a)' }}>›</span>
              </div>
            </div>
          )}

          <SlotPicker label="Big date · monthly highlight" emoji="🌹"
            options={plan.big} pick={picks.big} city={city}
            onSelectIdea={idea => selectIdea('big', idea)}
            onSelectSpot={spot => selectSpot('big', spot)} />

          {bwCount >= 1 && (
            <SlotPicker label="First date night · ~1 week out" emoji="💖"
              options={plan.biweekly} pick={picks.bw0} city={city}
              onSelectIdea={idea => selectIdea('bw0', idea)}
              onSelectSpot={spot => selectSpot('bw0', spot)} />
          )}

          {bwCount >= 2 && (
            <SlotPicker label="Second date night · ~3 weeks out" emoji="💫"
              options={plan.biweekly} pick={picks.bw1} city={city}
              onSelectIdea={idea => selectIdea('bw1', idea)}
              onSelectSpot={spot => selectSpot('bw1', spot)} />
          )}

          {specials.map(s => {
            const opts = plan.specials?.[s.id] || [];
            if (opts.length === 0) return null;
            const key = `special_${s.id}`;
            return (
              <SlotPicker key={s.id}
                label={`${specialLabel(s, name, profile)} · ${fmtDayShort[s.date.getDay()]} ${fmtDate(s.date)}`}
                emoji={SPECIAL_EMOJI[s.kind] || '💝'}
                options={opts} pick={picks[key]} city={city}
                onSelectIdea={idea => selectIdea(key, idea)}
                onSelectSpot={spot => selectSpot(key, spot)} />
            );
          })}

          <div className="card mt16">
            <span className="kicker accent">small gestures · auto</span>
            <p className="sub mt8" style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
              {plan.small.length} custom gestures land across the next 4 weeks.
            </p>
            <div className="wrap mt8">
              {plan.small.slice(0, 6).map(i => (
                <span key={i.id} className="chip static" style={{ fontSize: 12 }}>{i.icon} {i.title}</span>
              ))}
              {plan.small.length > 6 && <span className="tiny" style={{ alignSelf: 'center' }}>+{plan.small.length - 6} more</span>}
            </div>
          </div>

          <div style={{
            position: 'sticky', bottom: 0, margin: '16px -4px 0', padding: '12px 4px 6px',
            background: 'linear-gradient(to top, var(--bg0) 60%, transparent)',
          }}>
            <button className="btn primary wide" disabled={!allPicked} onClick={confirm}>
              {allPicked
                ? (queueNext ? 'Queue next month ✨' : 'Lock in this month ✨')
                : `Pick ${remaining} more…`}
            </button>
          </div>
        </>
      )}

      {status === 'saving' && (
        <div className="col center" style={{ padding: '48px 0', gap: 10 }}>
          <span style={{ fontSize: 38 }}>💘</span>
          <span className="display" style={{ fontSize: 15 }}>
            {queueNext ? 'Queueing your next month…' : 'Locking in your month…'}
          </span>
        </div>
      )}
    </div>
  );
}

/* ── loading ───────────────────────────────────────────── */

const LOADING_LINES = (name, p, city) => [
  `Reading ${p.poss} bio and love languages…`,
  `Dreaming up big dates for ${name}…`,
  city ? `Scouting real spots in ${city}…` : 'Sketching venue vibes…',
  'Wrapping a month of small gestures…',
  'Almost there — plating everything…',
];

function LoadingBlock({ name, p, city }) {
  const lines = LOADING_LINES(name, p, city);
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep(s => Math.min(s + 1, lines.length - 1)), 9000);
    return () => clearInterval(t);
  }, [lines.length]);

  return (
    <div className="col center" style={{ padding: '40px 12px 0', gap: 14, textAlign: 'center' }}>
      <div className="heroOrb" style={{ width: 84, height: 84, fontSize: 36 }}>🪄</div>
      <span className="h2">4 custom weeks for {name}</span>
      <span className="shimmer" style={{ fontSize: 14, fontWeight: 700 }}>{lines[step]}</span>
      <span className="sub" style={{ fontSize: 12.5, maxWidth: 270, lineHeight: 1.5 }}>
        One brain, one month: 3 options for every big moment, plus a drawer full of tiny gestures.
        {city ? '' : ' Add a city in You for real venues.'} Usually under a minute.
      </span>
      <div className="row" style={{ gap: 6, justifyContent: 'center' }}>
        {[0, 1, 2].map(i => (
          <span key={i} style={{
            width: 9, height: 9, borderRadius: 5, background: 'var(--acc-a)',
            animation: `aiPulse 1.2s ${i * 0.15}s infinite ease-in-out`,
          }} />
        ))}
      </div>
      <style>{`@keyframes aiPulse { 0%, 100% { opacity: .3; transform: scale(1); } 50% { opacity: 1; transform: scale(1.25); } }`}</style>
    </div>
  );
}

/* ── error ─────────────────────────────────────────────── */

function ErrorBlock({ error, onRetry, onBack }) {
  return (
    <div className="col" style={{ gap: 12, paddingTop: 16 }}>
      <div className="card" style={{ borderColor: 'rgba(255,77,141,.4)' }}>
        <span style={{ fontSize: 26 }}>😔</span>
        <p className="sub mt8" style={{ margin: 0, lineHeight: 1.45 }}>{error}</p>
      </div>
      <button className="btn primary wide" onClick={onRetry}>Try again 🔁</button>
      <button className="btn ghost wide" onClick={onBack}>Maybe later</button>
    </div>
  );
}

/* ── slot picker ───────────────────────────────────────── */

function SlotPicker({ label, emoji, options, pick, onSelectIdea, onSelectSpot, city }) {
  const selectedId = pick?.idea?.id;
  return (
    <div className="mt16">
      <div className="spread" style={{ marginBottom: 8 }}>
        <span className="kicker">{emoji} {label}</span>
        {selectedId && <span className="chip static on" style={{ padding: '3px 10px', fontSize: 11 }}>picked ✓</span>}
      </div>
      <div className="col" style={{ gap: 8 }}>
        {options.map(idea => {
          const active = idea.id === selectedId;
          const checklist = Array.isArray(idea.checklist) ? idea.checklist : [];
          const spots = Array.isArray(idea.spots) ? idea.spots : [];
          return (
            <div key={idea.id} className={`card tap${active ? ' glow lift' : ''}`}
              style={active ? { borderColor: 'var(--acc-a)' } : undefined}
              onClick={() => onSelectIdea(idea)}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <Tile jelly={active} size={46}>{idea.icon || '✨'}</Tile>
                <div className="col" style={{ gap: 3, minWidth: 0, flex: 1 }}>
                  <span className="display" style={{ fontSize: 15.5, lineHeight: 1.2 }}>{idea.title}</span>
                  {idea.blurb && <span className="sub" style={{ fontSize: 12.5, lineHeight: 1.4 }}>{idea.blurb}</span>}
                  <div className="wrap mt4" style={{ gap: 5 }}>
                    <span className="chip static" style={{ fontSize: 11, padding: '3px 9px' }}>⏱ {idea.duration}</span>
                    <span className="chip static" style={{ fontSize: 11, padding: '3px 9px' }}>💰 {idea.cost}</span>
                    {idea.tags?.slice(0, 2).map(t => (
                      <span key={t} className="chip static" style={{ fontSize: 11, padding: '3px 9px', color: 'var(--acc-a)' }}>#{t}</span>
                    ))}
                  </div>
                  {active && checklist.length > 0 && (
                    <div className="mt8" style={{
                      padding: '8px 10px', borderRadius: 12,
                      background: 'var(--track)',
                    }}>
                      <span className="kicker">prep · {checklist.length} steps</span>
                      <ul style={{ margin: '4px 0 0', padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {checklist.map((c, i) => (
                          <li key={i} className="sub" style={{ fontSize: 12, lineHeight: 1.35, display: 'flex', gap: 6 }}>
                            <span style={{ color: 'var(--acc-a)' }}>◦</span>
                            <span style={{ flex: 1 }}>{c}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {active && spots.length > 0 && (
                    <SpotList spots={spots} selectedSpotName={pick?.spot?.name} onSelectSpot={onSelectSpot} city={city} />
                  )}
                </div>
                <span style={{ fontSize: 16, color: active ? 'var(--acc-a)' : 'var(--sub)' }}>{active ? '✓' : '○'}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── spot list ─────────────────────────────────────────── */

function SpotList({ spots, selectedSpotName, onSelectSpot, city }) {
  return (
    <div className="mt8" onClick={e => e.stopPropagation()}>
      <span className="kicker">📍 pick a spot</span>
      <div className="col mt4" style={{ gap: 6 }}>
        {spots.map((s, i) => {
          const on = s.name === selectedSpotName;
          const mapsUrl = spotMapsUrl(s, city);
          return (
            <div key={`${s.name}_${i}`} onClick={() => onSelectSpot(s)} style={{
              borderRadius: 12, padding: '8px 10px', cursor: 'pointer',
              background: on ? 'linear-gradient(135deg, var(--acc-a), var(--acc-b))' : 'var(--track)',
              color: on ? '#fff' : 'inherit',
              display: 'flex', gap: 8, alignItems: 'flex-start',
            }}>
              <span style={{ fontSize: 13, marginTop: 1 }}>{on ? '📌' : '📍'}</span>
              <div className="col" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                <span style={{ fontSize: 12.5, fontWeight: 800, lineHeight: 1.25 }}>
                  {s.name}
                  {s.neighborhood && <span style={{ fontWeight: 600, opacity: .75 }}> · {s.neighborhood}</span>}
                </span>
                {s.why && <span style={{ fontSize: 11.5, lineHeight: 1.35, opacity: on ? .92 : .7 }}>{s.why}</span>}
                <div className="row" style={{ gap: 10, marginTop: 2 }}>
                  {s.url && (
                    <a href={s.url} target="_blank" rel="noopener noreferrer"
                      onClick={e => e.stopPropagation()}
                      style={{ fontSize: 11, fontWeight: 800, color: on ? '#fff' : 'var(--acc-a)', textDecoration: 'underline', textUnderlineOffset: 2 }}>
                      Site ↗
                    </a>
                  )}
                  {mapsUrl && (
                    <a href={mapsUrl} target="_blank" rel="noopener noreferrer"
                      onClick={e => e.stopPropagation()}
                      style={{ fontSize: 11, fontWeight: 800, color: on ? '#fff' : 'var(--acc-a)', textDecoration: 'underline', textUnderlineOffset: 2 }}>
                      Maps ↗
                    </a>
                  )}
                </div>
              </div>
              {on && <span style={{ fontSize: 12, fontWeight: 900 }}>✓</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
