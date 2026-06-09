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
import { getGlass, kicker, tileGradient } from '../lib/aurora.jsx';

export function ItemDetail({ state, setState, go, itemId, kind }) {
  const theme = useTheme();
  const glass = getGlass(theme);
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

      <div className="bf-rise" style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2, textAlign: 'center' }}>
        <div style={{
          width: 110, height: 110, borderRadius: 32, margin: '0 auto',
          background: tileGradient(theme, kind === 'biweekly' ? 'biweekly' : 'small'),
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 54,
          boxShadow: `0 18px 38px -14px ${theme.coral}aa, inset 0 1px 0 rgba(255,255,255,0.5)`,
        }}>{idea.icon}</div>
        <div style={{ ...kicker(theme, theme.coralDeep), marginTop: 14 }}>
          {kind === 'biweekly' ? 'Biweekly date' : 'Small gesture'} · {fmtDayShort[d.getDay()]} {fmtDate(d)}
        </div>
        <h1 style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 26, color: theme.plum, margin: '4px 16px 10px', lineHeight: 1.15 }}>
          <span style={{
            fontStyle: 'italic',
            backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
            WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
          }}>{idea.title}</span>
        </h1>
        {idea.blurb && (
          <p style={{ fontFamily: 'Quicksand', fontSize: 14, color: theme.plumLight, margin: '0 16px 12px', lineHeight: 1.5, fontWeight: 700 }}>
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
          <span style={{ fontFamily: 'Quicksand', fontSize: 12, color: theme.plumLight, fontWeight: 700 }}>Move to</span>
          <input type="date" value={item.date} onChange={e => moveDate(e.target.value)}
            style={{
              ...inputStyle, width: 'auto', padding: '7px 12px', fontSize: 13,
              background: 'var(--bf-fill, rgba(255,255,255,0.6))',
              backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
              border: '1px solid var(--bf-edge-strong, rgba(255,255,255,0.7))',
            }}/>
        </div>
      </div>

      {idea.spot && (
        <div className="bf-rise-1" style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ ...glass, padding: 12, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <div style={{ fontSize: 20, lineHeight: 1 }}>📍</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={kicker(theme, theme.coralDeep)}>
                Where to go
              </div>
              <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 16, color: theme.plum, lineHeight: 1.15, marginTop: 2 }}>
                {idea.spot.name}
              </div>
              {idea.spot.neighborhood && (
                <div style={{ fontFamily: 'Quicksand', fontSize: 11.5, color: theme.plumLight, fontWeight: 700, marginTop: 2 }}>
                  {idea.spot.neighborhood}
                </div>
              )}
              {idea.spot.why && (
                <div style={{ fontFamily: 'Quicksand', fontSize: 12, color: theme.plum, lineHeight: 1.4, marginTop: 5, fontWeight: 700 }}>
                  {idea.spot.why}
                </div>
              )}
              {(() => {
                const mapsUrl = spotMapsUrl(idea.spot, state.profile?.city);
                const siteUrl = idea.spot?.url;
                if (!mapsUrl && !siteUrl) return null;
                const linkStyle = {
                  display: 'inline-block', marginTop: 7, marginRight: 6,
                  padding: '5px 11px', borderRadius: 999,
                  background: `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`,
                  color: '#fff',
                  fontFamily: 'Quicksand', fontSize: 10.5, fontWeight: 800,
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

      {why && (
        <div className="bf-rise-2" style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ ...glass, padding: 12, display: 'flex', gap: 9, alignItems: 'flex-start' }}>
            <span style={{ fontSize: 16 }}>💡</span>
            <div style={{ fontFamily: 'Quicksand', fontSize: 13, color: theme.plum, lineHeight: 1.4, fontWeight: 700 }}>
              <b>Why:</b> matches <b>{why}</b>
            </div>
          </div>
        </div>
      )}

      {showChecklist && checks.length > 0 && (
        <div className="bf-rise-3" style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <h3 style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 19, color: theme.plum, margin: 0 }}>Prep checklist</h3>
            <div style={{ fontFamily: 'Quicksand', fontSize: 11, color: theme.plumLight, fontWeight: 700 }}>
              {checks.filter(c => c.done).length}/{checks.length}
            </div>
          </div>
          <div style={{ ...glass, padding: 4 }}>
            {checks.map((c, i) => (
              <div key={i} onClick={() => updateCheck(i)} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', cursor: 'pointer',
                borderBottom: i < checks.length - 1 ? '1px solid var(--bf-edge-soft, rgba(255,255,255,0.5))' : 'none',
              }}>
                <div style={{
                  width: 22, height: 22, borderRadius: 11,
                  background: c.done ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})` : 'var(--bf-fill-soft)',
                  border: c.done ? 'none' : `1.5px solid ${theme.plumLight}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  boxShadow: c.done ? `0 4px 10px -4px ${theme.coral}aa` : 'none',
                }}>
                  {c.done && <svg width="11" height="9" viewBox="0 0 12 9"><path d="M1 4 L4 7 L11 1" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                </div>
                <div style={{
                  flex: 1, fontFamily: 'Quicksand', fontSize: 13.5, color: theme.plum, fontWeight: 700,
                  textDecoration: c.done ? 'line-through' : 'none', opacity: c.done ? 0.55 : 1,
                }}>{c.label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bf-rise-4" style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...kicker(theme), marginBottom: 6 }}>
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
          style={{
            ...inputStyle, minHeight: 70, resize: 'none',
            background: 'var(--bf-fill, rgba(255,255,255,0.55))',
            backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
            border: '1px solid var(--bf-edge-strong, rgba(255,255,255,0.7))',
          }}/>
      </div>

      <div style={{ padding: '18px 18px calc(120px + var(--bf-safe-bottom, 0px))', display: 'flex', gap: 10, position: 'relative', zIndex: 2 }}>
        <Btn variant="secondary" style={{ flex: 1 }} onClick={swap}>Swap idea</Btn>
        <Btn style={{ flex: 1.3 }} onClick={mark}>{done ? '↺ Undo done' : 'Mark done ✓'}</Btn>
      </div>
    </div>
  );
}

// ─── Swap picker (focused 5-option swap flow) ──────────
