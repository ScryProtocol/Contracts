// Aurora-Glass Home — frosted glass cards floating over the aurora backdrop.
// See better-bf/STYLE_HomeAurora.md for the full design spec.

import { useTheme } from '../theme.js';
import { ideaById } from '../lib/schedule.js';
import { dateKey, addDays, fmtDate, fmtDayShort, fmtDay3, parseDate } from '../lib/dates.js';
import { computeStreakWeeks } from '../lib/streaks.js';
import { getUpcomingSpecials, specialCompletionId, specialLabel } from '../lib/specials.js';
import { pronouns } from '../lib/pronouns.js';
import { getGlass, tileGradient } from '../lib/aurora.jsx';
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
  const upcomingSpecials = getUpcomingSpecials(profile).filter(e => e.daysUntil <= 90 && e.daysUntil >= 0);
  const todaySpecials = upcomingSpecials.filter(e => e.daysUntil === 0);
  const weekSpecials = upcomingSpecials.filter(e => e.date >= weekStart && e.date <= weekEnd);
  const nextSpecial = upcomingSpecials.find(e => e.daysUntil > 0) || null;

  const streakCount = computeStreakWeeks(state);

  const greet = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  })();

  const recentMemories = [...(state.memories || [])].slice(-6).reverse();

  // ─── Style tokens ───────────────────────────────────────────
  const KICKER = {
    fontFamily: 'Nunito', fontSize: 11, fontWeight: 800,
    textTransform: 'uppercase', letterSpacing: 1.6,
    color: theme.plumLight,
  };

  const partnerName = profile.partnerName || p.obj || 'them';

  return (
    <div style={{
      height: '100%', overflowY: 'auto', position: 'relative',
      paddingBottom: 'calc(120px + var(--bf-safe-bottom, 0px))',
    }}>
      <div style={{ height: 30 }}/>

      {/* ─── Header ─────────────────────────────────────────── */}
      <div className="bf-rise" style={{
        padding: '14px 20px 0',
        display: 'flex', alignItems: 'center', gap: 12,
        position: 'relative', zIndex: 2,
      }}>
        <UserAvatar size={48} name={profile.userName || 'Y'}
          style={{ boxShadow: `0 6px 18px -8px ${theme.coral}88, inset 0 1px 0 rgba(255,255,255,0.5)` }}/>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...KICKER, color: dark ? theme.plumLight : theme.plumLight,
            display: 'flex', alignItems: 'center', gap: 6,
          }}>
            <span style={{
              width: 14, height: 1, background: theme.plumLight, opacity: 0.55,
            }}/>
            {greet}{profile.userName ? ` · ${profile.userName}` : ''}
          </div>
          <div style={{
            fontFamily: '"DM Serif Display", serif', fontSize: 26,
            color: theme.plum, lineHeight: 1.05, marginTop: 3,
            letterSpacing: '-0.018em',
          }}>
            with{' '}
            <span style={{
              fontStyle: 'italic',
              backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
              WebkitBackgroundClip: 'text', backgroundClip: 'text',
              color: 'transparent',
            }}>{partnerName}</span>
          </div>
        </div>
        <div onClick={() => go('streaks')} className="bf-press" style={{
          ...glass, borderRadius: 18, padding: '8px 12px 8px 10px',
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          gap: 1, cursor: 'pointer', minWidth: 52,
          background: `linear-gradient(160deg, ${theme.butter}66, ${theme.coral}22)`,
        }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
            <span style={{ fontSize: 13 }}>🔥</span>
            <span style={{
              fontFamily: '"DM Serif Display", serif', fontStyle: 'italic',
              fontSize: 22, color: theme.coralDeep, lineHeight: 1,
              letterSpacing: '-0.02em',
            }}>{streakCount}</span>
          </div>
          <span style={{
            fontFamily: 'Nunito', fontSize: 8.5, fontWeight: 800,
            color: theme.plumLight, textTransform: 'uppercase', letterSpacing: 1.1,
            marginTop: 1,
          }}>streak</span>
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

      {/* ─── Week Strip ─────────────────────────────────────── */}
      <div className="bf-rise-2" style={{ padding: '20px 20px 0', position: 'relative', zIndex: 2 }}>
        <SectionHeader theme={theme} title="This week" index="i" trailing={
          <span style={{ fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 800,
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
        <SectionHeader theme={theme} title="Quick" italic="spark" index="ii" trailing={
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
            <SectionHeader theme={theme} title="Lately" index="iii" trailing={
              <span onClick={() => go('journal')} style={{
                fontFamily: 'Nunito', fontSize: 12.5, fontWeight: 800,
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
  const totalCount = todayItems.length + todaySpecials.length + (bigIsToday ? 1 : 0);
  const doneToday = todayItems.filter(w => w.status === 'done').length
    + todaySpecials.filter(e => completions[specialCompletionId(e.id)]?.done).length
    + (bigIsToday && bigDate?.done ? 1 : 0);
  const empty = totalCount === 0;
  const allDone = !empty && doneToday === totalCount;

  const headline = empty
    ? 'A breath of space.'
    : bigIsToday
      ? `The day with ${partnerName}.`
      : todaySpecials.length > 0
        ? specialLabel(todaySpecials[0], partnerName, profile)
        : todayItems.length === 1
          ? todayItems[0].idea?.title || 'A small gesture today.'
          : `${totalCount} moments queued.`;

  const sub = empty
    ? 'Open space — make it spontaneous, or rest.'
    : allDone
      ? 'All wrapped — savor it.'
      : `${doneToday} of ${totalCount} done · ${totalCount - doneToday} left`;

  const dayNum = now.getDate();
  const dayName = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][now.getDay()];
  const monthName = ['January','February','March','April','May','June','July','August','September','October','November','December'][now.getMonth()];

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      {/* Editorial date plate */}
      <div style={{
        display: 'flex', alignItems: 'stretch', gap: 16, marginBottom: 14,
        position: 'relative',
      }}>
        {/* Massive day numeral */}
        <div style={{
          position: 'relative', flexShrink: 0, minWidth: 96,
          display: 'flex', flexDirection: 'column', alignItems: 'flex-start',
        }}>
          <div style={{
            fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 900,
            textTransform: 'uppercase', letterSpacing: 1.8,
            color: theme.coralDeep, marginBottom: 2,
          }}>
            <span style={{
              display: 'inline-block', width: 6, height: 6, borderRadius: 3,
              background: theme.coral, marginRight: 6, verticalAlign: 'middle',
              boxShadow: `0 0 0 3px ${theme.coral}33`,
            }}/>
            Today
          </div>
          <div style={{
            fontFamily: '"DM Serif Display", serif', fontStyle: 'italic',
            fontSize: 88, color: theme.plum, lineHeight: 0.85,
            letterSpacing: '-0.045em', marginTop: 2,
            backgroundImage: `linear-gradient(155deg, ${theme.plum} 0%, ${theme.coralDeep} 110%)`,
            WebkitBackgroundClip: 'text', backgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            textShadow: 'none',
          }}>{dayNum}</div>
          <div style={{
            fontFamily: 'Nunito', fontSize: 10, fontWeight: 800,
            color: theme.plumLight, textTransform: 'uppercase', letterSpacing: 1.4,
            marginTop: 4,
          }}>{monthName.slice(0,3)} · {dayName.slice(0,3)}</div>
        </div>

        {/* Thin vertical rule */}
        <div aria-hidden="true" style={{
          width: 1, alignSelf: 'stretch',
          background: `linear-gradient(to bottom, transparent 0%, ${theme.plumLight}44 20%, ${theme.plumLight}44 80%, transparent 100%)`,
          flexShrink: 0,
        }}/>

        {/* Headline column */}
        <div style={{
          flex: 1, minWidth: 0,
          display: 'flex', flexDirection: 'column', justifyContent: 'center',
          paddingTop: 4,
        }}>
          <div style={{
            fontFamily: '"DM Serif Display", serif', fontSize: 22,
            color: theme.plum, lineHeight: 1.12,
            letterSpacing: '-0.018em',
          }}>{headline}</div>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 6, marginTop: 8,
          }}>
            <div aria-hidden="true" style={{
              width: 18, height: 1.5, background: theme.coral, borderRadius: 1,
            }}/>
            <span style={{
              fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 700,
              color: theme.plumLight, lineHeight: 1.35,
            }}>{sub}</span>
          </div>
          {!empty && (
            <div style={{
              display: 'flex', gap: 4, marginTop: 12,
            }}>
              {Array.from({ length: totalCount }).map((_, i) => (
                <div key={i} style={{
                  height: 4, flex: 1, borderRadius: 2,
                  background: i < doneToday
                    ? `linear-gradient(90deg, ${theme.coral}, ${theme.coralDeep})`
                    : `${theme.plumLight}26`,
                  transition: 'background 0.4s ease',
                }}/>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Today list — compact rows below the hero plate */}
      {!empty && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
          {todaySpecials.map(evt => (
            <TodaySpecial key={evt.id} evt={evt} theme={theme}
              done={!!completions[specialCompletionId(evt.id)]?.done}
              partnerName={partnerName} glass={glass} profile={profile}
              onOpen={() => go('specialEvent', { eventId: evt.id, kind: evt.kind })}/>
          ))}
          {bigIsToday && bigDate?.idea && (
            <TodayBigRow bigDate={bigDate} glass={glass} theme={theme} onOpen={() => go('bigdate')}/>
          )}
          {todayItems.filter(i => i.kind!=='big').map(w => w.idea && (
            <TodayItemRow key={w.id} item={w} theme={theme} glass={glass}
              onOpen={() => openItem(go, w)} onToggle={() => toggleDone(w.id)}/>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Today list rows (inside hero, no double-glass) ──────────
function TodaySpecial({ evt, theme, done, partnerName, profile, onOpen, glass }) {
  const textOn = done ? theme.plum : '#fff';
  const kickerOn = done ? theme.plumLight : 'rgba(255,255,255,0.92)';
  return (
    <div onClick={onOpen} className="bf-press" style={{
      ...glass, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 12,
      cursor: 'pointer',
      background: done ? `linear-gradient(135deg, ${theme.sage}, ${theme.mint})` : tileGradient(theme, 'special'),
      color: textOn,
      border: '1px solid rgba(255,255,255,0.35)',
      boxShadow: done
        ? 'inset 0 1px 0 rgba(255,255,255,0.5)'
        : `0 8px 22px -10px ${theme.coral}66, inset 0 1px 0 rgba(255,255,255,0.4)`,
    }}>
      <div style={{
        ...iconTile(theme, 'special'),
        background: 'rgba(255,255,255,0.32)',
      }}>{specialIcon(evt.kind)}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={kickerStyle(kickerOn)}>Special · today</div>
        <div style={{
          fontFamily: '"DM Serif Display", serif', fontSize: 17,
          color: textOn, lineHeight: 1.15, marginTop: 3,
          letterSpacing: '-0.014em',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{specialLabel(evt, partnerName, profile)}</div>
      </div>
      <div style={{ fontSize: 18, color: textOn, opacity: 0.85 }}>›</div>
    </div>
  );
}

function TodayBigRow({ bigDate, theme, onOpen, glass }) {
  return (
    <div onClick={onOpen} className="bf-press" style={{
      ...glass,display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', 
      padding: '14px 16px',
      background: bigDate.done
        ? 'rgba(255,255,255,0.45)'
        : `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`,
      color: bigDate.done ? theme.plum : '#fff',
      border: bigDate.done ? '1px solid rgba(255,255,255,0.6)' : '1px solid rgba(255,255,255,0.4)',
      boxShadow: bigDate.done
        ? 'inset 0 1px 0 rgba(255,255,255,0.7)'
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
          fontFamily: '"DM Serif Display", serif', fontSize: 17,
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
  const isBiweekly = item.kind === 'biweekly';
  const onColor = isBiweekly && !done;
  const textColor = onColor ? '#fff' : theme.plum;
  const kickerColor = onColor ? 'rgba(255,255,255,0.92)' : theme.plumLight;
  const bg = done
    ? `linear-gradient(135deg, ${theme.sage}, ${theme.mint})`
    : isBiweekly
      ? tileGradient(theme, 'biweekly')
      : glass.background;

  return (
    <div className="bf-press" style={{
      ...glass, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 12,
      cursor: 'pointer', background: bg, color: textColor,
      border: '1px solid rgba(255,255,255,0.35)',
      boxShadow: onColor
        ? `0 8px 22px -10px ${theme.coral}55, inset 0 1px 0 rgba(255,255,255,0.4)`
        : 'inset 0 1px 0 rgba(255,255,255,0.5)',
    }}>
      <div style={{
        ...iconTile(theme, done ? 'done' : isBiweekly ? 'biweekly' : 'small'),
        ...(onColor ? { background: 'rgba(255,255,255,0.32)' } : {}),
      }}>{item.idea.icon}</div>
      <div onClick={onOpen} style={{ width: '100%', cursor: 'pointer', minWidth: 0 }}>
        <div style={kickerStyle(kickerColor)}>
          {kindLabel(item)}{item.idea.duration ? ` · ${item.idea.duration}` : ''}
        </div>
        <div style={{
          fontFamily: '"DM Serif Display", serif', fontSize: 16.5,
          color: textColor, lineHeight: 1.18, marginTop: 3,
          textDecoration: done ? 'line-through' : 'none',
          opacity: done ? 0.65 : 1,
          letterSpacing: '-0.014em',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{item.idea.title}</div>
      </div>
      <CheckButton done={done} theme={theme} onClick={(e) => { e.stopPropagation(); onToggle(); }}/>
    </div>
  );
}

// ─── Special chip (countdown) ────────────────────────────────
function SpecialChip({ evt, theme, glass, partnerName, profile, onOpen }) {
  const days = evt.daysUntil;
  const label = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : 'Coming up';

  return (
    <div onClick={onOpen} className="bf-press" style={{
      ...glass, padding: '14px 16px', cursor: 'pointer',
      display: 'flex', alignItems: 'center', gap: 14,
      background: `linear-gradient(135deg, ${theme.coralDeep}, ${theme.coral} 55%, ${theme.rose} 100%)`,
      border: '1px solid rgba(255,255,255,0.32)',
      boxShadow: `0 14px 36px -12px ${theme.coral}aa, inset 0 1px 0 rgba(255,255,255,0.32)`,
      position: 'relative', overflow: 'hidden',
    }}>
      {/* Soft bloom */}
      <div aria-hidden="true" style={{
        position: 'absolute', top: -20, right: -20, width: 140, height: 140,
        borderRadius: '50%', background: 'rgba(255,255,255,0.22)',
        filter: 'blur(28px)', pointerEvents: 'none',
      }}/>
      <div style={{
        width: 48, height: 48, borderRadius: 16, flexShrink: 0,
        background: 'rgba(255,255,255,0.28)',
        border: '1px solid rgba(255,255,255,0.38)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 24, position: 'relative',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45)',
      }}>{specialIcon(evt.kind)}</div>
      <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
        <div style={{
          ...kickerStyle('rgba(255,255,255,0.95)', 1.4),
        }}>{label}</div>
        <div style={{
          fontFamily: '"DM Serif Display", serif', fontSize: 18,
          color: '#fff', lineHeight: 1.15, marginTop: 2,
          letterSpacing: '-0.014em',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{specialLabel(evt, partnerName, profile)}</div>
      </div>
      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        minWidth: 60, position: 'relative',
        padding: '4px 10px', borderRadius: 14,
        background: 'rgba(255,255,255,0.15)',
        border: '1px solid rgba(255,255,255,0.28)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.32)',
      }}>
        <span style={{
          fontFamily: '"DM Serif Display", serif', fontStyle: 'italic',
          fontSize: 30, color: '#fff', lineHeight: 1,
          letterSpacing: '-0.025em',
        }}>{days}</span>
        <span style={{
          fontFamily: 'Nunito', fontSize: 9, fontWeight: 900,
          color: 'rgba(255,255,255,0.92)', textTransform: 'uppercase',
          letterSpacing: 1.4, marginTop: 3,
        }}>{days === 1 ? 'day' : 'days'}</span>
      </div>
    </div>
  );
}

// ─── Section header ──────────────────────────────────────────
function SectionHeader({ theme, title, italic, index, trailing }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between',
      marginBottom: 12, gap: 12,
    }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, minWidth: 0 }}>
        {index && (
          <span style={{
            fontFamily: '"DM Serif Display", serif', fontStyle: 'italic',
            fontSize: 12, color: theme.coralDeep, opacity: 0.75,
            letterSpacing: '0.02em',
          }}>{index}</span>
        )}
        <h3 style={{
          fontFamily: '"DM Serif Display", serif', fontSize: 22,
          color: theme.plum, margin: 0, lineHeight: 1.05,
          letterSpacing: '-0.018em',
          display: 'flex', alignItems: 'baseline', gap: 7,
        }}>
          {title}
          {italic && (
            <span style={{
              fontStyle: 'italic',
              backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
              WebkitBackgroundClip: 'text', backgroundClip: 'text',
              color: 'transparent',
            }}>{italic}</span>
          )}
        </h3>
        <span aria-hidden="true" style={{
          flex: 1, height: 1, background: `${theme.plumLight}1f`,
          marginBottom: 5, marginLeft: 4, minWidth: 12,
        }}/>
      </div>
      {trailing && (
        <div style={{ flexShrink: 0, paddingBottom: 2 }}>{trailing}</div>
      )}
    </div>
  );
}

// ─── Week strip ──────────────────────────────────────────────
function WeekStrip({ theme, glass, now, weekStart, weekItems, weekSpecials, todayKey, onTap }) {
  return (
    <div onClick={onTap} className="bf-press" style={{
      ...glass, padding: '12px 10px', cursor: 'pointer',
      display: 'flex', gap: 4,
    }}>
      {[0,1,2,3,4,5,6].map(i => {
        const d = addDays(weekStart, i);
        const dk = dateKey(d);
        const items = weekItems.filter(w => dateKey(w.date) === dk);
        const special = weekSpecials.find(s => dateKey(s.date) === dk);
        const isToday = dk === todayKey;
        const allDone = items.length > 0 && items.every(x => x.status === 'done');
        const hasItem = items.length > 0;

        const cellBg = isToday
          ? `linear-gradient(160deg, ${theme.coral}, ${theme.coralDeep})`
          : 'transparent';
        const dotColor = allDone
          ? theme.sage
          : isToday && hasItem ? '#fff'
          : hasItem ? theme.coral
          : special ? theme.butter
          : 'transparent';
        const dotBorder = !hasItem && !special && !isToday ? `1px solid ${theme.plumLight}33` : 'none';

        return (
          <div key={i} style={{
            flex: 1, position: 'relative',
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            padding: '8px 0 10px',
            borderRadius: 14,
            background: cellBg,
            color: isToday ? '#fff' : theme.plum,
            boxShadow: isToday ? `0 6px 16px -8px ${theme.coral}aa, inset 0 1px 0 rgba(255,255,255,0.32)` : 'none',
          }}>
            <span style={{
              fontFamily: 'Nunito', fontSize: 9, fontWeight: 800,
              textTransform: 'uppercase', letterSpacing: 0.6,
              color: isToday ? 'rgba(255,255,255,0.92)' : theme.plumLight,
            }}>{fmtDay3[d.getDay()]}</span>
            <span style={{
              fontFamily: '"DM Serif Display", serif', fontSize: 17,
              lineHeight: 1.05, marginTop: 4,
              letterSpacing: '-0.012em',
            }}>{d.getDate()}</span>
            <div style={{
              width: 6, height: 6, borderRadius: 3, marginTop: 6,
              background: dotColor, border: dotBorder,
            }}/>
            {special && (
              <div aria-hidden="true" style={{
                position: 'absolute', top: 4, right: 4, width: 6, height: 6,
                borderRadius: 3, background: theme.rose,
                boxShadow: `0 0 0 2px ${isToday ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.6)'}`,
              }}/>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Schedule list row (glass) ───────────────────────────────
function ScheduleRow({ item, theme, glass, prepTotal, prepPct, onOpen, onToggle }) {
  const done = item.status === 'done';
  const isToday = item.status === 'today';
  const missed = item.status === 'missed';
  const onColor = !done && (item.kind === 'biweekly' || item.kind === 'big');
  const textColor = onColor ? '#fff' : theme.plum;
  const kickerColor = onColor
    ? 'rgba(255,255,255,0.92)'
    : isToday ? theme.coralDeep : theme.plumLight;

  return (
    <div onClick={onOpen} className="bf-press" style={{
      ...glass, padding: '14px 16px', cursor: 'pointer',
      display: 'flex', alignItems: 'center', gap: 13,
      opacity: missed ? 0.5 : 1,
      position: 'relative', overflow: 'hidden',
      background: done
        ? `linear-gradient(135deg, ${theme.sage}, ${theme.mint})`
        : item.kind === 'biweekly'
          ? tileGradient(theme, 'biweekly')
          : item.kind === 'big'
            ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
            : glass.background,
      color: textColor,
      border: onColor ? '1px solid rgba(255,255,255,0.32)' : glass.border,
      ...(isToday ? {
        boxShadow: `0 12px 36px -12px ${theme.coral}88, inset 0 1px 0 rgba(255,255,255,0.5)`,
      } : onColor ? {
        boxShadow: `0 10px 28px -12px ${theme.coral}55, inset 0 1px 0 rgba(255,255,255,0.4)`,
      } : {}),
    }}>
      {/* Today accent ribbon */}
      {isToday && !onColor && (
        <div aria-hidden="true" style={{
          position: 'absolute', left: 0, top: 12, bottom: 12, width: 3,
          background: `linear-gradient(to bottom, ${theme.coral}, ${theme.coralDeep})`,
          borderRadius: '0 2px 2px 0',
        }}/>
      )}
      <div style={{
        ...iconTile(theme, done ? 'done' : item.kind),
        width: 50, height: 50, borderRadius: 16,
        ...(onColor ? { background: 'rgba(255,255,255,0.28)' } : {}),
      }}>{item.idea?.icon || '·'}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={kickerStyle(kickerColor)}>
          {kindLabel(item)} · {fmtDayShort[item.date.getDay()]}
        </div>
        <div style={{
          fontFamily: '"DM Serif Display", serif', fontSize: 17,
          color: textColor, lineHeight: 1.15, marginTop: 3,
          textDecoration: done ? 'line-through' : 'none',
          opacity: done ? 0.7 : 1,
          letterSpacing: '-0.014em',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{item.idea?.title || '(idea missing)'}</div>
        {prepTotal > 0 && (
          <div style={{
            marginTop: 8, height: 4,
            background: onColor ? 'rgba(255,255,255,0.22)' : 'rgba(60,30,80,0.10)',
            borderRadius: 3, overflow: 'hidden',
          }}>
            <div style={{
              width: `${prepPct}%`, height: '100%',
              background: onColor
                ? 'rgba(255,255,255,0.92)'
                : done
                  ? `linear-gradient(90deg, ${theme.sage}, ${theme.mint})`
                  : `linear-gradient(90deg, ${theme.coral}, ${theme.coralDeep})`,
              transition: 'width 0.4s ease',
            }}/>
          </div>
        )}
      </div>
      <CheckButton done={done} theme={theme}
        onColor={onColor}
        onClick={(e) => { e.stopPropagation(); onToggle(); }}/>
    </div>
  );
}

function SpecialRow({ evt, theme, glass, done, partnerName, profile, prepTotal, prepPct, onOpen }) {
  const textColor = done ? theme.plum : theme.plum;
  return (
    <div onClick={onOpen} className="bf-press" style={{
      ...glass, padding: '14px 16px', cursor: 'pointer',
      display: 'flex', alignItems: 'center', gap: 13,
      background: done
        ? `linear-gradient(135deg, ${theme.sage}, ${theme.mint})`
        : `linear-gradient(135deg, ${theme.butter}cc, ${theme.rose}cc)`,
      border: '1px solid rgba(255,255,255,0.45)',
      boxShadow: `0 8px 22px -10px ${theme.rose}55, inset 0 1px 0 rgba(255,255,255,0.6)`,
    }}>
      <div style={{
        ...iconTile(theme, 'special'),
        width: 50, height: 50, borderRadius: 16,
        background: 'rgba(255,255,255,0.45)',
      }}>{specialIcon(evt.kind)}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={kickerStyle(theme.coralDeep)}>
          Special · {fmtDayShort[evt.date.getDay()]} {fmtDate(evt.date)}
        </div>
        <div style={{
          fontFamily: '"DM Serif Display", serif', fontSize: 17,
          color: textColor, lineHeight: 1.15, marginTop: 3,
          textDecoration: done ? 'line-through' : 'none',
          opacity: done ? 0.7 : 1,
          letterSpacing: '-0.014em',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{specialLabel(evt, partnerName, profile)}</div>
        {prepTotal > 0 && (
          <div style={{
            marginTop: 8, height: 4,
            background: 'rgba(60,30,80,0.12)', borderRadius: 3, overflow: 'hidden',
          }}>
            <div style={{
              width: `${prepPct}%`, height: '100%',
              background: `linear-gradient(90deg, ${theme.coralDeep}, ${theme.coral})`,
              transition: 'width 0.4s ease',
            }}/>
          </div>
        )}
      </div>
      <div style={{ ...chevronStyle(theme), color: theme.plum, opacity: 0.7 }}>›</div>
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
          fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800,
          textTransform: 'uppercase', letterSpacing: 1.6,
          color: 'rgba(255,255,255,0.92)',
        }}>
          Monthly big date{daysOut > 0 ? ` · in ${daysOut} day${daysOut === 1 ? '' : 's'}` : ''}
        </div>
        <div style={{
          fontFamily: '"DM Serif Display", serif', fontSize: 28,
          lineHeight: 1.08, margin: '8px 0',
          letterSpacing: '-0.012em',
        }}>{bigDate.idea.title}</div>
        <div style={{
          fontFamily: 'Nunito', fontSize: 13.5, fontWeight: 600,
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
                fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800,
                textTransform: 'uppercase', letterSpacing: 1.2,
              }}>Prep checklist</span>
              <span style={{ fontFamily: 'Nunito', fontSize: 12, fontWeight: 800 }}>
                {prepDone}/{prepTotal}{prepDone === prepTotal && ' 🎉'}
              </span>
            </div>
            <div style={{ height: 5, background: 'rgba(255,255,255,0.25)', borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ width: `${prepPct}%`, height: '100%', background: '#fff', transition: 'width 0.4s ease' }}/>
            </div>
            {prepDone < prepTotal && (
              <div style={{ fontFamily: 'Nunito', fontSize: 11.5, opacity: 0.92, marginTop: 6, lineHeight: 1.3 }}>
                Next: {checks.find(c => !c.done)?.label}
              </div>
            )}
          </div>
        )}

        <div style={{
          marginTop: 12, fontFamily: 'Nunito', fontSize: 11.5,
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
      fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 700,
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
        flex: 1, padding: '16px 16px 14px', borderRadius: 22, cursor: 'pointer',
        background: `linear-gradient(140deg, ${theme.coral} 0%, ${theme.coralDeep} 100%)`,
        color: '#fff',
        boxShadow:
          `0 14px 32px -14px ${theme.coral}cc, ` +
          `0 2px 0 ${theme.coralDeep}66, ` +
          `inset 0 1px 0 rgba(255,255,255,0.32)`,
        position: 'relative', overflow: 'hidden',
      }}>
        {/* Decorative inner bloom */}
        <div aria-hidden="true" style={{
          position: 'absolute', top: -30, right: -20, width: 110, height: 110,
          borderRadius: '50%', background: 'rgba(255,255,255,0.18)',
          filter: 'blur(20px)', pointerEvents: 'none',
        }}/>
        <div style={{ position: 'relative' }}>
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            marginBottom: 6,
          }}>
            <div style={{ fontSize: 26 }}>{emoji}</div>
            <div style={{
              width: 28, height: 28, borderRadius: 14,
              background: 'rgba(255,255,255,0.22)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 14, color: '#fff',
              border: '1px solid rgba(255,255,255,0.35)',
            }}>→</div>
          </div>
          <div style={{
            fontFamily: '"DM Serif Display", serif', fontSize: 19,
            letterSpacing: '-0.018em', lineHeight: 1.05,
          }}>{label}</div>
          <div style={{
            fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 600,
            opacity: 0.92, marginTop: 3, letterSpacing: 0.1,
          }}>{sub}</div>
        </div>
      </div>
    );
  }
  return (
    <div onClick={onClick} className="bf-press" style={{
      ...glass, flex: 1, padding: '16px 16px 14px', cursor: 'pointer',
      position: 'relative', overflow: 'hidden',
    }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        marginBottom: 6,
      }}>
        <div style={{ fontSize: 26 }}>{emoji}</div>
        <div style={{
          width: 28, height: 28, borderRadius: 14,
          background: `${theme.coral}1a`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 14, color: theme.coralDeep,
        }}>→</div>
      </div>
      <div style={{
        fontFamily: '"DM Serif Display", serif', fontSize: 19,
        color: theme.plum, letterSpacing: '-0.018em', lineHeight: 1.05,
      }}>{label}</div>
      <div style={{
        fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 600,
        color: theme.plumLight, marginTop: 3, letterSpacing: 0.1,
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
        fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800,
        color: theme.plumLight, textTransform: 'uppercase', letterSpacing: 1.2,
      }}>{m.date}</div>
      <div style={{
        fontFamily: 'Nunito', fontSize: 12.5, fontWeight: 800,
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
        fontFamily: '"DM Serif Display", serif', fontSize: 18,
        color: theme.plum, lineHeight: 1.15, letterSpacing: '-0.012em',
      }}>{title}</div>
      <div style={{
        fontFamily: 'Nunito', fontSize: 12.5, fontWeight: 600,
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
function CheckButton({ done, theme, onColor, onClick }) {
  const bg = done
    ? `linear-gradient(135deg, ${theme.sage}, ${theme.mint})`
    : onColor ? 'rgba(255,255,255,0.22)' : theme.card;
  const border = done
    ? '1px solid rgba(255,255,255,0.5)'
    : onColor ? '1px solid rgba(255,255,255,0.45)' : `1px solid ${theme.plumLight}33`;
  return (
    <div role="button" aria-label={done ? 'Mark not done' : 'Mark done'}
      onClick={onClick}
      style={{
        width: 34, height: 34, borderRadius: 17, flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer', background: bg, border,
        boxShadow: done ? `0 4px 12px -6px ${theme.sage}aa` : 'none',
        transition: 'all 220ms cubic-bezier(0.22,1,0.36,1)',
      }}>
      {done
        ? <svg width="14" height="10" viewBox="0 0 14 10">
            <path d="M1 5 L5 9 L13 1" stroke="#fff" strokeWidth="2.6" fill="none"
              strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        : <div style={{
            width: 8, height: 8, borderRadius: 4,
            background: onColor ? 'rgba(255,255,255,0.55)' : theme.plumLight,
            opacity: onColor ? 1 : 0.35,
          }}/>
      }
    </div>
  );
}

// ─── Style helpers ───────────────────────────────────────────
const todayRowStyle = (theme, done) => ({
  background: done ? theme.sage + 'aa' : theme.card + 'aa', color: done ? theme.sage : theme.plum,
  border: '1px solid rgba(255,255,255,0.55)',
  borderRadius: 18, padding: '10px 12px',
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.7)',
  display: 'flex', alignItems: 'center', gap: 11,
});

const iconTile = (theme, kind) => ({
  width: 42, height: 42, borderRadius: 14, flexShrink: 0,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  fontSize: 22,
  background: tileGradient(theme, kind),
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.4)',
});

const kickerStyle = (color, ls = 1.2) => ({
  fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800,
  textTransform: 'uppercase', letterSpacing: ls,
  color,
});

const titleStyle = (theme, done) => ({
  fontFamily: '"DM Serif Display", serif', fontSize: 16,
  color: theme.plum, lineHeight: 1.2, marginTop: 2,
  textDecoration: done ? 'line-through' : 'none',
  opacity: done ? 0.6 : 1,
  letterSpacing: '-0.012em',
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
});

const chevronStyle = (theme) => ({
  fontSize: 18, color: theme.plumLight, flexShrink: 0,
});

const primaryPill = (theme) => ({
  background: `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`,
  color: '#fff',
  padding: '11px 18px', borderRadius: 999,
  border: 'none', cursor: 'pointer',
  fontFamily: 'Nunito', fontSize: 13, fontWeight: 800,
  boxShadow: `0 8px 20px -6px ${theme.coral}cc, inset 0 1px 0 rgba(255,255,255,0.25)`,
});

const glassPill = (theme, glass) => ({
  ...glass, borderRadius: 999,
  padding: '10px 16px', color: theme.plum,
  border: '1px solid rgba(255,255,255,0.6)',
  cursor: 'pointer',
  fontFamily: 'Nunito', fontSize: 13, fontWeight: 800,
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
