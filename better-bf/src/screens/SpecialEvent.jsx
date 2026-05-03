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

export function SpecialEventScreen({ state, setState, go, eventId, kind }) {
  const theme = useTheme();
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
      <div style={{ height: '100%', overflowY: 'auto', background: theme.cream, position: 'relative', padding: '28px 18px' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 16 }}>
          <BackBtn onClick={() => go('home')}/>
          <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, color: theme.plum, margin: 0 }}>Special event</h1>
        </div>
        <div style={{ background: theme.card, borderRadius: 18, padding: 18, textAlign: 'center' }}>
          <div style={{ fontSize: 32, marginBottom: 8 }}>🗓️</div>
          <div style={{ fontFamily: 'Nunito', color: theme.plum, fontSize: 14.5, fontWeight: 700, marginBottom: 4 }}>No date set yet</div>
          <div style={{ fontFamily: 'Nunito', color: theme.plumLight, fontSize: 12.5, marginBottom: 14, lineHeight: 1.4 }}>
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

  // Header
  const header = (
    <div style={{ position: 'relative', overflow: 'hidden' }}>
      <div style={{ padding: '28px 18px 0', position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 10 }}>
        <BackBtn onClick={() => go('home')}/>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1 }}>
            {kind === 'birthday' ? `${p.possCap} birthday` : kind === 'valentines' ? "Valentine's Day" : 'Anniversary'} · {fmtDayShort[evt.date.getDay()]} {fmtDate(evt.date)}
          </div>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 24, color: theme.plum, margin: '2px 0 0', lineHeight: 1.1 }}>
            {headerLabel}
          </div>
        </div>
      </div>
      <div style={{ padding: '14px 18px 6px', position: 'relative', zIndex: 2, textAlign: 'center' }}>
        <div style={{
          display: 'inline-flex', alignItems: 'center', gap: 10,
          background: theme.card, borderRadius: 999, padding: '10px 18px',
          boxShadow: `0 4px 0 ${accent}66`,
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
      <div style={{ height: '100%', overflowY: 'auto', background: theme.cream, position: 'relative', paddingBottom: 'calc(40px + var(--bf-safe-bottom, 0px))' }}>
        {header}
        <div style={{ padding: '14px 18px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, margin: 0 }}>
            Matched to <span style={{ fontStyle: 'italic', color: theme.coral }}>{profile.partnerName || p.obj}</span>
          </h3>
          <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 700 }}>
            {ranked.length} ideas
          </div>
        </div>
        <div style={{ padding: '10px 18px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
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
    <div style={{ height: '100%', overflowY: 'auto', background: theme.cream, position: 'relative', paddingBottom: 'calc(40px + var(--bf-safe-bottom, 0px))' }}>
      {header}

      {/* Picked idea card */}
      <div style={{ padding: '14px 18px 0' }}>
        <div style={{
          background: `linear-gradient(135deg, ${accent} 0%, ${theme.coralDeep} 100%)`,
          borderRadius: 22, padding: 16, color: '#fff',
          boxShadow: `0 4px 0 ${theme.coralDeep}`,
          position: 'relative', overflow: 'hidden',
        }}>
          <Sparkle size={18} color="rgba(255,255,255,0.4)" style={{ position: 'absolute', top: 14, right: 18 }}/>
          <div style={{ fontFamily: 'Nunito', fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1, opacity: 0.9 }}>
            Locked in · {pickedIdea.icon}
          </div>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, lineHeight: 1.1, margin: '4px 0 6px' }}>
            {pickedIdea.title}
          </div>
          <div style={{ fontFamily: 'Nunito', fontSize: 12.5, opacity: 0.95, lineHeight: 1.4, marginBottom: 10 }}>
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

      {/* Prep checklist */}
      <div style={{ padding: '14px 18px 0' }}>
        <div style={{ background: theme.card, borderRadius: 20, padding: 14, boxShadow: `0 3px 0 ${theme.peach}` }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum }}>Prep checklist</div>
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
                  width: 22, height: 22, borderRadius: 7,
                  background: c.done ? theme.coral : 'transparent',
                  border: c.done ? `2px solid ${theme.coral}` : `2px solid ${theme.plumLight}55`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  flexShrink: 0,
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
        <div style={{ padding: '14px 18px 0' }}>
          <div style={{ background: theme.card, borderRadius: 20, padding: 14, boxShadow: `0 3px 0 ${theme.peach}`, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <div style={{ fontSize: 24, lineHeight: 1 }}>📍</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.coral, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7 }}>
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
                  padding: '5px 10px', borderRadius: 999,
                  background: theme.coral, color: '#fff',
                  fontFamily: 'Nunito', fontSize: 11, fontWeight: 800,
                  textDecoration: 'none',
                  boxShadow: `0 2px 0 ${theme.coralDeep}`,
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
                        style={{ ...linkStyle, background: siteUrl ? theme.plum : theme.coral, boxShadow: `0 2px 0 ${siteUrl ? theme.plumLight : theme.coralDeep}` }}>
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
      <div style={{ padding: '14px 18px 0' }}>
        <div style={{ background: theme.card, borderRadius: 20, padding: 14, boxShadow: `0 3px 0 ${theme.peach}` }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, marginBottom: 8 }}>Notes</div>
          <textarea value={plan?.notes || ''} onChange={e => updateNotes(e.target.value)} placeholder="Reservations, addresses, times, gift ideas..." style={{
            width: '100%', minHeight: 90, border: 'none', outline: 'none', resize: 'vertical',
            background: theme.cream, borderRadius: 12, padding: 12,
            fontFamily: 'Nunito', fontSize: 13.5, color: theme.plum, fontWeight: 600,
            boxSizing: 'border-box',
          }}/>
        </div>
      </div>

      {/* Actions */}
      <div style={{ padding: '18px 18px 0', display: 'flex', gap: 10 }}>
        <Btn variant="secondary" style={{ flex: 1 }} onClick={() => setMode('pick')}>Change idea</Btn>
        <Btn style={{ flex: 1 }} onClick={markDone}>{done ? '↺ Undo done' : 'Mark special done ✓'}</Btn>
      </div>
    </div>
  );
}

