// Detail view for biweekly date and small gesture items. Shows the idea,
// matched-tag rationale, optional journal note that gets saved as a memory
// when marked done, and swap / done controls.

import { useState } from 'react';
import { useTheme } from '../theme.js';
import { ideaById } from '../lib/schedule.js';
import { flattenProfile } from '../lib/scoring.js';
import { fmtDate, fmtDayShort } from '../lib/dates.js';
import {
  Blob, Btn, BackBtn, Chip, inputStyle,
} from '../components/primitives.jsx';
import { EmptyScreen } from '../components/EmptyScreen.jsx';

export function ItemDetail({ state, setState, go, itemId, kind }) {
  const theme = useTheme();
  const list = kind === 'biweekly' ? state.schedule?.biweekly : state.schedule?.small;
  const item = list?.find(x => x.id === itemId);
  if (!item) return <EmptyScreen go={go} msg="Item not found."/>;
  const idea = ideaById(item.ideaId, state.customIdeas);
  if (!idea) return <EmptyScreen go={go} msg="Idea missing."/>;
  const d = new Date(item.date);
  const done = !!state.completions[item.id]?.done;
  const [note, setNote] = useState(state.completions[item.id]?.note || '');

  const mark = () => {
    if (done) {
      setState(prev => {
        const c = { ...prev.completions };
        delete c[item.id];
        return { ...prev, completions: c };
      });
    } else {
      setState(prev => ({
        ...prev,
        completions: { ...prev.completions, [item.id]: { done: true, completedAt: Date.now(), note } },
        memories: [...prev.memories, {
          id: `mem_${Date.now()}`,
          date: fmtDate(new Date()),
          title: idea.title,
          type: kind === 'biweekly' ? 'date' : 'small',
          note: note || '',
          emoji: idea.icon,
        }],
      }));
      go('home');
    }
  };

  const swap = () => go('swapPicker', { scope: kind, currentIdeaId: item.ideaId, swapId: item.id });

  const { loves } = flattenProfile(state.profile);
  const why = idea.tags
    .filter(t => loves.some(l => l.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(l.toLowerCase())))
    .slice(0, 2)
    .map(t => loves.find(l => l.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(l.toLowerCase())) || t)
    .join(', ');

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: theme.cream, position: 'relative' }}>
      <Blob color={kind === 'biweekly' ? theme.rose : theme.butter} size={200} style={{ position: 'absolute', top: -80, right: -60, opacity: 0.4 }}/>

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
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Chip>⏱ {idea.duration}</Chip>
          <Chip>💰 {idea.cost}</Chip>
        </div>
      </div>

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

      <div style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 }}>
          A note for the journal (optional)
        </div>
        <textarea value={note} onChange={e => setNote(e.target.value)}
          placeholder={`How'd it go? "${idea.icon} …"`}
          style={{ ...inputStyle, minHeight: 70, resize: 'none' }}/>
      </div>

      <div style={{ padding: '18px 18px 120px', display: 'flex', gap: 10, position: 'relative', zIndex: 2 }}>
        <Btn variant="secondary" style={{ flex: 1 }} onClick={swap}>Swap idea</Btn>
        <Btn style={{ flex: 1.3 }} onClick={mark}>{done ? '↺ Undo done' : 'Mark done ✓'}</Btn>
      </div>
    </div>
  );
}

// ─── Swap picker (focused 5-option swap flow) ──────────
