// AI plan-my-month flow. One Claude call generates every custom idea for
// the next 4 weeks — 3 options each for big, biweekly, and any upcoming
// special, plus a full set of small-gesture ideas. The user picks one
// option per big/biweekly/special slot; small gestures get auto-filled.
//
// When the user confirms, the picks become either the active schedule or a
// queued next schedule: chosen ideas are saved into customIdeas (so they
// survive rerenders), the schedule is rebuilt from those picks, and special
// picks flow into specialPlans[] the same way the Special-event screen would
// have written them.

import { useState, useEffect, useRef } from 'react';
import { useTheme } from '../theme.js';
import { generateAIPlan } from '../lib/ai.js';
import { spotMapsUrl } from '../lib/spots.js';
import { buildScheduleFromPicks, defaultChecklist, getNextScheduleStartDate } from '../lib/schedule.js';
import { getUpcomingSpecials, specialLabel, specialPrepChecklist } from '../lib/specials.js';
import { pronouns } from '../lib/pronouns.js';
import { DEFAULT_BUDGET } from '../lib/budget.js';
import { DEFAULT_CADENCE } from '../lib/cadence.js';
import { DEFAULT_DATE_FREQ, getDateFreq } from '../lib/dateFreq.js';
import { fmtDate, fmtDayShort } from '../lib/dates.js';
import {
  Sparkle, Btn, BackBtn, pillStyle,
} from '../components/primitives.jsx';
import { getGlass, kicker, tileGradient } from '../lib/aurora.jsx';

