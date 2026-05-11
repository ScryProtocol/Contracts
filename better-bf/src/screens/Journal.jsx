// Memory log — Aurora Glass variant. Timeline of completed dates plus
// manually logged moments, with an inline "log a memory" form.

import { useState } from 'react';
import { useTheme } from '../theme.js';
import { computePoints } from '../lib/streaks.js';
import { pronouns } from '../lib/pronouns.js';
import { fmtDate } from '../lib/dates.js';
import { Btn, inputStyle } from '../components/primitives.jsx';
import { getGlass, kicker, tileGradient } from '../lib/aurora.jsx';

export function Journal({ state, setState, go }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const memories = [...state.memories].reverse();
  const totalMoments = memories.length;
  const bigDates = memories.filter(m => m.type === 'big').length;
  const points = computePoints(state);
  const [adding, setAdding] = useState(false);
  const p = pronouns(state.profile);

  return (
    <div style={{ height: '100%', overflowY: 'auto', position: 'relative' }}>
      <div className="bf-rise" style={{ padding: '32px 20px 0', position: 'relative', zIndex: 2 }}>
        <div style={kicker(theme, theme.coralDeep)}>Journal</div>
        <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 28, color: theme.plum, margin: '4px 0 0', lineHeight: 1.05 }}>
          Your <span style={{
            fontStyle: 'italic',
            backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
            WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
          }}>story</span> together
        </h1>
        <p style={{ fontFamily: 'Nunito', fontSize: 13, color: theme.plumLight, margin: '4px 0 0', fontWeight: 600 }}>
          Every little thing, remembered.
        </p>
      </div>

      {/* Stat strip */}
      <div className="bf-rise-1" style={{ padding: '18px 20px 0', position: 'relative', zIndex: 2, display: 'flex', gap: 8 }}>
        <StatGlass theme={theme} glass={glass} n={totalMoments} label="moments" accent={theme.coral}/>
        <StatGlass theme={theme} glass={glass} n={bigDates} label="big dates" accent={theme.rose}/>
        <StatGlass theme={theme} glass={glass} n={points} label="points" accent={theme.sage}/>
      </div>

      <div className="bf-rise-2" style={{ padding: '14px 20px 0', position: 'relative', zIndex: 2 }}>
        {!adding ? (
          <button onClick={() => setAdding(true)} style={{
            ...glass, width: '100%', padding: '12px 14px', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            fontFamily: 'Nunito', fontSize: 13.5, fontWeight: 800, color: theme.plum,
          }}>+ Log a memory</button>
        ) : (
          <AddMemoryForm glass={glass} p={p} onAdd={(m) => {
            setState(prev => ({ ...prev, memories: [...prev.memories, m] }));
            setAdding(false);
          }} onCancel={() => setAdding(false)}/>
        )}
      </div>

      <div className="bf-rise-3" style={{ padding: '20px 20px calc(120px + var(--bf-safe-bottom, 0px))', position: 'relative', zIndex: 2 }}>
        {memories.length === 0 ? (
          <div style={{ ...glass, padding: 24, textAlign: 'center' }}>
            <div style={{ fontSize: 32, marginBottom: 6 }}>📓</div>
            <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum }}>No memories yet</div>
            <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, marginTop: 4, fontWeight: 600 }}>
              Complete something on your plan or log one.
            </div>
          </div>
        ) : (
          <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {memories.map(m => {
              const tileKind = m.type === 'big' ? 'big' : m.type === 'date' ? 'biweekly' : m.type === 'special' ? 'special' : 'small';
              return (
                <div key={m.id} style={{ ...glass, padding: 12, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <div style={{
                    width: 44, height: 44, borderRadius: 14, flexShrink: 0,
                    background: tileGradient(theme, tileKind),
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22,
                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.4)',
                  }}>{m.emoji}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <div style={{ ...kicker(theme), letterSpacing: 1 }}>{m.date}</div>
                      <div style={{
                        fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase',
                        color: theme.coralDeep,
                        background: `${theme.coral}1F`,
                        padding: '3px 8px', borderRadius: 999,
                      }}>{m.type}</div>
                    </div>
                    <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, lineHeight: 1.2, margin: '4px 0 4px' }}>{m.title}</div>
                    {m.note && (
                      <div style={{ fontFamily: '"Caveat", cursive', fontSize: 16, color: theme.plumLight, lineHeight: 1.35 }}>
                        "{m.note}"
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function StatGlass({ theme, glass, n, label, accent }) {
  return (
    <div style={{
      ...glass,
      flex: 1, padding: '12px 12px',
      borderTop: `3px solid ${accent}`,
      borderRadius: 18,
    }}>
      <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, color: theme.plum, lineHeight: 1 }}>{n}</div>
      <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 800, marginTop: 4, letterSpacing: 0.6, textTransform: 'uppercase' }}>{label}</div>
    </div>
  );
}

function AddMemoryForm({ onAdd, onCancel, p, glass }) {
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
    <div style={{ ...glass, padding: 14, border: `1.5px dashed ${theme.coral}` }}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        <input value={emoji} onChange={e => setEmoji(e.target.value.slice(0, 2))} style={{ ...inputStyle, width: 56, flex: 'none', textAlign: 'center', fontSize: 22 }}/>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="What happened?" style={inputStyle}/>
      </div>
      <textarea value={note} onChange={e => setNote(e.target.value)} placeholder={`${p?.possCap || 'Her'} words, how it felt, what ${p?.subj || 'she'} said…`}
        style={{ ...inputStyle, minHeight: 56, marginBottom: 8, resize: 'none' }}/>
      <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
        {[
          { id: 'small', label: 'Small gesture' },
          { id: 'date',  label: 'Date' },
          { id: 'big',   label: 'Big night' },
        ].map(t => (
          <div key={t.id} onClick={() => setType(t.id)} style={{
            flex: 1, padding: '7px 6px', borderRadius: 999, textAlign: 'center',
            background: type === t.id
              ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
              : 'rgba(255,255,255,0.55)',
            color: type === t.id ? '#fff' : theme.plum,
            fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 800, cursor: 'pointer',
            border: type === t.id ? 'none' : '1px solid rgba(255,255,255,0.7)',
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
