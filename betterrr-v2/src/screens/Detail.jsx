// Detail for any scheduled item (big / biweekly / small) or a user-planned
// date. Checklist, complete-with-confetti, swap, and a memory prompt.

import { useState } from 'react';
import { Header, Tile, CheckRow, Burst, useBurst, fmtNice } from '../ui.jsx';
import { parseDate, dateKey } from '../lib/dates.js';
import { POINTS } from '../lib/streaks.js';

const KIND_LABEL = { big: 'the big one', biweekly: 'date night', small: 'small gesture', planned: 'your plan' };
const KIND_PTS = { big: POINTS.big, biweekly: POINTS.biweekly, small: POINTS.small, planned: POINTS.small };

export function Detail({ ctx, args }) {
  const { state, set, go, idea } = ctx;
  const { sid, pid, kind = 'small' } = args;
  const [burst, fire] = useBurst();
  const [note, setNote] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);

  /* resolve the item */
  let item = null, theIdea = null, planned = null;
  if (pid) {
    planned = (state.plannedDates || []).find(d => d.id === pid);
  } else if (sid && state.schedule) {
    const s = state.schedule;
    item = (s.big?.id === sid && s.big)
      || s.biweekly?.find(b => b.id === sid)
      || s.small?.find(x => x.id === sid)
      || null;
    theIdea = item && idea(item.ideaId);
  }

  const title = planned?.title || theIdea?.title || 'Gone already';
  const icon = planned?.icon || theIdea?.icon || '🫧';
  const date = planned?.date || item?.date;
  const checklist = planned?.checklist || item?.checklist || [];
  const completionId = planned?.id || item?.id;
  const done = !!state.completions[completionId]?.done;
  const days = date ? Math.round((parseDate(date) - parseDate(dateKey(new Date()))) / 86400000) : null;
  const ckDone = checklist.filter(c => c.done).length;

  if (!planned && !item) {
    return (
      <div className="scr noTab rise">
        <Header title="Hmm" onBack={go.back} />
        <div className="card center" style={{ padding: 30 }}>
          <span style={{ fontSize: 34 }}>🫧</span>
          <p className="sub">This one floated away — probably from an old plan.</p>
        </div>
      </div>
    );
  }

  const toggleCheck = (idx) => set(s => {
    if (planned) {
      return {
        ...s,
        plannedDates: s.plannedDates.map(d => d.id === pid
          ? { ...d, checklist: d.checklist.map((c, i) => i === idx ? { ...c, done: !c.done } : c) }
          : d),
      };
    }
    const flip = (it) => it.id === sid
      ? { ...it, checklist: it.checklist.map((c, i) => i === idx ? { ...c, done: !c.done } : c) }
      : it;
    const sch = { ...s.schedule };
    if (sch.big?.id === sid) sch.big = flip(sch.big);
    sch.biweekly = sch.biweekly?.map(flip);
    sch.small = sch.small?.map(flip);
    return { ...s, schedule: sch };
  });

  const complete = () => {
    fire();
    set(s => ({
      ...s,
      completions: { ...s.completions, [completionId]: { done: true, at: Date.now() } },
    }));
  };

  const saveMemory = () => {
    if (!note.trim()) return;
    set(s => ({
      ...s,
      memories: [
        { id: `mem_${Date.now()}`, date: date || dateKey(new Date()), title, note: note.trim(), icon },
        ...s.memories,
      ],
    }));
    setNoteSaved(true);
  };

  const removePlanned = () => {
    set(s => ({ ...s, plannedDates: s.plannedDates.filter(d => d.id !== pid) }));
    go.back();
  };

  return (
    <div className="scr noTab rise">
      <Header
        kicker={KIND_LABEL[kind]}
        title={date ? fmtNice(parseDate(date)) : 'Sometime soon'}
        onBack={go.back}
        right={days != null && days >= 0 && !done && (
          <span className="chip static">{days === 0 ? 'today 🎉' : `in ${days}d`}</span>
        )}
      />

      {/* hero */}
      <div className={`card lift${done ? '' : ' glow'}`} style={{ padding: 20, position: 'relative' }}>
        <Burst seed={burst} />
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Tile jelly={!done} size={62}>{icon}</Tile>
          <div className="col" style={{ gap: 4, minWidth: 0 }}>
            <h2 className="h2" style={{ fontSize: 21 }}>{title}</h2>
            {(theIdea?.blurb || planned?.notes) && (
              <span className="sub">{theIdea?.blurb || planned?.notes}</span>
            )}
            <div className="row mt4" style={{ gap: 6, flexWrap: 'wrap' }}>
              {theIdea?.duration && <span className="chip static" style={{ fontSize: 11.5, padding: '4px 10px' }}>⏱ {theIdea.duration}</span>}
              {theIdea?.cost && <span className="chip static" style={{ fontSize: 11.5, padding: '4px 10px' }}>💸 {theIdea.cost}</span>}
              {planned?.time && <span className="chip static" style={{ fontSize: 11.5, padding: '4px 10px' }}>🕖 {planned.time}</span>}
              {planned?.place && <span className="chip static" style={{ fontSize: 11.5, padding: '4px 10px' }}>📍 {planned.place}</span>}
            </div>
          </div>
        </div>
      </div>

      {/* checklist */}
      {checklist.length > 0 && (
        <div className="card mt12">
          <div className="spread" style={{ marginBottom: 6 }}>
            <span className="kicker accent">prep checklist</span>
            <span className="tiny">{ckDone}/{checklist.length}</span>
          </div>
          <div className="bar" style={{ marginBottom: 6 }}>
            <i style={{ width: `${checklist.length ? (ckDone / checklist.length) * 100 : 0}%` }} />
          </div>
          {checklist.map((c, i) => (
            <CheckRow key={i} label={c.label} done={c.done} onToggle={() => toggleCheck(i)} />
          ))}
        </div>
      )}

      {/* actions */}
      {!done ? (
        <div className="col mt16" style={{ gap: 10 }}>
          <button className="btn primary wide" onClick={complete}>
            We did it 💖 <span style={{ opacity: .65, fontWeight: 600 }}>+{KIND_PTS[kind]} pts</span>
          </button>
          <div className="row" style={{ gap: 10 }}>
            {item && (
              <button className="btn soft wide" onClick={() => go('swap', { sid, kind })}>Swap idea 🔄</button>
            )}
            {planned && (
              <button className="btn ghost wide" onClick={removePlanned}>Delete plan</button>
            )}
          </div>
        </div>
      ) : (
        <div className="card glow mt16 center" style={{ padding: 18 }}>
          <span style={{ fontSize: 26 }}>💚</span>
          <div className="display" style={{ fontSize: 16 }}>Completed · +{KIND_PTS[kind]} pts</div>
          {!noteSaved ? (
            <>
              <p className="sub mt8" style={{ margin: 0 }}>Bottle the moment for the memory jar?</p>
              <textarea className="area mt8" placeholder="What made it good…"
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