export function PlanAI({ state, setState, go, queueNext = false }) {
  const theme = useTheme();
  const { profile } = state;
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
  const [requestAttempt, setRequestAttempt] = useState(0);
  const planRequestRef = useRef(null);
  // picks = { big: { idea, spot }, biweekly0: { idea, spot }, biweekly1: { idea, spot }, special_<id>: { idea, spot } }
  // spot is null when the idea has no spots; otherwise it's one of idea.spots
  const [picks, setPicks] = useState({});

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setError(null);
    setPlan(null);

    if (!planRequestRef.current || planRequestRef.current.key !== requestAttempt) {
      planRequestRef.current = {
        key: requestAttempt,
        promise: generateAIPlan({ profile, budget, smallCadence, specials }),
      };
    }

    planRequestRef.current.promise
      .then(({ plan, error }) => {
        if (!active) return;
        if (error) {
          setError(error);
          setStatus('error');
          return;
        }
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
  }, [requestAttempt]);

  const p = pronouns(profile);
  const partnerName = profile?.partnerName || p.obj;

  // Required picks: big + bwCount biweekly slots + one per special
  const biweeklyKeys = ['biweekly0', 'biweekly1'].slice(0, bwCount);
  const requiredKeys = ['big', ...biweeklyKeys, ...specials.map(s => `special_${s.id}`)];
  const isPickComplete = (pick) => {
    if (!pick?.idea) return false;
    const spots = Array.isArray(pick.idea.spots) ? pick.idea.spots : [];
    if (spots.length === 0) return true;
    return !!pick.spot;
  };
  const allPicked = requiredKeys.every(k => isPickComplete(picks[k]));

  // Default a slot's spot to the idea's first spot when an idea is freshly picked.
  const selectIdea = (key, idea) => setPicks(prev => {
    const spots = Array.isArray(idea?.spots) ? idea.spots : [];
    const prevSpotName = prev[key]?.spot?.name;
    const keepPrevSpot = spots.find(s => s.name === prevSpotName);
    return { ...prev, [key]: { idea, spot: keepPrevSpot || spots[0] || null } };
  });
  const selectSpot = (key, spot) => setPicks(prev => {
    if (!prev[key]?.idea) return prev;
    return { ...prev, [key]: { ...prev[key], spot } };
  });

  // Merge the chosen spot into the saved idea so calendar / details can render it.
  const ideaWithSpot = (pick) => {
    if (!pick?.idea) return null;
    if (!pick.spot) return pick.idea;
    return { ...pick.idea, spot: pick.spot };
  };

  const confirm = () => {
    if (!plan || !allPicked) return;
    setStatus('saving');

    const bigIdea = ideaWithSpot(picks.big);
    const biweeklyIdeas = biweeklyKeys.map(k => ideaWithSpot(picks[k])).filter(Boolean);
    const smallIdeas = plan.small;

    // Persist chosen + small ideas as customs, then rebuild the schedule
    // using only the explicit picks + the small pool.
    setState(prev => {
      const customBig = [...(prev.customIdeas?.big || []), bigIdea];
      const customBi = [...(prev.customIdeas?.biweekly || []), ...biweeklyIdeas];
      const customSm = [...(prev.customIdeas?.small || []), ...smallIdeas];

      const schedule = buildScheduleFromPicks({
        bigIdea, biweeklyIdeas, smallIdeas, smallCadence, dateFreq,
        startDate: planStartDate,
        profile,
      });

      // Specials — write picked idea into specialPlans with a prep checklist
      const newSpecialPlans = { ...(prev.specialPlans || {}) };
      for (const s of specials) {
        const specialPick = ideaWithSpot(picks[`special_${s.id}`]);
        if (!specialPick) continue;
        // Merge into customIdeas so ideaById can later resolve it elsewhere
        customSm.push(specialPick);  // stash alongside — specialPlans only needs the id
        newSpecialPlans[s.id] = {
          ideaId: specialPick.id,
          checklist: specialPrepChecklist(specialPick, s, profile),
          notes: newSpecialPlans[s.id]?.notes || '',
          locked: false,
        };
      }

      return {
        ...prev,
        customIdeas: { big: customBig, biweekly: customBi, small: customSm },
        ...(queueNext ? { nextSchedule: schedule } : { schedule, nextSchedule: null }),
        specialPlans: newSpecialPlans,
      };
    });
    go('home');
  };

  const glass = getGlass(theme);
  return (
    <div style={{ height: '100%', overflowY: 'auto', position: 'relative' }}>
      <div className="bf-rise" style={{ padding: '28px 18px 0', display: 'flex', alignItems: 'center', gap: 10, position: 'relative', zIndex: 2 }}>
        <BackBtn onClick={() => go('home')}/>
        <div style={{ flex: 1 }}>
          <div style={kicker(theme)}>
            ✨ AI plan · {queueNext ? 'queued next' : 'next 4 weeks'}
          </div>
          <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 24, color: theme.plum, margin: '4px 0 0', lineHeight: 1.1 }}>
            Plan with <span style={{
              fontStyle: 'italic',
              backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
              WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
            }}>{partnerName}</span> in mind
          </h1>
        </div>
      </div>

      {status === 'loading' && <LoadingBlock theme={theme} partnerName={partnerName} p={p}/>}
      {status === 'error' && <ErrorBlock theme={theme} error={error} onRetry={() => setRequestAttempt(n => n + 1)}/>}

      {status === 'picking' && plan && (
        <div className="bf-rise-1" style={{ padding: '16px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{
            ...glass,
            padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 9,
            color: theme.plum, marginBottom: 14,
          }}>
            <div style={{
              width: 36, height: 36, borderRadius: 12, flexShrink: 0,
              background: tileGradient(theme, 'special'),
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 18, color: '#fff',
              boxShadow: `0 8px 18px -8px ${theme.coral}aa`,
            }}>🧠</div>
            <div style={{ flex: 1, fontFamily: 'Nunito', fontSize: 12, lineHeight: 1.3, fontWeight: 700 }}>
              Pick one per slot — small gestures fill in automatically{queueNext ? ', without changing the active plan' : ''}.
            </div>
          </div>

          {!city && (
            <div onClick={() => go('settings')} style={{
              ...glass,
              border: `1.5px dashed ${theme.coral}`,
              padding: '9px 11px', display: 'flex', alignItems: 'center', gap: 8,
              color: theme.plum, marginBottom: 14, cursor: 'pointer',
            }}>
              <div style={{ fontSize: 16 }}>📍</div>
              <div style={{ flex: 1, fontFamily: 'Nunito', fontSize: 11.5, lineHeight: 1.3, fontWeight: 700 }}>
                Add your city in Settings to get real venue picks instead of generic types.
              </div>
              <div style={{ fontSize: 14, color: theme.coralDeep, fontWeight: 900 }}>›</div>
            </div>
          )}

          <SlotPicker theme={theme} label="Big date · monthly highlight" emoji="🌹"
            options={plan.big} pick={picks.big} city={city}
            onSelectIdea={(idea) => selectIdea('big', idea)}
            onSelectSpot={(spot) => selectSpot('big', spot)}/>

          {bwCount >= 1 && (
            <SlotPicker theme={theme} label="First biweekly · ~1 week out" emoji="💖"
              options={plan.biweekly} pick={picks.biweekly0} city={city}
              onSelectIdea={(idea) => selectIdea('biweekly0', idea)}
              onSelectSpot={(spot) => selectSpot('biweekly0', spot)}/>
          )}

          {bwCount >= 2 && (
            <SlotPicker theme={theme} label="Second biweekly · ~3 weeks out" emoji="💫"
              options={plan.biweekly} pick={picks.biweekly1} city={city}
              onSelectIdea={(idea) => selectIdea('biweekly1', idea)}
              onSelectSpot={(spot) => selectSpot('biweekly1', spot)}/>
          )}

          {specials.map(s => {
            const opts = plan.specials?.[s.id] || [];
            if (opts.length === 0) return null;
            const key = `special_${s.id}`;
            return (
              <SlotPicker key={s.id} theme={theme}
                label={`${specialLabel(s, partnerName, profile)} · ${fmtDayShort[s.date.getDay()]} ${fmtDate(s.date)}`}
                emoji={s.kind === 'birthday' ? '🎂' : s.kind === 'valentines' ? '🌹' : '💝'}
                options={opts} pick={picks[key]} city={city}
                onSelectIdea={(idea) => selectIdea(key, idea)}
                onSelectSpot={(spot) => selectSpot(key, spot)}/>
            );
          })}

          <div style={{ ...glass, padding: 12, marginBottom: 18 }}>
            <div style={kicker(theme)}>Small gestures · auto</div>
            <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plum, fontWeight: 600, lineHeight: 1.4, marginTop: 6 }}>
              {plan.small.length} custom gestures will land across the next 4 weeks.{' '}
              <span style={{ color: theme.plumLight }}>Sample:</span>{' '}
              {plan.small.slice(0, 3).map(i => `${i.icon} ${i.title}`).join(' · ')}{plan.small.length > 3 ? ' …' : ''}
            </div>
          </div>

          <div style={{
            position: 'sticky', bottom: 0, padding: '12px 0 24px',
            background: 'linear-gradient(to top, rgba(255,255,255,0.4) 60%, transparent)',
            backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)',
          }}>
            <Btn style={{ width: '100%' }} onClick={confirm} disabled={!allPicked}>
              {allPicked ? (queueNext ? 'Queue next plan ✨' : 'Lock in this plan ✨') : `Pick ${requiredKeys.filter(k => !isPickComplete(picks[k])).length} more…`}
            </Btn>
          </div>
        </div>
      )}

      {status === 'saving' && (
        <div style={{ padding: '40px 18px', textAlign: 'center', position: 'relative', zIndex: 2 }}>
          <div style={{ fontSize: 36, marginBottom: 8 }}>💘</div>
          <div style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plum, fontWeight: 700 }}>
            {queueNext ? 'Queueing your next month…' : 'Locking in your month…'}
          </div>
        </div>
      )}
    </div>
  );
}

