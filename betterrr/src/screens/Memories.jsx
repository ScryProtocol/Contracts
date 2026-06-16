// The memory jar — every saved moment, newest first.

import { useState } from 'react';
import { Header, Tile, Sheet, Buddy } from '../ui.jsx';
import { Icon } from '../icons.jsx';
import { parseDate, dateKey, fmtMonth } from '../lib/dates.js';
import { fmtNice } from '../ui.jsx';
import { computePoints, computeStreakWeeks } from '../lib/streaks.js';

export function Memories({ ctx }) {
  const { state, set, go, p } = ctx;
  const [adding, setAdding] = useState(false);
  const [d, setD] = useState({ title: '', note: '', icon: '💞', date: dateKey(new Date()) });

  const mems = [...(state.memories || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const save = () => {
    if (!d.title.trim()) return;
    set(s => ({
      ...s,
      memories: [{ id: `mem_${Date.now()}`, ...d, title: d.title.trim(), note: d.note.trim() }, ...s.memories],
    }));
    setD({ title: '', note: '', icon: '💞', date: dateKey(new Date()) });
    setAdding(false);
  };

  let lastMonth = '';

  return (
    <div className="scr noTab rise">
      <Header kicker="the two of you" title="Memory jar 🫙" onBack={go.back}
        right={<button className="iconbtn" aria-label="Bottle a moment" onClick={() => setAdding(true)}><Icon name="plus" size={18} stroke={2.4} /></button>} />

      {mems.length > 0 && (
        <div className="row" style={{ gap: 8 }}>
          {[
            [mems.length, mems.length === 1 ? 'moment' : 'moments'],
            [computePoints(state), 'points'],
            [computeStreakWeeks(state), 'week streak'],
          ].map(([n, label]) => (
            <div key={label} className="card center" style={{ flex: 1, padding: '12px 8px' }}>
              <div className="display" style={{ fontSize: 20 }}>{n}</div>
              <span className="tiny" style={{ textTransform: 'uppercase', letterSpacing: .6 }}>{label}</span>
            </div>
          ))}
        </div>
      )}

      {mems.length === 0 && (
        <div className="card center" style={{ padding: 34 }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
            <Buddy size={84} mood="🫙" />
          </div>
          <h2 className="h2">Empty jar, full future</h2>
          <p className="sub mt8" style={{ margin: 0 }}>
            Finish a date and bottle the moment — they pile up faster than you'd think.
          </p>
        </div>
      )}

      {mems.map(m => {
        const dt = parseDate(m.date);
        const mk = isNaN(dt) ? '' : `${fmtMonth[dt.getMonth()]} ${dt.getFullYear()}`;
        const head = mk !== lastMonth ? (lastMonth = mk) : null;
        return (
          <div key={m.id}>
            {head && <div className="kicker mt16" style={{ marginBottom: 8 }}>{head}</div>}
            <div className="card mt8">
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <Tile size={42}>{m.icon || '💞'}</Tile>
                <div className="col" style={{ gap: 3, minWidth: 0, flex: 1 }}>
                  <div className="spread">
                    <span className="display" style={{ fontSize: 15 }}>{m.title}</span>
                    {!isNaN(dt) && <span className="tiny">{fmtNice(dt)}</span>}
                  </div>
                  {m.note && <span className="sub" style={{ fontSize: 13.5 }}>{m.note}</span>}
                </div>
              </div>
            </div>
          </div>
        );
      })}

      <Sheet open={adding} onClose={() => setAdding(false)}>
        <h2 className="h2" style={{ marginBottom: 14 }}>Bottle a moment 🫙</h2>
        <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          {['💞', '🌅', '🍜', '🎢', '🏖️', '🎁', '😂', '🌧️'].map(e => (
            <button key={e} className={`chip${d.icon === e ? ' on' : ''}`}
              onClick={() => setD(x => ({ ...x, icon: e }))}>{e}</button>
          ))}
        </div>
        <input className="input" placeholder="What happened?"
          value={d.title} onChange={e => setD(x => ({ ...x, title: e.target.value }))} />
        <input type="date" className="input mt8" value={d.date}
          onChange={e => setD(x => ({ ...x, date: e.target.value }))} />
        <textarea className="area mt8" placeholder={`The details ${state.profile.partnerName || p.subj} would want remembered…`}
          value={d.note} onChange={e => setD(x => ({ ...x, note: e.target.value }))} />
        <button className="btn primary wide mt16" disabled={!d.title.trim()} onClick={save}>Save it 💖</button>
      </Sheet>
    </div>
  );
}
