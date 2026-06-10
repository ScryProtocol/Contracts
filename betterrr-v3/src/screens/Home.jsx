// Home: today's gesture (ink hero slab), the week as candy beads, the next
// big things, specials strip, quick actions.

import { useMemo, useState } from 'react';
import { Tile, Burst, useBurst, fmtNice } from '../ui.jsx';
import { dateKey, parseDate, startOfWeek, addDays, fmtDay3 } from '../lib/dates.js';
import { getUpcomingSpecials, specialLabel } from '../lib/specials.js';
import { computeStreakWeeks, computePoints, getLevel, POINTS } from '../lib/streaks.js';
import { ideasFor } from '../data/ideas.js';
import { KIND_COLOR } from '../theme.js';

const SPECIAL_EMOJI = { birthday: '🎂', anniversary: '💍', valentines: '🌹' };

function greet() {
  const h = new Date().getHours();
  if (h < 5) return 'Up late, lover';
  if (h < 12) return 'Morning';
  if (h < 18) return 'Afternoon';
  return 'Evening';
}

export function Home({ ctx }) {
  const { state, set, go, p, idea } = ctx;
  const todayKey = dateKey(new Date());
  const [burst, fire] = useBurst();
  const [bonus, setBonus] = useState(null);

  const sched = state.schedule;
  const smalls = sched?.small || [];
  const todays = smalls.filter(i => i.date === todayKey);
  const todayItem = todays.find(i => !state.completions[i.id]?.done) || todays[0];
  const todayIdea = todayItem && idea(todayItem.ideaId);
  const todayDone = todayItem && !!state.completions[todayItem.id]?.done;

  const streak = computeStreakWeeks(state);
  const level = getLevel(computePoints(state));

  /* this week's beads */
  const monday = startOfWeek(new Date());
  const week = Array.from({ length: 7 }).map((_, i) => {
    const d = addDays(monday, i);
    const k = dateKey(d);
    const item = smalls.find(s => s.date === k);
    return {
      k, d, item,
      done: item && !!state.completions[item.id]?.done,
      isToday: k === todayKey,
    };
  });

  /* next big + date nights */
  const bigIdea = sched?.big && idea(sched.big.ideaId);
  const bigDays = sched?.big ? Math.round((parseDate(sched.big.date) - parseDate(todayKey)) / 86400000) : null;
  const bigChecklist = sched?.big?.checklist || [];
  const bigDone = bigChecklist.filter(c => c.done).length;
  const bigComplete = sched?.big && !!state.completions[sched.big.id]?.done;

  const nights = (sched?.biweekly || [])
    .filter(b => b.date >= todayKey || !state.completions[b.id]?.done)
    .slice(0, 2);

  const specials = useMemo(
    () => getUpcomingSpecials(state.profile).filter(e => e.daysUntil <= 120),
    [state.profile],
  );

  const planned = (state.plannedDates || [])
    .filter(d => d.date >= todayKey)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 2);

  const completeSmall = (item) => {
    fire();
    set(s => ({
      ...s,
      completions: { ...s.completions, [item.id]: { done: true, at: Date.now() } },
    }));
  };

  const rollBonus = () => {
    const pool = ideasFor(state.profile.partnerKind).small;
    setBonus(pool[Math.floor(Math.random() * pool.length)]);
  };

  const name = state.profile.partnerName || p.objCap;

  return (
    <div className="scr rise">
      {/* header */}
      <div className="spread">
        <div className="col">
          <span className="kicker">for {name} 💘</span>
          <h1 className="h1">{greet()}{state.profile.userName ? `, ${state.profile.userName}` : ''}</h1>
        </div>
        <button className="chip static" style={{ flexDirection: 'column', gap: 0, padding: '8px 14px', cursor: 'pointer', background: 'var(--cream)', boxShadow: 'var(--ledge-sm)' }}
          onClick={() => go('streaks')}>
          <span style={{ fontSize: 16 }}>{streak > 0 ? '🔥' : level.lvl.emoji}</span>
          <span style={{ fontSize: 10.5 }}>{streak > 0 ? `${streak} wk` : level.lvl.name}</span>
        </button>
      </div>

      {/* today hero — ink slab */}
      <div className="card hero mt16" style={{ padding: 18 }}>
        <Burst seed={burst} />
        {todayIdea ? (
          <>
            <span className="kicker">today's little something</span>
            <div className="row mt12" style={{ alignItems: 'flex-start' }}>
              <Tile size={58}>{todayIdea.icon || '💝'}</Tile>
              <div className="col" style={{ gap: 3, minWidth: 0 }}>
                <span className="h2" style={{ fontSize: 21 }}>{todayIdea.title}</span>
                {todayIdea.blurb && <span className="sub" style={{ fontSize: 13 }}>{todayIdea.blurb}</span>}
              </div>
            </div>
            {todayDone ? (
              <div className="row mt16" style={{ justifyContent: 'center', gap: 8, padding: '10px 0 2px' }}>
                <span style={{ fontSize: 18 }}>💚</span>
                <span className="display" style={{ fontSize: 15, color: '#9FE8C4' }}>
                  Done — +{POINTS.small} pts. {name} is lucky.
                </span>
              </div>
            ) : (
              <div className="row mt16" style={{ gap: 10 }}>
                <button className="btn soft wide" onClick={() => completeSmall(todayItem)}>Did it 💖</button>
                <button className="iconbtn" style={{ width: 50, height: 50, borderRadius: 20 }}
                  onClick={() => go('detail', { sid: todayItem.id, kind: 'small' })}>👀</button>
              </div>
            )}
          </>
        ) : (
          <>
            <span className="kicker">rest day</span>
            <div className="row mt12">
              <Tile size={58}>{bonus ? (bonus.icon || '🎁') : '🛋️'}</Tile>
              <div className="col" style={{ gap: 3 }}>
                <span className="h2" style={{ fontSize: 19 }}>{bonus ? bonus.title : 'Nothing scheduled today'}</span>
                <span className="sub" style={{ fontSize: 13 }}>
                  {bonus ? (bonus.blurb || 'A bonus little something.') : 'Feeling extra? Steal a bonus idea.'}
                </span>
              </div>
            </div>
            <button className="btn soft wide mt16" onClick={rollBonus}>
              {bonus ? 'Roll another 🎲' : 'Surprise me 🎲'}
            </button>
          </>
        )}
      </div>

      {/* week beads */}
      <div className="card mt12">
        <div className="weekrow">
          {week.map((d, i) => (
            <div key={d.k} className={`pip${d.done ? ' done' : ''}${d.isToday ? ' today' : ''}`}>
              <span className="dot">{d.done ? '✓' : d.item ? (idea(d.item.ideaId)?.icon || '·') : ''}</span>
              {fmtDay3[(i + 1) % 7]}
            </div>
          ))}
        </div>
      </div>

      {/* next big date */}
      {sched?.big && bigIdea && (
        <div className="card tap mt12" onClick={() => go('detail', { sid: sched.big.id, kind: 'big' })}>
          <div className="spread">
            <span className="kicker" style={{ color: KIND_COLOR.big }}>the big one · {fmtNice(parseDate(sched.big.date))}</span>
            {!bigComplete && bigDays != null && (
              <span className="chip static" style={{ padding: '4px 11px', fontSize: 12 }}>
                {bigDays <= 0 ? 'today!! 🎉' : `in ${bigDays}d`}
              </span>
            )}
          </div>
          <div className="row mt12">
            <Tile pop size={52}>{bigIdea.icon || '🌹'}</Tile>
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <span className="h2">{bigIdea.title}</span>
              <span className="tiny">{bigIdea.duration} · {bigIdea.cost}</span>
            </div>
          </div>
          {bigComplete ? (
            <span className="display mt12" style={{ display: 'block', color: 'var(--good)', fontSize: 14 }}>
              💚 Completed — legend behavior
            </span>
          ) : (
            <div className="row mt12" style={{ gap: 10 }}>
              <div className="bar" style={{ flex: 1 }}>
                <i style={{ width: `${bigChecklist.length ? (bigDone / bigChecklist.length) * 100 : 0}%` }} />
              </div>
              <span className="tiny">{bigDone}/{bigChecklist.length} prepped</span>
            </div>
          )}
        </div>
      )}

      {/* date nights */}
      {nights.map(n => {
        const ni = idea(n.ideaId);
        if (!ni) return null;
        const done = !!state.completions[n.id]?.done;
        return (
          <div key={n.id} className="card tap mt12" onClick={() => go('detail', { sid: n.id, kind: 'biweekly' })}>
            <div className="row">
              <Tile size={46}>{ni.icon || '🌙'}</Tile>
              <div className="col" style={{ gap: 2, minWidth: 0 }}>
                <span className="display" style={{ fontSize: 15.5 }}>{ni.title}</span>
                <span className="tiny" style={{ color: KIND_COLOR.biweekly }}>
                  date night · {fmtNice(parseDate(n.date))}
                </span>
              </div>
              <span style={{ marginLeft: 'auto', fontSize: 16 }}>{done ? '💚' : '›'}</span>
            </div>
          </div>
        );
      })}

      {/* planned dates */}
      {planned.map(d => (
        <div key={d.id} className="card tap mt12" onClick={() => go('detail', { pid: d.id, kind: 'planned' })}>
          <div className="row">
            <Tile size={46}>{d.icon || '📌'}</Tile>
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <span className="display" style={{ fontSize: 15.5 }}>{d.title}</span>
              <span className="tiny" style={{ color: KIND_COLOR.planned }}>
                your plan · {fmtNice(parseDate(d.date))}{d.time ? ` · ${d.time}` : ''}
              </span>
            </div>
            <span style={{ marginLeft: 'auto', fontSize: 16 }}>›</span>
          </div>
        </div>
      ))}

      {/* specials strip */}
      {specials.length > 0 && (
        <>
          <div className="spread mt20" style={{ marginBottom: 10 }}>
            <span className="kicker">coming up</span>
          </div>
          <div className="strip">
            {specials.map(ev => {
              const planned = !!state.specialPlans[ev.id];
              const done = !!state.completions[`sp_${ev.id}`]?.done;
              return (
                <div key={ev.id} className="card tap" style={{ width: 168, padding: 14 }}
                  onClick={() => go('special', { eventId: ev.id, kind: ev.kind })}>
                  <span style={{ fontSize: 26 }}>{SPECIAL_EMOJI[ev.kind]}</span>
                  <div className="display mt8" style={{ fontSize: 14.5, lineHeight: 1.25 }}>
                    {specialLabel(ev, state.profile.partnerName, state.profile)}
                  </div>
                  <div className="tiny mt4" style={{ color: KIND_COLOR.special }}>
                    {ev.daysUntil === 0 ? 'today!! 🎉' : `${ev.daysUntil} days`}
                    {done ? ' · done 💚' : planned ? ' · planned ✓' : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* quick actions */}
      <button className="btn primary wide mt16" onClick={() => go('planai')}>
        Let AI plan the month 🪄
      </button>
      <div className="row mt8" style={{ gap: 10 }}>
        <button className="btn soft wide" onClick={() => go('plan')}>Plan a date ✨</button>
        <button className="btn soft wide" onClick={() => go('memories')}>Memory jar 🫙</button>
      </div>
    </div>
  );
}
