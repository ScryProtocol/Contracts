// Month-at-a-glance calendar. Shows the 4-week generated plan as a grid:
// week rows × Mon-Sun columns. Each day cell gets colored dots for the items
// scheduled on that day, plus emojis for special events (birthday, anniversary,
// Valentine's). Tapping a day expands a detail panel below with the items.
//
// Rationale: Home only shows THIS week. Users who picked Daily rhythm or care
// about an anniversary 2 weeks out have no way to see the whole plan without
// waiting for it to scroll into view. This fixes that.

import { useEffect, useState } from 'react';
import { useTheme } from '../theme.js';
import {
  canQueueNextSchedule,
  getScheduleFirstDate,
  ideaById,
} from '../lib/schedule.js';
import { dateKey, addDays, startOfWeek, fmtDate, fmtDay3, parseDate } from '../lib/dates.js';
import { getUpcomingSpecials } from '../lib/specials.js';
import { pronouns } from '../lib/pronouns.js';
import { BackBtn, Btn } from '../components/primitives.jsx';
import { getGlass, kicker, scribble } from '../lib/aurora.jsx';

export function Calendar({ state, go, toggleDone, queueNextSeedPlan }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const { schedule, nextSchedule, completions, customIdeas, profile, plannedDates = [] } = state;
  const [selectedDay, setSelectedDay] = useState(null);
  const [planView, setPlanView] = useState('current');

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayKey = dateKey(today);
  const canQueueNext = !!schedule && canQueueNextSchedule(schedule);
  const canSeeNextPlan = canQueueNext && !!nextSchedule;
  const showingNextPlan = canSeeNextPlan && planView === 'next';
  const displaySchedule = showingNextPlan ? nextSchedule : schedule;
  const firstScheduleDate = showingNextPlan ? getScheduleFirstDate(displaySchedule) : null;
  const gridStart = startOfWeek(firstScheduleDate || today);

  useEffect(() => {
    if (!canSeeNextPlan && planView === 'next') setPlanView('current');
  }, [canSeeNextPlan, planView]);

  // 28 cells = 4 weeks × 7 days, starting from this Monday
  const cells = [];
  for (let i = 0; i < 28; i++) {
    const d = addDays(gridStart, i);
    cells.push({ date: d, key: dateKey(d) });
  }
  const gridEnd = cells[27].date;

  // Build a map: dateKey → array of items scheduled that day
  const itemsByDay = {};
  if (displaySchedule) {
    if (displaySchedule.big) {
      (itemsByDay[displaySchedule.big.date] ||= []).push({ ...displaySchedule.big, kind: 'big' });
    }
    displaySchedule.biweekly?.forEach(b => (itemsByDay[b.date] ||= []).push({ ...b, kind: 'biweekly' }));
    displaySchedule.small?.forEach(s => (itemsByDay[s.date] ||= []).push({ ...s, kind: 'small' }));
  }
  plannedDates.forEach(p => {
    (itemsByDay[p.date] ||= []).push({
      id: p.id, date: p.date, ideaId: null, kind: 'planned', planned: p,
    });
  });

  // Specials that fall within the 28-day window
  const specialsByDay = {};
  getUpcomingSpecials(profile).forEach(evt => {
    if (evt.date >= gridStart && evt.date <= gridEnd) {
      (specialsByDay[dateKey(evt.date)] ||= []).push(evt);
    }
  });

  const selectedItems = selectedDay ? (itemsByDay[selectedDay] || []) : [];
  const selectedSpecials = selectedDay ? (specialsByDay[selectedDay] || []) : [];

  // Month label — if the 28 days span two months, show both
  const firstMonth = cells[0].date.toLocaleDateString('en-US', { month: 'long' });
  const lastMonth = cells[27].date.toLocaleDateString('en-US', { month: 'long' });
  const monthLabel = firstMonth === lastMonth ? firstMonth : `${firstMonth}–${lastMonth}`;
  const queueNextFromCalendar = () => {
    if (!canQueueNext) return;
    if (state.settings?.aiEnabled !== false) go('planAI', { queueNext: true });
    else queueNextSeedPlan?.();
  };

  return (
    <div style={{ height: '100%', overflowY: 'auto', position: 'relative' }}>
      <div className="bf-rise" style={{ padding: '30px 20px 0', display: 'flex', alignItems: 'center', gap: 10, position: 'relative', zIndex: 2 }}>
        <BackBtn onClick={() => go('home')}/>
        <div style={{ flex: 1 }}>
          <div style={kicker(theme, theme.coralDeep)}>
            {showingNextPlan ? 'Queued next plan' : 'Next 4 weeks'}
          </div>
          <h1 style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 26, color: theme.plum, margin: '4px 0 0', lineHeight: 1.05 }}>
            <span style={scribble(theme, 26)}>{monthLabel}</span>
          </h1>
        </div>
      </div>

      {canSeeNextPlan && (
        <div style={{ padding: '14px 20px 0', position: 'relative', zIndex: 2 }}>
          <div style={{
            ...glass,
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 4,
            borderRadius: 16,
            padding: 4,
          }}>
            {[
              { id: 'current', label: 'Current' },
              { id: 'next', label: 'Next plan' },
            ].map(option => {
              const active = planView === option.id;
              return (
                <button key={option.id} type="button" onClick={() => setPlanView(option.id)} className="bf-press" style={{
                  border: 'none',
                  borderRadius: 12,
                  padding: '9px 10px',
                  background: active ? `linear-gradient(135deg, ${theme.warm}, ${theme.coral})` : 'transparent',
                  color: active ? '#fff' : theme.plum,
                  fontFamily: "'Fredoka', system-ui, sans-serif",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: active ? `0 8px 16px -8px rgba(${theme.shadow || '238,61,127'},0.6), inset 0 1px 0 rgba(255,255,255,0.35)` : 'none',
                  transition: 'background 0.2s, box-shadow 0.2s',
                }}>
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {canQueueNext && !nextSchedule && (
        <div style={{ padding: '14px 20px 0', position: 'relative', zIndex: 2 }}>
          <div style={{
            ...glass,
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}>
            <div style={{ fontSize: 22 }}>🗓️</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 16, color: theme.plum, lineHeight: 1.15 }}>
                Next plan is available
              </div>
              <div style={{ fontFamily: 'Quicksand', fontSize: 11, color: theme.plumLight, fontWeight: 700, lineHeight: 1.3, marginTop: 2 }}>
                Your active plan has under 2 weeks left.
              </div>
            </div>
            <Btn size="sm" onClick={queueNextFromCalendar} style={{ whiteSpace: 'nowrap' }}>
              Generate
            </Btn>
          </div>
        </div>
      )}

      {/* Legend */}
      <div className="bf-rise-1" style={{ padding: '14px 20px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ display: 'flex', gap: 12, fontFamily: 'Quicksand', fontSize: 10.5, color: theme.plumLight, fontWeight: 700 }}>
          <LegendDot color={theme.coral} label="Big date"/>
          <LegendDot color={theme.rose} label="Biweekly"/>
          <LegendDot color={theme.plumLight} label="Small"/>
          <LegendDot color={theme.coralDeep} label="Yours"/>
        </div>
      </div>

      {/* Day-of-week header */}
      <div className="bf-rise-2" style={{ padding: '14px 16px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 10, borderRadius: 20 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 6 }}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
            <div key={i} style={{
              textAlign: 'center', fontFamily: 'Quicksand', fontSize: 10, fontWeight: 800,
              color: theme.plumLight, letterSpacing: 0.6,
            }}>{d}</div>
          ))}
        </div>

        {/* 4-week grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
          {cells.map(cell => {
            const items = itemsByDay[cell.key] || [];
            const specials = specialsByDay[cell.key] || [];
            const special = specials[0] || null;
            const isToday = cell.key === todayKey;
            const isSelected = selectedDay === cell.key;
            const anyDone = items.some(i => completions[i.id]?.done);
            const allDone = items.length > 0 && items.every(i => completions[i.id]?.done);

            const kindOf = (k) => items.some(i => i.kind === k);
            const hasBig = kindOf('big');
            const hasBi = kindOf('biweekly');
            const hasSmall = kindOf('small');
            const hasPlanned = kindOf('planned');

            const cellBg = isSelected
              ? `linear-gradient(160deg, ${theme.coral}, ${theme.coralDeep})`
              : hasBig
                ? `linear-gradient(160deg, ${theme.coral}55, ${theme.coral}25)`
                : special
                  ? `linear-gradient(160deg, ${theme.rose}55, ${theme.rose}25)`
                  : hasBi
                    ? `linear-gradient(160deg, ${theme.rose}40, ${theme.rose}18)`
                    : 'var(--bf-fill-soft)';
            return (
              <div key={cell.key} onClick={() => setSelectedDay(isSelected ? null : cell.key)} style={{
                aspectRatio: '1 / 1.15',
                background: cellBg,
                borderRadius: 12,
                border: isToday ? `2px solid ${theme.coralDeep}` : '1px solid var(--bf-edge, rgba(255,255,255,0.55))',
                padding: 4, cursor: 'pointer', position: 'relative',
                display: 'flex', flexDirection: 'column',
                boxShadow: isSelected ? `0 8px 18px -8px ${theme.coral}aa, inset 0 1px 0 rgba(255,255,255,0.4)` : 'inset 0 1px 0 var(--bf-inset-soft, rgba(255,255,255,0.5))',
                opacity: allDone ? 0.55 : 1,
              }}>
                <div style={{
                  fontFamily: 'Quicksand', fontSize: 11, fontWeight: 800,
                  color: isSelected ? '#fff' : isToday ? theme.coralDeep : theme.plum,
                  lineHeight: 1,
                }}>{cell.date.getDate()}</div>
<div style={{ display: 'flex', alignItems: 'center', gap: 2, marginTop: 1 }}>
                  
                {special ? (
                    <div style={{ fontSize: 11 }}>
                      <div style={{
                          position: 'absolute',
    top: '25%',
    height: 22,
    minWidth: 22,
    padding: specials.length > 1? '0 7px' : '0 5px',
    borderRadius: 12,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    fontSize: 20,
}}>
                      {specials.length > 1 ? '🎉' : specialIcon(special.kind)}
                    </div>
                    {specials.length > 1 && (
                      <div style={{
                        fontFamily: 'Quicksand', fontSize: 8.5, fontWeight: 800,
                        color: isSelected ? '#fff' : theme.coralDeep, lineHeight: 1,
                      }}>
                        {specials.length}
                      </div>
                    )}
                  </div>
                ):(<div style={{ height: 13 }}>
                  <div style={{ fontSize: 11, opacity: 0 }}>X</div>
                </div>
                  )}
</div>
                <div style={{ flex: 1 }}/>

                {/* Dots for scheduled items */}
                <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  {hasBig && <div style={{ width: 8, height: 8, borderRadius: 4, background: isSelected ? '#fff' : theme.coral }}/>}
                  {hasBi && <div style={{ width: 6, height: 6, borderRadius: 3, background: isSelected ? '#fff' : theme.rose }}/>}
                  {hasPlanned && <div style={{ width: 7, height: 7, borderRadius: 3.5, background: isSelected ? '#fff' : theme.coralDeep, border: isSelected ? 'none' : `1.5px solid ${theme.cream}` }}/>}
                  {hasSmall && items.filter(i => i.kind === 'small').slice(0, 3).map((_, j) => (
                    <div key={j} style={{ width: 4, height: 4, borderRadius: 2, background: isSelected ? '#fff' : theme.plumLight }}/>
                  ))}
                </div>

                {anyDone && !isSelected && (
                  <div style={{ position: 'absolute', top: 2, right: 4, fontSize: 9, color: theme.coralDeep }}>✓</div>
                )}
              </div>
            );
          })}
        </div>
        </div>
      </div>

      {/* Selected day detail */}
      {selectedDay && (
        <div className="bf-rise" style={{ padding: '18px 20px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 24, color: theme.plum, margin: 0, lineHeight: 1.1 }}>
            {fmtDay3[parseDate(selectedDay).getDay()]}, {fmtDate(parseDate(selectedDay))}
            {selectedDay === todayKey && (
              <span style={{ fontFamily: 'Quicksand', fontSize: 11, color: theme.coralDeep, fontWeight: 800, marginLeft: 8, textTransform: 'uppercase', letterSpacing: 1 }}>· today</span>
            )}
          </div>

          {selectedSpecials.map(evt => (
            <div key={evt.id} style={{
              marginTop: 12, padding: '12px 14px', borderRadius: 18,
              background: `linear-gradient(135deg, ${theme.butter}, ${theme.rose})`,
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.5), 0 10px 22px -10px var(--bf-shadow-tint)',
              display: 'flex', alignItems: 'center', gap: 12,
            }}>
              <div style={{ fontSize: 26 }}>
                {specialIcon(evt.kind)}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 16, color: theme.plum, lineHeight: 1.15 }}>
                  {specialTitle(evt, profile.partnerName, profile)}
                </div>
                <div onClick={() => go('specialEvent', { eventId: evt.id, kind: evt.kind })} style={{
                  fontFamily: 'Quicksand', fontSize: 11, color: theme.coralDeep, fontWeight: 800, marginTop: 3, cursor: 'pointer', letterSpacing: 0.4,
                }}>Plan it →</div>
              </div>
            </div>
          ))}

          {selectedItems.length === 0 ? (
            <div style={{
              ...glass,
              marginTop: 12, padding: '16px',
              textAlign: 'center',
            }}>
              <div style={{ fontFamily: 'Quicksand', fontSize: 13, color: theme.plumLight, fontStyle: 'italic', fontWeight: 700 }}>
                {selectedSpecials.length > 0 ? 'No dates or gestures planned this day.' : 'Nothing scheduled this day.'}
              </div>
              {selectedSpecials.length > 0 && (
                <div style={{ fontFamily: 'Quicksand', fontSize: 11.5, color: theme.plumLight, marginTop: 4 }}>
                  The special event above is the main thing on the calendar.
                </div>
              )}
            </div>
          ) : (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {selectedItems.map(item => {
                const idea = item.kind === 'planned'
                  ? {
                      title: item.planned.title,
                      icon: item.planned.icon || '💘',
                    }
                  : ideaById(item.ideaId, customIdeas);
                if (!idea) return null;
                const done = !!completions[item.id]?.done;
                const queuedPreview = showingNextPlan && item.kind !== 'planned';
                return (
                  <div key={item.id} style={{
                    ...glass, padding: '12px 14px',
                    display: 'flex', alignItems: 'center', gap: 12,
                    opacity: done ? 0.6 : 1,
                  }}>
                    <div style={{ fontSize: 26 }}>{idea.icon}</div>
                    <div onClick={() => {
                      if (queuedPreview) return;
                      if (item.kind === 'big') go('bigdate');
                      else if (item.kind === 'biweekly') go('biweeklyDetail', { id: item.id });
                      else if (item.kind === 'planned') go('planDate', { plannedId: item.id });
                      else go('smallDetail', { id: item.id });
                    }} style={{ flex: 1, minWidth: 0, cursor: queuedPreview ? 'default' : 'pointer' }}>
                      <div style={{
                        fontFamily: 'Quicksand', fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1, color: theme.plumLight,
                      }}>
                        {queuedPreview
                          ? (item.kind === 'big' ? 'Queued big date ✨' : item.kind === 'biweekly' ? 'Queued biweekly' : 'Queued small')
                          : (item.kind === 'big' ? 'Big date ✨' : item.kind === 'biweekly' ? 'Biweekly' : item.kind === 'planned' ? 'Your date 💘' : 'Small')}
                      </div>
                      <div style={{
                        fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 17, color: theme.plum,
                        lineHeight: 1.15, marginTop: 2,
                        textDecoration: done ? 'line-through' : 'none',
                      }}>{idea.title}</div>
                    </div>
                    {queuedPreview ? (
                      <div style={{
                        borderRadius: 999,
                        background: 'var(--bf-fill-strong, rgba(255,255,255,0.7))',
                        color: theme.coralDeep,
                        padding: '6px 10px',
                        fontFamily: 'Quicksand',
                        fontSize: 10.5,
                        fontWeight: 800,
                        letterSpacing: 0.6, textTransform: 'uppercase',
                      }}>queued</div>
                    ) : (
                      <div onClick={() => toggleDone(item.id)} style={{
                        width: 32, height: 32, borderRadius: 16,
                        background: done ? theme.sage : 'var(--bf-fill, rgba(255,255,255,0.6))',
                        border: done ? 'none' : '1.5px solid var(--bf-edge, rgba(0,0,0,0.08))',
                        color: done ? '#fff' : theme.plumLight,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        cursor: 'pointer', fontWeight: 900, fontSize: 14,
                      }}>✓</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div style={{ height: 'calc(120px + var(--bf-safe-bottom, 0px))' }}/>
    </div>
  );
}

function specialIcon(kind) {
  if (kind === 'birthday') return '🎂';
  if (kind === 'valentines') return '🌹';
  return '💝';
}

function specialTitle(evt, partnerName, profile) {
  const p = pronouns(profile);
  if (evt.kind === 'birthday') return `${partnerName || p.objCap}'s birthday`;
  if (evt.kind === 'valentines') return "Valentine's Day";
  return 'Anniversary';
}

function LegendDot({ color, label }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
      <div style={{ width: 8, height: 8, borderRadius: 4, background: color }}/>
      <span>{label}</span>
    </div>
  );
}
