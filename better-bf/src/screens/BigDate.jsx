// Detail + planning view for the monthly big date — Aurora Glass variant.
// Solid coral hero (showstopper card), glass surfaces below.

import { useTheme } from '../theme.js';
import { ideaById, defaultChecklist } from '../lib/schedule.js';
import { flattenProfile } from '../lib/scoring.js';
import { spotMapsUrl } from '../lib/spots.js';
import { fmtDate, fmtDayShort, parseDate } from '../lib/dates.js';
import { pronouns } from '../lib/pronouns.js';
import {
  Sparkle, Heart, Btn, BackBtn, Chip, inputStyle,
} from '../components/primitives.jsx';
import { EmptyScreen } from '../components/EmptyScreen.jsx';
import { getGlass, kicker } from '../lib/aurora.jsx';
import { useState } from 'react';

export function BigDateScreen({ state, setState, go }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const p = pronouns(state.profile);
  const s = state.schedule?.big;
  if (!s) return <EmptyScreen go={go} msg="No big date planned yet."/>;
  const idea = ideaById(s.ideaId, state.customIdeas);
  if (!idea) return <EmptyScreen go={go} msg="Idea missing."/>;
  const d = parseDate(s.date);
  const done = !!state.completions[s.id]?.done;
  const favored = (state.favorites || []).includes(idea.id);
  const toggleFav = () => {
    setState(prev => {
      const favs = prev.favorites || [];
      const next = favs.includes(idea.id) ? favs.filter(x => x !== idea.id) : [...favs, idea.id];
      return { ...prev, favorites: next };
    });
  };
  const checks = state.bigChecklist[s.id] || s.checklist || defaultChecklist(idea, state.profile);
  const { loves } = flattenProfile(state.profile);
  const [note, setNote] = useState(state.completions[s.id]?.note || '');
  const whyList = idea.tags
    .filter(tag => loves.some(l => l.toLowerCase().includes(tag.toLowerCase()) || tag.toLowerCase().includes(l.toLowerCase())))
    .slice(0, 3)
    .map(t => `Matches ${p.poss} love: ${loves.find(l => l.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(l.toLowerCase())) || t}`);
  if (whyList.length === 0) {
    whyList.push(...idea.tags.slice(0, 2).map(t => `Has a ${t} element`));
  }
  whyList.push(`It's on a ${fmtDayShort[d.getDay()]} night — a great date slot`);

  const updateCheck = (i) => {
    const next = [...checks];
    next[i] = { ...next[i], done: !next[i].done };
    setState(prev => ({ ...prev, bigChecklist: { ...prev.bigChecklist, [s.id]: next } }));
  };

  const moveDate = (newDate) => {
    if (!newDate) return;
    setState(prev => ({
      ...prev,
      schedule: { ...prev.schedule, big: { ...prev.schedule.big, date: newDate } },
    }));
  };

  const swap = () => go('swapPicker', { scope: 'big', currentIdeaId: s.ideaId, bigId: s.id });
  const markDone = () => {
    if (done) {
      setState(prev => {
        const c = { ...prev.completions };
        delete c[s.id];
        return { ...prev, completions: c };
      });
    } else {
      const cleanNote = note.trim();
      setState(prev => {
        const existing = prev.completions[s.id] || {};
        return {
          ...prev,
          completions: { ...prev.completions, [s.id]: { ...existing, done: true, completedAt: Date.now(), note: cleanNote } },
          memories: [...prev.memories, {
            id: `mem_${Date.now()}`,
            sourceId: s.id,
            date: fmtDate(new Date()),
            title: idea.title,
            type: 'big',
            note: cleanNote,
            emoji: idea.icon,
          }],
        };
      });
    }
  };

  return (
    <div style={{ height: '100%', overflowY: 'auto', position: 'relative' }}>
      {/* Solid coral hero — showstopper card per spec */}
      <div className="bf-rise" style={{ position: 'relative', zIndex: 2 }}>
        <div style={{
          height: 260, position: 'relative', overflow: 'hidden',
          background: `linear-gradient(140deg, ${theme.coral}, ${theme.coralDeep})`,
          color: '#fff',
        }}>
          <div style={{
            position: 'absolute', top: -80, right: -60, width: 260, height: 260, borderRadius: '50%',
            background: 'rgba(255,255,255,0.18)', filter: 'blur(40px)',
          }}/>
          <div style={{
            position: 'absolute', bottom: -60, left: -50, width: 200, height: 200, borderRadius: '50%',
            background: 'rgba(255,216,138,0.25)', filter: 'blur(36px)',
          }}/>
          <Sparkle className="bf-shimmer" size={20} color="rgba(255,216,138,0.7)" style={{ position: 'absolute', top: 60, right: 40 }}/>
          <Sparkle className="bf-shimmer" size={14} color="rgba(255,216,138,0.5)" style={{ position: 'absolute', top: 100, right: 76, animationDelay: '1.2s' }}/>
          <Sparkle className="bf-shimmer" size={12} color="rgba(255,255,255,0.6)" style={{ position: 'absolute', top: 150, left: 50, animationDelay: '0.6s' }}/>
          <div style={{ position: 'absolute', top: 26, left: 16, zIndex: 3 }}>
            <BackBtn onClick={() => go('home')}/>
          </div>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ fontSize: 110, filter: 'drop-shadow(0 6px 18px rgba(0,0,0,0.28))' }}>{idea.icon}</div>
          </div>
        </div>
      </div>

      {/* Idea card — glass overlap */}
      <div className="bf-rise-1" style={{ padding: '0 18px', marginTop: -40, position: 'relative', zIndex: 3 }}>
        <div style={{ ...glass, padding: 20 }}>
          <div style={kicker(theme, theme.coralDeep)}>
            Monthly big date · {fmtDayShort[d.getDay()]} {fmtDate(d)}
          </div>
          <h1 style={{
            fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 28, color: theme.plum,
            margin: '4px 0 8px', lineHeight: 1.1,
          }}>
            <span style={{
              fontStyle: 'italic',
              backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
              WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
            }}>{idea.title}</span>
          </h1>
          <p style={{ fontFamily: 'Quicksand', fontSize: 14, color: theme.plumLight, lineHeight: 1.5, margin: 0, fontWeight: 700 }}>
            {idea.blurb}
          </p>
          <div style={{ display: 'flex', gap: 5, marginTop: 12, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center' }}>
            <Chip>⏱ {idea.duration}</Chip>
            <Chip>💰 {idea.cost}</Chip>
            {loves.length > 0 && <Chip color={theme.mint}>✨ Matched to {p.obj}</Chip>}
            <Chip onClick={toggleFav} title={favored ? 'Unfavorite — stop boosting this idea' : 'Favorite — +20 boost so this pops up more'}
              color={favored ? theme.coral : theme.rose}>
              {favored ? '❤️ Favorited' : '🤍 Favorite'}
            </Chip>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12 }}>
            <span style={{ fontFamily: 'Quicksand', fontSize: 12, color: theme.plumLight, fontWeight: 700 }}>Move to</span>
            <input type="date" value={s.date} onChange={e => moveDate(e.target.value)}
              style={{
                ...inputStyle, width: 'auto', padding: '7px 12px', fontSize: 13,
                background: 'var(--bf-fill)',
                backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
                border: '1px solid var(--bf-edge-strong)',
              }}/>
          </div>
        </div>
      </div>

      {idea.spot && (
        <div className="bf-rise-2" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ ...glass, padding: 14, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <div style={{ fontSize: 24, lineHeight: 1 }}>📍</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={kicker(theme, theme.coralDeep)}>Where to go</div>
              <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 18, color: theme.plum, lineHeight: 1.15, marginTop: 2 }}>
                {idea.spot.name}
              </div>
              {idea.spot.neighborhood && (
                <div style={{ fontFamily: 'Quicksand', fontSize: 12, color: theme.plumLight, fontWeight: 700, marginTop: 2 }}>
                  {idea.spot.neighborhood}
                </div>
              )}
              {idea.spot.why && (
                <div style={{ fontFamily: 'Quicksand', fontSize: 12.5, color: theme.plum, lineHeight: 1.4, marginTop: 6, fontWeight: 700 }}>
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
                  fontFamily: 'Quicksand', fontSize: 11, fontWeight: 800,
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

      <div className="bf-rise-3" style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <h3 style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 24, color: theme.plum, margin: '0 0 8px' }}>
          Why {state.profile.partnerName || p.subj}'ll love it
        </h3>
        <div style={{ ...glass, padding: 14, display: 'flex', flexDirection: 'column', gap: 7 }}>
          {whyList.map((w, i) => (
            <div key={i} style={{ display: 'flex', gap: 9, alignItems: 'flex-start' }}>
              <Heart size={12} color={theme.coral} style={{ marginTop: 3 }}/>
              <div style={{ fontFamily: 'Quicksand', fontSize: 13, color: theme.plum, lineHeight: 1.4, fontWeight: 700 }}>{w}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="bf-rise-4" style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <h3 style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 24, color: theme.plum, margin: '0 0 8px' }}>Prep checklist</h3>
        <div style={{ ...glass, padding: 4 }}>
          {checks.map((c, i) => (
            <div key={i} onClick={() => updateCheck(i)} style={{
              display: 'flex', alignItems: 'center', gap: 11, padding: '11px 13px', cursor: 'pointer',
              borderBottom: i < checks.length - 1 ? '1px solid var(--bf-edge-soft)' : 'none',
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
                flex: 1, fontFamily: 'Quicksand', fontSize: 14, color: theme.plum, fontWeight: 700,
                textDecoration: c.done ? 'line-through' : 'none', opacity: c.done ? 0.55 : 1,
              }}>{c.label}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="bf-rise-5" style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...kicker(theme), marginBottom: 6 }}>
          A note for the journal (optional)
        </div>
        <textarea value={note} onChange={e => {
          const nextNote = e.target.value;
          setNote(nextNote);
          setState(prev => {
            const c = prev.completions[s.id] || {};
            const completions = { ...prev.completions, [s.id]: { ...c, note: nextNote } };
            const memories = c.done
              ? prev.memories.map(m => m.sourceId === s.id ? { ...m, note: nextNote.trim() } : m)
              : prev.memories;
            return { ...prev, completions, memories };
          });
        }}
          placeholder={`How'd it go? "${idea.icon} …"`}
          style={{
            ...inputStyle, minHeight: 70, resize: 'none',
            background: 'var(--bf-fill)',
            backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
            border: '1px solid var(--bf-edge-strong)',
          }}/>
      </div>
      <div style={{ padding: '18px 18px calc(40px + var(--bf-safe-bottom, 0px))', display: 'flex', gap: 10, position: 'relative', zIndex: 2 }}>
        <Btn variant="secondary" style={{ flex: 1 }} onClick={swap}>Swap idea</Btn>
        <Btn style={{ flex: 1.5 }} onClick={markDone}>{done ? '↺ Undo' : 'Mark done ✓'}</Btn>
      </div>
    </div>
  );
}
