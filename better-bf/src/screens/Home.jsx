// Aurora-Glass Home — frosted glass cards floating over the aurora backdrop.
// See better-bf/STYLE_HomeAurora.md for the full design spec.

import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../theme.js';
import { ideaById } from '../lib/schedule.js';
import { dateKey, addDays, fmtDate, fmtDayShort, fmtDay3, parseDate } from '../lib/dates.js';
import { computeStreakWeeks, computePoints } from '../lib/streaks.js';
import { getUpcomingSpecials, specialCompletionId, specialLabel } from '../lib/specials.js';
import { pronouns } from '../lib/pronouns.js';
import { getGlass, tileGradient, scribble } from '../lib/aurora.jsx';
import { Sparkle, UserAvatar } from '../components/primitives.jsx';

export function Home({ state, go, toggleDone }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const dark = /^#0/.test((theme.cream || '').toLowerCase());

  const { profile, schedule, completions, customIdeas, specialPlans = {}, plannedDates = [] } = state;
  const aiEnabled = state.settings?.aiEnabled !== false;
  const p = pronouns(profile);

  const now = new Date(); now.setHours(0,0,0,0);
  const todayKey = dateKey(now);
  const tomorrow = addDays(now, 1);
  const tomorrowKey = dateKey(tomorrow);
  const weekStart = now;
  const weekEnd = addDays(weekStart, 6);
const sevenDayStart = weekStart;
  // ─── Build the rolling 7-day window of items ────────────────
  const allWeekItems = [];
  if (schedule) {
    if (schedule.big) {
      const d = parseDate(schedule.big.date);
      if (d >= weekStart && d <= weekEnd) allWeekItems.push({ ...schedule.big, kind: 'big' });
    }
    schedule.biweekly?.forEach(b => {
      const d = parseDate(b.date);
      if (d >= weekStart && d <= weekEnd) allWeekItems.push({ ...b, kind: 'biweekly' });
    });
    schedule.small?.forEach(s => {
      const d = parseDate(s.date);
      if (d >= weekStart && d <= weekEnd) allWeekItems.push({ ...s, kind: 'small' });
    });
  }
  plannedDates.forEach(pl => {
    const d = parseDate(pl.date);
    if (d >= weekStart && d <= weekEnd) allWeekItems.push({
      id: pl.id, date: pl.date, ideaId: null, kind: 'planned', planned: pl,
    });
  });
  allWeekItems.sort((a, b) => a.date.localeCompare(b.date));

  const weekItems = allWeekItems.map(item => {
    const idea = item.kind === 'planned'
      ? {
          title: item.planned.title,
          icon: item.planned.icon || '💘',
          duration: item.planned.time || '',
          cost: item.planned.place || '',
        }
      : ideaById(item.ideaId, customIdeas);
    const d = parseDate(item.date);
    const done = !!completions[item.id]?.done;
    const status = done ? 'done' : item.date === todayKey ? 'today' : d < now ? 'missed' : 'upcoming';
    return { ...item, idea, date: d, status };
  });

  const doneCount = weekItems.filter(w => w.status === 'done').length;

  const todayItems = weekItems.filter(w => w.status === 'today' || (w.status === 'done' && dateKey(w.date) === todayKey));
  const bigIsToday = schedule?.big && schedule.big.date === todayKey;
  const tomorrowItems = weekItems.filter(w => dateKey(w.date) === tomorrowKey);
  const bigIsTomorrow = schedule?.big && schedule.big.date === tomorrowKey;

  let bigDate = schedule?.big ? {
    ...schedule.big,
    idea: ideaById(schedule.big.ideaId, customIdeas),
    dateObj: parseDate(schedule.big.date),
    done: !!completions[schedule.big.id]?.done,
  } : null;
  if (bigDate) {
    const checks = state.bigChecklist?.[bigDate.id] || bigDate.checklist || [];
    bigDate.prepTotal = checks.length;
    bigDate.prepDone = checks.filter(c => c.done).length;
    bigDate.prepPct = bigDate.prepTotal ? Math.round((bigDate.prepDone / bigDate.prepTotal) * 100) : 0;
  }

  // Specials
  const upcomingSpecials = getUpcomingSpecials(profile).filter(e => e.daysUntil <= 20 && e.daysUntil >= 0);
  const todaySpecials = upcomingSpecials.filter(e => e.daysUntil === 0);
  const tomorrowSpecials = upcomingSpecials.filter(e => e.daysUntil === 1);
  const weekSpecials = upcomingSpecials.filter(e => e.date >= weekStart && e.date <= weekEnd);
  const nextSpecial = upcomingSpecials.find(e => e.daysUntil > 0) || null;

  const streakCount = computeStreakWeeks(state);
  const points = computePoints(state);
  const prevPointsRef = useRef(points);
  const [pointsBump, setPointsBump] = useState(false);
  const bumpTimerRef = useRef(null);
  useEffect(() => {
    if (prevPointsRef.current !== points) {
      if (points > prevPointsRef.current) {
        setPointsBump(true);
        if (bumpTimerRef.current) clearTimeout(bumpTimerRef.current);
        bumpTimerRef.current = setTimeout(() => setPointsBump(false), 900);
      }
      prevPointsRef.current = points;
    }
    return () => { if (bumpTimerRef.current) clearTimeout(bumpTimerRef.current); };
  }, [points]);

  const greet = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  })();

  const recentMemories = [...(state.memories || [])].slice(-6).reverse();

  // ─── Style tokens ───────────────────────────────────────────
  const KICKER = {
    fontFamily: 'Quicksand', fontSize: 11, fontWeight: 800,
    textTransform: 'uppercase', letterSpacing: 1.6,
    color: theme.plumLight,
  };

  const partnerName = profile.partnerName || p.obj || 'them';