function SpecialIdeaCard({ idea, featured, profile, onPick, daysUntil }) {
  const theme = useTheme();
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
      background: featured ? `linear-gradient(135deg, ${theme.peach} 0%, ${theme.rose}55 100%)` : theme.card,
      borderRadius: 20, padding: 14, cursor: 'pointer',
      boxShadow: `0 3px 0 ${theme.peach}`,
      border: featured ? `2px solid ${theme.coral}` : '2px solid transparent',
      display: 'flex', gap: 12, alignItems: 'flex-start',
    }}>
      <div style={{
        width: 54, height: 54, flexShrink: 0,
        background: theme.cream, borderRadius: 16,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 28,
      }}>{idea.icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 2 }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, lineHeight: 1.15 }}>
            {idea.title}
          </div>
          {featured && <div style={{ background: theme.coral, color: '#fff', fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 900, padding: '2px 7px', borderRadius: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>Top match</div>}
        </div>
        <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, lineHeight: 1.4, marginBottom: 8 }}>
          {idea.blurb}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: why.length ? 8 : 0 }}>
          <div style={{ background: theme.card, borderRadius: 999, padding: '3px 9px', fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700, color: theme.plumLight }}>⏱ {idea.duration}</div>
          <div style={{ background: theme.card, borderRadius: 999, padding: '3px 9px', fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700, color: theme.plumLight }}>💰 {idea.cost}</div>
          {idea.prepDays && <div style={{
            background: tight ? '#FCE2DA' : theme.card, borderRadius: 999, padding: '3px 9px',
            fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700,
            color: tight ? theme.coralDeep : theme.plumLight,
          }}>
            📅 ~{idea.prepDays}d prep{tight ? ' — tight!' : ''}
          </div>}
        </div>
        {why.length > 0 && (
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {why.map(w => (
              <div key={w} style={{ background: theme.cream, color: theme.coralDeep, borderRadius: 999, padding: '3px 9px', fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700 }}>
                ✓ {w}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
