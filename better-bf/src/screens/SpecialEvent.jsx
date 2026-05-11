// Birthday / anniversary planning. Two modes: "pick" shows the top ideas
// ranked against her profile (with prep-time warnings if the event is
// closer than the idea's prepDays hint), and "plan" locks in the chosen
// idea with an auto-generated checklist and a notes field. State lives in
// specialPlans keyed by eventId so planning persists year-over-year.

import { useState, useMemo } from 'react';
import { useTheme } from '../theme.js';
import { specialIdeasFor } from '../data/specialIdeas.js';
import { rankIdeas, flattenProfile } from '../lib/scoring.js';
import { ideaById } from '../lib/schedule.js';
import { pronouns } from '../lib/pronouns.js';
import { fmtDate, fmtDayShort } from '../lib/dates.js';
import { spotMapsUrl } from '../lib/spots.js';
import {
  getUpcomingSpecials, specialCompletionId, specialLabel, specialPrepChecklist,
} from '../lib/specials.js';
import {
  Sparkle, Btn, BackBtn, pillStyle,
} from '../components/primitives.jsx';
import { getGlass, kicker, tileGradient } from '../lib/aurora.jsx';

export function SpecialEventScreen({ state, setState, go, eventId, kind }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const { profile, specialPlans = {} } = state;
  const p = pronouns(profile);

  // Recompute current upcoming event for this kind
  const upcoming = getUpcomingSpecials(profile);
  const evt = upcoming.find(e => e.id === eventId) || upcoming.find(e => e.kind === kind) || null;

  const plan = (evt && specialPlans[evt.id]) || null;
  const pool = specialIdeasFor(kind, profile?.partnerKind);
  const blacklist = state.blacklist || [];
  const favorites = state.favorites || [];
  const ranked = useMemo(() => rankIdeas(pool, profile, blacklist, { favorites }), [profile, kind, blacklist.length, favorites.length]);

  const [mode, setMode] = useState(plan?.ideaId ? 'plan' : 'pick');
  const pickedIdea = plan?.ideaId ? ideaById(plan.ideaId, state.customIdeas) : null;
  const completionId = evt ? specialCompletionId(evt.id) : '';
  const done = completionId ? !!state.completions?.[completionId]?.done : false;

  if (!evt) {
    return (
      <div style={{ height: '100%', overflowY: 'auto', position: 'relative', padding: '28px 18px' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 16 }}>
          <BackBtn onClick={() => go('home')}/>
          <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, color: theme.plum, margin: 0 }}>Special event</h1>
        </div>
        <div style={{ ...glass, padding: 18, textAlign: 'center' }}>
          <div style={{ fontSize: 32, marginBottom: 8 }}>🗓️</div>
          <div style={{ fontFamily: 'Nunito', color: theme.plum, fontSize: 14.5, fontWeight: 700, marginBottom: 4 }}>No date set yet</div>
          <div style={{ fontFamily: 'Nunito', color: theme.plumLight, fontSize: 12.5, marginBottom: 14, lineHeight: 1.4, fontWeight: 600 }}>
            Add {p.poss} birthday or your anniversary in {p.poss} profile to get countdowns and special planning.
          </div>
          <Btn size="sm" onClick={() => go('profile')}>Edit {p.poss} profile →</Btn>
        </div>
      </div>
    );
  }

  const setPlan = (updater) => {
    setState(prev => {
      const cur = prev.specialPlans?.[evt.id] || { ideaId: null, checklist: [], notes: '', locked: false };
      const next = typeof updater === 'function' ? updater(cur) : updater;
      return { ...prev, specialPlans: { ...(prev.specialPlans || {}), [evt.id]: next } };
    });
  };

  const pickIdea = (idea) => {
    const checklist = specialPrepChecklist(idea, evt, profile);
    setPlan({ ideaId: idea.id, checklist, notes: plan?.notes || '', locked: false });
    setMode('plan');
  };

  const toggleCheck = (i) => {
    setPlan(prev => {
      const cl = [...(prev.checklist || [])];
      if (cl[i]) cl[i] = { ...cl[i], done: !cl[i].done };
      return { ...prev, checklist: cl };
    });
  };

  const updateNotes = (n) => setPlan(prev => ({ ...prev, notes: n }));

  const markDone = () => {
    if (!evt || !pickedIdea || !completionId) return;
    if (done) {
      setState(prev => {
        const completions = { ...prev.completions };
        delete completions[completionId];
        return { ...prev, completions };
      });
      return;
    }
    setState(prev => ({
      ...prev,
      completions: {
        ...prev.completions,
        [completionId]: {
          done: true,
          completedAt: Date.now(),
          kind: evt.kind,
          ideaId: pickedIdea.id,
        },
      },
      memories: [...prev.memories, {
        id: `mem_${Date.now()}`,
        date: fmtDate(new Date()),
        title: specialLabel(evt, prev.profile?.partnerName, prev.profile),
        type: 'special',
        note: (plan?.notes || '').trim() || pickedIdea.title,
        emoji: pickedIdea.icon,
      }],
    }));
  };

  const accent = kind === 'birthday' ? theme.rose : kind === 'valentines' ? theme.coral : theme.coral;
  const icon = kind === 'birthday' ? '🎂' : kind === 'valentines' ? '🌹' : '💝';
  const headerLabel = specialLabel(evt, profile.partnerName, profile);

  const header = (
    <div style={{ position: 'relative', overflow: 'hidden' }}>
      <div className="bf-rise" style={{ padding: '28px 18px 0', position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 10 }}>
        <BackBtn onClick={() => go('home')}/>
        <div style={{ flex: 1 }}>
          <div style={kicker(theme, theme.coralDeep)}>
            {kind === 'birthday' ? `${p.possCap} birthday` : kind === 'valentines' ? "Valentine's Day" : 'Anniversary'} · {fmtDayShort[evt.date.getDay()]} {fmtDate(evt.date)}
          </div>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 24, color: theme.plum, margin: '2px 0 0', lineHeight: 1.1 }}>
            <span style={{
              fontStyle: 'italic',
              backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
              WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
            }}>{headerLabel}</span>
          </div>
        </div>
      </div>
      <div className="bf-rise-1" style={{ padding: '14px 18px 6px', position: 'relative', zIndex: 2, textAlign: 'center' }}>
        <div style={{
          ...glass,
          display: 'inline-flex', alignItems: 'center', gap: 10,
          borderRadius: 999, padding: '10px 18px',
        }}>
          <div style={{ fontSize: 28 }}>{icon}</div>
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, color: theme.plum, lineHeight: 1 }}>
              {evt.daysUntil === 0 ? 'Today' : evt.daysUntil === 1 ? '1 day' : `${evt.daysUntil} days`}
            </div>
            <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.6 }}>
              until the big day
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (mode === 'pick' || !pickedIdea) {
    return (
      <div style={{ height: '100%', overflowY: 'auto', position: 'relative', paddingBottom: 'calc(40px + var(--bf-safe-bottom, 0px))' }}>
        {header}
        <div className="bf-rise-2" style={{ padding: '14px 18px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 20, color: theme.plum, margin: 0 }}>
            Matched to <span style={{ fontStyle: 'italic', color: theme.coral }}>{profile.partnerName || p.obj}</span>
          </h3>
          <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 700 }}>
            {ranked.length} ideas
          </div>
        </div>
        <div className="bf-rise-3" style={{ padding: '10px 18px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {ranked.map((idea, i) => (
            <SpecialIdeaCard key={idea.id} idea={idea} featured={i === 0} profile={profile} onPick={() => pickIdea(idea)} daysUntil={evt.daysUntil}/>
          ))}
        </div>
      </div>
    );
  }

  // Plan mode — show chosen idea and checklist
  const doneCount = (plan?.checklist || []).filter(c => c.done).length;
  const totalCount = (plan?.checklist || []).length;
