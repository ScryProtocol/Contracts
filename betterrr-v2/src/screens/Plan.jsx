// Author your own date: title, emoji, day, time, place, notes.
import React, { useState } from 'react';
import { useApp, Header, Spacer, useBurst } from '../ui.jsx';
import { todayKey } from '../lib/items.js';

const ICONS = ['📌', '🍝', '🎬', '🌅', '🎳', '🛼', '🎨', '🌮', '🎤', '🏕️', '🍦', '💐'];

export default function Plan({ args }) {
  const { set, back } = useApp();
  const [burst, fire] = useBurst();
  const [d, setD] = useState({
    title: '', icon: '📌', date: args?.date || todayKey(), time: '', place: '', notes: '',
  });

  const save = () => {
    if (!d.title.trim()) return;
    set(s => ({
      plannedDates: [...s.plannedDates, {
        id: `pd_${Date.now()}`,
        ...d,
        title: d.title.trim(),
        checklist: [
          { label: 'Pick the exact spot and time', done: false },
          { label: 'Clear the evening — no other plans', done: false },
        ],
      }],
    }));
    fire(['📌', '🎉', '💖']);
    setTimeout(back, 450);
  };

  return (
    <div className="scroll stagger">
      {burst}
      <Header title="plan something 📌" onBack={back} />

      <div className="k" style={{ marginBottom: 8 }}>pick a face</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {ICONS.map(ic => (
          <button key={ic} className="backPuff squish" style={{
            fontSize: 20, width: 48, height: 48,
            outline: d.icon === ic ? '3px solid var(--acc-a)' : 'none',
          }} onClick={() => setD(x => ({ ...x, icon: ic }))}>{ic}</button>
        ))}
      </div>

      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 8 }}>the plan</div>
      <input className="input" placeholder="taco night, gallery walk…" value={d.title} onChange={e => setD(x => ({ ...x, title: e.target.value }))} />
      <Spacer h={10} />
      <div style={{ display: 'flex', gap: 10 }}>
        <input className="input" type="date" min={todayKey()} value={d.date} onChange={e => setD(x => ({ ...x, date: e.target.value }))} />
        <input className="input" type="time" value={d.time} onChange={e => setD(x => ({ ...x, time: e.target.value }))} />
      </div>
      <Spacer h={10} />
      <input className="input" placeholder="where? (optional)" value={d.place} onChange={e => setD(x => ({ ...x, place: e.target.value }))} />
      <Spacer h={10} />
      <textarea className="input" rows={3} placeholder="notes — what makes it special?" value={d.notes} onChange={e => setD(x => ({ ...x, notes: e.target.value }))} />

      <Spacer h={20} />
      <button className="btn" disabled={!d.title.trim()} onClick={save}>lock it in 📌</button>
    </div>
  );
}
