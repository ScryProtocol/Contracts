// Settings: theme picker, replan-the-month button, edit profile shortcuts,
// blacklist manager (never-suggest list with Restore), and the reset-
// everything nuclear button.

import { useState } from 'react';
import { useTheme, THEMES } from '../theme.js';
import { DEFAULT_STATE, deleteState } from '../storage.js';
import {
  ideaById,
  canQueueNextSchedule,
  getNextScheduleStartDate,
  getScheduleDaysRemaining,
  getScheduleFirstDate,
  getScheduleLastDate,
} from '../lib/schedule.js';
import { BUDGETS, DEFAULT_BUDGET } from '../lib/budget.js';
import { SMALL_CADENCES, DEFAULT_CADENCE } from '../lib/cadence.js';
import { DATE_FREQUENCIES, DEFAULT_DATE_FREQ } from '../lib/dateFreq.js';
import { pronouns } from '../lib/pronouns.js';
import { fmtDate } from '../lib/dates.js';
import { Btn, BackBtn, inputStyle } from '../components/primitives.jsx';
import { getGlass, kicker } from '../lib/aurora.jsx';

export function Settings({ state, setState, go, regenerate, queueNextSeedPlan }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const [confirmReset, setConfirmReset] = useState(false);
  const p = pronouns(state.profile);
  const aiEnabled = state.settings?.aiEnabled !== false;
  const setAiEnabled = (on) => setState(prev => ({
    ...prev, settings: { ...prev.settings, aiEnabled: !!on },
  }));

  const themes = Object.keys(THEMES);
  const hasActiveSchedule = !!state.schedule;
  const daysRemaining = getScheduleDaysRemaining(state.schedule);
  const currentPlanEnd = getScheduleLastDate(state.schedule);
  const canQueueNext = hasActiveSchedule && canQueueNextSchedule(state.schedule);
  const queuedStart = getScheduleFirstDate(state.nextSchedule);
  const queuedEnd = getScheduleLastDate(state.nextSchedule);
  const nextStart = state.nextSchedule ? queuedStart : getNextScheduleStartDate(state.schedule);
  const nextAction = () => {
    if (!canQueueNext && !state.nextSchedule) return;
    if (aiEnabled) go('planAI', { queueNext: true });
    else queueNextSeedPlan();
  };

  return (
    <div style={{ height: '100%', overflowY: 'auto', position: 'relative' }}>
      <div className="bf-rise" style={{ padding: '28px 18px 0', position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 10 }}>
        <BackBtn onClick={() => go('home')}/>
        <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 26, color: theme.plum, margin: 0, lineHeight: 1.1 }}>
          <span style={{
            fontStyle: 'italic',
            backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
            WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
          }}>Settings</span>
        </h1>
      </div>

      {/* Partner kind toggle */}
      <div className="bf-rise-1" style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={kicker(theme)}>
            You're dating
          </div>
          <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, lineHeight: 1.4, margin: '4px 0 10px', fontWeight: 600 }}>
            Tunes pronouns, copy, and which idea pool gets surfaced.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {[
              { id: 'girlfriend', emoji: '👩', label: 'Girlfriend' },
              { id: 'boyfriend',  emoji: '👨', label: 'Boyfriend' },
            ].map(o => {
              const active = (state.profile?.partnerKind || 'girlfriend') === o.id;
              return (
                <div key={o.id} onClick={() => setState(prev => ({ ...prev, profile: { ...prev.profile, partnerKind: o.id } }))} style={{
                  flex: 1, borderRadius: 16, padding: '10px 12px', cursor: 'pointer',
                  textAlign: 'center',
                  background: active
                    ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
                    : 'rgba(255,255,255,0.55)',
                  backdropFilter: active ? 'none' : 'blur(8px)',
                  WebkitBackdropFilter: active ? 'none' : 'blur(8px)',
                  border: active ? 'none' : '1px solid rgba(255,255,255,0.6)',
                  boxShadow: active ? `0 6px 14px -6px ${theme.coral}aa` : 'none',
                  color: active ? '#fff' : theme.plum,
                }}>
                  <div style={{ fontSize: 22, marginBottom: 2 }}>{o.emoji}</div>
                  <div style={{ fontFamily: 'Nunito', fontSize: 13, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                    {o.label}{active && <span>✓</span>}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, lineHeight: 1.4, marginTop: 10, fontWeight: 600 }}>
            💡 Replan after switching to refresh the suggestions.
          </div>
        </div>
      </div>

      {/* City — used by AI plan to suggest local date spots */}
      <div className="bf-rise-2" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={kicker(theme)}>Your city</div>
          <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, lineHeight: 1.4, margin: '4px 0 10px', fontWeight: 600 }}>
            AI plan uses this to suggest 3 specific date spots near you per idea.
          </div>
          <input
            value={state.profile?.city || ''}
            onChange={e => setState(prev => ({ ...prev, profile: { ...prev.profile, city: e.target.value } }))}
            placeholder="e.g. Brooklyn, NY"
            style={{
              ...inputStyle, width: '100%', boxSizing: 'border-box',
              background: 'rgba(255,255,255,0.55)',
              backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
              border: '1px solid rgba(255,255,255,0.7)',
              color: theme.plum,
            }}
          />
        </div>
      </div>

      <div className="bf-rise-3" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={kicker(theme)}>Color theme</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 8 }}>
            {themes.map(name => {
              const t = THEMES[name];
              const active = state.settings.theme === name;
              return (
                <div key={name} onClick={() => setState(prev => ({ ...prev, settings: { ...prev.settings, theme: name } }))} style={{
                  borderRadius: 14, padding: 8, cursor: 'pointer',
                  background: active
                    ? `linear-gradient(135deg, ${t.coral || t.primary}, ${t.coralDeep || t.primary})`
                    : 'rgba(255,255,255,0.55)',
                  backdropFilter: active ? 'none' : 'blur(8px)',
                  WebkitBackdropFilter: active ? 'none' : 'blur(8px)',
                  border: active ? 'none' : '1px solid rgba(255,255,255,0.6)',
                  boxShadow: active ? `0 6px 14px -6px ${t.primary}aa` : 'none',
                }}>
                  <div style={{ display: 'flex', gap: 3, marginBottom: 6 }}>
                    <div style={{ flex: 1, height: 22, borderRadius: 6, background: t.primary }}/>
                    <div style={{ flex: 1, height: 22, borderRadius: 6, background: t.rose }}/>
                    <div style={{ flex: 1, height: 22, borderRadius: 6, background: t.butter }}/>
                  </div>
                  <div style={{ fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, color: active ? '#fff' : theme.plum, textTransform: 'capitalize', textAlign: 'center' }}>{name}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Budget picker */}
      <div className="bf-rise-4" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={kicker(theme)}>Budget</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
            {BUDGETS.map(b => {
              const active = (state.settings?.budget || DEFAULT_BUDGET) === b.id;
              return (
                <div key={b.id} onClick={() => setState(prev => ({ ...prev, settings: { ...prev.settings, budget: b.id } }))} style={{
                  borderRadius: 14, padding: '10px 12px', cursor: 'pointer',
                  background: active
                    ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
                    : 'rgba(255,255,255,0.55)',
                  backdropFilter: active ? 'none' : 'blur(8px)',
                  WebkitBackdropFilter: active ? 'none' : 'blur(8px)',
                  border: active ? 'none' : '1px solid rgba(255,255,255,0.6)',
                  boxShadow: active ? `0 6px 14px -6px ${theme.coral}aa` : 'none',
                  color: active ? '#fff' : theme.plum,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 16 }}>{b.emoji}</span>
                      <span style={{ fontFamily: 'Nunito', fontSize: 13, fontWeight: 800 }}>{b.label}</span>
                    </div>
                    {active && <span style={{ fontWeight: 900 }}>✓</span>}
                  </div>
                  <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: active ? 'rgba(255,255,255,0.9)' : theme.plumLight, fontWeight: 600, marginTop: 4, lineHeight: 1.3 }}>
                    {b.caps
                      ? `small ≤$${b.caps.small} · bi ≤$${b.caps.biweekly} · big ≤$${b.caps.big}`
                      : 'no caps — suggest anything'}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, lineHeight: 1.4, marginTop: 10, fontWeight: 600 }}>
            💡 Takes effect when you replan. Ideas with unclear cost ("Varies", "Gift") are never filtered.
          </div>
        </div>
      </div>

      {/* Dates per month */}
      <div className="bf-rise-5" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={kicker(theme)}>Dates per month</div>
          <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, lineHeight: 1.4, margin: '4px 0 10px', fontWeight: 600 }}>
            Big date is always planned. Pick how many biweekly dates you want on top.
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {DATE_FREQUENCIES.map(f => {
              const active = (state.settings?.dateFreq || DEFAULT_DATE_FREQ) === f.id;
              return (
                <div key={f.id} onClick={() => setState(prev => ({ ...prev, settings: { ...prev.settings, dateFreq: f.id } }))} style={{
                  flex: 1, borderRadius: 14, padding: '10px 8px', cursor: 'pointer',
                  textAlign: 'center',
                  background: active
                    ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
                    : 'rgba(255,255,255,0.55)',
                  backdropFilter: active ? 'none' : 'blur(8px)',
                  WebkitBackdropFilter: active ? 'none' : 'blur(8px)',
                  border: active ? 'none' : '1px solid rgba(255,255,255,0.6)',
                  boxShadow: active ? `0 6px 14px -6px ${theme.coral}aa` : 'none',
                  color: active ? '#fff' : theme.plum,
                }}>
                  <div style={{ fontSize: 20, marginBottom: 2 }}>{f.emoji}</div>
                  <div style={{ fontFamily: 'Nunito', fontSize: 13, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                    {f.label}{active && <span>✓</span>}
                  </div>
                  <div style={{ fontFamily: 'Nunito', fontSize: 10, color: active ? 'rgba(255,255,255,0.9)' : theme.plumLight, fontWeight: 600, marginTop: 2 }}>
                    {f.blurb}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, lineHeight: 1.4, marginTop: 10, fontWeight: 600 }}>
            💡 Takes effect when you replan.
          </div>
        </div>
      </div>

      {/* Small-gesture cadence */}
      <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={kicker(theme)}>Daily rhythm</div>
          <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, lineHeight: 1.4, margin: '4px 0 10px', fontWeight: 600 }}>
            How often you want small gestures planned — a note, {p.poss} favorite coffee, a compliment.
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {SMALL_CADENCES.map(c => {
              const active = (state.settings?.smallCadence || DEFAULT_CADENCE) === c.id;
              return (
                <div key={c.id} onClick={() => setState(prev => ({ ...prev, settings: { ...prev.settings, smallCadence: c.id } }))} style={{
                  flex: 1, borderRadius: 14, padding: '10px 8px', cursor: 'pointer',
                  textAlign: 'center',
                  background: active
                    ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
                    : 'rgba(255,255,255,0.55)',
                  backdropFilter: active ? 'none' : 'blur(8px)',
                  WebkitBackdropFilter: active ? 'none' : 'blur(8px)',
                  border: active ? 'none' : '1px solid rgba(255,255,255,0.6)',
                  boxShadow: active ? `0 6px 14px -6px ${theme.coral}aa` : 'none',
                  color: active ? '#fff' : theme.plum,
                }}>
                  <div style={{ fontSize: 20, marginBottom: 2 }}>{c.emoji}</div>
                  <div style={{ fontFamily: 'Nunito', fontSize: 13, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                    {c.label}{active && <span>✓</span>}
                  </div>
                  <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: active ? 'rgba(255,255,255,0.9)' : theme.plumLight, fontWeight: 600, marginTop: 2 }}>
                    {c.perWeek}×/week
                  </div>
                  <div style={{ fontFamily: 'Nunito', fontSize: 10, color: active ? 'rgba(255,255,255,0.9)' : theme.plumLight, fontWeight: 600, marginTop: 1 }}>
                    {c.blurb}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Notifications */}
      <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={kicker(theme)}>Notifications</div>
          <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, lineHeight: 1.4, margin: '4px 0 10px', fontWeight: 600 }}>
            Pick which gentle nudges you want.
          </div>
          {[
            { key: 'today',  hourKey: 'todayHour',  defaultHour: 9,  label: 'Morning of',     blurb: 'Ping when something\'s on today.' },
            { key: 'prep',   hourKey: 'prepHour',   defaultHour: 18, label: 'Day before',     blurb: 'Reminder if a date\'s prep checklist isn\'t done.' },
            { key: 'sunday', hourKey: 'sundayHour', defaultHour: 17, label: 'Sunday wrap-up', blurb: 'Sunday nudge if fewer than 2 small gestures done.' },
          ].map(({ key, hourKey, defaultHour, label, blurb }) => {
            const on = state.settings?.notifications?.[key] !== false;
            const hourRaw = state.settings?.notifications?.[hourKey];
            const hour = Number.isFinite(hourRaw) ? hourRaw : defaultHour;
            const setNotif = (patch) => setState(prev => ({
              ...prev,
              settings: {
                ...prev.settings,
                notifications: {
                  ...(prev.settings?.notifications || {}),
                  ...patch,
                },
              },
            }));
            return (
              <div key={key} style={{
                padding: '10px 12px', borderRadius: 14,
                background: 'rgba(255,255,255,0.55)',
                backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
                border: on ? `1.5px solid ${theme.coral}80` : '1px solid rgba(255,255,255,0.6)',
                marginBottom: 6,
              }}>
                <div onClick={() => setNotif({ [key]: !on })} style={{
                  display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer',
                }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontFamily: 'Nunito', fontSize: 13.5, fontWeight: 800, color: theme.plum }}>
                      {label}
                    </div>
                    <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 600, marginTop: 2, lineHeight: 1.3 }}>
                      {blurb}
                    </div>
                  </div>
                  <div style={{
                    width: 38, height: 22, borderRadius: 999,
                    background: on ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})` : 'rgba(255,255,255,0.7)',
                    border: on ? 'none' : '1px solid rgba(0,0,0,0.06)',
                    position: 'relative', flexShrink: 0,
                    boxShadow: on ? `0 4px 10px -4px ${theme.coral}aa` : 'none',
                    transition: 'background 0.18s ease',
                  }}>
                    <div style={{
                      position: 'absolute', top: 2, left: on ? 18 : 2,
                      width: 18, height: 18, borderRadius: 9, background: '#fff',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.18)',
                      transition: 'left 0.18s ease',
                    }}/>
                  </div>
                </div>
                {on && (
                  <div style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    marginTop: 8, paddingTop: 8, borderTop: `1px dashed ${theme.coral}60`,
                  }}>
                    <label htmlFor={`notif-time-${key}`} style={{
                      fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 700, color: theme.plumLight,
                    }}>
                      Time
                    </label>
                    <input
                      id={`notif-time-${key}`}
                      type="time"
                      value={`${String(hour).padStart(2, '0')}:00`}
                      onChange={(e) => {
                        const [hh] = (e.target.value || '').split(':');
                        const h = Math.min(23, Math.max(0, parseInt(hh, 10)));
                        if (Number.isFinite(h)) setNotif({ [hourKey]: h });
                      }}
                      style={{
                        background: 'rgba(255,255,255,0.7)',
                        backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
                        color: theme.plum,
                        border: '1px solid rgba(255,255,255,0.7)', borderRadius: 10,
                        padding: '6px 10px', fontFamily: 'Nunito', fontSize: 13, fontWeight: 700,
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, marginBottom: 2 }}>AI assistance</div>
              <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, lineHeight: 1.4, fontWeight: 600 }}>
                Use AI to author custom ideas from {p.poss} bio. Off = built-in library only.
              </div>
            </div>
            <div onClick={() => setAiEnabled(!aiEnabled)} style={{
              width: 50, height: 28, borderRadius: 14, cursor: 'pointer',
              background: aiEnabled
                ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
                : 'rgba(255,255,255,0.7)',
              border: aiEnabled ? 'none' : '1px solid rgba(0,0,0,0.06)',
              boxShadow: aiEnabled ? `0 4px 10px -4px ${theme.coral}aa` : 'none',
              position: 'relative', flexShrink: 0,
              transition: 'background 0.2s',
            }}>
              <div style={{
                position: 'absolute', top: 2, left: aiEnabled ? 24 : 2,
                width: 24, height: 24, borderRadius: 12, background: '#fff',
                transition: 'left 0.2s',
                boxShadow: '0 1px 3px rgba(0,0,0,0.18)',
              }}/>
            </div>
          </div>
        </div>
      </div>

      <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, marginBottom: 4 }}>
            Next <span style={{
              fontStyle: 'italic',
              backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
              WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
            }}>plan</span>
          </div>
          <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, marginBottom: 10, lineHeight: 1.4, fontWeight: 600 }}>
            {state.nextSchedule
              ? `Queued for ${queuedStart ? fmtDate(queuedStart) : 'the next cycle'}${queuedEnd ? ` through ${fmtDate(queuedEnd)}` : ''}. Current plan stays active${currentPlanEnd ? ` through ${fmtDate(currentPlanEnd)}` : ''}.`
              : !hasActiveSchedule
                ? 'No active plan yet. Finish onboarding or replace the current plan to start fresh.'
              : canQueueNext
                ? `Current plan has ${formatDaysLeft(daysRemaining)}. Generate the next 4 weeks now; it starts ${nextStart ? fmtDate(nextStart) : 'after this plan'} and keeps current items untouched.`
                : `Available when the active plan has under 2 weeks left. ${formatDaysLeft(daysRemaining)} right now.`}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Btn size="sm" style={{ width: '100%' }} onClick={nextAction} disabled={!canQueueNext && !state.nextSchedule}>
              {state.nextSchedule
                ? (aiEnabled ? '✨ Refresh queued plan with AI' : 'Refresh queued plan')
                : canQueueNext
                  ? (aiEnabled ? '✨ Generate next plan with AI' : 'Generate next plan')
                  : 'Available under 2 weeks left'}
            </Btn>
            {(canQueueNext || state.nextSchedule) && aiEnabled && (
              <Btn size="sm" variant="secondary" style={{ width: '100%' }} onClick={queueNextSeedPlan}>
                Use seed library instead
              </Btn>
            )}
          </div>
        </div>
      </div>

      <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, marginBottom: 4 }}>
            Replace <span style={{
              fontStyle: 'italic',
              backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
              WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
            }}>current plan</span>
          </div>
          <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, marginBottom: 10, lineHeight: 1.4, fontWeight: 600 }}>
            Replans the active 4 weeks now. Completed items and memories are kept, but current suggestions are replaced.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {aiEnabled && (
              <Btn size="sm" style={{ width: '100%' }} onClick={() => go('planAI')}>
                ✨ AI plan — 4 weeks of custom ideas
              </Btn>
            )}
            <Btn size="sm" variant={aiEnabled ? 'secondary' : undefined} style={{ width: '100%' }} onClick={regenerate}>
              Replan from seed library
            </Btn>
          </div>
        </div>
      </div>

      <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, marginBottom: 4 }}>Edit {p.poss} profile</div>
          <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, marginBottom: 10, lineHeight: 1.4, fontWeight: 600 }}>
            Update {p.poss} name, dates, or redo the likes walkthrough.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn size="sm" variant="secondary" style={{ flex: 1 }} onClick={() => go('profile')}>Quick edit</Btn>
            <Btn size="sm" style={{ flex: 1 }} onClick={() => go('onboarding_edit')}>Redo walkthrough</Btn>
          </div>
        </div>
      </div>

      {/* Blacklist management */}
      <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
            <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum }}>Never suggest 🚫</div>
            <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 700 }}>
              {(state.blacklist || []).length} hidden
            </div>
          </div>
          <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, marginBottom: 10, lineHeight: 1.4, fontWeight: 600 }}>
            Ideas you marked to never see again. Tap to restore.
          </div>
          {(state.blacklist || []).length === 0 ? (
            <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, fontStyle: 'italic', padding: '6px 0' }}>
              Nothing blacklisted yet. Use the 🚫 button when swapping ideas.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {(state.blacklist || []).map(id => {
                const idea = ideaById(id, state.customIdeas);
                if (!idea) return null;
                return (
                  <div key={id} style={{
                    display: 'flex', alignItems: 'center', gap: 10,
                    background: 'rgba(255,255,255,0.55)',
                    backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
                    border: '1px solid rgba(255,255,255,0.6)',
                    borderRadius: 12, padding: '8px 12px',
                  }}>
                    <div style={{ fontSize: 18 }}>{idea.icon}</div>
                    <div style={{ flex: 1, fontFamily: 'Nunito', fontSize: 13, color: theme.plum, fontWeight: 700, lineHeight: 1.2 }}>
                      {idea.title}
                    </div>
                    <div onClick={() => {
                      setState(prev => ({ ...prev, blacklist: (prev.blacklist || []).filter(x => x !== id) }));
                    }} style={{
                      background: `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`,
                      boxShadow: `0 4px 10px -4px ${theme.coral}aa`,
                      borderRadius: 999, padding: '5px 12px', cursor: 'pointer',
                      fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, color: '#fff',
                    }}>
                      Restore
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div style={{ padding: '14px 18px calc(120px + var(--bf-safe-bottom, 0px))', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14, border: `1.5px dashed ${theme.coral}80` }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, marginBottom: 4 }}>Reset everything</div>
          <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, marginBottom: 10, lineHeight: 1.4, fontWeight: 600 }}>
            Wipes all data and starts over. This can't be undone.
          </div>
          {!confirmReset ? (
            <Btn size="sm" variant="secondary" style={{ width: '100%' }} onClick={() => setConfirmReset(true)}>Reset</Btn>
          ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <Btn size="sm" variant="secondary" style={{ flex: 1 }} onClick={() => setConfirmReset(false)}>Cancel</Btn>
              <Btn size="sm" style={{ flex: 1, background: '#C55' }} onClick={async () => {
                await deleteState();
                setState({ ...DEFAULT_STATE });
              }}>Yes, reset</Btn>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function formatDaysLeft(days) {
  if (days == null) return 'no active plan';
  if (days < 0) return 'ended';
  if (days === 0) return 'its last day today';
  if (days === 1) return '1 day left';
  return `${days} days left`;
}
