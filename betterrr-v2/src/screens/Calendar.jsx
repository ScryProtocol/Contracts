// Month view: Monday-based grid with kind-colored pips, day drill-down.
import React, { useMemo, useState } from 'react';
import { useApp, Header, niceDay, Spacer } from '../ui.jsx';
import { KIND } from '../theme.js';
import { allScheduleItems, isDone, todayKey } from '../lib/items.js';
import { dateKey, parseDate, fmtMonth } from '../lib/dates.js';
import { getUpcomingSpecials, specialLabel } from '../lib/specials.js';

export default function Calendar() {
  const { state, nav } = useApp();
  const tk = todayKey();
  const [cursor, setCursor] = useState(() => { const d = new Date(); d.setDate(1); return d; });
  const [sel, setSel] = useState(tk);

  const items = useMemo(() => allScheduleItems(state), [state.schedule, state.customIdeas]);
  const specials = useMemo(() => getUpcomingSpecials(state.profile), [state.profile]);

  // everything keyed by date
  const byDate = useMemo(() => {
    const m = {};
    const push = (dk, entry) => { (m[dk] = m[dk] || []).push(entry); };
    items.forEach(x => push(x.item.date, { type: 'sched', ...x }));
    state.plannedDates.forEach(d => push(d.date, { type: 'planned', planned: d }));
    specials.forEach(evt => push(dateKey(evt.date), { type: 'special', evt }));
    return m;
  }, [items, state.plannedDates, specials]);

  const y = cursor.getFullYear(), mo = cursor.getMonth();
  const first = new Date(y, mo, 1);
  const lead = (first.getDay() + 6) % 7; // Monday-based
  const daysIn = new Date(y, mo + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= daysIn; d++) cells.push(new Date(y, mo, d));

  const hueOf = e => e.type === 'special' ? KIND.special.hue : e.type === 'planned' ? KIND.planned.hue : KIND[e.kind].hue;

  const selEntries = byDate[sel] || [];

  return (
    <div className="scroll stagger">
      <Header title="the month 🗓️" right={
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="backPuff" onClick={() => setCursor(new Date(y, mo - 1, 1))}>‹</button>
          <button className="backPuff" onClick={() => setCursor(new Date(y, mo + 1, 1))}>›</button>
        </div>
      } />

      <div className="mochi">
        <div className="display" style={{ fontSize: 19, textAlign: 'center', marginBottom: 12 }}>
          {fmtMonth[mo]} {y}
        </div>
        <div className="calgrid">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div key={i} className="dow">{d}</div>)}
          {cells.map((d, i) => {
            if (!d) return <div key={`x${i}`} />;
            const dk = dateKey(d);
            const entries = byDate[dk] || [];
            return (
              <button key={dk} className={`cal-day ${dk === sel ? 'sel' : ''} ${dk === tk && dk !== sel ? 'today' : ''}`} onClick={() => setSel(dk)}>
                {d.getDate()}
                <span className="pips">
                  {entries.slice(0, 3).map((e, j) => (
                    <i key={j} style={{ background: dk === sel ? '#fff' : hueOf(e) }} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 9 }}>{niceDay(sel)}</div>

      {selEntries.length === 0 && (
        <div className="mochi" style={{ textAlign: 'center', padding: 22 }}>
          <div style={{ fontSize: 30 }}>🫧</div>
          <div className="sub" style={{ margin: '6px 0 14px' }}>nothing here yet — a perfect day to plan something</div>
          <button className="btn mini" onClick={() => nav('plan', { date: sel })}>plan this day 📌</button>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        {selEntries.map((e, i) => {
          if (e.type === 'special') return (
            <div key={i} className="row" onClick={() => nav('special', { eventId: e.evt.id })}>
              <div className="emo" style={{ '--emo-bg': KIND.special.soft }}>{e.evt.kind === 'birthday' ? '🎂' : e.evt.kind === 'valentines' ? '💘' : '💍'}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: 14.5 }}>{specialLabel(e.evt, state.profile.partnerName, state.profile)}</div>
                <div className="sub" style={{ fontSize: 12 }}>{KIND.special.emoji} special day</div>
              </div>
              <span style={{ color: 'var(--ink-faint)' }}>›</span>
            </div>
          );
          if (e.type === 'planned') return (
            <div key={i} className="row" onClick={() => nav('detail', { plannedId: e.planned.id })}>
              <div className="emo" style={{ '--emo-bg': KIND.planned.soft }}>{e.planned.icon || '📌'}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: 14.5 }}>{e.planned.title}</div>
                <div className="sub" style={{ fontSize: 12 }}>📌 planned by you{e.planned.time ? ` · ${e.planned.time}` : ''}</div>
              </div>
              <span style={{ color: 'var(--ink-faint)' }}>›</span>
            </div>
          );
          const done = isDone(state, e.item.id);
          return (
            <div key={i} className="row" style={{ opacity: done ? .55 : 1 }} onClick={() => nav('detail', { itemId: e.item.id })}>
              <div className="emo" style={{ '--emo-bg': KIND[e.kind].soft }}>{e.idea.icon}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 14.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textDecoration: done ? 'line-through' : 'none' }}>{e.idea.title}</div>
                <div className="sub" style={{ fontSize: 12 }}>{KIND[e.kind].emoji} {KIND[e.kind].label}{done ? ' · done!! 🎉' : ''}</div>
              </div>
              <span style={{ color: 'var(--ink-faint)' }}>›</span>
            </div>
          );
        })}
      </div>

      <Spacer h={14} />
      {selEntries.length > 0 && (
        <button className="btn ghost" onClick={() => nav('plan', { date: sel })}>+ plan something else this day</button>
      )}
    </div>
  );
}
