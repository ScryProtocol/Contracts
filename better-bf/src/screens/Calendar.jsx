// Month-at-a-glance calendar. Shows the 4-week generated plan as a grid:
// week rows × Mon-Sun columns. Each day cell gets colored dots for the items
// scheduled on that day, plus emojis for special events (birthday, anniversary,
// Valentine's). Tapping a day expands a detail panel below with the items.
//
// Rationale: Home only shows THIS week. Users who picked Daily rhythm or care
// about an anniversary 2 weeks out have no way to see the whole plan without
// waiting for it to scroll into view. This fixes that.

import { useState } from 'react';
import { useTheme } from '../theme.js';
import { ideaById } from '../lib/schedule.js';
import { dateKey, addDays, startOfWeek, fmtDate, fmtDay3, parseDate } from '../lib/dates.js';
import { getUpcomingSpecials } from '../lib/specials.js';
import { Blob, BackBtn } from '../components/primitives.jsx';

export function Calendar({ state, go, toggleDone }) {
  const theme = useTheme();
  const { schedule, completions, customIdeas, profile, plannedDates = [] } = state;
  const [selectedDay, setSelectedDay] = useState(null);

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayKey = dateKey(today);
  const gridStart = startOfWeek(today);

  // 28 cells = 4 weeks × 7 days, starting from this Monday
  const cells = [];
  for (let i = 0; i < 28; i++) {
    const d = addDays(gridStart, i);
    cells.push({ date: d, key: dateKey(d) });
  }

  // Build a map: dateKey → array of items scheduled that day
  const itemsByDay = {};
  if (schedule) {
    if (schedule.big) {
      (itemsByDay[schedule.big.date] ||= []).push({ ...schedule.big, kind: 'big' });
    }
    schedule.biweekly?.forEach(b => (itemsByDay[b.date] ||= []).push({ ...b, kind: 'biweekly' }));
    schedule.small?.forEach(s => (itemsByDay[s.date] ||= []).push({ ...s, kind: 'small' }));
  }
  plannedDates.forEach(p => {
    (itemsByDay[p.date] ||= []).push({
      id: p.id, date: p.date, ideaId: null, kind: 'planned', planned: p,
    });
  });

  // Specials that fall within the 28-day window
  const specialsByDay = {};
  getUpcomingSpecials(profile).forEach(evt => {
    if (evt.daysUntil >= 0 && evt.daysUntil < 28) {
      (specialsByDay[dateKey(evt.date)] ||= []).push(evt);
    }
  });

  const selectedItems = selectedDay ? (itemsByDay[selectedDay] || []) : [];
  const selectedSpecials = selectedDay ? (specialsByDay[selectedDay] || []) : [];

  // Month label — if the 28 days span two months, show both
  const firstMonth = cells[0].date.toLocaleDateString('en-US', { month: 'long' });
  const lastMonth = cells[27].date.toLocaleDateString('en-US', { month: 'long' });
  const monthLabel = firstMonth === lastMonth ? firstMonth : `${firstMonth}–${lastMonth}`;

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: theme.cream, position: 'relative' }}>
      <Blob color={theme.butter} size={180} style={{ position: 'absolute', top: -50, right: -50, opacity: 0.3 }}/>

      <div style={{ padding: '28px 18px 0', display: 'flex', alignItems: 'center', gap: 10, position: 'relative', zIndex: 2 }}>
        <BackBtn onClick={() => go('home')}/>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.coral, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8 }}>
            Next 4 weeks
          </div>
          <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 24, color: theme.plum, margin: 0, lineHeight: 1.1 }}>
            <span style={{ fontStyle: 'italic', color: theme.coral }}>{monthLabel}</span>
          </h1>
        </div>
      </div>

      {/* Legend */}
      <div style={{ padding: '12px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ display: 'flex', gap: 12, fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 700 }}>
          <LegendDot color={theme.coral} label="Big date"/>
          <LegendDot color={theme.rose} label="Biweekly"/>
          <LegendDot color={theme.plumLight} label="Small"/>
          <LegendDot color={theme.coralDeep} label="Yours"/>
        </div>
      </div>

      {/* Day-of-week header */}
      <div style={{ padding: '14px 14px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 4 }}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
            <div key={i} style={{
              textAlign: 'center', fontFamily: 'Nunito', fontSize: 10, fontWeight: 800,
              color: theme.plumLight, letterSpacing: 0.5,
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

            return (
              <div key={cell.key} onClick={() => setSelectedDay(isSelected ? null : cell.key)} style={{
                aspectRatio: '1 / 1.15',
                background: isSelected
                  ? `linear-gradient(180deg, ${theme.coral}, ${theme.coralDeep})`
                  : hasBig ? `${theme.coral}50` : special ? `${theme.rose}50` : hasBi ? `${theme.rose}50` : theme.card,
                borderRadius: 12,
                border: isToday ? `2px solid ${theme.coralDeep}` : `1px solid ${items.length > 0 ? theme.sand + '88' : theme.sand + '55'}`,
                padding: 4, cursor: 'pointer', position: 'relative',
                display: 'flex', flexDirection: 'column',
                boxShadow: isSelected
                  ? `0 1px 0 rgba(255,255,255,0.3) inset, 0 6px 16px ${theme.coralDeep}40`
                  : items.length > 0
                    ? `0 1px 0 rgba(255,255,255,0.6) inset, 0 2px 6px rgba(38,22,38,0.05)`
                    : 'none',
                opacity: allDone ? 0.55 : 1,
                transition: 'background 0.2s, box-shadow 0.2s',
              }}>
                <div style={{
                  fontFamily: 'Nunito', fontSize: 11, fontWeight: 800,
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
                        fontFamily: 'Nunito', fontSize: 8.5, fontWeight: 800,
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

      {/* Selected day detail */}
      {selectedDay && (
        <div style={{ padding: '16px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, margin: 0, lineHeight: 1.1 }}>
            {fmtDay3[parseDate(selectedDay).getDay()]}, {fmtDate(parseDate(selectedDay))}
            {selectedDay === todayKey && (
              <span style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.coral, fontWeight: 800, marginLeft: 8, textTransform: 'uppercase' }}>· today</span>
            )}
          </div>

          {selectedSpecials.map(evt => (
            <div key={evt.id} style={{
              marginTop: 10, padding: '10px 12px', borderRadius: 14,
              background: `linear-gradient(135deg, ${theme.rose}, ${theme.peach})`,
              display: 'flex', alignItems: 'center', gap: 10,
            }}>
              <div style={{ fontSize: 24 }}>
                {specialIcon(evt.kind)}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 14, color: theme.plum }}>
                  {specialTitle(evt, profile.partnerName)}
                </div>
                <div onClick={() => go('specialEvent', { eventId: evt.id, kind: evt.kind })} style={{
                  fontFamily: 'Nunito', fontSize: 11, color: theme.coralDeep, fontWeight: 800, marginTop: 2, cursor: 'pointer',
                }}>Plan it →</div>
              </div>
            </div>
          ))}

          {selectedItems.length === 0 ? (
            <div style={{
              marginTop: 10, padding: '14px 14px', borderRadius: 16,
              background: theme.card,
              boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
              border: `1px solid ${theme.sand}66`,
              textAlign: 'center',
            }}>
              <div style={{ fontFamily: 'Nunito', fontSize: 13, color: theme.plumLight, fontStyle: 'italic' }}>
                {selectedSpecials.length > 0 ? 'No dates or gestures planned this day.' : 'Nothing scheduled this day.'}
              </div>
              {selectedSpecials.length > 0 && (
                <div style={{ fontFamily: 'Nunito', fontSize: 11.5, color: theme.plumLight, marginTop: 4 }}>
                  The special event above is the main thing on the calendar.
                </div>
              )}
            </div>
          ) : (
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {selectedItems.map(item => {
                const idea = item.kind === 'planned'
                  ? {
                      title: item.planned.title,
                      icon: item.planned.icon || '💘',
                    }
                  : ideaById(item.ideaId, customIdeas);
                if (!idea) return null;
                const done = !!completions[item.id]?.done;
                return (
                  <div key={item.id} style={{
                    background: theme.card, borderRadius: 16, padding: 12,
                    boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
                    border: `1px solid ${theme.sand}66`,
                    display: 'flex', alignItems: 'center', gap: 10,
                    opacity: done ? 0.6 : 1,
                  }}>
                    <div style={{ fontSize: 24 }}>{idea.icon}</div>
                    <div onClick={() => {
                      if (item.kind === 'big') go('bigdate');
                      else if (item.kind === 'biweekly') go('biweeklyDetail', { id: item.id });
                      else if (item.kind === 'planned') go('planDate', { plannedId: item.id });
                      else go('smallDetail', { id: item.id });
                    }} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                      <div style={{
                        fontFamily: '"DM Serif Display", serif', fontSize: 14, color: theme.plum,
                        textDecoration: done ? 'line-through' : 'none',
                      }}>{idea.title}</div>
                      <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                        {item.kind === 'big' ? 'Big date ✨' : item.kind === 'biweekly' ? 'Biweekly' : item.kind === 'planned' ? 'Your date 💘' : 'Small'}
                      </div>
                    </div>
                    <div onClick={() => toggleDone(item.id)} style={{
                      width: 28, height: 28, borderRadius: 14,
                      background: done ? theme.coral : theme.cream,
                      color: done ? '#fff' : theme.plumLight,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      cursor: 'pointer', fontWeight: 900, fontSize: 14,
                    }}>✓</div>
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

function specialTitle(evt, partnerName) {
  if (evt.kind === 'birthday') return `${partnerName || 'Her'}'s birthday`;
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
