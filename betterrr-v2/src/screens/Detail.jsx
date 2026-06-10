// Detail for a schedule item (big/biweekly/small), a planned date, or a
// browsed idea. Checklist, spot card, why-they'll-love-it, favorite,
// complete/undo, reschedule, swap.
import React, { useMemo, useState } from 'react';
import { useApp, Header, Sheet, CheckRow, useBurst, niceDay, Spacer, Tag } from '../ui.jsx';
import { KIND } from '../theme.js';
import { findItem, isDone, completePatch, undoPatch, todayKey } from '../lib/items.js';
import { ideaById } from '../lib/schedule.js';
import { flattenProfile, matchCount } from '../lib/scoring.js';
import { spotMapsUrl } from '../lib/spots.js';
import { pronouns } from '../lib/pronouns.js';

export default function Detail({ args }) {
  const { state, set, back, nav } = useApp();
  const [burst, fire] = useBurst();
  const [moveOpen, setMoveOpen] = useState(false);
  const p = state.profile;
  const pr = pronouns(p);

  const planned = args.plannedId ? state.plannedDates.find(d => d.id === args.plannedId) : null;
  const sched = args.itemId ? findItem(state, args.itemId) : null;
  const browseIdea = args.ideaId ? ideaById(args.ideaId, state.customIdeas) : null;

  const idea = sched?.idea || browseIdea;
  const kind = sched?.kind || (planned ? 'planned' : args.kind || 'big');
  const kindMeta = KIND[kind] || KIND.big;

  // ── checklist plumbing ──────────────────────────────────────
  // big/biweekly items carry label checklists; done-flags live in
  // state.bigChecklist / biweeklyChecklist keyed by item id.
  const ckKey = sched?.kind === 'big' ? 'bigChecklist' : sched?.kind === 'biweekly' ? 'biweeklyChecklist' : null;
  const labels = planned
    ? (planned.checklist || []).map(c => (typeof c === 'string' ? c : c.label))
    : (sched?.item.checklist || []).map(c => (typeof c === 'string' ? c : c.label));
  const flags = planned
    ? (planned.checklist || []).map(c => !!c.done)
    : (ckKey && state[ckKey][sched.item.id]) || labels.map(() => false);

  const toggleCheck = i => {
    if (planned) {
      const checklist = labels.map((label, j) => ({ label, done: j === i ? !flags[j] : flags[j] }));
      set(s => ({ plannedDates: s.plannedDates.map(d => d.id === planned.id ? { ...d, checklist } : d) }));
    } else if (ckKey) {
      const next = labels.map((_, j) => (j === i ? !flags[j] : !!flags[j]));
      set(s => ({ [ckKey]: { ...s[ckKey], [sched.item.id]: next } }));
    }
  };

  // ── derived bits ────────────────────────────────────────────
  const completionId = planned ? `pl_${planned.id}` : sched?.item.id;
  const done = completionId ? isDone(state, completionId) : false;
  const date = planned?.date || sched?.item.date;
  const fav = idea && state.favorites.includes(idea.id);

  const lovedBecause = useMemo(() => {
    if (!idea) return [];
    const { loves } = flattenProfile(p);
    return loves.filter(l => matchCount(idea.tags || [], [l]) > 0).slice(0, 6);
  }, [idea, p]);

  const spot = idea?.spot;
  const mapsUrl = spot ? spotMapsUrl(spot, p.city) : null;

  const title = planned?.title || idea?.title || '…';
  const icon = planned?.icon || idea?.icon || '📌';

  const complete = () => {
    set(s => completePatch(s, { id: completionId, date, title, icon, kind }));
    fire(['🎉', '💖', '✨', '🍡', '🌟']);
  };
  const undo = () => set(s => undoPatch(s, completionId));

  const toggleFav = () => set(s => ({
    favorites: fav ? s.favorites.filter(x => x !== idea.id) : [...s.favorites, idea.id],
  }));

  const reschedule = (newDate) => {
    if (planned) {
      set(s => ({ plannedDates: s.plannedDates.map(d => d.id === planned.id ? { ...d, date: newDate } : d) }));
    } else if (sched) {
      set(s => {
        const sc = structuredClone(s.schedule);
        if (sched.kind === 'big' && sc.big?.id === sched.item.id) sc.big.date = newDate;
        if (sched.kind === 'biweekly') sc.biweekly = sc.biweekly.map(it => it.id === sched.item.id ? { ...it, date: newDate } : it);
        if (sched.kind === 'small') sc.small = sc.small.map(it => it.id === sched.item.id ? { ...it, date: newDate } : it);
        return { schedule: sc };
      });
    }
    setMoveOpen(false);
  };

  const removePlanned = () => {
    set(s => ({ plannedDates: s.plannedDates.filter(d => d.id !== planned.id) }));
    back();
  };

  if (!idea && !planned) return (
    <div className="scroll"><Header title="hmm" onBack={back} /><div className="sub">that one wandered off 🫧</div></div>
  );

  return (
    <div className="scroll stagger">
      {burst}
      <Header title="" onBack={back} right={idea && (
        <button className="backPuff" style={{ fontSize: 20 }} onClick={toggleFav}>{fav ? '💖' : '🤍'}</button>
      )} />

      {/* hero card */}
      <div className="mochi tint" style={{ '--tint': kindMeta.soft, textAlign: 'center', padding: 24 }}>
        <div style={{ fontSize: 52 }} className="wiggle">{icon}</div>
        <div className="display" style={{ fontSize: 23, lineHeight: 1.2, margin: '8px 0 6px' }}>{title}</div>
        {(planned?.notes || idea?.blurb) && <div className="sub">{planned ? (planned.notes || '') : idea.blurb}</div>}
        <Spacer h={12} />
        <div style={{ display: 'flex', gap: 7, justifyContent: 'center', flexWrap: 'wrap' }}>
          <Tag bg={kindMeta.soft} ink={kindMeta.hue}>{kindMeta.emoji} {kindMeta.label}</Tag>
          {date && <Tag bg="var(--acc-soft)" ink="var(--acc-a)">🗓️ {niceDay(date)}</Tag>}
          {idea?.duration && <Tag bg="#DEF0FF" ink="#1D7FC9">⏱ {idea.duration}</Tag>}
          {idea?.cost && <Tag bg="#DDF6E8" ink="#16915F">💸 {idea.cost}</Tag>}
        </div>
        {done && (
          <div className="display" style={{ marginTop: 14, color: 'var(--mint)', fontSize: 16 }}>done!! you absolute legend 🎉</div>
        )}
      </div>

      {/* planned-date facts */}
      {planned && (planned.place || planned.time) && (
        <>
          <Spacer h={14} />
          <div className="mochi" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', padding: 15 }}>
            {planned.time && <Tag bg="#EEE3FF" ink="#7C4DD9">🕐 {planned.time}</Tag>}
            {planned.place && (
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([planned.place, p.city].filter(Boolean).join(', '))}`}
                target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
                <Tag bg="#DEF0FF" ink="#1D7FC9">📍 {planned.place} ↗</Tag>
              </a>
            )}
          </div>
        </>
      )}

      {/* spot card (AI custom ideas carry one) */}
      {spot && (
        <>
          <Spacer h={14} />
          <div className="mochi" style={{ padding: 16 }}>
            <div className="k" style={{ marginBottom: 6 }}>where to go</div>
            <div className="display" style={{ fontSize: 16 }}>📍 {spot.name}</div>
            {spot.neighborhood && <div className="sub">{spot.neighborhood}</div>}
            {spot.note && <div className="sub" style={{ marginTop: 4 }}>{spot.note}</div>}
            {mapsUrl && (
              <a href={mapsUrl} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
                <button className="btn mini soft" style={{ marginTop: 10 }}>open in Maps ↗</button>
              </a>
            )}
          </div>
        </>
      )}

      {/* why they'll love it */}
      {lovedBecause.length > 0 && (
        <>
          <Spacer h={14} />
          <div className="mochi" style={{ padding: 16 }}>
            <div className="k" style={{ marginBottom: 8 }}>why {p.partnerName || pr.subj}'ll love it</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
              {lovedBecause.map(l => <span key={l} className="chip love" style={{ pointerEvents: 'none' }}>💖 {l}</span>)}
            </div>
          </div>
        </>
      )}

      {/* checklist */}
      {labels.length > 0 && (
        <>
          <Spacer h={14} />
          <div className="mochi" style={{ padding: '10px 16px' }}>
            <div className="k" style={{ margin: '8px 0 2px' }}>
              pull it off ({flags.filter(Boolean).length}/{labels.length})
            </div>
            {labels.map((label, i) => (
              <CheckRow key={i} label={label} done={!!flags[i]} onToggle={() => toggleCheck(i)} />
            ))}
          </div>
        </>
      )}

      <Spacer h={18} />

      {/* actions */}
      {(sched || planned) && (
        done ? (
          <button className="btn soft" onClick={undo}>undo — didn't happen yet ↩️</button>
        ) : (
          <button className="btn" onClick={complete}>we did this!! 💖</button>
        )
      )}
      {(sched || planned) && !done && (
        <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
          <button className="btn mini soft" style={{ flex: 1 }} onClick={() => setMoveOpen(true)}>move day 🗓️</button>
          {sched && <button className="btn mini soft" style={{ flex: 1 }} onClick={() => nav('swap', { itemId: sched.item.id })}>swap idea 🔄</button>}
          {planned && <button className="btn mini soft" style={{ flex: 1 }} onClick={removePlanned}>delete 🗑️</button>}
        </div>
      )}

      <Sheet open={moveOpen} onClose={() => setMoveOpen(false)}>
        <div className="display" style={{ fontSize: 19, textAlign: 'center', marginBottom: 12 }}>move to…</div>
        <input className="input" type="date" min={todayKey()} defaultValue={date} onChange={e => e.target.value && reschedule(e.target.value)} />
        <button className="btn ghost" onClick={() => setMoveOpen(false)}>cancel</button>
      </Sheet>
    </div>
  );
}