const idea = ideaById(plan.ideaId, state.customIdeas);
  return (
    <div style={{ height: '100%', overflowY: 'auto', position: 'relative', paddingBottom: 'calc(40px + var(--bf-safe-bottom, 0px))' }}>
      {header}

      {/* Picked idea — solid showstopper card */}
      <div className="bf-rise-2" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{
          background: `linear-gradient(140deg, ${accent}, ${theme.coralDeep})`,
          borderRadius: 28, padding: 18, color: '#fff',
          boxShadow: `0 20px 50px -16px ${accent}cc`,
          position: 'relative', overflow: 'hidden',
        }}>
          <div style={{
            position: 'absolute', top: -60, right: -50, width: 180, height: 180, borderRadius: '50%',
            background: 'rgba(255,255,255,0.18)', filter: 'blur(36px)',
          }}/>
          <Sparkle className="bf-shimmer" size={18} color="rgba(255,216,138,0.6)" style={{ position: 'absolute', top: 14, right: 18 }}/>
          <Sparkle className="bf-shimmer" size={12} color="rgba(255,216,138,0.45)" style={{ position: 'absolute', top: 36, right: 44, animationDelay: '1s' }}/>
          <div style={{ position: 'relative' }}>
            <div style={{ fontFamily: 'Nunito', fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1, opacity: 0.92 }}>
              Locked in · {pickedIdea.icon}
            </div>
            <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, lineHeight: 1.1, margin: '4px 0 6px' }}>
              {pickedIdea.title}
            </div>
            <div style={{ fontFamily: 'Nunito', fontSize: 12.5, opacity: 0.95, lineHeight: 1.4, marginBottom: 10, fontWeight: 600 }}>
              {pickedIdea.blurb}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <div style={pillStyle}>⏱ {pickedIdea.duration}</div>
              <div style={pillStyle}>💰 {pickedIdea.cost}</div>
              {pickedIdea.prepDays && <div style={pillStyle}>📅 ~{pickedIdea.prepDays}d prep</div>}
              {done && <div style={pillStyle}>✓ done</div>}
            </div>
          </div>
        </div>
      </div>

      {/* Prep checklist */}
      <div className="bf-rise-3" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 19, color: theme.plum }}>Prep checklist</div>
            <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 700 }}>
              {doneCount}/{totalCount}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(plan?.checklist || []).map((c, i) => (
              <div key={i} onClick={() => toggleCheck(i)} style={{
                display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
                padding: '6px 2px',
              }}>
                <div style={{
                  width: 22, height: 22, borderRadius: 8,
                  background: c.done ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})` : 'rgba(255,255,255,0.4)',
                  border: c.done ? 'none' : `1.5px solid ${theme.plumLight}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  flexShrink: 0,
                  boxShadow: c.done ? `0 4px 10px -4px ${theme.coral}aa` : 'none',
                }}>
                  {c.done && <svg width="12" height="9" viewBox="0 0 14 10"><path d="M1 5 L5 9 L13 1" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                </div>
                <div style={{
                  fontFamily: 'Nunito', fontSize: 14, fontWeight: 600,
                  color: c.done ? theme.plumLight : theme.plum,
                  textDecoration: c.done ? 'line-through' : 'none',
                  flex: 1,
                }}>
                  {c.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {idea.spot && (
        <div className="bf-rise-4" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ ...glass, padding: 14, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <div style={{ fontSize: 24, lineHeight: 1 }}>📍</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={kicker(theme, theme.coralDeep)}>
                Where to go
              </div>
              <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, lineHeight: 1.15, marginTop: 2 }}>
                {idea.spot.name}
              </div>
              {idea.spot.neighborhood && (
                <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, fontWeight: 700, marginTop: 2 }}>
                  {idea.spot.neighborhood}
                </div>
              )}
              {idea.spot.why && (
                <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plum, lineHeight: 1.4, marginTop: 6, fontWeight: 600 }}>
                  {idea.spot.why}
                </div>
              )}
              {(() => {
                const mapsUrl = spotMapsUrl(idea.spot, state.profile?.city);
                const siteUrl = idea.spot?.url;
                if (!mapsUrl && !siteUrl) return null;
                const linkStyle = {
                  display: 'inline-block', marginTop: 8, marginRight: 6,
                  padding: '5px 12px', borderRadius: 999,
                  background: `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`,
                  color: '#fff',
                  fontFamily: 'Nunito', fontSize: 11, fontWeight: 800,
                  textDecoration: 'none',
                  boxShadow: `0 6px 14px -6px ${theme.coral}aa`,
                };
                return (
                  <>
                    {siteUrl && (
                      <a href={siteUrl} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                        Open site ↗
                      </a>
                    )}
                    {mapsUrl && (
                      <a href={mapsUrl} target="_blank" rel="noopener noreferrer"
                        style={{ ...linkStyle, background: siteUrl ? `linear-gradient(135deg, ${theme.plum}, ${theme.plumLight})` : linkStyle.background }}>
                        Open in Maps ↗
                      </a>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Notes */}
      <div className="bf-rise-5" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14 }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 19, color: theme.plum, marginBottom: 8 }}>Notes</div>
          <textarea value={plan?.notes || ''} onChange={e => updateNotes(e.target.value)} placeholder="Reservations, addresses, times, gift ideas..." style={{
            width: '100%', minHeight: 90, outline: 'none', resize: 'vertical',
            background: 'rgba(255,255,255,0.55)',
            backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
            border: '1px solid rgba(255,255,255,0.7)',
            borderRadius: 14, padding: 12,
            fontFamily: 'Nunito', fontSize: 13.5, color: theme.plum, fontWeight: 600,
            boxSizing: 'border-box',
          }}/>
        </div>
      </div>

      {/* Actions */}
      <div style={{ padding: '18px 18px 0', display: 'flex', gap: 10, position: 'relative', zIndex: 2 }}>
        <Btn variant="secondary" style={{ flex: 1 }} onClick={() => setMode('pick')}>Change idea</Btn>
        <Btn style={{ flex: 1 }} onClick={markDone}>{done ? '↺ Undo done' : 'Mark special done ✓'}</Btn>
      </div>
    </div>
  );
}