// ─── Week strip ──────────────────────────────────────────────
function WeekStrip({ theme, glass, now, weekStart, weekItems, weekSpecials, todayKey, onTap }) {
  const sevenDayStart = weekStart;
  return (
        <div style={{ display: 'flex', gap: 6, marginBottom: 4, cursor: 'pointer'}} onClick={() => go('calendar')}>
          {[0,1,2,3,4,5,6].map(i => {
            const d = addDays(sevenDayStart, i);
            const dk = dateKey(d);
            const items = weekItems.filter(w => dateKey(w.date) === dk);
            const special = weekSpecials.find(s => dateKey(s.date) === dk);
            const isToday = dk === todayKey;
            const isPast = d < now;
            const allDone = items.length > 0 && items.every(x => x.status === 'done');
            const hasItem = items.length > 0;
            const baseBg =
              isToday  ? `linear-gradient(160deg, ${theme.coral}, ${theme.coralDeep})`
              : allDone ? `linear-gradient(160deg, ${theme.sage}, ${theme.mint})`
              : hasItem ? `linear-gradient(160deg, ${theme.peach}, ${theme.rose}88)`
              : special ? `linear-gradient(160deg, ${theme.butter}, ${theme.peach})`
              : theme.card;
            const shadow = isToday
              ? `0 4px 0 ${theme.coralDeep}, 0 10px 22px -8px ${theme.coral}aa, inset 0 1px 0 rgba(255,255,255,0.32)`
              : allDone
                ? `0 3px 0 ${theme.peach}, inset 0 1px 0 rgba(255,255,255,0.45)`
                : `0 2px 0 ${theme.peach}, inset 0 1px 0 rgba(255,255,255,0.45)`;
            return (
              <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <div style={{
                  fontFamily: 'Quicksand', fontSize: 9, fontWeight: 800,
                  color: isToday ? theme.coralDeep : theme.plumLight,
                  textTransform: 'uppercase', letterSpacing: 0.6,
                }}>{fmtDay3[d.getDay()]}</div>
                <div style={{
                  position: 'relative',
                  width: '100%', height: 42, borderRadius: 50,
                  background: isToday ? theme.coral : allDone ? theme.sage : special ? theme.coral : items.filter(i => i.kind === 'big'||i.kind === 'biweekly').length > 0 ? theme.rose+'aa' : theme.card,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: isToday || allDone ? '#fff' : theme.plum,
                  fontFamily: 'Quicksand', fontSize: 21, fontWeight: 800,
                  border: isToday ? `2px solid ${theme.coralDeep}` : special && !hasItem ? `2px solid ${theme.rose}` : 'none',
                  opacity: isPast && !allDone && hasItem ? 0.6 : 1,}}>
                  {allDone ? '✓' : hasItem ? items[0].idea?.icon || '·' : special ? specialIcon(special.kind) : (
                    <span style={{ fontSize: 10, color: theme.plumLight, fontWeight: 700 }}>{d.getDate()}</span>
                  )}
                  {special && hasItem && (
                    <div style={{
                      position: 'absolute', top: -5, right: -5, width: 16, height: 16, borderRadius: 8,
                      background: `linear-gradient(160deg, ${theme.butter}, ${theme.rose})`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 9.5,
                      boxShadow: `0 0 0 2px ${theme.cream}, 0 2px 4px rgba(0,0,0,0.15)`,
                    }}>{specialIcon(special.kind)}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
  );
}
  return (
    <div style={{
      height: '100%', overflowY: 'auto', position: 'relative',
      paddingBottom: 'calc(120px + var(--bf-safe-bottom, 0px))',
    }}>
      {/* ─── Header ─────────────────────────────────────────── */}
      <div className="bf-rise" style={{
        padding: '14px 20px 0',
        display: 'flex', alignItems: 'center', gap: 12,
        position: 'relative', zIndex: 2, marginTop: 20,
      }}>
        <UserAvatar size={48} name={profile.userName || 'Y'}
          style={{ boxShadow: `0 6px 18px -8px ${theme.coral}88, inset 0 1px 0 rgba(255,255,255,0.5)` }}/>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...KICKER, color: dark ? theme.plumLight : theme.plumLight }}>
            {greet}{profile.userName ? ` · ${profile.userName}` : ''}
          </div>
          <div style={{
            fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 25,
            color: theme.plum, lineHeight: 1.05, marginTop: 2,
            display: 'flex', alignItems: 'baseline', gap: 6,
          }}>
            with
            <span style={{ ...scribble(theme, 28), lineHeight: 0.9 }}>{partnerName}</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div onClick={() => go('streaks')} className="bf-press" style={{
            ...glass, borderRadius: 999, padding: '8px 14px 8px 12px',
            display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer',
            background: pointsBump ? theme.coral : glass.background, color: pointsBump ? theme.card : '',
            boxShadow: pointsBump ? `0 0 10px ${theme.coral}` : 'none',
            color: pointsBump ? '#fff' : theme.plum,
            transition: 'background 0.3s ease, box-shadow 0.3s ease, color 0.3s ease',
          }}>
            <span style={{ fontSize: 16 }}>❤️</span>
            <span style={{
              fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600,
              fontSize: 17, lineHeight: 1,
            }}>{points}</span>
          </div>
        </div>
      </div>

      {/* ─── Special Countdown Chip ─────────────────────────── */}
      {nextSpecial && (
        <div className="bf-rise-2" style={{ padding: '14px 20px 0', position: 'relative', zIndex: 2, marginTop: 10, marginBottom: 10 }}>
          <SpecialChip evt={nextSpecial} theme={theme} glass={glass}
            partnerName={profile.partnerName} profile={profile}
            onOpen={() => go('specialEvent', { eventId: nextSpecial.id, kind: nextSpecial.kind })}/>
        </div>
      )}

      {/* ─── Today Hero ─────────────────────────────────────── */}
      <div className="bf-rise-1" style={{ padding: '18px 20px 0', position: 'relative', zIndex: 2 }}>
        <TodayHero
          theme={theme} glass={glass} now={now}
          todayItems={todayItems} todaySpecials={todaySpecials}
          bigIsToday={bigIsToday} bigDate={bigDate}
          partnerName={partnerName} profile={profile}
          completions={completions} specialPlans={specialPlans}
          aiEnabled={aiEnabled} go={go} toggleDone={toggleDone}
        />
      </div>

      {/* ─── Tomorrow Preview ───────────────────────────────── */}
      <div className="bf-rise-2" style={{ padding: '16px 20px 0', position: 'relative', zIndex: 2 }}>
        <TomorrowHero
          theme={theme} glass={glass} tomorrow={tomorrow}
          tomorrowItems={tomorrowItems} tomorrowSpecials={tomorrowSpecials}
          bigIsTomorrow={bigIsTomorrow} bigDate={bigDate}
          partnerName={partnerName} profile={profile} go={go}
        />
      </div>

      {/* ─── Week Strip ─────────────────────────────────────── */}
      <div className="bf-rise-2" style={{ padding: '20px 20px 0', position: 'relative', zIndex: 2 }}>
        <SectionHeader theme={theme} title="This week" trailing={
          <span style={{ fontFamily: 'Quicksand', fontSize: 11.5, fontWeight: 800,
            color: theme.plumLight, letterSpacing: 0.4 }}>
            {doneCount}/{weekItems.length} done
          </span>
        }/>
        <WeekStrip
          theme={theme} glass={glass} now={now} weekStart={weekStart}
          weekItems={weekItems} weekSpecials={weekSpecials} todayKey={todayKey}
          onTap={() => go('calendar')}
        />
      </div>

      {/* ─── Schedule list (this week, ordered) ─────────────── */}
      {(weekItems.length > 0 || weekSpecials.length > 0) && (
        <div className="bf-rise-3" style={{
          padding: '14px 20px 0', position: 'relative', zIndex: 2,
          display: 'flex', flexDirection: 'column', gap: 10,
        }}>
          {[
            ...weekItems.map(w => ({ _sortDate: dateKey(w.date), _type: 'item', payload: w })),
            ...weekSpecials.map(s => ({ _sortDate: dateKey(s.date), _type: 'special', payload: s })),
          ]
            .sort((a, b) => a._sortDate.localeCompare(b._sortDate))
            .map(entry => {
              if (entry._type === 'special') {
                const evt = entry.payload;
                const plan = specialPlans[evt.id];
                const checks = plan?.checklist || [];
                const prepTotal = checks.length;
                const prepPct = prepTotal ? Math.round((checks.filter(c => c.done).length / prepTotal) * 100) : 0;
                return (
                  <SpecialRow key={evt.id} evt={evt} theme={theme} glass={glass}
                    done={!!completions[specialCompletionId(evt.id)]?.done}
                    partnerName={profile.partnerName} profile={profile}
                    prepTotal={prepTotal} prepPct={prepPct}
                    onOpen={() => go('specialEvent', { eventId: evt.id, kind: evt.kind })}/>
                );
              }
              const item = entry.payload;
              let prepTotal = 0;
              let prepPct = 0;
              if (item.kind === 'big') {
                const checks = state.bigChecklist?.[item.id] || item.checklist || [];
                prepTotal = checks.length;
                prepPct = prepTotal ? Math.round((checks.filter(c => c.done).length / prepTotal) * 100) : 0;
              } else if (item.kind === 'biweekly') {
                const checks = state.biweeklyChecklist?.[item.id] || item.checklist || [];
                prepTotal = checks.length;
                prepPct = prepTotal ? Math.round((checks.filter(c => c.done).length / prepTotal) * 100) : 0;
              }
              return (
                <ScheduleRow key={item.id} item={item} theme={theme} glass={glass}
                  prepTotal={prepTotal} prepPct={prepPct}
                  onOpen={() => openItem(go, item)}
                  onToggle={() => toggleDone(item.id)}/>
              );
            })}
        </div>
      )}
      {weekItems.length === 0 && weekSpecials.length === 0 && (
        <div className="bf-rise-3" style={{ padding: '14px 20px 0', position: 'relative', zIndex: 2 }}>
          <EmptyCard theme={theme} glass={glass}
            emoji="🌱" title="A clear week ahead"
            sub="Generate a fresh plan to fill it with intent."
            cta="Plan my month →" onCta={() => go('settings')}/>
        </div>
      )}

      {/* ─── Big-date hero (solid, only when not today) ─────── */}
      {bigDate && bigDate.idea && !bigIsToday && (
        <div className="bf-rise-4" style={{ padding: '20px 20px 0', position: 'relative', zIndex: 2 }}>
          <BigDateHero bigDate={bigDate} theme={theme} now={now}
            checks={state.bigChecklist?.[bigDate.id] || bigDate.checklist || []}
            onOpen={() => go('bigdate')}/>
        </div>
      )}

      {/* ─── Quick Spark ────────────────────────────────────── */}
      <div className="bf-rise-4" style={{ padding: '20px 20px 0', position: 'relative', zIndex: 2 }}>
        <SectionHeader theme={theme} title="Quick" italic="spark" trailing={
          <Sparkle size={14} color={theme.butter} className="bf-shimmer"/>
        }/>
        <div style={{ display: 'flex', gap: 10 }}>
          {aiEnabled
            ? <SparkAction theme={theme} glass={glass}
                emoji="✨" label="AI pick" sub="One small gesture"
                onClick={() => go('ideas_small_ai')} primary/>
            : <SparkAction theme={theme} glass={glass}
                emoji="📚" label="Browse" sub="Idea library"
                onClick={() => go('ideas_small')} primary/>}
          <SparkAction theme={theme} glass={glass}
            emoji="📅" label="Plan a date" sub="Your own date"
            onClick={() => go('planDate')}/>
        </div>
      </div>

      {/* ─── Memories carousel ──────────────────────────────── */}
      {recentMemories.length > 0 && (
        <div className="bf-rise-5" style={{ padding: '22px 0 8px', position: 'relative', zIndex: 2 }}>
          <div style={{ padding: '0 20px' }}>
            <SectionHeader theme={theme} title="Lately" trailing={
              <span onClick={() => go('journal')} style={{
                fontFamily: 'Quicksand', fontSize: 12.5, fontWeight: 800,
                color: theme.coralDeep, cursor: 'pointer',
              }}>See all →</span>
            }/>
          </div>
          <div style={{
            display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 6,
            padding: '0 20px 6px',
          }}>
            {recentMemories.map(m => (
              <MemoryCard key={m.id} m={m} theme={theme} glass={glass}
                onTap={() => go('journal')}/>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Today Hero ───────────────────────────────────────────────
function TodayHero({
  theme, glass, now, todayItems, todaySpecials, bigIsToday, bigDate,
  partnerName, profile, completions, specialPlans, aiEnabled, go, toggleDone,
}) {
  const todayDetailItems = todayItems.filter(i => i.kind !== 'big');
  const totalCount = todayDetailItems.length + todaySpecials.length + (bigIsToday ? 1 : 0);
  const doneToday = todayDetailItems.filter(w => w.status === 'done').length
    + todaySpecials.filter(e => completions[specialCompletionId(e.id)]?.done).length
    + (bigIsToday && bigDate?.done ? 1 : 0);
  const empty = totalCount === 0;

  const headline = empty
    ? 'A breath of space.'
    : bigIsToday
      ? `It's the day with ${partnerName}.`
      : todaySpecials.length > 0
        ? specialLabel(todaySpecials[0], partnerName, profile)
        : todayDetailItems.length === 1
          ? todayDetailItems[0].idea?.title || 'A small gesture today.'
          : `${totalCount} moments queued for today.`;

  const sub = empty
    ? 'Nothing scheduled. A good day for something spontaneous — or rest.'
    : doneToday === totalCount
      ? 'All wrapped — savor this one.'
      : `${doneToday}/${totalCount} done`;

  return (
    <div style={{justifyContent: 'center', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 12, position: 'relative', zIndex: 1, width: '100%'
    }}>
      <div style={{ position: 'relative', zIndex: 1 }}>
        <div style={{
          fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 24,
          justifyContent: 'center',
          color: theme.coralDeep,
        }}>
          Today · {fmtDayShort[now.getDay()]} {fmtDate(now)}
        
        <div
        style={{color: theme.plum, fontSize: 16}}>{headline}</div></div>
        
        {/* Today list — compact rows below the hero copy */}
        {!empty && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 18, width: '100%', textOverflow: 'ellipsis' }}>
            {todaySpecials.map(evt => (
              <TodaySpecial key={evt.id} evt={evt} theme={theme}
                done={!!completions[specialCompletionId(evt.id)]?.done}
                partnerName={partnerName} glass={glass} profile={profile}
                onOpen={() => go('specialEvent', { eventId: evt.id, kind: evt.kind })}/>
            ))}
            {bigIsToday && bigDate?.idea && (
              <TodayBigRow bigDate={bigDate} glass={glass} theme={theme} onOpen={() => go('bigdate')}/>
            )}
            {todayDetailItems.map(w => w.idea && (
              <TodayItemRow key={w.id} item={w} theme={theme} glass={glass}
                onOpen={() => openItem(go, w)} onToggle={() => toggleDone(w.id)}/>
            ))}
          </div>
        )}
      </div>

    </div>
  );
}
// ─── Tomorrow Hero ────────────────────────────────────────────
function TomorrowHero({
  theme, glass, tomorrow, tomorrowItems, tomorrowSpecials,
  bigIsTomorrow, bigDate, partnerName, profile, go,
}) {
  const tomorrowDetailItems = tomorrowItems.filter(i => i.kind !== 'big');
  const totalCount = tomorrowDetailItems.length + tomorrowSpecials.length + (bigIsTomorrow ? 1 : 0);
  const empty = totalCount === 0;

  const headline = empty
    ? 'A clean slate.'
    : bigIsTomorrow
      ? `The day with ${partnerName} — almost here.`
      : tomorrowSpecials.length > 0
        ? specialLabel(tomorrowSpecials[0], partnerName, profile)
        : tomorrowDetailItems.length === 1
          ? tomorrowDetailItems[0].idea?.title || 'A small gesture queued.'
          : `${totalCount} moments queued.`;

  return (
    <div style={{
      justifyContent: 'center', flexDirection: 'column', alignItems: 'center',
      textAlign: 'center', gap: 12, position: 'relative', zIndex: 1, width: '100%',
    }}>
      <div style={{ position: 'relative', zIndex: 1, width: '100%' }}>
        <div style={{
          fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 24,
          color: theme.coralDeep, letterSpacing: '-0.012em',
        }}>
          Tomorrow · {fmtDayShort[tomorrow.getDay()]} {fmtDate(tomorrow)}
        </div>
        {!empty && (
          <div style={{
            display: 'flex', flexDirection: 'column', gap: 8,
            marginTop: 16, width: '100%',
          }}>
            {tomorrowSpecials.map(evt => (
              <TomorrowRow key={evt.id} theme={theme} glass={glass}
                icon={specialIcon(evt.kind)} kind="special"
                kicker="Special · tomorrow"
                title={specialLabel(evt, partnerName, profile)}
                onOpen={() => go('specialEvent', { eventId: evt.id, kind: evt.kind })}/>
            ))}
            {bigIsTomorrow && bigDate?.idea && (
              <TomorrowRow theme={theme} glass={glass}
                icon={bigDate.idea.icon} kind="big"
                kicker="Big date · tomorrow ✨"
                title={bigDate.idea.title}
                onOpen={() => go('bigdate')}/>
            )}
            {tomorrowDetailItems.map(w => w.idea && (
              <TomorrowRow key={w.id} theme={theme} glass={glass}
                icon={w.idea.icon} kind={w.kind === 'biweekly' ? 'biweekly' : 'small'}
                kicker={`${kindLabel(w)}${w.idea.duration ? ` · ${w.idea.duration}` : ''}`}
                title={w.idea.title}
                onOpen={() => openItem(go, w)}/>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TomorrowRow({ theme, glass, icon, kind, kicker, title, onOpen }) {
  const shown = (title || '').length > 28 ? `${title.slice(0, 28)}...` : title;
  const accent = dateKindAccent(theme, kind);
  return (
    <div onClick={onOpen} className="bf-press" style={{
      ...glass, ...dateRowSurface(theme, kind), padding: '10px 12px',
      display: 'flex', alignItems: 'center', gap: 11, cursor: 'pointer',
      color: theme.plum,
    }}>
      <div style={{ ...iconTile(theme, kind), opacity: 0.92 }}>{icon}</div>
      <div style={{ flex: 1, minWidth: 0, textAlign: 'center' }}>
        <div style={kickerStyle(accent.ink)}>{kicker}</div>
        <div style={{
          fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 15,
          color: theme.plum, lineHeight: 1.2, marginTop: 2,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          letterSpacing: 0,
        }}>{shown}</div>
      </div>
      <div style={chevronStyle(theme)}>›</div>
    </div>
  );
}

// ─── Today list rows (inside hero, no double-glass) ──────────
function TodaySpecial({ evt, theme, done, partnerName, profile, onOpen, glass }) {
  return (
    <div onClick={onOpen} className="bf-press" style={{...glass, ...dateRowSurface(theme, 'special', { done }), padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 11, cursor: 'pointer', color: theme.plum, opacity: done ? 0.92 : 1}}>
      <div style={iconTile(theme, done ? 'done' : 'special')}>{specialIcon(evt.kind)}</div>
      <div style={{ flex: 1, minWidth: 0, textAlign: 'center' }}>
        <div style={kickerStyle(dateKindAccent(theme, 'special').ink)}>Special · today</div>
        <div style={{ ...titleStyle(theme, done), fontSize: 15 }}>{specialLabel(evt, partnerName, profile)}</div>
      </div>
      <div style={chevronStyle(theme)}>›</div>
    </div>
  );
}

function TodayBigRow({ bigDate, theme, onOpen, glass }) {
  return (
    <div onClick={onOpen} className="bf-press" style={{
      ...glass,display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', 
      padding: '14px 16px',
      background: bigDate.done
        ? dateRowSurface(theme, 'big', { done: true }).background
        : `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`,
      color: bigDate.done ? theme.plum : '#fff',
      border: bigDate.done ? dateRowSurface(theme, 'big', { done: true }).border : '1px solid var(--bf-edge-soft)',
      boxShadow: bigDate.done
        ? dateRowSurface(theme, 'big', { done: true }).boxShadow
        : `0 8px 24px -10px ${theme.coral}cc, inset 0 1px 0 rgba(255,255,255,0.3)`,
    }}>
      <div style={{
        ...iconTile(theme, 'big'),
        background: bigDate.done
          ? `linear-gradient(135deg, ${theme.sage}, ${theme.mint})`
          : 'rgba(255,255,255,0.22)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.4)',
      }}>{bigDate.idea.icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ ...kickerStyle(bigDate.done ? theme.plumLight : 'rgba(255,255,255,0.92)') }}>
          Big date · today ✨
        </div>
        <div style={{
          fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 17,
          color: bigDate.done ? theme.plum : '#fff',
          textDecoration: bigDate.done ? 'line-through' : 'none',
          opacity: bigDate.done ? 0.65 : 1,
          letterSpacing: '-0.012em',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{bigDate.idea.title}</div>
        {bigDate.prepTotal > 0 && !bigDate.done && (
          <div style={{
            marginTop: 7, height: 4,
            background: 'rgba(255,255,255,0.25)',
            borderRadius: 3, overflow: 'hidden',
          }}>
            <div style={{
              width: `${bigDate.prepPct}%`, height: '100%',
              background: 'rgba(255,255,255,0.92)', transition: 'width 0.4s ease',
            }}/>
          </div>
        )}
      </div>
      <div style={{ fontSize: 18, color: bigDate.done ? theme.plumLight : 'rgba(255,255,255,0.92)' }}>›</div>
    </div>
  );
}

function TodayItemRow({ item, theme, onOpen, onToggle, glass }) {
  const done = item.status === 'done';
  const accent = dateKindAccent(theme, done ? 'done' : item.kind);
  return (
    <div className="bf-press" style={{...glass, ...dateRowSurface(theme, item.kind, { done }), padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 11, cursor: 'pointer', textOverflow: 'ellipsis', whiteSpace: 'nowrap', overflow: 'hidden', color: theme.plum, opacity: done ? 0.92 : 1}}>
      <div style={iconTile(theme, done ? 'done' : item.kind === 'biweekly' ? 'biweekly' : 'small')}>
        {item.idea.icon}
      </div>
      <div onClick={onOpen} style={{ width: '100%', cursor: 'pointer' }}>
        <div style={kickerStyle(done ? theme.plumLight : accent.ink)}>
          {kindLabel(item)}{item.idea.duration ? ` · ${item.idea.duration}` : ''}
        </div>
        <div style={{ ...titleStyle(theme, done), textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>{item.idea.title.length > 25 ? `${item.idea.title.slice(0, 25)}...` : item.idea.title}</div>
      </div>
      <CheckButton done={done} theme={theme} onClick={(e) => { e.stopPropagation(); onToggle(); }}/>
    </div>
  );
}

// ─── Special chip (countdown) ────────────────────────────────
function SpecialChip({ evt, theme, glass, partnerName, profile, onOpen }) {
  const days = evt.daysUntil;
  const label = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${days} days out`;

  return (
    <div onClick={onOpen} className="bf-press" style={{
      ...glass, padding: '14px 16px', cursor: 'pointer', border: '', boxShadow: '',
      display: 'flex', alignItems: 'center', gap: 14, background: `linear-gradient(135deg, ${theme.rose}, ${theme.coral})`,
    }}>
      <div style={{
        width: 48, height: 48, borderRadius: 14, flexShrink: 0,
        background: `linear-gradient(135deg, ${theme.butter}, ${theme.rose})`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 24,
      }}>{specialIcon(evt.kind)}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{...kickerStyle(theme.coralDeep, 1.4),color: theme.card}}>{label}</div>
        <div style={{
          fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 18,
          color: theme.card, lineHeight: 1.15, marginTop: 2,
          letterSpacing: '-0.012em',
        }}>{specialLabel(evt, partnerName, profile)}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', minWidth: 56 }}>
        <span style={{
          fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontStyle: 'italic',
          fontSize: 32, color: theme.card, lineHeight: 1,
          letterSpacing: '-0.02em',
        }}>{days}</span>
        <span style={{
          fontFamily: 'Quicksand', fontSize: 10, fontWeight: 800,
          color: theme.card, textTransform: 'uppercase', letterSpacing: 1.2, marginTop: 2,
        }}>{days === 1 ? 'day' : 'days'}</span>
      </div>
    </div>
  );
}

// ─── Section header ──────────────────────────────────────────
function SectionHeader({ theme, title, italic, trailing }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
      marginBottom: 10,
    }}>
      <h3 style={{
        fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 700, fontSize: 22,
        color: theme.plum, margin: 0, lineHeight: 1.05, letterSpacing: 0,
        display: 'flex', alignItems: 'baseline', gap: 7,
      }}>
        {title}
        {italic && (
          <span style={scribble(theme, 22)}>{italic}</span>
        )}
      </h3>
      {trailing}
    </div>
  );
}



// ─── Schedule list row (glass) ───────────────────────────────
function ScheduleRow({ item, theme, glass, prepTotal, prepPct, onOpen, onToggle }) {
  const done = item.status === 'done';
  const isToday = item.status === 'today';
  const missed = item.status === 'missed';
  const accent = dateKindAccent(theme, done ? 'done' : item.kind);

  return (
    <div onClick={onOpen} className="bf-press" style={{
      ...glass, ...dateRowSurface(theme, item.kind, { done, active: isToday }), padding: '12px 14px', cursor: 'pointer',
      display: 'flex', alignItems: 'center', gap: 12,
      opacity: missed ? 0.5 : done ? 0.9 : 1,
    }}>
      <div style={{
        ...iconTile(theme, done ? 'done' : item.kind),
        width: 50, height: 50, borderRadius: 16,
      }}>{item.idea?.icon || '·'}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={kickerStyle(done ? theme.plumLight : accent.ink)}>
          {kindLabel(item)} · {fmtDayShort[item.date.getDay()]}
        </div>
        <div style={{
          fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 17,
          color: theme.plum, lineHeight: 1.15, marginTop: 3,
          textDecoration: done ? 'line-through' : 'none',
          opacity: done ? 0.6 : 1,
          letterSpacing: 0,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{item.idea?.title || '(idea missing)'}</div>
        {prepTotal > 0 && (
          <div style={{
            marginTop: 7, height: 4,
            background: 'rgba(74,47,64,0.10)', borderRadius: 3, overflow: 'hidden',
          }}>
            <div style={{
              width: `${prepPct}%`, height: '100%',
              background: done ? theme.sage : accent.to,
              transition: 'width 0.4s ease',
            }}/>
          </div>
        )}
      </div>
      <CheckButton done={done} theme={theme}
        onClick={(e) => { e.stopPropagation(); onToggle(); }}/>
    </div>
  );
}

function SpecialRow({ evt, theme, glass, done, partnerName, profile, prepTotal, prepPct, onOpen }) {
  const accent = dateKindAccent(theme, done ? 'done' : 'special');
  return (
    <div onClick={onOpen} className="bf-press" style={{
      ...glass, ...dateRowSurface(theme, 'special', { done }), padding: '12px 14px', cursor: 'pointer',
      display: 'flex', alignItems: 'center', gap: 12,
      opacity: done ? 0.9 : 1,
    }}>
      <div style={{
        ...iconTile(theme, done ? 'done' : 'special'),
        width: 50, height: 50, borderRadius: 16,
      }}>{specialIcon(evt.kind)}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ ...kickerStyle(accent.ink) }}>
          Special · {fmtDayShort[evt.date.getDay()]} {fmtDate(evt.date)}
        </div>
        <div style={{
          fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 17,
          color: theme.plum, lineHeight: 1.15, marginTop: 3,
          textDecoration: done ? 'line-through' : 'none',
          opacity: done ? 0.6 : 1,
          letterSpacing: 0,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{specialLabel(evt, partnerName, profile)}</div>
        {prepTotal > 0 && (
          <div style={{
            marginTop: 7, height: 4,
            background: 'rgba(74,47,64,0.10)', borderRadius: 3, overflow: 'hidden',
          }}>
            <div style={{
              width: `${prepPct}%`, height: '100%',
              background: `linear-gradient(90deg, ${theme.butter}, ${theme.rose})`,
              transition: 'width 0.4s ease',
            }}/>
          </div>
        )}
      </div>
      <div style={chevronStyle(theme)}>›</div>
    </div>
  );
}

// ─── Big-date hero (solid coral, radius 28) ──────────────────
function BigDateHero({ bigDate, theme, now, checks, onOpen }) {
  const prepDone = checks.filter(c => c.done).length;
  const prepTotal = checks.length;
  const prepPct = prepTotal ? Math.round((prepDone / prepTotal) * 100) : 0;
  const daysOut = Math.round((bigDate.dateObj - now) / 86400000);

  return (
    <div onClick={onOpen} className="bf-press" style={{
      borderRadius: 28, padding: 22, color: '#fff', cursor: 'pointer',
      background: `linear-gradient(140deg, ${theme.coral} 0%, ${theme.coralDeep} 100%)`,
      boxShadow:
        `0 20px 50px -16px ${theme.coral}cc, ` +
        `0 4px 0 ${theme.coralDeep}aa, ` +
        `inset 0 1px 0 rgba(255,255,255,0.28)`,
      position: 'relative', overflow: 'hidden',
    }}>
      {/* Internal soft white bloom */}
      <div aria-hidden="true" style={{
        position: 'absolute', top: -40, right: -40, width: 200, height: 200,
        borderRadius: '50%',
        background: 'rgba(255,255,255,0.18)',
        filter: 'blur(30px)', pointerEvents: 'none',
      }}/>
      <Sparkle className="bf-shimmer" size={20} color="rgba(255,255,255,0.7)"
        style={{ position: 'absolute', top: 18, right: 22 }}/>
      <Sparkle className="bf-shimmer" size={12} color="rgba(255,255,255,0.5)"
        style={{ position: 'absolute', top: 44, right: 56, animationDelay: '0.7s' }}/>

      <div style={{ position: 'relative', zIndex: 1 }}>
        <div style={{
          fontFamily: 'Quicksand', fontSize: 10.5, fontWeight: 800,
          textTransform: 'uppercase', letterSpacing: 1.6,
          color: 'rgba(255,255,255,0.92)',
        }}>
          Monthly big date{daysOut > 0 ? ` · in ${daysOut} day${daysOut === 1 ? '' : 's'}` : ''}
        </div>
        <div style={{
          fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 28,
          lineHeight: 1.08, margin: '8px 0',
          letterSpacing: '-0.012em',
        }}>{bigDate.idea.title}</div>
        <div style={{
          fontFamily: 'Quicksand', fontSize: 13.5, fontWeight: 700,
          opacity: 0.95, lineHeight: 1.45,
        }}>{bigDate.idea.blurb}</div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 14 }}>
          {bigDate.idea.duration && <HeroPill>⏱ {bigDate.idea.duration}</HeroPill>}
          {bigDate.idea.cost && <HeroPill>💰 {bigDate.idea.cost}</HeroPill>}
          <HeroPill>📅 {fmtDayShort[bigDate.dateObj.getDay()]} {fmtDate(bigDate.dateObj)}</HeroPill>
        </div>

        {prepTotal > 0 && (
          <div style={{
            marginTop: 16, padding: '12px 14px', borderRadius: 14,
            background: 'rgba(255,255,255,0.18)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
          }}>
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6,
            }}>
              <span style={{
                fontFamily: 'Quicksand', fontSize: 10.5, fontWeight: 800,
                textTransform: 'uppercase', letterSpacing: 1.2,
              }}>Prep checklist</span>
              <span style={{ fontFamily: 'Quicksand', fontSize: 12, fontWeight: 800 }}>
                {prepDone}/{prepTotal}{prepDone === prepTotal && ' 🎉'}
              </span>
            </div>
            <div style={{ height: 5, background: 'rgba(255,255,255,0.25)', borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ width: `${prepPct}%`, height: '100%', background: '#fff', transition: 'width 0.4s ease' }}/>
            </div>
            {prepDone < prepTotal && (
              <div style={{ fontFamily: 'Quicksand', fontSize: 11.5, opacity: 0.92, marginTop: 6, lineHeight: 1.3 }}>
                Next: {checks.find(c => !c.done)?.label}
              </div>
            )}
          </div>
        )}

        <div style={{
          marginTop: 12, fontFamily: 'Quicksand', fontSize: 11.5,
          opacity: 0.88, fontWeight: 700,
        }}>tap to plan →</div>
      </div>
    </div>
  );
}

function HeroPill({ children }) {
  return (
    <div style={{
      background: 'rgba(255,255,255,0.22)',
      borderRadius: 999, padding: '5px 11px',
      fontFamily: 'Quicksand', fontSize: 11.5, fontWeight: 700,
      backdropFilter: 'blur(6px)',
      WebkitBackdropFilter: 'blur(6px)',
    }}>{children}</div>
  );
}

// ─── Quick spark action ──────────────────────────────────────
function SparkAction({ theme, glass, emoji, label, sub, onClick, primary }) {
  if (primary) {
    return (
      <div onClick={onClick} className="bf-press" style={{
        flex: 1, padding: 16, borderRadius: 22, cursor: 'pointer',
        background: `linear-gradient(140deg, ${theme.coral} 0%, ${theme.coralDeep} 100%)`,
        color: '#fff',
        boxShadow:
          `0 12px 30px -12px ${theme.coral}cc, ` +
          `inset 0 1px 0 rgba(255,255,255,0.28)`,
      }}>
        <div style={{ fontSize: 26, marginBottom: 4 }}>{emoji}</div>
        <div style={{
          fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 18,
          letterSpacing: '-0.012em', lineHeight: 1.1,
        }}>{label}</div>
        <div style={{
          fontFamily: 'Quicksand', fontSize: 11.5, fontWeight: 700,
          opacity: 0.9, marginTop: 4,
        }}>{sub}</div>
      </div>
    );
  }
  return (
    <div onClick={onClick} className="bf-press" style={{
      ...glass, flex: 1, padding: 16, cursor: 'pointer',
    }}>
      <div style={{ fontSize: 26, marginBottom: 4 }}>{emoji}</div>
      <div style={{
        fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 18,
        color: theme.plum, letterSpacing: '-0.012em', lineHeight: 1.1,
      }}>{label}</div>
      <div style={{
        fontFamily: 'Quicksand', fontSize: 11.5, fontWeight: 700,
        color: theme.plumLight, marginTop: 4,
      }}>{sub}</div>
    </div>
  );
}

// ─── Memory card ─────────────────────────────────────────────
function MemoryCard({ m, theme, glass, onTap }) {
  return (
    <div onClick={onTap} className="bf-press" style={{
      ...glass, minWidth: 152, padding: 10, cursor: 'pointer', flexShrink: 0,
    }}>
      <div style={{
        height: 80, borderRadius: 14,
        background: `linear-gradient(135deg, ${theme.peach}, ${theme.rose})`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 36, marginBottom: 8,
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45)',
      }}>{m.emoji}</div>
      <div style={{
        fontFamily: 'Quicksand', fontSize: 9.5, fontWeight: 800,
        color: theme.plumLight, textTransform: 'uppercase', letterSpacing: 1.2,
      }}>{m.date}</div>
      <div style={{
        fontFamily: 'Quicksand', fontSize: 12.5, fontWeight: 800,
        color: theme.plum, lineHeight: 1.2, marginTop: 3,
        overflow: 'hidden', textOverflow: 'ellipsis',
        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
      }}>{m.title}</div>
    </div>
  );
}

// ─── Empty card ──────────────────────────────────────────────
function EmptyCard({ theme, glass, emoji, title, sub, cta, onCta }) {
  return (
    <div style={{ ...glass, padding: '20px 18px', textAlign: 'center' }}>
      <div style={{ fontSize: 32, marginBottom: 6 }}>{emoji}</div>
      <div style={{
        fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 18,
        color: theme.plum, lineHeight: 1.15, letterSpacing: '-0.012em',
      }}>{title}</div>
      <div style={{
        fontFamily: 'Quicksand', fontSize: 12.5, fontWeight: 700,
        color: theme.plumLight, marginTop: 4, lineHeight: 1.4,
      }}>{sub}</div>
      {cta && (
        <button onClick={onCta} className="bf-press"
          style={{ ...primaryPill(theme), marginTop: 14 }}>
          {cta}
        </button>
      )}
    </div>
  );
}

// ─── Check button ────────────────────────────────────────────
function CheckButton({ done, theme, onClick }) {
  return (
    <div role="button" aria-label={done ? 'Mark not done' : 'Mark done'}
      onClick={onClick}
      style={{
        width: 36, height: 36, borderRadius: 18, flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer',
        background: done ? theme.sage : theme.card,
        transition: 'all 220ms cubic-bezier(0.22,1,0.36,1)',
      }}>
      {done
        ? <svg width="14" height="10" viewBox="0 0 14 10">
            <path d="M1 5 L5 9 L13 1" stroke="#fff" strokeWidth="2.6" fill="none"
              strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        : <div style={{ width: 8, height: 8, borderRadius: 4, background: theme.plumLight, opacity: 0.4 }}/>
      }
    </div>
  );
}

// ─── Style helpers ───────────────────────────────────────────
const todayRowStyle = (theme, done) => ({
  background: done ? theme.sage + 'aa' : theme.card + 'aa', color: done ? theme.mintSoft : theme.plum,
  border: '1px solid var(--bf-edge-soft)',
  borderRadius: 18, padding: '10px 12px',
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.7)',
  display: 'flex', alignItems: 'center', gap: 11,
});

const colorAlpha = (color, alpha) => (
  /^#[0-9a-f]{6}$/i.test(color || '') ? `${color}${alpha}` : color
);

const isDarkPalette = (theme) => /^#0|^#1|^#2/.test(String(theme.card || theme.cream || '').toLowerCase());

const dateKindAccent = (theme, kind) => {
  switch (kind) {
    case 'done':
      return { from: theme.sage, to: theme.mint, ink: theme.sage };
    case 'big':
      return { from: theme.coral, to: theme.coral, ink: theme.coralDeep };
    case 'biweekly':
      return { from: theme.coral + '40', to: theme.coral + '40', ink: theme.grape };
    case 'planned':
      return { from: theme.skySoft, to: theme.sky, ink: theme.primaryDeep || theme.coralDeep };
    case 'special':
      return { from: theme.primary+'40', to: theme.primary+'40', ink: theme.coralDeep };
    case 'small':
      return { from: theme.card, to: theme.card, ink: theme.plumLight };
    default:
      return { from: theme.card, to: theme.card, ink: theme.plumLight };
  }
};

const dateRowSurface = (theme, kind, opts = {}) => {
  const { done = false, active = false } = opts;
  const dark = isDarkPalette(theme);
  const accent = dateKindAccent(theme, done ? 'done' : kind);
  const base = dark ? (theme.cardElevated || theme.card) : theme.card;
  const fromAlpha = done ? (dark ? '28' : '30') : active ? (dark ? '3c' : '54') : (dark ? '2a' : '38');
  const toAlpha = done ? (dark ? '18' : '24') : active ? (dark ? '30' : '42') : (dark ? '1e' : '2a');
  const borderAlpha = active ? 'aa' : dark ? '66' : '70';

  return {
    background: `linear-gradient(135deg, ${colorAlpha(accent.from, fromAlpha)} 0%, ${colorAlpha(accent.to, toAlpha)} 100%), ${base}`,
    border: `${active ? 2 : 1.5}px solid ${colorAlpha(accent.border, borderAlpha)}`,
    boxShadow:
      `${active ? '0 15px 30px -15px' : '0 12px 26px -17px'} ${colorAlpha(accent.border, dark ? '88' : '99')}, ` +
      `inset 0 2px 0 rgba(255,255,255,${dark ? 0.08 : 0.8}), ` +
      `inset 0 -10px 18px -14px ${colorAlpha(accent.border, dark ? '32' : '24')}`,
  };
};

const iconTile = (theme, kind) => ({
  width: 42, height: 42, borderRadius: 14, flexShrink: 0,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  fontSize: 22,
  background: tileGradient(theme, kind),
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.4)',
});

const kickerStyle = (color, ls = 1.2) => ({
  fontFamily: 'Quicksand', fontSize: 9.5, fontWeight: 800,
  textTransform: 'uppercase', letterSpacing: ls,
  color,
});

const titleStyle = (theme, done) => ({
  fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 16,
  color: theme.plum, lineHeight: 1.2, marginTop: 2,
  textDecoration: done ? 'line-through' : 'none',
  opacity: done ? 0.6 : 1,
  letterSpacing: '-0.012em',
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
});

const chevronStyle = (theme) => ({
  fontSize: 18, color: theme.plumLight, flexShrink: 0, width: 42
});

const primaryPill = (theme) => ({
  background: `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`,
  color: '#fff',
  padding: '11px 18px', borderRadius: 999,
  border: 'none', cursor: 'pointer',
  fontFamily: 'Quicksand', fontSize: 13, fontWeight: 800,
  boxShadow: `0 8px 20px -6px ${theme.coral}cc, inset 0 1px 0 rgba(255,255,255,0.25)`,
});

const glassPill = (theme, glass) => ({
  ...glass, borderRadius: 999,
  padding: '10px 16px', color: theme.plum,
  border: '1px solid var(--bf-edge, rgba(255,255,255,0.6))',
  cursor: 'pointer',
  fontFamily: 'Quicksand', fontSize: 13, fontWeight: 800,
});

// ─── Pure helpers ────────────────────────────────────────────
function specialIcon(kind) {
  if (kind === 'birthday') return '🎂';
  if (kind === 'valentines') return '🌹';
  return '💝';
}

function kindLabel(item) {
  if (item.kind === 'big') return 'Big date';
  if (item.kind === 'planned') return 'Your date';
  if (item.kind === 'biweekly') return 'Biweekly';
  return 'Small gesture';
}

function openItem(go, w) {
  if (w.kind === 'big') go('bigdate');
  else if (w.kind === 'planned') go('planDate', { plannedId: w.id });
  else if (w.kind === 'biweekly') go('biweeklyDetail', { id: w.id });
  else go('smallDetail', { id: w.id });
}
