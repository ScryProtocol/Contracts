// Compose your own date: title, emoji, when, where, notes, checklist.

import { useState } from 'react';
import { Header } from '../ui.jsx';
import { Icon } from '../icons.jsx';
import { dateKey } from '../lib/dates.js';

const EMOJI = ['💖', '🌹', '🍝', '🎬', '🌅', '🎡', '🏔️', '🍣', '🎳', '🧺', '🎨', '🌊'];

export function Plan({ ctx, args }) {
  const { state, set, go, p } = ctx;
  const [d, setD] = useState({
    title: '', icon: '💖',
    date: args.date || dateKey(new Date()),
    time: '', place: '', notes: '',
  });
  const [steps, setSteps] = useState([]);
  const [stepDraft, setStepDraft] = useState('');

  const patch = (k, v) => setD(x => ({ ...x, [k]: v }));

  const addStep = () => {
    if (!stepDraft.trim()) return;
    setSteps(st => [...st, stepDraft.trim()]);
    setStepDraft('');
  };

  const save = () => {
    if (!d.title.trim()) return;
    set(s => ({
      ...s,
      plannedDates: [
        ...s.plannedDates,
        {
          id: `pd_${Date.now()}`,
          title: d.title.trim(), icon: d.icon,
          date: d.date, time: d.time, place: d.place.trim(), notes: d.notes.trim(),
          checklist: steps.map(label => ({ label, done: false })),
        },
      ],
    }));
    go.back();
  };

  return (
    <div className="scr noTab rise">
      <Header kicker="your own plan" title="Plan a date ✨" onBack={go.back} />

      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {EMOJI.map(e => (
          <button key={e} className={`chip${d.icon === e ? ' on' : ''}`} style={{ fontSize: 16 }}
            onClick={() => patch('icon', e)}>{e}</button>
        ))}
      </div>

      <input className="input mt12" placeholder={`Something ${state.profile.partnerName || p.subj} will melt for…`}
        value={d.title} onChange={e => patch('title', e.target.value)} />

      <div className="row mt8" style={{ gap: 8 }}>
        <input type="date" className="input" value={d.date} onChange={e => patch('date', e.target.value)} />
        <input type="time" className="input" value={d.time} onChange={e => patch('time', e.target.value)} />
      </div>

      <input className="input mt8" placeholder="Where? 📍 (optional)"
        value={d.place} onChange={e => patch('place', e.target.value)} />
      <textarea className="area mt8" placeholder="Notes — reservations, surprises, the plan…"
        value={d.notes} onChange={e => patch('notes', e.target.value)} />

      <div className="card mt12">
        <span className="kicker">prep steps</span>
        {steps.map((s, i) => (
          <div key={i} className="row mt8" style={{ gap: 10 }}>
            <span>🍬</span>
            <span style={{ flex: 1, fontSize: 14.5 }}>{s}</span>
            <button className="iconbtn faint" style={{ width: 28, height: 28 }} aria-label="Remove step"
              onClick={() => setSteps(st => st.filter((_, j) => j !== i))}><Icon name="x" size={12} stroke={2.6} /></button>
          </div>
        ))}
        <div className="row mt8" style={{ gap: 8 }}>
          <input className="input" placeholder="e.g. Book the table" value={stepDraft}
            onChange={e => setStepDraft(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && addStep()} />
          <button className="iconbtn" style={{ width: 46, height: 46, borderRadius: 18 }} aria-label="Add step" onClick={addStep}><Icon name="plus" size={18} stroke={2.4} /></button>
        </div>
      </div>

      <button className="btn primary wide mt16" disabled={!d.title.trim()} onClick={save}>
        Lock it in 💘
      </button>
    </div>
  );
}