function SpecialIdeaCard({ idea, featured, profile, onPick, daysUntil }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const why = (() => {
    const { loves, likes } = flattenProfile(profile);
    const ll = profile.loveLanguages || [];
    const matches = [];
    const all = [...loves, ...likes, ...ll];
    for (const l of all) {
      const lowL = l.toLowerCase();
      for (const t of idea.tags || []) {
        if (lowL.includes(t.toLowerCase()) || t.toLowerCase().includes(lowL)) {
          matches.push(l); break;
        }
      }
    }
    return [...new Set(matches)].slice(0, 3);
  })();

  const tight = idea.prepDays && daysUntil < idea.prepDays;

  return (
    <div onClick={onPick} style={{
      ...glass,
      padding: 14, cursor: 'pointer',
      border: featured ? `1.5px solid ${theme.coral}` : glass.border,
      boxShadow: featured
        ? `0 14px 36px -14px ${theme.coral}aa, inset 0 1px 0 rgba(255,255,255,0.7)`
        : glass.boxShadow,
      display: 'flex', gap: 12, alignItems: 'flex-start',
    }}>
      <div style={{
        width: 56, height: 56, flexShrink: 0,
        background: tileGradient(theme, featured ? 'big' : 'special'),
        borderRadius: 16,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 28,
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45)',
      }}>{idea.icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 2 }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, lineHeight: 1.15 }}>
            {idea.title}
          </div>
          {featured && <div style={{
            background: `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`,
            color: '#fff',
            fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 900, padding: '2px 8px', borderRadius: 10,
            textTransform: 'uppercase', letterSpacing: 0.5,
            boxShadow: `0 4px 10px -4px ${theme.coral}aa`,
          }}>Top match</div>}
        </div>
        <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, lineHeight: 1.4, marginBottom: 8, fontWeight: 600 }}>
          {idea.blurb}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: why.length ? 8 : 0 }}>
          <div style={{ background: 'rgba(255,255,255,0.55)', borderRadius: 999, padding: '3px 9px', fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700, color: theme.plumLight, border: '1px solid rgba(255,255,255,0.6)' }}>⏱ {idea.duration}</div>
          <div style={{ background: 'rgba(255,255,255,0.55)', borderRadius: 999, padding: '3px 9px', fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700, color: theme.plumLight, border: '1px solid rgba(255,255,255,0.6)' }}>💰 {idea.cost}</div>
          {idea.prepDays && <div style={{
            background: tight ? 'rgba(252,226,218,0.7)' : 'rgba(255,255,255,0.55)',
            border: '1px solid rgba(255,255,255,0.6)',
            borderRadius: 999, padding: '3px 9px',
            fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700,
            color: tight ? theme.coralDeep : theme.plumLight,
          }}>
            📅 ~{idea.prepDays}d prep{tight ? ' — tight!' : ''}
          </div>}
        </div>
        {why.length > 0 && (
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {why.map(w => (
              <div key={w} style={{ background: 'rgba(255,255,255,0.55)', color: theme.coralDeep, borderRadius: 999, padding: '3px 9px', fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700, border: '1px solid rgba(255,255,255,0.6)' }}>
                ✓ {w}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