function LoadingBlock({ theme, partnerName, p }) {
  return (
    <div style={{ padding: '40px 18px 0', textAlign: 'center', position: 'relative', zIndex: 2 }}>
      <div style={{ fontSize: 48, marginBottom: 12 }}>🪄</div>
      <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, color: theme.plum, lineHeight: 1.2, marginBottom: 6 }}>
        Dreaming up 4 custom weeks for {partnerName}…
      </div>
      <div style={{ fontFamily: 'Nunito', fontSize: 13, color: theme.plumLight, lineHeight: 1.5, maxWidth: 280, margin: '0 auto' }}>
        Reading {p.poss} bio, loves, and love languages. You'll get 3 options for each big moment.
      </div>
      <div style={{ marginTop: 22, display: 'flex', justifyContent: 'center', gap: 6 }}>
        {[0,1,2].map(i => (
          <div key={i} style={{
            width: 10, height: 10, borderRadius: 5, background: theme.coral,
            opacity: 0.4,
            animation: `bbfPulse 1.2s ${i * 0.15}s infinite ease-in-out`,
          }}/>
        ))}
      </div>
      <style>{`@keyframes bbfPulse { 0%, 100% { opacity: 0.3; transform: scale(1); } 50% { opacity: 1; transform: scale(1.2); } }`}</style>
    </div>
  );
}

