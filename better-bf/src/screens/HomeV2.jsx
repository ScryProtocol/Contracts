// Better BF v2 dashboard. Keeps the existing planning engine intact, but
// presents it as a modern command center: next move first, then queue, week,
// quick actions, and recent memories.

import { useTheme } from '../theme.js';
import { ideaById } from '../lib/schedule.js';
import { dateKey, addDays, fmtDate, fmtDayShort, fmtDay3, parseDate } from '../lib/dates.js';
import { computeStreakWeeks } from '../lib/streaks.js';
import { getUpcomingSpecials, specialCompletionId, specialLabel } from '../lib/specials.js';

export function HomeV2({ state, go, toggleDone }) {
  const theme = useTheme();
  const { profile, schedule, completions, customIdeas, specialPlans = {}, plannedDates = [] } = state;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const todayKey = dateKey(now);
  const tomorrowKey = dateKey(addDays(now, 1));
  const weekEnd = addDays(now, 6);

  const weekItems = buildWeekItems({
    schedule,
    plannedDates,
    customIdeas,
    completions,
    start: now,
    end: weekEnd,
    todayKey,
  });

  const bigDate = schedule?.big ? {
    ...schedule.big,
    idea: ideaById(schedule.big.ideaId, customIdeas),
    dateObj: parseDate(schedule.big.date),
    done: !!completions[schedule.big.id]?.done,
  } : null;

  const upcomingSpecials = getUpcomingSpecials(profile).filter(e => e.daysUntil >= 0 && e.daysUntil <= 90);
  const weekSpecials = upcomingSpecials.filter(e => e.date >= now && e.date <= weekEnd);
  const todaySpecials = upcomingSpecials.filter(e => e.daysUntil === 0);
  const nextSpecial = upcomingSpecials.find(e => e.daysUntil > 0) || null;

  const todayItems = weekItems.filter(w => dateKey(w.date) === todayKey);
  const todayQueue = [
    ...todaySpecials.map(evt => specialEntry(evt, profile, specialPlans, completions, go, theme)),
    ...todayItems.map(item => itemEntry(item, go, theme)),
  ];
  const todayDone = todayQueue.filter(x => x.done).length;
  const doneCount = weekItems.filter(w => w.status === 'done').length;
  const streakCount = computeStreakWeeks(state);

  const upcomingEntries = [
    ...weekItems
      .filter(w => dateKey(w.date) !== todayKey)
      .map(item => ({ sort: dateKey(item.date), entry: itemEntry(item, go, theme) })),
    ...weekSpecials
      .filter(evt => evt.daysUntil > 0)
      .map(evt => ({ sort: dateKey(evt.date), entry: specialEntry(evt, profile, specialPlans, completions, go, theme) })),
  ]
    .sort((a, b) => a.sort.localeCompare(b.sort))
    .slice(0, 5)
    .map(x => x.entry);

  const recentMemories = [...state.memories].slice(-5).reverse();
  const focus = makeFocus({
    todayQueue,
    nextSpecial,
    bigDate,
    profile,
    go,
    theme,
    now,
  });

  const cssVars = {
    '--v2-bg': theme.cream,
    '--v2-card': theme.card,
    '--v2-card-2': theme.cardElevated || theme.card,
    '--v2-text': theme.plum,
    '--v2-muted': theme.plumLight,
    '--v2-border': theme.sand,
    '--v2-accent': theme.coral,
    '--v2-accent-deep': theme.coralDeep,
    '--v2-sage': theme.sage,
    '--v2-butter': theme.butter,
  };

  return (
    <div className="bf-v2-screen" style={cssVars}>
      <header className="bf-v2-topbar bf-rise">
        <div className="bf-v2-brand">
          <div className="bf-v2-brand-mark">
            <img src="/heart.svg" alt="" aria-hidden="true"/>
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="bf-v2-eyebrow">Better BF v2</div>
            <div className="bf-v2-title">
              {greeting()}, {profile.userName || 'you'}
            </div>
          </div>
        </div>
        <button type="button" className="bf-v2-streak" onClick={() => go('streaks')} aria-label="Open streaks">
          <span aria-hidden="true">🔥</span>
          <span>{streakCount}</span>
        </button>
      </header>

      <section
        className="bf-v2-focus-card bf-rise-1"
        style={{ '--focus-accent': focus.color }}
        onClick={focus.onOpen}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            focus.onOpen();
          }
        }}
        role="button"
        tabIndex={0}
      >
        <div className="bf-v2-focus-meta">
          <div className="bf-v2-focus-chip"><span>{focus.icon}</span>{focus.label}</div>
          <div className="bf-v2-focus-date">{focus.date}</div>
        </div>
        <h1 className="bf-v2-focus-title">{focus.title}</h1>
        <p className="bf-v2-focus-copy">{focus.copy}</p>
        <div className="bf-v2-focus-actions">
          <div className="bf-v2-micro">{focus.micro}</div>
          <div className="bf-v2-open">Open</div>
        </div>
      </section>

      <div className="bf-v2-stat-grid bf-rise-2">
        <Stat value={todayQueue.length ? `${todayDone}/${todayQueue.length}` : '0'} label="Today"/>
        <Stat value={weekItems.length ? `${doneCount}/${weekItems.length}` : '0'} label="Next 7 days"/>
        <Stat value={nextSpecial ? `${nextSpecial.daysUntil}d` : 'Clear'} label="Next event"/>
      </div>

      <section className="bf-v2-panel bf-rise-3">
        <div className="bf-v2-section-head">
          <h2>Today</h2>
          <button type="button" onClick={() => go('ideas_small_ai')}>Spark one</button>
        </div>
        <div className="bf-v2-list">
          {todayQueue.length > 0 ? todayQueue.map(entry => (
            <QueueRow key={entry.key} entry={entry} onToggle={() => toggleDone(entry.toggleId)}/>
          )) : (
            <div className="bf-v2-empty">
              Nothing scheduled today. Use a quick spark or leave the day open.
            </div>
          )}
        </div>
      </section>

      <section className="bf-v2-panel bf-rise-4">
        <div className="bf-v2-section-head">
          <h2>Week pulse</h2>
          <button type="button" onClick={() => go('calendar')}>Calendar</button>
        </div>
        <div className="bf-v2-week-strip" onClick={() => go('calendar')}>
          {[0, 1, 2, 3, 4, 5, 6].map(i => {
            const day = addDays(now, i);
            const key = dateKey(day);
            const dayItems = weekItems.filter(w => dateKey(w.date) === key);
            const special = weekSpecials.find(s => dateKey(s.date) === key);
            const allDone = dayItems.length > 0 && dayItems.every(w => w.status === 'done');
            const dot = allDone ? theme.sage : dayItems.length > 0 ? theme.coral : special ? theme.butter : 'transparent';
            return (
              <button
                type="button"
                key={key}
                className="bf-v2-day"
                data-today={key === todayKey}
                style={{ '--day-dot': dot }}
                aria-label={`${fmtDayShort[day.getDay()]} ${fmtDate(day)}`}
              >
                <span>{fmtDay3[day.getDay()]}</span>
                <strong>{day.getDate()}</strong>
                <i/>
              </button>
            );
          })}
        </div>
      </section>

      <section className="bf-v2-panel bf-rise-4">
        <div className="bf-v2-section-head">
          <h2>Coming up</h2>
          <button type="button" onClick={() => go('planDate')}>Add date</button>
        </div>
        <div className="bf-v2-list">
          {upcomingEntries.length > 0 ? upcomingEntries.map(entry => (
            <QueueRow key={entry.key} entry={entry} onToggle={entry.toggleId ? () => toggleDone(entry.toggleId) : null}/>
          )) : (
            <div className="bf-v2-empty">
              No plans in the next few days. Build a fresh date or generate a month.
            </div>
          )}
        </div>
      </section>

      <section className="bf-v2-panel bf-rise-5">
        <div className="bf-v2-section-head">
          <h2>Actions</h2>
        </div>
        <div className="bf-v2-quick-grid">
          <QuickAction icon="🪄" title="AI plan" subtitle="Four weeks" onClick={() => go('planAI')} primary/>
          <QuickAction icon="✨" title="Small pick" subtitle="Right now" onClick={() => go('ideas_small_ai')}/>
          <QuickAction icon="💡" title="Ideas" subtitle="Browse" onClick={() => go('ideas_small')}/>
        </div>
      </section>

      {recentMemories.length > 0 && (
        <section className="bf-v2-panel bf-rise-5">
          <div className="bf-v2-section-head">
            <h2>Lately</h2>
            <button type="button" onClick={() => go('journal')}>Journal</button>
          </div>
          <div className="bf-v2-memory-rail">
            {recentMemories.map(memory => (
              <div key={memory.id} className="bf-v2-memory" onClick={() => go('journal')}>
                <div className="bf-v2-memory-art">{memory.emoji}</div>
                <div className="bf-v2-row-kind">{memory.date}</div>
                <div className="bf-v2-row-title">{memory.title}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function buildWeekItems({ schedule, plannedDates, customIdeas, completions, start, end, todayKey }) {
  const raw = [];
  if (schedule) {
    if (schedule.big) {
      const d = parseDate(schedule.big.date);
      if (d >= start && d <= end) raw.push({ ...schedule.big, kind: 'big' });
    }
    schedule.biweekly?.forEach(item => {
      const d = parseDate(item.date);
      if (d >= start && d <= end) raw.push({ ...item, kind: 'biweekly' });
    });
    schedule.small?.forEach(item => {
      const d = parseDate(item.date);
      if (d >= start && d <= end) raw.push({ ...item, kind: 'small' });
    });
  }
  plannedDates.forEach(planned => {
    const d = parseDate(planned.date);
    if (d >= start && d <= end) raw.push({
      id: planned.id,
      date: planned.date,
      ideaId: null,
      kind: 'planned',
      planned,
    });
  });

  return raw
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(item => {
      const idea = item.kind === 'planned'
        ? {
            title: item.planned.title,
            icon: item.planned.icon || '💘',
            duration: item.planned.time || '',
            cost: item.planned.place || '',
            blurb: item.planned.notes || '',
          }
        : ideaById(item.ideaId, customIdeas);
      const date = parseDate(item.date);
      const done = !!completions[item.id]?.done;
      const status = done ? 'done' : item.date === todayKey ? 'today' : date < start ? 'missed' : 'upcoming';
      return { ...item, idea, date, status };
    });
}

function itemEntry(item, go, theme) {
  const isBig = item.kind === 'big';
  const accent =
    isBig ? theme.coral :
    item.kind === 'biweekly' ? theme.rose :
    item.kind === 'planned' ? theme.sage :
    theme.butter;
  return {
    key: `item-${item.id}`,
    toggleId: item.id,
    done: item.status === 'done',
    title: item.idea?.title || 'Plan detail',
    subtitle: [fmtDate(item.date), item.idea?.duration, item.idea?.cost].filter(Boolean).join(' · '),
    kind: kindLabel(item),
    icon: item.idea?.icon || '💘',
    date: item.date,
    accent,
    onOpen: () => openItem(go, item),
  };
}

function specialEntry(evt, profile, specialPlans, completions, go, theme) {
  const locked = !!specialPlans[evt.id]?.ideaId;
  const done = !!completions[specialCompletionId(evt.id)]?.done;
  return {
    key: `special-${evt.id}`,
    toggleId: specialCompletionId(evt.id),
    done,
    title: specialLabel(evt, profile.partnerName),
    subtitle: `${fmtDate(evt.date)} · ${evt.daysUntil === 0 ? 'today' : evt.daysUntil === 1 ? 'tomorrow' : `${evt.daysUntil} days`}${locked ? ' · plan locked' : ''}`,
    kind: 'Special event',
    icon: specialIcon(evt.kind),
    date: evt.date,
    accent: theme.rose,
    onOpen: () => go('specialEvent', { eventId: evt.id, kind: evt.kind }),
  };
}

function makeFocus({ todayQueue, nextSpecial, bigDate, profile, go, theme, now }) {
  const nextToday = todayQueue.find(x => !x.done);
  if (nextToday) {
    return {
      label: 'Next move',
      icon: nextToday.icon,
      title: nextToday.title,
      copy: nextToday.subtitle || 'Open the plan and handle the next thing.',
      micro: nextToday.kind,
      date: 'Today',
      color: nextToday.accent,
      onOpen: nextToday.onOpen,
    };
  }

  if (todayQueue.length > 0) {
    return {
      label: 'Today',
      icon: '✓',
      title: 'Everything today is handled',
      copy: 'Keep the momentum or add one small extra gesture.',
      micro: 'Queue clear',
      date: fmtDate(now),
      color: theme.sage,
      onOpen: () => go('ideas_small_ai'),
    };
  }

  if (nextSpecial) {
    return {
      label: 'Upcoming',
      icon: specialIcon(nextSpecial.kind),
      title: specialLabel(nextSpecial, profile.partnerName),
      copy: `${nextSpecial.daysUntil === 1 ? 'Tomorrow' : `${nextSpecial.daysUntil} days out`}. Lock the plan before it gets close.`,
      micro: 'Special event',
      date: fmtDate(nextSpecial.date),
      color: theme.rose,
      onOpen: () => go('specialEvent', { eventId: nextSpecial.id, kind: nextSpecial.kind }),
    };
  }

  if (bigDate?.idea) {
    const daysOut = Math.max(0, Math.round((bigDate.dateObj - now) / 86400000));
    return {
      label: 'Big date',
      icon: bigDate.idea.icon,
      title: bigDate.idea.title,
      copy: bigDate.idea.blurb || 'Review the plan and finish any prep.',
      micro: daysOut === 0 ? 'Today' : `In ${daysOut} days`,
      date: fmtDate(bigDate.dateObj),
      color: theme.coral,
      onOpen: () => go('bigdate'),
    };
  }

  return {
    label: 'Start',
    icon: '🪄',
    title: `Build a plan for ${profile.partnerName || 'her'}`,
    copy: 'Generate a month of dates and small gestures from what she likes.',
    micro: 'No plan yet',
    date: fmtDate(now),
    color: theme.coral,
    onOpen: () => go('planAI'),
  };
}

function QueueRow({ entry, onToggle }) {
  const accentBg = `color-mix(in srgb, ${entry.accent} 28%, var(--v2-card))`;
  return (
    <div className="bf-v2-list-row" style={{ '--row-accent': accentBg }} onClick={entry.onOpen}>
      <div className="bf-v2-date-tile">
        <span>{fmtDayShort[entry.date.getDay()].slice(0, 3)}</span>
        <strong>{entry.date.getDate()}</strong>
      </div>
      <div className="bf-v2-emoji-tile">{entry.icon}</div>
      <div className="bf-v2-row-main">
        <div className="bf-v2-row-kind">{entry.kind}</div>
        <div className="bf-v2-row-title" style={{ textDecoration: entry.done ? 'line-through' : 'none', opacity: entry.done ? 0.62 : 1 }}>
          {entry.title}
        </div>
        {entry.subtitle && <div className="bf-v2-row-sub">{entry.subtitle}</div>}
      </div>
      {onToggle ? (
        <button
          type="button"
          className="bf-v2-check"
          data-done={entry.done}
          aria-label={entry.done ? 'Mark as not done' : 'Mark done'}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
        >
          ✓
        </button>
      ) : (
        <div className="bf-v2-row-kind" aria-hidden="true">›</div>
      )}
    </div>
  );
}

function Stat({ value, label }) {
  return (
    <div className="bf-v2-stat">
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function QuickAction({ icon, title, subtitle, onClick, primary }) {
  return (
    <button type="button" className="bf-v2-action" data-primary={primary} onClick={onClick}>
      <div aria-hidden="true">{icon}</div>
      <b>{title}</b>
      <span>{subtitle}</span>
    </button>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Morning';
  if (h < 18) return 'Afternoon';
  return 'Evening';
}

function specialIcon(kind) {
  if (kind === 'birthday') return '🎂';
  if (kind === 'valentines') return '🌹';
  return '💝';
}

function kindLabel(item) {
  if (item.kind === 'big') return 'Big date';
  if (item.kind === 'planned') return 'Your date';
  if (item.kind === 'biweekly') return 'Biweekly date';
  return 'Small gesture';
}

function openItem(go, item) {
  if (item.kind === 'big') go('bigdate');
  else if (item.kind === 'planned') go('planDate', { plannedId: item.id });
  else if (item.kind === 'biweekly') go('biweeklyDetail', { id: item.id });
  else go('smallDetail', { id: item.id });
}
