// Home: today's gesture (ink hero slab), the week as candy beads, the next
// big things, specials strip, quick actions.

import { useMemo, useState } from 'react';
import { Tile, Burst, useBurst, Buddy, Floaties, fmtNice } from '../ui.jsx';
import { Icon } from '../icons.jsx';
import { MS_DAY, dateKey, parseDate, addDays, fmtDay3 } from '../lib/dates.js';
import { getUpcomingSpecials, specialCompletionId, specialLabel } from '../lib/specials.js';
import { computePoints, POINTS } from '../lib/streaks.js';
import { ideasFor } from '../data/ideas.js';
import { KIND_COLOR } from '../theme.js';

const SPECIAL_EMOJI = { birthday: '🎂', anniversary: '💍', valentines: '🌹' };
const KIND_LABEL = {
  big: 'big date',
  biweekly: 'date night',
  small: 'little thing',
  planned: 'your plan',
  special: 'special day',
};
const KIND_POINTS = {
  big: POINTS.big,
  biweekly: POINTS.biweekly,
  small: POINTS.small,
  planned: POINTS.small,
  special: POINTS.special,
};
const KIND_FALLBACK_ICON = {
  big: '🌹',
  biweekly: '🌙',
  small: '💝',
  planned: '📌',
  special: '🎉',
};
const KIND_PRIORITY = { special: 0, big: 1, biweekly: 2, planned: 3, small: 4 };

function greet() {
  const h = new Date().getHours();
  if (h < 5) return 'Up late, lover';
  if (h < 12) return 'Morning';
  if (h < 18) return 'Afternoon';
  return 'Evening';
}

function isWithin(date, start, end) {
  return date >= start && date <= end;
}

/* slow-turning ring of candy beads the hero sticker floats on */
function Halo({ size = 136 }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  const beads = Math.round(c / 17);
  const gap = (c / beads - 0.1).toFixed(2);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none"
        stroke="rgba(255, 255, 255, .55)" strokeWidth={3.4} strokeLinecap="round"
        strokeDasharray={`0.1 ${gap}`} />
    </svg>
  );
}

