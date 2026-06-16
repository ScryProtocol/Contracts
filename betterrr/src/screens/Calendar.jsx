// Month view of everything: scheduled items, your plans, special days.

import { useMemo, useState } from 'react';
import { Tile, fmtNice } from '../ui.jsx';
import { Icon } from '../icons.jsx';
import { dateKey, parseDate, addDays, fmtMonth } from '../lib/dates.js';
import { getUpcomingSpecials, specialLabel } from '../lib/specials.js';
import { KIND_COLOR } from '../theme.js';

const SPECIAL_EMOJI = { birthday: '🎂', anniversary: '💍', valentines: '🌹' };

export function Calendar({ ctx }) {
  const { state, go, idea } = ctx;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const [view, setView] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [sel, setSel] = useState(dateKey(today));

  /* dateKey -> [{kind, title, icon, go}] */
  const byDay = useMemo(() => {
    const m = {};
    const push = (k, item) => { (m[k] = m[k] || []).push(item); };
    const s = state.schedule;
    if (s?.big) {
      const bi = idea(s.big.ideaId);
      push(s.big.date, {
        kind: 'big', title: bi?.title || 'Big date', icon: bi?.icon || '🌹',
        done: !!state.completions[s.big.id]?.done,
        open: () => go('detail', { sid: s.big.id, kind: 'big' }),
      });
    }
    s?.biweekly?.forEach(b => {
      const bi = idea(b.ideaId);
      push(b.date, {
        kind: 'biweekly', title: bi?.title || 'Date night', icon: bi?.icon || '🌙',
        done: !!state.completions[b.id]?.done,
        open: () => go('detail', { sid: b.id, kind: 'biweekly' }),
      });
    });
    s?.small?.forEach(sm => {
      const si = idea(sm.ideaId);
      push(sm.date, {
        kind: 'small', title: si?.title || 'Small gesture', icon: si?.icon || '💝',
        done: !!state.completions[sm.id]?.done,
        open: () => go('detail', { sid: sm.id, kind: 'small' }),
      });
    });
    state.plannedDates?.forEach(d => {
      push(d.date, {
        kind: 'planned', title: d.title, icon: d.icon || '📌', sub: d.time,
        open: () => go('detail', { pid: d.id, kind: 'planned' }),
      });
    });
    getUpcomingSpecials(state.profile).forEach(ev => {
      push(dateKey(ev.date), {
        kind: 'special',
        title: specialLabel(ev, state.profile.partnerName, state.profile),
        icon: SPECIAL_EMOJI[ev.kind],
        done: !!state.completions[`sp_${ev.id}`]?.done,
        open: () => go('special', { eventId: ev.id, kind: ev.kind }),
      });
    });
    return m;
  }, [state, go, idea]);

  /* grid cells: Monday-start */
  const first = new Date(view.getFullYear(), view.getMonth(), 1);
  const lead = (first.getDay() + 6) % 7;
  const start = addDays(first, -lead);
  const cells = Array.from({ length: 42 }).map((_, i) => addDays(start, i));

  const selItems = byDay[sel] || [];
  const selDate = parseDate(sel);

  return (
    <div className="scr rise">
      <div className="spread">
        <div className="col">
          <span className="kicker">your plans</span>
          <h1 className="h1">{fmtMonth[view.getMonth()]} <span style={{ color: 'var(--ink-40)' }}>{view.getFullYear()}</span></h1>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="iconbtn" aria-label="Previous month" onClick={() => setView(v => new Date(v.getFullYear(), v.getMonth() - 1, 1))}><Icon name="chevronL" size={17} stroke={2.4} /></button>
          <button className="iconbtn" aria-label="Next month" onClick={() => setView(v => new Date(v.getFullYear(), v.getMonth() + 1, 1))}><Icon name="chevronR" size={17} stroke={2.4} /></button>
        </div>
      </div>

      <div className="card mt16" style={{ padding: 12 }}>
        <div className="calgrid" style={{ marginBottom: 6 }}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
            <span key={i} className="tiny center" style={{ fontWeight: 800 }}>{d}</span>
          ))}
        </div>
        <div className="calgrid">
          {cells.map(d => {
            const k = dateKey(d);
            const items = byDay[k] || [];
            const dim = d.getMonth() !== view.getMonth();
            const cls = [
              'calday',
              dim ? 'dim' : '',
              k === dateKey(today) ? 'today' : '',
              k === sel ? 'sel' : '',
            ].join(' ');
            return (
              <div key={k} className={cls} onClick={() => setSel(k)}>
                {d.getDate()}
                <span className="dots">
                  {items.slice(0, 3).map((it, i) => (
                    <i key={i} style={{ background: KIND_COLOR[it.kind] }} />
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* legend */}
      <div className="row mt12" style={{ gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
        {[['big', 'big date'], ['biweekly', 'date night'], ['small', 'gesture'], ['planned', 'yours'], ['special', 'special']].map(([k, l]) => (
          <span key={k} className="tiny row" style={{ gap: 5 }}>
            <i style={{ width: 7, height: 7, borderRadius: 99, background: KIND_COLOR[k], display: 'inline-block' }} />
            {l}
          </span>
        ))}
      </div>

      {/* selected day */}
      <div className="spread mt20" style={{ marginBottom: 10 }}>
        <span className="kicker">{fmtNice(selDate)}</span>
        <button className="btn mini soft" onClick={() => go('plan', { date: sel })}>+ plan something</button>
      </div>

      {selItems.length === 0 && (
        <div className="card center" style={{ padding: 26 }}>
          <span style={{ fontSize: 30 }}>🫧</span>
          <p className="sub mt8" style={{ margin: 0 }}>Nothing here yet — a free evening is a canvas.</p>
        </div>
      )}

      {selItems.map((it, i) => (
        <div key={i} className="card tap mt8" onClick={it.open}>
          <div className="row">
            <Tile size={44}>{it.icon}</Tile>
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <span className="display" style={{ fontSize: 15 }}>{it.title}</span>
              <span className="tiny" style={{ color: KIND_COLOR[it.kind] }}>
                {it.kind === 'biweekly' ? 'date night' : it.kind}{it.sub ? ` · ${it.sub}` : ''}{it.done ? ' · done 💚' : ''}
              </span>
            </div>
            <span style={{ marginLeft: 'auto', display: 'inline-flex', color: 'var(--ink-40)' }}><Icon name="chevronR" size={16} stroke={2.6} /></span>
          </div>
        </div>
      ))}
    </div>
  );
}
