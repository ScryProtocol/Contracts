// Memory lane: stat strip + month-grouped timeline of finished moments,
// with a note editor per memory.
import React, { useMemo, useState } from 'react';
import { useApp, Header, Sheet, Momo, Spacer } from '../ui.jsx';
import { KIND } from '../theme.js';
import { computeStreakWeeks, computePoints } from '../lib/streaks.js';
import { parseDate, fmtMonth } from '../lib/dates.js';

export default function Memories() {
  const { state, set } = useApp();
  const [editing, setEditing] = useState(null);
  const [note, setNote] = useState('');

  const groups = useMemo(() => {
    const sorted = [...state.memories].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const out = [];
    sorted.forEach(m => {
      const d = parseDate(m.date);
      const key = isNaN(d) ? '✨' : `${fmtMonth[d.getMonth()]} ${d.getFullYear()}`;
      const g = out.find(x => x.key === key);
      if (g) g.items.push(m); else out.push({ key, items: [m] });
    });
    return out;
  }, [state.memories]);

  const weeks = computeStreakWeeks(state);
  const pts = computePoints(state);

  const openEdit = m => { setEditing(m); setNote(m.note || ''); };
  const saveNote = () => {
    set(s => ({ memories: s.memories.map(m => m.id === editing.id ? { ...m, note } : m) }));
    setEditing(null);
  };
  const forget = () => {
    set(s => ({ memories: s.memories.filter(m => m.id !== editing.id) }));
    setEditing(null);
  };

  return (
    <div className="scroll stagger">
      <Header title="memory lane 📸" />

      <div style={{ display: 'flex', gap: 10 }}>
        {[
          { n: state.memories.length, label: 'moments', emoji: '💞' },
          { n: pts, label: 'points', emoji: '🌟' },
          { n: weeks, label: 'wk streak', emoji: '🔥' },
        ].map(s => (
          <div key={s.label} className="mochi" style={{ flex: 1, textAlign: 'center', padding: '14px 8px' }}>
            <div style={{ fontSize: 20 }}>{s.emoji}</div>
            <div className="display" style={{ fontSize: 21 }}>{s.n}</div>
            <div className="k" style={{ fontSize: 10 }}>{s.label}</div>
          </div>
        ))}
      </div>

      {groups.length === 0 && (
        <>
          <Spacer h={24} />
          <div className="mochi" style={{ textAlign: 'center', padding: 28 }}>
            <Momo size={96} />
            <div className="display" style={{ fontSize: 19, marginTop: 8 }}>no memories yet</div>
            <div className="sub" style={{ marginTop: 4 }}>every date and little gesture you finish lands here, forever 🫶</div>
          </div>
        </>
      )}

      {groups.map(g => (
        <div key={g.key}>
          <Spacer h={18} />
          <div className="k" style={{ marginBottom: 9 }}>{g.key}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {g.items.map(m => (
              <div key={m.id} className="row" onClick={() => openEdit(m)}>
                <div className="emo" style={{ '--emo-bg': (KIND[m.kind] || KIND.small).soft }}>{m.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: 14.5 }}>{m.title}</div>
                  <div className="sub" style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {m.note ? `“${m.note}”` : 'tap to add a note ✏️'}
                  </div>
                </div>
                <span style={{ fontSize: 11, color: 'var(--ink-faint)', fontWeight: 700 }}>{m.date?.slice(5).replace('-', '/')}</span>
              </div>
            ))}
          </div>
        </div>
      ))}

      <Sheet open={!!editing} onClose={() => setEditing(null)}>
        {editing && (
          <>
            <div style={{ textAlign: 'center', fontSize: 40 }}>{editing.icon}</div>
            <div className="display" style={{ fontSize: 19, textAlign: 'center', margin: '4px 0 14px' }}>{editing.title}</div>
            <textarea className="input" rows={3} placeholder="how did it go? little details you never want to forget…"
              value={note} onChange={e => setNote(e.target.value)} />
            <Spacer h={12} />
            <button className="btn" onClick={saveNote}>save the memory 💾</button>
            <button className="btn ghost" onClick={forget}>remove this memory 🗑️</button>
          </>
        )}
      </Sheet>
    </div>
  );
}
