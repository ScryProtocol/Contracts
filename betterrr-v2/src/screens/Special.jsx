// Special events: birthday / anniversary / Valentine's. Pick a celebration
// idea, get a tailored prep checklist, count it down, make it legendary.

import { Header, Tile, CheckRow, Burst, useBurst, fmtNice } from '../ui.jsx';
import { useState } from 'react';
import { getUpcomingSpecials, specialLabel, specialPrepChecklist } from '../lib/specials.js';
import { specialIdeasFor } from '../data/specialIdeas.js';
import { POINTS } from '../lib/streaks.js';
import { dateKey } from '../lib/dates.js';

const SPECIAL_EMOJI = { birthday: '🎂', anniversary: '💍', valentines: '🌹' };

export function Special({ ctx, args }) {
  const { state, set, go, idea } = ctx;
  const { eventId, kind } = args;
  const [burst, fire] = useBurst();
  const [note, setNote] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);

  const ev = getUpcomingSpecials(state.profile).find(e => e.id === eventId)
    || getUpcomingSpecials(state.profile).find(e => e.kind === kind);

  if (!ev) {
    return (
      <div className="scr noTab rise">
        <Header title="Special day" onBack={go.back} />
        <div className="card center" style={{ padding: 30 }}>
          <span style={{ fontSize: 34 }}>🗓️</span>
          <p className="sub">Add {kind === 'birthday' ? 'a birthday' : 'an anniversary'} on the You tab first.</p>
        </div>
      </div>
    );
  }

  const label = specialLabel(ev, state.profile.partnerName, state.profile);
  const plan = state.specialPlans[ev.id];
  // AI-planned picks live in customIdeas, not the static special pool — check both.
  const planIdea = plan && (specialIdeasFor(ev.kind, state.profile.partnerKind).find(i => i.id === plan.ideaId) || idea(plan.ideaId));
  const spId = `sp_${ev.id}`;
  const done = !!state.completions[spId]?.done;
  const ckDone = plan?.checklist?.filter(c => c.done).length || 0;

  const choose = (ideaObj) => set(s => ({
    ...s,
    specialPlans: {
      ...s.specialPlans,
      [ev.id]: { ideaId: ideaObj.id, checklist: specialPrepChecklist(ideaObj, ev, s.profile), notes: '' },
    },
  }));

  const unchoose = () => set(s => {
    const sp = { ...s.specialPlans };
    delete sp[ev.id];
    return { ...s, specialPlans: sp };
  });

  const toggleCheck = (i) => set(s => ({
    ...s,
    specialPlans: {
      ...s.specialPlans,
      [ev.id]: {
        ...s.specialPlans[ev.id],
        checklist: s.specialPlans[ev.id].checklist.map((c, j) => j === i ? { ...c, done: !c.done } : c),
      },
    },
  }));

  const complete = () => {
    fire();
    set(s => ({ ...s, completions: { ...s.completions, [spId]: { done: true, at: Date.now() } } }));
  };

  const saveMemory = () => {
    if (!note.trim()) return;
    set(s => ({
      ...s,
      memories: [
        { id: `mem_${Date.now()}`, date: dateKey(ev.date), title: label, note: note.trim(), icon: SPECIAL_EMOJI[ev.kind] },
        ...s.memories,
      ],
    }));
    setNoteSaved(true);
  };

  /* ── hero ── */
  const hero = (
    <div className="card glow lift center" style={{ padding: 22 }}>
      <Burst seed={burst} />
      <div className="heroOrb" style={{ width: 76, height: 76, fontSize: 32, margin: '0 auto 10px' }}>
        {SPECIAL_EMOJI[ev.kind]}
      </div>
      <h2 className="h2" style={{ fontSize: 21 }}>{label}</h2>
      <div className="sub mt4">{fmtNice(ev.date)}</div>
      <div className="display mt8" style={{
        fontSize: 30,
        background: 'linear-gradient(90deg,var(--acc-a),var(--acc-b))',
        WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
      }}>
        {done ? 'nailed it 💚' : ev.daysUntil === 0 ? "it's today!!" : `${ev.daysUntil} days`}
      </div>
    </div>
  );

  /* ── no plan yet: browse ideas ── */
  if (!plan || !planIdea) {
    const ideas = specialIdeasFor(ev.kind, state.profile.partnerKind);
    return (
      <div className="scr noTab rise">
        <Header kicker="make it legendary" title={label} onBack={go.back} />
        {hero}
        <div className="spread mt20" style={{ marginBottom: 10 }}>
          <span className="kicker">pick the move</span>
        </div>
        <div className="col" style={{ gap: 8 }}>
          {ideas.map(i => {
            const tight = i.prepDays && ev.daysUntil < i.prepDays;
            return (
              <div key={i.id} className="card tap" onClick={() => choose(i)}>
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  <Tile size={46}>{i.icon || '🎁'}</Tile>
                  <div className="col" style={{ gap: 3, minWidth: 0 }}>
                    <span className="display" style={{ fontSize: 15.5 }}>{i.title}</span>
                    <span className="sub" style={{ fontSize: 12.5 }}>{i.blurb}</span>
                    <span className="tiny">
                      {[i.duration, i.cost].filter(Boolean).join(' · ')}
                      {tight && <span style={{ color: 'var(--butter)' }}> · ⚡ needs ~{i.prepDays}d prep</span>}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  /* ── plan locked: countdown + checklist ── */
  return (
    <div className="scr noTab rise">
      <Header kicker="the plan" title={label} onBack={go.back} />
      {hero}

      <div className="card mt12">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Tile jelly size={50}>{planIdea.icon || '🎁'}</Tile>
          <div className="col" style={{ gap: 3, minWidth: 0 }}>
            <span className="display" style={{ fontSize: 16 }}>{planIdea.title}</span>
            <span className="sub" style={{ fontSize: 12.5 }}>{planIdea.blurb}</span>
            <span className="tiny">{[planIdea.duration, planIdea.cost].filter(Boolean).join(' · ')}</span>
          </div>
        </div>
        {!done && (
          <button className="btn ghost mini mt12" onClick={unchoose}>Pick a different idea</button>
        )}
      </div>

      <div className="card mt12">
        <div className="spread" style={{ marginBottom: 6 }}>
          <span className="kicker accent">battle plan</span>
          <span className="tiny">{ckDone}/{plan.checklist.length}</span>
        </div>
        <div className="bar" style={{ marginBottom: 6 }}>
          <i style={{ width: `${plan.checklist.length ? (ckDone / plan.checklist.length) * 100 : 0}%` }} />
        </div>
        {plan.checklist.map((c, i) => (
          <CheckRow key={i} label={c.label} done={c.done} onToggle={() => toggleCheck(i)} />
        ))}
      </div>

      {!done ? (
        <button className="btn primary wide mt16" onClick={complete}>
          It happened 🎉 <span style={{ opacity: .65, fontWeight: 600 }}>+{POINTS.special} pts</span>
        </button>
      ) : (
        <div className="card glow mt16 center" style={{ padding: 18 }}>
          <span style={{ fontSize: 26 }}>👑</span>
          <div className="display" style={{ fontSize: 16 }}>+{POINTS.special} pts · core memory made</div>
          {!noteSaved ? (
            <>
              <textarea className="area mt8" placeholder="How did it go down…"
                value={note} onChange={e => setNote(e.target.value)} />
              <button className="btn soft wide mt8" disabled={!note.trim()} onClick={saveMemory}>
                Save memory 🫙
              </button>
            </>
          ) : (
            <p className="sub mt8" style={{ margin: 0 }}>Tucked into the jar 🫙✨</p>
          )}
        </div>
      )}
    </div>
  );
}