export function Home({ ctx }) {
  const { state, set, go, p, idea } = ctx;
  const todayKey = dateKey(new Date());
  const today = parseDate(todayKey);
  const weekStart = today;
  const weekEnd = addDays(weekStart, 6);
  const weekEndKey = dateKey(weekEnd);
  const [burst, fire] = useBurst();
  const [bonus, setBonus] = useState(null);

  const sched = state.schedule;
  const smalls = sched?.small || [];
  const completions = state.completions || {};

  const points = computePoints(state);
  const specials = useMemo(
    () => getUpcomingSpecials(state.profile).filter(e => e.daysUntil <= 120),
    [state.profile],
  );

  const weekEntries = [];
  const pushScheduled = (item, kind) => {
    if (!item?.date) return;
    const d = parseDate(item.date);
    if (!isWithin(d, weekStart, weekEnd)) return;
    const itemIdea = idea(item.ideaId);
    weekEntries.push({
      id: item.id,
      completionId: item.id,
      kind,
      date: item.date,
      d,
      icon: itemIdea?.icon || KIND_FALLBACK_ICON[kind],
      title: itemIdea?.title || KIND_LABEL[kind],
      blurb: itemIdea?.blurb,
      meta: [itemIdea?.duration, itemIdea?.cost].filter(Boolean),
      item,
      done: !!completions[item.id]?.done,
    });
  };

  pushScheduled(sched?.big, 'big');
  sched?.biweekly?.forEach(item => pushScheduled(item, 'biweekly'));
  smalls.forEach(item => pushScheduled(item, 'small'));
  (state.plannedDates || []).forEach(item => {
    if (!item?.date) return;
    const d = parseDate(item.date);
    if (!isWithin(d, weekStart, weekEnd)) return;
    weekEntries.push({
      id: item.id,
      completionId: item.id,
      kind: 'planned',
      date: item.date,
      d,
      icon: item.icon || KIND_FALLBACK_ICON.planned,
      title: item.title || 'Your plan',
      blurb: item.notes,
      meta: [item.time, item.place].filter(Boolean),
      item,
      done: !!completions[item.id]?.done,
    });
  });
  specials.forEach(ev => {
    const dk = dateKey(ev.date);
    const d = parseDate(dk);
    if (!isWithin(d, weekStart, weekEnd)) return;
    const completionId = specialCompletionId(ev.id);
    weekEntries.push({
      id: ev.id,
      completionId,
      kind: 'special',
      date: dk,
      d,
      icon: SPECIAL_EMOJI[ev.kind] || KIND_FALLBACK_ICON.special,
      title: specialLabel(ev, state.profile.partnerName, state.profile),
      blurb: ev.daysUntil === 0 ? 'Special day today' : `${ev.daysUntil} days away`,
      meta: [state.specialPlans?.[ev.id] ? 'planned' : null].filter(Boolean),
      event: ev,
      done: !!completions[completionId]?.done,
    });
  });
  weekEntries.sort((a, b) => (
    a.date.localeCompare(b.date)
    || KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind]
    || a.title.localeCompare(b.title)
  ));

  const todayEntries = weekEntries.filter(entry => entry.date === todayKey);
  const todayEntry = todayEntries.find(entry => !entry.done) || todayEntries[0];
  const todayDone = todayEntry && todayEntry.done;

  /* this week's beads */
  const week = Array.from({ length: 7 }).map((_, i) => {
    const d = addDays(weekStart, i);
    const k = dateKey(d);
    const entries = weekEntries.filter(entry => entry.date === k);
    const main = entries.find(entry => !entry.done) || entries[0];
    const special = entries.find(entry => entry.kind === 'special');
    return {
      k, d, entries, main, special,
      done: entries.length > 0 && entries.every(entry => entry.done),
      isToday: k === todayKey,
    };
  });

  const weekTotal = weekEntries.length;
  const weekDone = weekEntries.filter(entry => entry.done).length;

  /* next big + date nights */
  const bigIdea = sched?.big && idea(sched.big.ideaId);
  const bigDays = sched?.big ? Math.round((parseDate(sched.big.date) - today) / MS_DAY) : null;
  const bigChecklist = sched?.big?.checklist || [];
  const bigDone = bigChecklist.filter(c => c.done).length;
  const bigComplete = sched?.big && !!completions[sched.big.id]?.done;
  const showBigPlan = sched?.big && bigIdea && sched.big.date !== todayKey;

  const nights = (sched?.biweekly || [])
    .filter(b => b.date > weekEndKey || (b.date < todayKey && !completions[b.id]?.done))
    .slice(0, 2);

  const planned = (state.plannedDates || [])
    .filter(d => d.date > weekEndKey)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 2);

  const completeEntry = (entry) => {
    if (!entry) return;
    if (completions[entry.completionId]?.done) {
      set(s => {
        const completions = { ...s.completions };
        delete completions[entry.completionId];
        return { ...s, completions };
      });
      return;
    }
    fire();
    set(s => ({
      ...s,
      completions: { ...s.completions, [entry.completionId]: { done: true, at: Date.now() } },
    }));
    ctx.toast?.(`+${KIND_POINTS[entry.kind]} pts — ${state.profile.partnerName || 'they'}'s lucky 💖`, {
      undo: () => set(s => {
        const completions = { ...s.completions };
        delete completions[entry.completionId];
        return { ...s, completions };
      }),
    });
  };

  const openEntry = (entry) => {
    if (!entry) return;
    if (entry.kind === 'special') {
      go('special', { eventId: entry.event.id, kind: entry.event.kind });
      return;
    }
    if (entry.kind === 'planned') {
      go('detail', { pid: entry.id, kind: 'planned' });
      return;
    }
    go('detail', { sid: entry.id, kind: entry.kind });
  };

  const rollBonus = () => {
    const pool = ideasFor(state.profile.partnerKind).small;
    setBonus(pool[Math.floor(Math.random() * pool.length)]);
  };

  const name = state.profile.partnerName || p.objCap;

  return (
    <div className="scr rise">
      {/* header */}
      <div className="spread home-header">
        <div className="col">
          <span className="kicker">for {name} 💘</span>
          <h1 className="h1">
            {greet()}{state.profile.userName ? <>, <span>{state.profile.userName}</span></> : ''}
          </h1>
        </div>
        <button className="home-score" aria-label={`${points} points. Open streaks`} onClick={() => go('streaks')}>
          <Icon name="flame" size={17} stroke={2.4} />
          <span className="tnum">{points}</span>
        </button>
      </div>

      {/* today hero — ink slab */}
      <div className="card hero home-hero mt16">
        <Floaties />
        <Burst seed={burst} />
        {todayEntry ? (
          <>
            <div className="hero-eyebrow">
              <span className="kicker">
                {todayEntries.length > 1 ? "today's lineup" : `today's ${KIND_LABEL[todayEntry.kind]}`}
              </span>
              {weekTotal > 0 && (
                <span className="home-progress tnum" aria-label={`${weekDone} of ${weekTotal} weekly moments completed`}>
                  {weekDone}/{weekTotal}
                </span>
              )}
            </div>
            <div className="hero-stage">
              <div className="hero-halo">
                <Halo />
                <div className="hero-sticker" key={todayEntry.completionId}>
                  <Tile size={76} tilt={-5}>{todayEntry.icon}</Tile>
                  {todayDone && (
                    <span className="hero-stamp"><Icon name="check" size={15} stroke={3.2} /></span>
                  )}
                </div>
              </div>
              <span className="display hero-title">{todayEntry.title}</span>
              <span className="sub hero-blurb mt4">
                {todayEntries.length > 1
                  ? `${todayEntries.length} things on deck today`
                  : todayEntry.blurb || KIND_LABEL[todayEntry.kind]}
              </span>
              {todayEntry.meta.length > 0 && !todayDone && (
                <span className="tiny mt8">{todayEntry.meta.join(' · ')}</span>
              )}
            </div>
            {todayEntries.length > 1 && (
              <div className="col hero-lineup mt12">
                {todayEntries.map(entry => (
                  <div
                    key={`${entry.kind}-${entry.id}`}
                    className={`row hero-lineup-item${entry.done ? ' done' : ''}`}
                    onClick={() => openEntry(entry)}
                  >
                    <span className="hero-lineup-icon">{entry.icon}</span>
                    <div className="col hero-lineup-copy">
                      <span className="tiny">{KIND_LABEL[entry.kind]}</span>
                      <span className="display hero-lineup-title">{entry.title}</span>
                    </div>
                    <div className="hero-lineup-actions">
                      <span className="hero-circle" aria-hidden>
                        <Icon name="chevronR" size={16} stroke={2.6} />
                      </span>
                      <button
                        className={`hero-circle hero-check${entry.done ? ' done' : ''}`}
                        aria-label={entry.done ? `${entry.title} completed` : `Mark ${entry.title} done`}
                        onClick={(e) => { e.stopPropagation(); completeEntry(entry); }}
                      >
                        <Icon name="check" size={16} stroke={2.6} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {todayDone ? (
              <div className="col hero-actions mt16" style={{ alignItems: 'center', gap: 7, paddingBottom: 2 }}>
                <span className="hero-done-pill">💚 done · +{KIND_POINTS[todayEntry.kind]} pts</span>
                <span className="tiny">{name} is lucky</span>
              </div>
            ) : (
              <div className="row hero-actions mt16" style={{ gap: 10 }}>
                {todayEntry.kind === 'small' ? (
                  <button className="btn soft wide" onClick={() => completeEntry(todayEntry)}>
                    Did it 💖 +{KIND_POINTS[todayEntry.kind]}
                  </button>
                ) : (
                  <button className="btn soft wide" onClick={() => openEntry(todayEntry)}>
                    Open plan
                  </button>
                )}
                <button className="iconbtn" style={{ width: 50, height: 50, borderRadius: 20 }} aria-label="See details"
                  onClick={() => openEntry(todayEntry)}><Icon name="eye" size={21} /></button>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="hero-eyebrow">
              <span className="kicker">rest day</span>
              {weekTotal > 0 && (
                <span className="home-progress tnum" aria-label={`${weekDone} of ${weekTotal} weekly moments completed`}>
                  {weekDone}/{weekTotal}
                </span>
              )}
            </div>
            <div className="hero-stage">
              <div className="hero-halo">
                <Halo />
                <div className="hero-sticker" key={bonus ? bonus.id || bonus.title : 'buddy'}>
                  {bonus
                    ? <Tile size={76} tilt={-5}>{bonus.icon || '🎁'}</Tile>
                    : <Buddy size={72} mood="💤" />}
                </div>
              </div>
              <span className="display hero-title">{bonus ? bonus.title : 'Nothing scheduled today'}</span>
              <span className="sub hero-blurb mt4">
                {bonus ? (bonus.blurb || 'A bonus little something.') : 'Feeling extra? Steal a bonus idea.'}
              </span>
            </div>
            <button className="btn soft wide hero-actions mt16" onClick={rollBonus}>
              <Icon name="dice" size={17} /> {bonus ? 'Roll another' : 'Surprise me'}
            </button>
          </>
        )}
      </div>

      {/* week beads */}
      <div className="week-panel mt12" onClick={() => go('calendar')}>
        <div className="spread" style={{ marginBottom: 10 }}>
          <span className="kicker">this week</span>
          <span className="tiny" style={{ color: weekTotal && weekDone === weekTotal ? 'var(--good)' : undefined }}>
            {weekTotal ? `${weekDone}/${weekTotal} moments 💚` : 'open calendar'}
          </span>
        </div>
        <div className="weekrow">
          {week.map(d => {
            const activeStyle = d.main && !d.done
              ? {
                  background: d.isToday ? '#fff' : `color-mix(in srgb, ${KIND_COLOR[d.main.kind]} 56%, #fff)`,
                  color: d.isToday ? KIND_COLOR[d.main.kind] : '#fff',
                  boxShadow: d.isToday
                    ? undefined
                    : `0 2px 0 color-mix(in srgb, ${KIND_COLOR[d.main.kind]} 70%, #00000022)`,
                }
              : undefined;
            return (
              <div key={d.k} className={`pip${d.done ? ' done' : ''}${d.isToday ? ' today' : ''}`}>
                <span className="dot" style={{ ...activeStyle, position: d.special ? 'relative' : undefined }}>
                  {d.done ? <Icon name="check" size={16} stroke={3} /> : d.main ? d.main.icon : <span style={{ fontSize: 10 }}>{d.d.getDate()}</span>}
                  {d.special && d.main && d.special.id !== d.main.id && (
                    <i style={{
                      position: 'absolute',
                      top: -5,
                      right: -5,
                      width: 16,
                      height: 16,
                      borderRadius: 99,
                      background: KIND_COLOR.special,
                      color: '#fff',
                      fontStyle: 'normal',
                      fontSize: 9.5,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: '0 0 0 2px var(--cream)',
                    }}>{d.special.icon}</i>
                  )}
                </span>
                {fmtDay3[d.d.getDay()]}
              </div>
            );
          })}
        </div>
      </div>

      {/* week lineup — all dated things in the next seven days */}
      {weekEntries.length > 0 && (
        <>
          <div className="spread mt20" style={{ marginBottom: 10 }}>
            <span className="kicker">week lineup</span>
            <button className="tiny" style={{ display: 'inline-flex', alignItems: 'center', gap: 2, border: 'none', background: 'none', cursor: 'pointer', padding: 0 }}
              onClick={() => go('calendar')}>all plans <Icon name="chevronR" size={11} stroke={3} /></button>
          </div>
          <div className="col" style={{ gap: 10 }}>
            {weekEntries.map((entry, i) => {
              const isToday = entry.date === todayKey;
              return (
                <div key={`${entry.kind}-${entry.id}`} className="card tap" style={{ background: entry.done ? 'var(--good-soft)' : undefined, padding: '13px 14px' }}
                  onClick={() => openEntry(entry)}>
                  <div className="row" style={{ gap: 12 }}>
                    <Tile size={46} pop={isToday && !entry.done} tilt={i % 2 ? 2.5 : -2.5}>
                      <span style={{ filter: entry.done ? 'grayscale(.4)' : 'none' }}>{entry.icon}</span>
                    </Tile>
                    <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <span className="tiny" style={{
                        color: isToday && !entry.done ? '#fff' : entry.done ? 'var(--good)' : KIND_COLOR[entry.kind],
                        background: isToday && !entry.done ? 'var(--ink)' : 'transparent',
                        width: 'fit-content', padding: isToday && !entry.done ? '1px 9px' : 0, borderRadius: 99,
                      }}>{isToday ? 'today' : fmtNice(entry.d).split(' · ')[0]} · {KIND_LABEL[entry.kind]}</span>
                      <span className="display" style={{
                        fontSize: 14.5, lineHeight: 1.25,
                        opacity: entry.done ? 0.55 : 1,
                        textDecoration: entry.done ? 'line-through' : 'none',
                        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                      }}>{entry.title}</span>
                      {entry.meta.length > 0 && (
                        <span className="tiny" style={{ fontWeight: 700 }}>{entry.meta.join(' · ')}</span>
                      )}
                    </div>
                    {entry.kind === 'small' ? (
                      <button
                        className={`iconbtn${entry.done ? ' good' : ' faint'}`}
                        style={{ width: 42, height: 42, borderRadius: 99 }}
                        aria-label={entry.done ? 'Done' : 'Mark as done'}
                        onClick={(e) => { e.stopPropagation(); completeEntry(entry); }}>
                        <Icon name="check" size={17} stroke={2.7} />
                      </button>
                    ) : (
                      <span style={{ marginLeft: 'auto', display: 'inline-flex', color: entry.done ? 'var(--good)' : 'var(--ink-40)' }}>
                        <Icon name={entry.done ? 'check' : 'chevronR'} size={16} stroke={2.6} />
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* next big date */}
      {(showBigPlan || nights.length > 0 || planned.length > 0) && (
        <div className="spread mt20" style={{ marginBottom: 10 }}>
          <span className="kicker">bigger plans</span>
        </div>
      )}
      {showBigPlan && (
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
              <span style={{ marginLeft: 'auto', display: 'inline-flex', color: done ? 'var(--good)' : 'var(--ink-40)' }}>
                <Icon name={done ? 'check' : 'chevronR'} size={16} stroke={2.6} />
              </span>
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
            <span style={{ marginLeft: 'auto', display: 'inline-flex', color: 'var(--ink-40)' }}>
              <Icon name="chevronR" size={16} stroke={2.6} />
            </span>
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
            {specials.map((ev, i) => {
              const planned = !!state.specialPlans[ev.id];
              const done = !!state.completions[`sp_${ev.id}`]?.done;
              return (
                <div key={ev.id} className="card tap" style={{ width: 168, padding: 14, rotate: i % 2 ? '1deg' : '-1deg' }}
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
        <Icon name="wand" size={18} /> Let AI plan the month
      </button>
      <div className="row mt8" style={{ gap: 10 }}>
        <button className="btn soft wide" onClick={() => go('plan')}><Icon name="sparkle" size={16} /> Plan a date</button>
        <button className="btn soft wide" onClick={() => go('memories')}><Icon name="jar" size={16} /> Memory jar</button>
      </div>
    </div>
  );
}
