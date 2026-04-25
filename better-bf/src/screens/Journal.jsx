// Memory log. Timeline of dates completed + manually logged moments, with
// an "add memory" form. Auto-populates when items get marked done (see
// BigDateScreen / ItemDetail).

import { useState } from 'react';
import { useTheme } from '../theme.js';
import { computePoints } from '../lib/streaks.js';
import {
  Blob, Btn, BackBtn, Field, inputStyle, StatCard,
} from '../components/primitives.jsx';

export function Journal({ state, setState, go }) {
  const theme = useTheme();
  const memories = [...state.memories].reverse();
  const totalMoments = memories.length;
  const bigDates = memories.filter(m => m.type === 'big').length;
  const [adding, setAdding] = useState(false);

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: theme.cream, position: 'relative' }}>
      <Blob color={theme.lavender} size={200} style={{ position: 'absolute', top: -60, right: -80, opacity: 0.5 }}/>

      <div style={{ padding: '32px 18px 0', position: 'relative', zIndex: 2 }}>
        <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 28, color: theme.plum, margin: 0, lineHeight: 1.05 }}>
          Your <span style={{ fontStyle: 'italic', color: theme.coral }}>story</span> together
        </h1>
        <p style={{ fontFamily: 'Nunito', fontSize: 13, color: theme.plumLight, margin: '3px 0 0' }}>
          Every little thing, remembered.
        </p>
      </div>

      <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2, display: 'flex', gap: 8 }}>
        <StatCard n={totalMoments} label="moments" color={theme.coral}/>
        <StatCard n={bigDates} label="big dates" color={theme.rose}/>
        <StatCard n={computePoints(state)} label="points" color={theme.sage}/>
      </div>

      <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        {!adding ? (
          <Btn variant="secondary" style={{ width: '100%' }} onClick={() => setAdding(true)}>+ Log a memory</Btn>
        ) : (
          <AddMemoryForm onAdd={(m) => {
            setState(prev => ({ ...prev, memories: [...prev.memories, m] }));
            setAdding(false);
          }} onCancel={() => setAdding(false)}/>
        )}
      </div>

      <div style={{ padding: '16px 18px calc(120px + var(--bf-safe-bottom, 0px))', position: 'relative', zIndex: 2 }}>
        {memories.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 40 }}>
            <div style={{ fontSize: 40, marginBottom: 8 }}>📓</div>
            <div style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plumLight }}>No memories yet. Complete something or log one.</div>
          </div>
        ) : (
          <div style={{ position: 'relative' }}>
            <div style={{ position: 'absolute', left: 18, top: 10, bottom: 10, width: 2, background: theme.peach, borderRadius: 1 }}/>
            {memories.map(m => (
              <div key={m.id} style={{ display: 'flex', gap: 12, marginBottom: 12, alignItems: 'flex-start' }}>
                <div style={{
                  width: 38, height: 38, borderRadius: 12,
                  background: m.type === 'big' ? theme.coral : m.type === 'date' ? theme.rose : m.type === 'special' ? theme.lavender : theme.butter,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 18, flexShrink: 0, position: 'relative', zIndex: 1,
                  border: `3px solid ${theme.cream}`,
                }}>{m.emoji}</div>
                <div style={{
                  flex: 1, background: theme.card, borderRadius: 18, padding: 12,
                  boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.md}`,
                  border: `1px solid ${theme.sand}66`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5 }}>{m.date}</div>
                    <div style={{
                      fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800,
                      color: m.type === 'big' ? theme.coral : m.type === 'date' ? theme.coralDeep : m.type === 'special' ? theme.plum : theme.plum,
                      background: m.type === 'big' ? `${theme.coral}1A` : m.type === 'date' ? `${theme.rose}40` : m.type === 'special' ? `${theme.lavender}66` : `${theme.butter}50`,
                      padding: '2px 7px', borderRadius: 5, textTransform: 'uppercase', letterSpacing: 0.5,
                    }}>{m.type}</div>
                  </div>
                  <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, lineHeight: 1.2, margin: '3px 0 3px' }}>{m.title}</div>
                  {m.note && (
                    <div style={{ fontFamily: '"Caveat", cursive', fontSize: 15, color: theme.plumLight, lineHeight: 1.35 }}>
                      "{m.note}"
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AddMemoryForm({ onAdd, onCancel }) {
  const theme = useTheme();
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [emoji, setEmoji] = useState('💘');
  const [type, setType] = useState('small');
  const save = () => {
    if (!title.trim()) return;
    onAdd({
      id: `mem_${Date.now()}`,
      date: fmtDate(new Date()),
      title: title.trim(),
      note: note.trim(),
      emoji, type,
    });
  };
  return (
    <div style={{ background: theme.card, borderRadius: 20, padding: 14, border: `2px dashed ${theme.coral}` }}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        <input value={emoji} onChange={e => setEmoji(e.target.value.slice(0, 2))} style={{ ...inputStyle, width: 56, flex: 'none', textAlign: 'center', fontSize: 22 }}/>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="What happened?" style={inputStyle}/>
      </div>
      <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Her words, how it felt, what she said…"
        style={{ ...inputStyle, minHeight: 54, marginBottom: 8, resize: 'none' }}/>
      <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
        {[
          { id: 'small', label: 'Small gesture' },
          { id: 'date', label: 'Date' },
          { id: 'big', label: 'Big night' },
        ].map(t => (
          <div key={t.id} onClick={() => setType(t.id)} style={{
            flex: 1, padding: '7px 6px', borderRadius: 999, textAlign: 'center',
            background: type === t.id ? theme.coral : theme.peach,
            color: type === t.id ? '#fff' : theme.plum,
            fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 800, cursor: 'pointer',
          }}>{t.label}</div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <Btn variant="secondary" size="sm" style={{ flex: 1 }} onClick={onCancel}>Cancel</Btn>
        <Btn size="sm" style={{ flex: 1 }} onClick={save} disabled={!title.trim()}>Save</Btn>
      </div>
    </div>
  );
}