function ErrorBlock({ theme, error, onRetry }) {
  const glass = getGlass(theme);
  return (
    <div style={{ padding: '32px 18px', position: 'relative', zIndex: 2 }}>
      <div style={{
        ...glass,
        border: '1.5px dashed #C55',
        color: '#A33',
        padding: 16,
        fontFamily: 'Nunito', fontSize: 13, fontWeight: 600, lineHeight: 1.4,
      }}>
        <div style={{ fontSize: 26, marginBottom: 6 }}>😔</div>
        <div>{error}</div>
      </div>
      <div style={{ marginTop: 14 }}>
        <Btn variant="secondary" style={{ width: '100%' }} onClick={onRetry}>Try again</Btn>
      </div>
    </div>
  );
}

function SlotPicker({ theme, label, emoji, options, pick, onSelectIdea, onSelectSpot, city }) {
  const selectedId = pick?.idea?.id;
  const selectedSpotName = pick?.spot?.name;
  const glass = getGlass(theme);
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
        <span style={{ fontSize: 16 }}>{emoji}</span>
        <div style={{ fontFamily: 'Nunito', fontSize: 11.5, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7 }}>
          {label}
        </div>
        {selectedId && (
          <span style={{
            marginLeft: 'auto',
            background: `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`,
            color: '#fff', borderRadius: 999, padding: '2px 9px',
            fontFamily: 'Nunito', fontSize: 10, fontWeight: 800,
            boxShadow: `0 4px 10px -4px ${theme.coral}aa`,
          }}>picked ✓</span>
        )}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {options.map(idea => {
          const active = idea.id === selectedId;
          const checklist = Array.isArray(idea.checklist) ? idea.checklist : [];
          const spots = Array.isArray(idea.spots) ? idea.spots : [];
          return (
            <div key={idea.id} onClick={() => onSelectIdea(idea)} style={{
              ...glass,
              padding: 12, cursor: 'pointer',
              border: active ? `1.5px solid ${theme.coral}` : '1px solid rgba(255,255,255,0.6)',
              boxShadow: active
                ? `0 18px 38px -16px ${theme.coral}88, inset 0 1px 0 rgba(255,255,255,0.7)`
                : '0 8px 24px -12px rgba(60,40,90,0.18), inset 0 1px 0 rgba(255,255,255,0.65)',
              display: 'flex', gap: 10, alignItems: 'flex-start',
            }}>
              <div style={{
                width: 44, height: 44, flexShrink: 0,
                background: tileGradient(theme, 'biweekly'), borderRadius: 13,
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22,
                color: '#fff',
                boxShadow: `0 10px 22px -10px ${theme.coral}88`,
              }}>{idea.icon}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15.5, color: theme.plum, lineHeight: 1.2 }}>
                  {idea.title}
                </div>
                <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, lineHeight: 1.4, margin: '3px 0 6px', fontWeight: 600 }}>
                  {idea.blurb}
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <Pill>⏱ {idea.duration}</Pill>
                  <Pill>💰 {idea.cost}</Pill>
                  {idea.tags?.slice(0, 2).map(t => (
                    <Pill key={t} accent>#{t}</Pill>
                  ))}
                </div>
                {checklist.length > 0 && (
                  <div style={{
                    marginTop: 8, padding: '8px 10px',
                    background: 'rgba(255,255,255,0.55)',
                    backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
                    border: '1px solid rgba(255,255,255,0.65)',
                    borderRadius: 12,
                  }}>
                    <div style={{ fontFamily: 'Nunito', fontSize: 10, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 4 }}>
                      Prep checklist · {checklist.length}
                    </div>
                    <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {checklist.map((c, i) => (
                        <li key={i} style={{
                          fontFamily: 'Nunito', fontSize: 11.5, color: theme.plum, fontWeight: 600,
                          lineHeight: 1.35, display: 'flex', gap: 6,
                        }}>
                          <span style={{ color: theme.coralDeep }}>◦</span>
                          <span style={{ flex: 1 }}>{c}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {active && spots.length > 0 && (
                  <SpotList theme={theme} spots={spots} selectedSpotName={selectedSpotName} onSelectSpot={onSelectSpot} city={city}/>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SpotList({ theme, spots, selectedSpotName, onSelectSpot, city }) {
  return (
    <div style={{ marginTop: 10 }} onClick={e => e.stopPropagation()}>
      <div style={{ fontFamily: 'Nunito', fontSize: 10, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 }}>
        📍 Pick a spot · 3 options
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {spots.map((s, i) => {
          const on = s.name === selectedSpotName;
          const mapsUrl = spotMapsUrl(s, city);
          return (
            <div key={`${s.name}_${i}`} onClick={() => onSelectSpot(s)} style={{
              background: on
                ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
                : 'rgba(255,255,255,0.55)',
              backdropFilter: on ? 'none' : 'blur(8px)',
              WebkitBackdropFilter: on ? 'none' : 'blur(8px)',
              color: on ? '#fff' : theme.plum,
              borderRadius: 12, padding: '8px 10px', cursor: 'pointer',
              border: on ? 'none' : '1px solid rgba(255,255,255,0.6)',
              boxShadow: on ? `0 8px 18px -8px ${theme.coral}aa` : 'none',
              display: 'flex', gap: 8, alignItems: 'flex-start',
            }}>
              <div style={{ fontSize: 14, lineHeight: 1.1, marginTop: 1 }}>{on ? '📌' : '📍'}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: 'Nunito', fontSize: 12.5, fontWeight: 800, lineHeight: 1.2 }}>
                  {s.name}
                  {s.neighborhood && (
                    <span style={{ fontWeight: 600, opacity: on ? 0.85 : 0.7 }}> · {s.neighborhood}</span>
                  )}
                </div>
                {s.why && (
                  <div style={{ fontFamily: 'Nunito', fontSize: 11, fontWeight: 600, lineHeight: 1.35, marginTop: 2, opacity: on ? 0.92 : 0.78 }}>
                    {s.why}
                  </div>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
                  {s.url && (
                    <a href={s.url} target="_blank" rel="noopener noreferrer"
                      onClick={e => e.stopPropagation()}
                      style={{
                        fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800,
                        color: on ? '#fff' : theme.coralDeep,
                        textDecoration: 'underline', textUnderlineOffset: 2,
                      }}>
                      Open site ↗
                    </a>
                  )}
                  {mapsUrl && (
                    <a href={mapsUrl} target="_blank" rel="noopener noreferrer"
                      onClick={e => e.stopPropagation()}
                      style={{
                        fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800,
                        color: on ? '#fff' : theme.coralDeep,
                        textDecoration: 'underline', textUnderlineOffset: 2,
                      }}>
                      Open in Maps ↗
                    </a>
                  )}
                </div>
              </div>
              {on && <div style={{ fontSize: 12, fontWeight: 900 }}>✓</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Pill({ children, accent }) {
  const theme = useTheme();
  return (
    <div style={{
      background: accent ? `${theme.coral}22` : 'rgba(255,255,255,0.6)',
      backdropFilter: accent ? 'none' : 'blur(8px)',
      WebkitBackdropFilter: accent ? 'none' : 'blur(8px)',
      border: accent ? 'none' : '1px solid rgba(255,255,255,0.65)',
      color: accent ? theme.coralDeep : theme.plumLight,
      borderRadius: 999, padding: '2px 8px',
      fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700,
    }}>{children}</div>
  );
}
