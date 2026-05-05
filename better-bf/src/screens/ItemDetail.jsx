// Detail view for biweekly date and small gesture items. Shows the idea,
// matched-tag rationale, optional journal note that gets saved as a memory
// when marked done, and swap / done controls.

import { useState } from 'react';
import { useTheme } from '../theme.js';
import { ideaById, defaultChecklist } from '../lib/schedule.js';
import { flattenProfile } from '../lib/scoring.js';
import { spotMapsUrl } from '../lib/spots.js';
import { fmtDate, fmtDayShort, parseDate } from '../lib/dates.js';
import {
  Btn, BackBtn, Chip, inputStyle,
} from '../components/primitives.jsx';
import { EmptyScreen } from '../components/EmptyScreen.jsx';

export function ItemDetail({ state, setState, go, itemId, kind }) {
  const theme = useTheme();
  const list = kind === 'biweekly' ? state.schedule?.biweekly : state.schedule?.small;
  const item = list?.find(x => x.id === itemId);
  if (!item) return <EmptyScreen go={go} msg="Item not found."/>;
  const idea = ideaById(item.ideaId, state.customIdeas);
  if (!idea) return <EmptyScreen go={go} msg="Idea missing."/>;
  const d = parseDate(item.date);
  const done = !!state.completions[item.id]?.done;
  const favored = (state.favorites || []).includes(idea.id);
  const toggleFav = () => {
    setState(prev => {
      const favs = prev.favorites || [];
      const next = favs.includes(idea.id) ? favs.filter(x => x !== idea.id) : [...favs, idea.id];
      return { ...prev, favorites: next };
    });
  };
  const [note, setNote] = useState(state.completions[item.id]?.note || '');

  const mark = () => {
    if (done) {
      setState(prev => {
        const c = { ...prev.completions };
        delete c[item.id];
        return { ...prev, completions: c };
      });
    } else {
      const cleanNote = note.trim();
      setState(prev => {
        const existing = prev.completions[item.id] || {};
        return {
          ...prev,
          completions: { ...prev.completions, [item.id]: { ...existing, done: true, completedAt: Date.now(), note: cleanNote } },
          memories: [...prev.memories, {
            id: `mem_${Date.now()}`,
            sourceId: item.id,
            date: fmtDate(new Date()),
            title: idea.title,
            type: kind === 'biweekly' ? 'date' : 'small',
            note: cleanNote,
            emoji: idea.icon,
          }],
        };
      });
      go('home');
    }
  };

  const swap = () => go('swapPicker', { scope: kind, currentIdeaId: item.ideaId, swapId: item.id });

  const moveDate = (newDate) => {
    if (!newDate) return;
    const listKey = kind === 'biweekly' ? 'biweekly' : 'small';
    setState(prev => ({
      ...prev,
      schedule: {
        ...prev.schedule,
        [listKey]: (prev.schedule[listKey] || []).map(x =>
          x.id === item.id ? { ...x, date: newDate } : x
        ),
      },
    }));
  };

  const { loves } = flattenProfile(state.profile);
  const why = idea.tags
    .filter(t => loves.some(l => l.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(l.toLowerCase())))
    .slice(0, 2)
    .map(t => loves.find(l => l.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(l.toLowerCase())) || t)
    .join(', ');

  // Biweekly dates get a prep checklist too. Small gestures don't — they're
  // quick enough that the main blurb is the entire plan.
  const showChecklist = kind === 'biweekly';
  const checks = showChecklist
    ? (state.biweeklyChecklist?.[item.id] || item.checklist || defaultChecklist(idea))
    : [];
  const updateCheck = (i) => {
    const next = [...checks];
    next[i] = { ...next[i], done: !next[i].done };
    setState(prev => ({
      ...prev,
      biweeklyChecklist: { ...(prev.biweeklyChecklist || {}), [item.id]: next },
    }));
  };

  return (
    <div style={{ height: '100%', overflowY: 'auto', position: 'relative' }}>
      <div style={{ padding: '28px 18px 0', position: 'relative', zIndex: 2 }}>
        <BackBtn onClick={() => go('home')}/>
      </div>

      <div style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2, textAlign: 'center' }}>
        <div style={{
          width: 100, height: 100, borderRadius: 30, margin: '0 auto',
          background: `linear-gradient(135deg, ${theme.peach}, ${theme.rose})`,
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 50,
          boxShadow: `0 4px 0 ${theme.coral}`,
        }}>{idea.icon}</div>
        <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.coral, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1, marginTop: 14 }}>
          {kind === 'biweekly' ? 'Biweekly date' : 'Small gesture'} · {fmtDayShort[d.getDay()]} {fmtDate(d)}
        </div>
        <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 26, color: theme.plum, margin: '4px 16px 10px', lineHeight: 1.15 }}>
          {idea.title}
        </h1>
        {idea.blurb && (
          <p style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plumLight, margin: '0 16px 12px', lineHeight: 1.5 }}>
            {idea.blurb}
          </p>
        )}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
          <Chip>⏱ {idea.duration}</Chip>
          <Chip>💰 {idea.cost}</Chip>
          <Chip onClick={toggleFav} title={favored ? 'Unfavorite — stop boosting this idea' : 'Favorite — +20 boost so this pops up more'}
            color={favored ? theme.coral : theme.rose}>
            {favored ? '❤️ Favorited' : '🤍 Favorite'}
          </Chip>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'center', marginTop: 12 }}>
          <span style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, fontWeight: 700 }}>Move to</span>
          <input type="date" value={item.date} onChange={e => moveDate(e.target.value)}
            style={{ ...inputStyle, width: 'auto', padding: '7px 12px', fontSize: 13 }}/>
        </div>
      </div>

      {idea.spot && (
        <div style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ background: theme.card, borderRadius: 18, padding: 12, boxShadow: `0 3px 0 ${theme.peach}`, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <div style={{ fontSize: 20, lineHeight: 1 }}>📍</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: 'Nunito', fontSize: 10, color: theme.coral, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7 }}>
                Where to go
              </div>
              <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 16, color: theme.plum, lineHeight: 1.15, marginTop: 2 }}>
                {idea.spot.name}
              </div>
              {idea.spot.neighborhood && (
                <div style={{ fontFamily: 'Nunito', fontSize: 11.5, color: theme.plumLight, fontWeight: 700, marginTop: 2 }}>
                  {idea.spot.neighborhood}
                </div>
              )}
              {idea.spot.why && (
                <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plum, lineHeight: 1.4, marginTop: 5, fontWeight: 600 }}>
                  {idea.spot.why}
                </div>
              )}
              {(() => {
                const mapsUrl = spotMapsUrl(idea.spot, state.profile?.city);
                const siteUrl = idea.spot?.url;
                if (!mapsUrl && !siteUrl) return null;
                const linkStyle = {
                  display: 'inline-block', marginTop: 7, marginRight: 6,
                  padding: '4px 9px', borderRadius: 999,
                  background: theme.coral, color: '#fff',
                  fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800,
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

      {why && (
        <div style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ background: theme.sand, borderRadius: 16, padding: 12, display: 'flex', gap: 9, alignItems: 'flex-start' }}>
            <span style={{ fontSize: 16 }}>💡</span>
            <div style={{ fontFamily: 'Nunito', fontSize: 13, color: theme.plum, lineHeight: 1.4 }}>
              <b>Why:</b> matches <b>{why}</b>
            </div>
          </div>
        </div>
      )}

      {showChecklist && checks.length > 0 && (
        <div style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, margin: 0 }}>Prep checklist</h3>
            <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 700 }}>
              {checks.filter(c => c.done).length}/{checks.length}
            </div>
          </div>
          <div style={{ background: theme.card, borderRadius: 18, padding: 4 }}>
            {checks.map((c, i) => (
              <div key={i} onClick={() => updateCheck(i)} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', cursor: 'pointer',
                borderBottom: i < checks.length - 1 ? `1px solid ${theme.peach}` : 'none',
              }}>
                <div style={{
                  width: 20, height: 20, borderRadius: 10,
                  background: c.done ? theme.coral : 'transparent',
                  border: `2px solid ${c.done ? theme.coral : theme.plumLight}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}>
                  {c.done && <svg width="10" height="8" viewBox="0 0 12 9"><path d="M1 4 L4 7 L11 1" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                </div>
                <div style={{
                  flex: 1, fontFamily: 'Nunito', fontSize: 13.5, color: theme.plum, fontWeight: 600,
                  textDecoration: c.done ? 'line-through' : 'none', opacity: c.done ? 0.55 : 1,
                }}>{c.label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 }}>
          A note for the journal (optional)
        </div>
        <textarea value={note} onChange={e => {
          const nextNote = e.target.value;
          setNote(nextNote);
          setState(prev => {
            const c = prev.completions[item.id] || {};
            const completions = { ...prev.completions, [item.id]: { ...c, note: nextNote } };
            const memories = c.done
              ? prev.memories.map(m => m.sourceId === item.id ? { ...m, note: nextNote.trim() } : m)
              : prev.memories;
            return { ...prev, completions, memories };
          });
        }}
          placeholder={`How'd it go? "${idea.icon} …"`}
          style={{ ...inputStyle, minHeight: 70, resize: 'none' }}/>
      </div>

      <div style={{ padding: '18px 18px calc(120px + var(--bf-safe-bottom, 0px))', display: 'flex', gap: 10, position: 'relative', zIndex: 2 }}>
        <Btn variant="secondary" style={{ flex: 1 }} onClick={swap}>Swap idea</Btn>
        <Btn style={{ flex: 1.3 }} onClick={mark}>{done ? '↺ Undo done' : 'Mark done ✓'}</Btn>
      </div>
    </div>
  );
}

// ─── Swap picker (focused 5-option swap flow) ──────────
