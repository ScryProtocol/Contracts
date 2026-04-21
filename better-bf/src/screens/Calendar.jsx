import { useState } from 'react';
import { useTheme } from '../theme.js';
import { ideaById } from '../lib/schedule.js';
import { dateKey, addDays, startOfWeek, fmtDate } from '../lib/dates.js';
import { getUpcomingSpecials } from '../lib/specials.js';
import { Blob, BackBtn } from '../components/primitives.jsx';

const DAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEK_LABELS = ['This week', 'Next week', 'Week 3', 'Week 4'];

export function Calendar({ state, go, toggleDone }) {
  const theme = useTheme();
  const { schedule, completions, customIdeas, profile } = state;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = dateKey(today);
  const [selectedDay, setSelectedDay] = useState(todayKey);

  const gridStart = startOfWeek(today);
  const cells = [];
  for (let i = 0; i < 28; i++) {
    const date = addDays(gridStart, i);
    cells.push({ date, key: dateKey(date) });
  }
  const weeks = Array.from({ length: 4 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  const itemsByDay = {};
  if (schedule) {
    if (schedule.big) {
      (itemsByDay[schedule.big.date] ||= []).push({ ...schedule.big, kind: 'big' });
    }
    schedule.biweekly?.forEach(item => {
      (itemsByDay[item.date] ||= []).push({ ...item, kind: 'biweekly' });
    });
    schedule.small?.forEach(item => {
      (itemsByDay[item.date] ||= []).push({ ...item, kind: 'small' });
    });
  }

  const specialsByDay = {};
  getUpcomingSpecials(profile).forEach(evt => {
    if (evt.daysUntil >= 0 && evt.daysUntil < 28) {
      (specialsByDay[dateKey(evt.date)] ||= []).push(evt);
    }
  });

  const selectedCell = cells.find(cell => cell.key === selectedDay) || cells[0];
  const selectedDate = selectedCell.date;
  const selectedItems = itemsByDay[selectedDay] || [];
  const selectedSpecials = specialsByDay[selectedDay] || [];
  const selectedDone = selectedItems.filter(item => completions[item.id]?.done).length;

  const totalDates = (schedule?.big ? 1 : 0) + (schedule?.biweekly?.length || 0);
  const totalSmall = schedule?.small?.length || 0;
  const totalSpecials = cells.reduce((sum, cell) => sum + (specialsByDay[cell.key]?.length || 0), 0);
  const daysWithPlans = cells.filter(cell => {
    return (itemsByDay[cell.key]?.length || 0) + (specialsByDay[cell.key]?.length || 0) > 0;
  }).length;
  const nextFocus = cells.find(cell => {
    return cell.key >= todayKey && ((itemsByDay[cell.key]?.length || 0) + (specialsByDay[cell.key]?.length || 0) > 0);
  }) || null;

  const firstMonth = cells[0].date.toLocaleDateString('en-US', { month: 'long' });
  const lastMonth = cells[27].date.toLocaleDateString('en-US', { month: 'long' });
  const monthLabel = firstMonth === lastMonth ? firstMonth : `${firstMonth} - ${lastMonth}`;
  const selectedWeekday = selectedDate.toLocaleDateString('en-US', { weekday: 'long' });
  const partnerName = profile?.partnerName || 'her';

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: theme.cream, position: 'relative' }}>
      <Blob color={theme.rose} size={250} style={{ position: 'absolute', top: -110, right: -120, opacity: 0.24 }}/>
      <Blob color={theme.butter} size={190} style={{ position: 'absolute', top: 310, left: -90, opacity: 0.28 }}/>

      <div style={{ padding: '30px 18px 0', display: 'flex', alignItems: 'center', gap: 10, position: 'relative', zIndex: 2 }}>
        <BackBtn onClick={() => go('home')}/>
        <div style={{ flex: 1 }}>
          <div style={{
            fontFamily: 'Nunito',
            fontSize: 11,
            color: theme.coral,
            fontWeight: 800,
            textTransform: 'uppercase',
            letterSpacing: 0.9,
          }}>
            Calendar
          </div>
          <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 26, color: theme.plum, margin: 0, lineHeight: 1.05 }}>
            {monthLabel}
          </h1>
        </div>
      </div>

      <div style={{ padding: '16px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{
          background: `linear-gradient(145deg, ${theme.plum} 0%, ${theme.ink} 100%)`,
          borderRadius: 28,
          padding: '18px 16px 16px',
          color: '#fff',
          position: 'relative',
          overflow: 'hidden',
          boxShadow: `0 8px 0 ${theme.ink}`,
        }}>
          <div style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(180deg, rgba(255,255,255,0.08), rgba(255,255,255,0))',
            pointerEvents: 'none',
          }}/>
          <div style={{ position: 'relative', zIndex: 1 }}>
            <div style={{ fontFamily: 'Nunito', fontSize: 11, fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase', opacity: 0.72 }}>
              4-week outlook
            </div>
            <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 28, lineHeight: 1.05, marginTop: 6 }}>
              See the plan with <span style={{ color: theme.butter, fontStyle: 'italic' }}>{partnerName}</span>
            </div>
            <div style={{ fontFamily: 'Nunito', fontSize: 12.5, lineHeight: 1.45, opacity: 0.8, marginTop: 8 }}>
              {daysWithPlans} of 28 days already have dates, gestures, or special moments mapped out.
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginTop: 16 }}>
              <OverviewStat n={totalDates} label="dates"/>
              <OverviewStat n={totalSmall} label="gestures"/>
              <OverviewStat n={totalSpecials} label="specials"/>
            </div>

            <div style={{
              marginTop: 14,
              background: 'rgba(255,255,255,0.08)',
              borderRadius: 18,
              border: '1px solid rgba(255,255,255,0.12)',
              padding: '10px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              cursor: nextFocus ? 'pointer' : 'default',
            }} onClick={() => nextFocus && setSelectedDay(nextFocus.key)}>
              <div style={{
                width: 34,
                height: 34,
                borderRadius: 12,
                background: 'rgba(255,255,255,0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 18,
                flexShrink: 0,
              }}>
                {nextFocus ? '🗓️' : '🌿'}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: 'Nunito', fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8, opacity: 0.7 }}>
                  {nextFocus ? 'Next focus' : 'Open window'}
                </div>
                <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 16, lineHeight: 1.1, marginTop: 2 }}>
                  {nextFocus ? `${nextFocus.date.toLocaleDateString('en-US', { weekday: 'short' })}, ${fmtDate(nextFocus.date)}` : 'Nothing booked yet'}
                </div>
                <div style={{ fontFamily: 'Nunito', fontSize: 11.5, lineHeight: 1.35, opacity: 0.8, marginTop: 2 }}>
                  {nextFocus ? summarizeDay(nextFocus.key, itemsByDay, specialsByDay) : 'Regenerate or add ideas to fill the month.'}
                </div>
              </div>
              {nextFocus && <div style={{ fontSize: 18, opacity: 0.7 }}>›</div>}
            </div>
          </div>
        </div>
      </div>

      <div style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{
          background: 'rgba(255,255,255,0.72)',
          borderRadius: 28,
          padding: 14,
          border: '1px solid rgba(255,255,255,0.82)',
          boxShadow: `0 6px 0 ${theme.peach}`,
          backdropFilter: 'blur(8px)',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.coral, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8 }}>
                Month map
              </div>
              <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 20, color: theme.plum, lineHeight: 1.05, marginTop: 2 }}>
                Tap a day to inspect it
              </div>
            </div>
            <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 800, textAlign: 'right', lineHeight: 1.35 }}>
              {selectedSpecials.length + selectedItems.length > 0
                ? summarizeDay(selectedDay, itemsByDay, specialsByDay)
                : 'Open day'}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
            <LegendPill color={theme.coral} label="Big date"/>
            <LegendPill color={theme.rose} label="Biweekly"/>
            <LegendPill color={theme.plumLight} label="Small"/>
            <LegendPill color={theme.butter} label="Special"/>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, marginTop: 16 }}>
            {DAY_HEADERS.map(day => (
              <div key={day} style={{
                textAlign: 'center',
                fontFamily: 'Nunito',
                fontSize: 10.5,
                fontWeight: 800,
                color: theme.plumLight,
                letterSpacing: 0.35,
              }}>
                {day}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
            {weeks.map((week, index) => (
              <div key={index} style={{
                background: index === 0 ? `${theme.peach}aa` : 'rgba(255,255,255,0.48)',
                borderRadius: 22,
                padding: 8,
                border: '1px solid rgba(61,43,61,0.06)',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
                  <div style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: index === 0 ? '#fff' : 'rgba(255,255,255,0.72)',
                    fontFamily: 'Nunito',
                    fontSize: 10.5,
                    fontWeight: 800,
                    color: theme.plum,
                  }}>
                    {WEEK_LABELS[index]}
                  </div>
                  <div style={{ fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700, color: theme.plumLight }}>
                    {fmtDate(week[0].date)} - {fmtDate(week[6].date)}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
                  {week.map(cell => (
                    <DayCell
                      key={cell.key}
                      cell={cell}
                      theme={theme}
                      items={itemsByDay[cell.key] || []}
                      specials={specialsByDay[cell.key] || []}
                      completions={completions}
                      todayKey={todayKey}
                      isSelected={selectedDay === cell.key}
                      onSelect={() => setSelectedDay(cell.key)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{
          background: '#fff',
          borderRadius: 28,
          padding: 18,
          boxShadow: `0 6px 0 ${theme.peach}`,
          position: 'relative',
          overflow: 'hidden',
        }}>
          <div style={{
            position: 'absolute',
            top: -40,
            right: -24,
            width: 120,
            height: 120,
            borderRadius: '50%',
            background: `${theme.rose}33`,
          }}/>

          <div style={{ position: 'relative', zIndex: 1 }}>
            <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.coral, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8 }}>
              Selected day
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
              <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 24, color: theme.plum, lineHeight: 1.05 }}>
                {selectedWeekday}, {fmtDate(selectedDate)}
              </div>
              {selectedDay === todayKey && <InfoPill theme={theme} text="Today"/>}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              {selectedItems.length > 0 && <InfoPill theme={theme} text={`${selectedItems.length} plan${selectedItems.length === 1 ? '' : 's'}`}/>}
              {selectedItems.length > 0 && <InfoPill theme={theme} text={`${selectedDone}/${selectedItems.length} done`}/>}
              {selectedSpecials.length > 0 && (
                <InfoPill
                  theme={theme}
                  text={selectedSpecials.length === 1 ? specialShortLabel(selectedSpecials[0].kind) : `${selectedSpecials.length} special moments`}
                />
              )}
              {selectedItems.length === 0 && selectedSpecials.length === 0 && <InfoPill theme={theme} text="Open day"/>}
            </div>

            {selectedSpecials.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
                {selectedSpecials.map(evt => (
                  <div key={evt.id} style={{
                    background: `linear-gradient(135deg, ${theme.rose} 0%, ${theme.peach} 100%)`,
                    borderRadius: 20,
                    padding: '12px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                  }}>
                    <div style={{
                      width: 44,
                      height: 44,
                      borderRadius: 15,
                      background: 'rgba(255,255,255,0.45)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 24,
                      flexShrink: 0,
                    }}>
                      {specialIcon(evt.kind)}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, color: theme.coralDeep, textTransform: 'uppercase', letterSpacing: 0.7 }}>
                        Special moment
                      </div>
                      <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 16, color: theme.plum, lineHeight: 1.15, marginTop: 2 }}>
                        {specialTitle(evt, profile.partnerName)}
                      </div>
                    </div>
                    <div onClick={() => go('specialEvent', { eventId: evt.id, kind: evt.kind })} style={{
                      padding: '8px 11px',
                      borderRadius: 999,
                      background: '#fff',
                      color: theme.coralDeep,
                      fontFamily: 'Nunito',
                      fontSize: 11,
                      fontWeight: 800,
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                    }}>
                      Plan →
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedItems.length === 0 ? (
              <div style={{
                marginTop: 14,
                borderRadius: 20,
                background: theme.cream,
                padding: '18px 16px',
                border: `1px solid ${theme.peach}`,
                textAlign: 'center',
              }}>
                <div style={{ fontSize: 28, lineHeight: 1 }}>🌿</div>
                <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, marginTop: 8 }}>
                  {selectedSpecials.length > 0 ? 'No extra plans on this day' : 'Nothing scheduled here yet'}
                </div>
                <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, lineHeight: 1.45, marginTop: 6 }}>
                  {selectedSpecials.length > 0
                    ? 'The special event is carrying the day. Add a gesture only if it helps.'
                    : 'Leave it open for something spontaneous, or swap in a small gesture later.'}
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
                {selectedItems.map(item => {
                  const idea = ideaById(item.ideaId, customIdeas);
                  if (!idea) return null;
                  const done = !!completions[item.id]?.done;
                  const tone = toneForKind(item.kind, theme);

                  return (
                    <div key={item.id} style={{
                      background: tone.bg,
                      borderRadius: 20,
                      padding: '12px 12px 12px 13px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      border: `1px solid ${tone.border}`,
                      boxShadow: `0 3px 0 ${tone.shadow}`,
                      opacity: done ? 0.72 : 1,
                    }}>
                      <div style={{
                        width: 46,
                        height: 46,
                        borderRadius: 16,
                        background: '#fff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 24,
                        flexShrink: 0,
                      }}>
                        {idea.icon}
                      </div>

                      <div onClick={() => openItem(item, go)} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                        <div style={{
                          fontFamily: 'Nunito',
                          fontSize: 10,
                          color: tone.label,
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          letterSpacing: 0.75,
                        }}>
                          {kindTitle(item.kind)}
                        </div>
                        <div style={{
                          fontFamily: '"DM Serif Display", serif',
                          fontSize: 16,
                          color: theme.plum,
                          lineHeight: 1.15,
                          marginTop: 2,
                          textDecoration: done ? 'line-through' : 'none',
                        }}>
                          {idea.title}
                        </div>
                        <div style={{ fontFamily: 'Nunito', fontSize: 11.5, color: theme.plumLight, fontWeight: 700, marginTop: 4 }}>
                          Open details →
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleDone(item.id)}
                        style={{
                          width: 34,
                          height: 34,
                          appearance: 'none',
                          borderRadius: 17,
                          border: 'none',
                          background: done ? tone.button : '#fff',
                          color: done ? '#fff' : theme.plumLight,
                          boxShadow: done ? `0 3px 0 ${tone.shadow}` : `0 2px 0 ${theme.sand}`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          fontFamily: 'Nunito',
                          fontWeight: 900,
                          fontSize: 14,
                          flexShrink: 0,
                        }}
                      >
                        ✓
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <div style={{ height: 120 }}/>
    </div>
  );
}

function DayCell({ cell, theme, items, specials, completions, todayKey, isSelected, onSelect }) {
  const completedCount = items.filter(item => completions[item.id]?.done).length;
  const anyDone = completedCount > 0;
  const allDone = items.length > 0 && completedCount === items.length;
  const bigCount = items.filter(item => item.kind === 'big').length;
  const biweeklyCount = items.filter(item => item.kind === 'biweekly').length;
  const smallCount = items.filter(item => item.kind === 'small').length;
  const isToday = cell.key === todayKey;
  const isWeekend = cell.date.getDay() === 0 || cell.date.getDay() === 6;

  let background = '#fff';
  let borderColor = 'rgba(61,43,61,0.08)';
  let boxShadow = '0 2px 0 rgba(61,43,61,0.06)';
  let numberBg = isWeekend ? `${theme.cream}` : 'rgba(61,43,61,0.05)';
  let primaryText = theme.plum;
  let secondaryText = theme.plumLight;

  if (specials.length > 0) {
    background = `linear-gradient(180deg, ${theme.rose}66 0%, #fff 86%)`;
    boxShadow = `0 3px 0 ${theme.rose}`;
  }
  if (bigCount > 0) {
    background = `linear-gradient(180deg, ${theme.peach} 0%, #fff 86%)`;
    boxShadow = `0 3px 0 ${theme.peach}`;
  }
  if (isSelected) {
    background = `linear-gradient(160deg, ${theme.coral} 0%, ${theme.coralDeep} 100%)`;
    borderColor = theme.coralDeep;
    boxShadow = `0 6px 0 ${theme.coralDeep}`;
    numberBg = 'rgba(255,255,255,0.16)';
    primaryText = '#fff';
    secondaryText = 'rgba(255,255,255,0.82)';
  } else if (isToday) {
    borderColor = theme.coral;
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      style={{
        width: '100%',
        minHeight: 74,
        appearance: 'none',
        borderRadius: 18,
        border: `1.5px solid ${borderColor}`,
        background,
        padding: '7px 6px 6px',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        textAlign: 'left',
        boxShadow,
        opacity: allDone ? 0.82 : 1,
        transform: isSelected ? 'translateY(-2px)' : 'none',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 4 }}>
        <div>
          <div style={{
            minWidth: 24,
            padding: '4px 7px',
            borderRadius: 999,
            background: numberBg,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'Nunito',
            fontSize: 11,
            fontWeight: 800,
            color: primaryText,
            lineHeight: 1,
          }}>
            {cell.date.getDate()}
          </div>
          {cell.date.getDate() === 1 && (
            <div style={{ fontFamily: 'Nunito', fontSize: 8.5, fontWeight: 800, color: secondaryText, marginTop: 4 }}>
              {cell.date.toLocaleDateString('en-US', { month: 'short' })}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          {specials.length > 0 && (
            <div style={{
              width: 20,
              height: 20,
              borderRadius: 10,
              background: isSelected ? 'rgba(255,255,255,0.18)' : '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 11,
              lineHeight: 1,
            }}>
              {specials.length > 1 ? '🎉' : specialIcon(specials[0].kind)}
            </div>
          )}
          {anyDone && (
            <div style={{
              width: 18,
              height: 18,
              borderRadius: 9,
              background: isSelected ? 'rgba(255,255,255,0.18)' : `${theme.coral}18`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'Nunito',
              fontSize: 10,
              fontWeight: 900,
              color: isSelected ? '#fff' : theme.coralDeep,
            }}>
              ✓
            </div>
          )}
        </div>
      </div>

      <div>
        <div style={{
          minHeight: 11,
          fontFamily: 'Nunito',
          fontSize: 9,
          fontWeight: 800,
          color: secondaryText,
          lineHeight: 1.1,
        }}>
          {items.length > 0 ? `${items.length} plan${items.length === 1 ? '' : 's'}` : specials.length > 0 ? 'special day' : isToday ? 'today' : ''}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            {bigCount > 0 && <div style={{ width: 9, height: 9, borderRadius: 4.5, background: isSelected ? '#fff' : theme.coral }}/>}
            {biweeklyCount > 0 && <div style={{ width: 7, height: 7, borderRadius: 3.5, background: isSelected ? '#fff' : theme.rose }}/>}
            {Array.from({ length: Math.min(3, smallCount) }).map((_, index) => (
              <div key={index} style={{ width: 5, height: 5, borderRadius: 2.5, background: isSelected ? '#fff' : theme.plumLight, opacity: isSelected ? 1 : 0.8 }}/>
            ))}
          </div>
          {smallCount > 3 && (
            <div style={{ fontFamily: 'Nunito', fontSize: 8.5, fontWeight: 800, color: secondaryText }}>
              +{smallCount - 3}
            </div>
          )}
        </div>
      </div>
    </button>
  );
}

function OverviewStat({ n, label }) {
  return (
    <div style={{
      background: 'rgba(255,255,255,0.08)',
      borderRadius: 18,
      padding: '10px 8px',
      border: '1px solid rgba(255,255,255,0.08)',
    }}>
      <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 24, color: '#fff', lineHeight: 1 }}>
        {n}
      </div>
      <div style={{ fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, color: 'rgba(255,255,255,0.72)', marginTop: 4 }}>
        {label}
      </div>
    </div>
  );
}

function LegendPill({ color, label }) {
  return (
    <div style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 6,
      padding: '7px 10px',
      borderRadius: 999,
      background: '#fff',
      fontFamily: 'Nunito',
      fontSize: 11,
      color: '#3D2B3D',
      fontWeight: 800,
    }}>
      <div style={{ width: 8, height: 8, borderRadius: 4, background: color }}/>
      {label}
    </div>
  );
}

function InfoPill({ theme, text }) {
  return (
    <div style={{
      padding: '7px 11px',
      borderRadius: 999,
      background: theme.cream,
      color: theme.plum,
      fontFamily: 'Nunito',
      fontSize: 11,
      fontWeight: 800,
      border: `1px solid ${theme.peach}`,
    }}>
      {text}
    </div>
  );
}

function summarizeDay(key, itemsByDay, specialsByDay) {
  const items = itemsByDay[key] || [];
  const specials = specialsByDay[key] || [];
  const big = items.filter(item => item.kind === 'big').length;
  const biweekly = items.filter(item => item.kind === 'biweekly').length;
  const small = items.filter(item => item.kind === 'small').length;
  const parts = [];

  if (big) parts.push(`${big} big date`);
  if (biweekly) parts.push(`${biweekly} biweekly ${biweekly === 1 ? 'plan' : 'plans'}`);
  if (small) parts.push(`${small} small ${small === 1 ? 'gesture' : 'gestures'}`);
  if (specials.length === 1) parts.push(specialShortLabel(specials[0].kind));
  if (specials.length > 1) parts.push(`${specials.length} special moments`);

  return parts.join(' · ');
}

function openItem(item, go) {
  if (item.kind === 'big') go('bigdate');
  else if (item.kind === 'biweekly') go('biweeklyDetail', { id: item.id });
  else go('smallDetail', { id: item.id });
}

function kindTitle(kind) {
  if (kind === 'big') return 'Big date';
  if (kind === 'biweekly') return 'Biweekly date';
  return 'Small gesture';
}

function toneForKind(kind, theme) {
  if (kind === 'big') {
    return {
      bg: `${theme.peach}88`,
      border: `${theme.coral}44`,
      shadow: theme.peach,
      label: theme.coralDeep,
      button: theme.coral,
    };
  }
  if (kind === 'biweekly') {
    return {
      bg: `${theme.rose}44`,
      border: `${theme.rose}`,
      shadow: `${theme.rose}aa`,
      label: theme.coralDeep,
      button: theme.coral,
    };
  }
  return {
    bg: `${theme.cream}`,
    border: `${theme.peach}`,
    shadow: theme.peach,
    label: theme.plumLight,
    button: theme.plum,
  };
}

function specialShortLabel(kind) {
  if (kind === 'birthday') return 'Birthday';
  if (kind === 'valentines') return "Valentine's";
  return 'Anniversary';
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
