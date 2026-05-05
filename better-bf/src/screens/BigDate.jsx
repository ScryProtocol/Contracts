// Detail + planning view for the monthly big date. Shows hero card, idea
// blurb, "why your partner'll love it" matched tags, prep checklist (stored
// in bigChecklist so swapping preserves the current idea's state), plus the
// done/undo + swap-idea buttons at the bottom.

import { useTheme } from '../theme.js';
import { ideaById, defaultChecklist } from '../lib/schedule.js';
import { flattenProfile } from '../lib/scoring.js';
import { spotMapsUrl } from '../lib/spots.js';
import { fmtDate, fmtDayShort, parseDate } from '../lib/dates.js';
import { pronouns } from '../lib/pronouns.js';
import {
  Blob, Sparkle, Heart, Btn, BackBtn, Chip, pillStyle, inputStyle,
} from '../components/primitives.jsx';
import { EmptyScreen } from '../components/EmptyScreen.jsx';
import { useState } from 'react';

export function BigDateScreen({ state, setState, go }) {
  const theme = useTheme();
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
      // undo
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
    <div style={{ height: '100%', overflowY: 'auto', background: theme.cream }}>
      <div style={{
        height: 240, background: `linear-gradient(135deg, ${theme.coral} 0%, ${theme.rose} 100%)`,
        position: 'relative', overflow: 'hidden',
      }}>
        <Blob color="rgba(255,255,255,0.15)" size={220} style={{ position: 'absolute', top: -60, right: -60 }}/>
        <Blob color="rgba(255,255,255,0.1)" size={160} style={{ position: 'absolute', bottom: -40, left: -40 }}/>
        <div style={{ position: 'absolute', top: 26, left: 16, zIndex: 3 }}>
          <BackBtn onClick={() => go('home')}/>
        </div>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ fontSize: 100, filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.2))' }}>{idea.icon}</div>
        </div>
      </div>

      <div style={{ padding: '0 18px', marginTop: -36, position: 'relative', zIndex: 2 }}>
        <div style={{ background: theme.card, borderRadius: 26, padding: 20, boxShadow: `0 4px 0 ${theme.peach}` }}>
          <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.coral, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1 }}>
            Monthly big date · {fmtDayShort[d.getDay()]} {fmtDate(d)}
          </div>
          <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 28, color: theme.plum, margin: '4px 0 8px', lineHeight: 1.1 }}>
            {idea.title}
          </h1>
          <p style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plumLight, lineHeight: 1.5, margin: 0 }}>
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
            <span style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, fontWeight: 700 }}>Move to</span>
            <input type="date" value={s.date} onChange={e => moveDate(e.target.value)}
              style={{ ...inputStyle, width: 'auto', padding: '7px 12px', fontSize: 13, background: theme.sand }}/>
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

      <div style={{ padding: '18px 18px 0' }}>
        <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, margin: '0 0 8px' }}>
          Why {state.profile.partnerName || p.subj}'ll love it
        </h3>
        <div style={{ background: theme.sand, borderRadius: 18, padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {whyList.map((w, i) => (
            <div key={i} style={{ display: 'flex', gap: 9, alignItems: 'flex-start' }}>
              <Heart size={12} color={theme.coral} style={{ marginTop: 3 }}/>
              <div style={{ fontFamily: 'Nunito', fontSize: 13, color: theme.plum, lineHeight: 1.4, fontWeight: 600 }}>{w}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ padding: '18px 18px 0' }}>
        <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, margin: '0 0 8px' }}>Prep checklist</h3>
        <div style={{ background: theme.card, borderRadius: 20, padding: 4 }}>
          {checks.map((c, i) => (
            <div key={i} onClick={() => updateCheck(i)} style={{
              display: 'flex', alignItems: 'center', gap: 11, padding: '11px 13px', cursor: 'pointer',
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
                flex: 1, fontFamily: 'Nunito', fontSize: 14, color: theme.plum, fontWeight: 600,
                textDecoration: c.done ? 'line-through' : 'none', opacity: c.done ? 0.55 : 1,
              }}>{c.label}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 }}>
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
          style={{ ...inputStyle, minHeight: 70, resize: 'none' }}/>
      </div>
      <div style={{ padding: '18px 18px calc(40px + var(--bf-safe-bottom, 0px))', display: 'flex', gap: 10 }}>
        <Btn variant="secondary" style={{ flex: 1 }} onClick={swap}>Swap idea</Btn>
        <Btn style={{ flex: 1.5 }} onClick={markDone}>{done ? '↺ Undo' : 'Mark done ✓'}</Btn>
      </div>
    </div>
  );
}
