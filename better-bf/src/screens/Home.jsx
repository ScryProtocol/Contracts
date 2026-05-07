// Dashboard. Top-level glance at this week, the monthly big date, any
// upcoming special events, and quick "spark" actions for an AI small-gesture
// pick. Day dots give a visual read of what's happening when.

import { useTheme } from '../theme.js';
import { ideaById } from '../lib/schedule.js';
import { dateKey, addDays, fmtDate, fmtDayShort, fmtDay3, parseDate } from '../lib/dates.js';
import { computeStreakWeeks } from '../lib/streaks.js';
import { getUpcomingSpecials, specialCompletionId, specialLabel } from '../lib/specials.js';
import { pronouns } from '../lib/pronouns.js';
import {
  Sparkle, Heart, Btn, UserAvatar, pillStyle,
} from '../components/primitives.jsx';

export function Home({ state, go, toggleDone }) {
  const theme = useTheme();
  const { profile, schedule, completions, customIdeas, specialPlans = {}, plannedDates = [] } = state;
  const aiEnabled = state.settings?.aiEnabled !== false;
  const p = pronouns(profile);
  const now = new Date(); now.setHours(0,0,0,0);
  const todayKey = dateKey(now);
  const tomorrow = addDays(now, 1);
  const tomorrowKey = dateKey(tomorrow);
  const sevenDayStart = now;
  const sevenDayEnd = addDays(sevenDayStart, 6);

  // Items within the rolling next 7 days, including today.
  const allWeekItems = [];
  if (schedule) {
    if (schedule.big) {
      const d = parseDate(schedule.big.date);
      if (d >= sevenDayStart && d <= sevenDayEnd) allWeekItems.push({ ...schedule.big, kind: 'big' });
    }
    schedule.biweekly?.forEach(b => {
      const d = parseDate(b.date);
      if (d >= sevenDayStart && d <= sevenDayEnd) allWeekItems.push({ ...b, kind: 'biweekly' });
    });
    schedule.small?.forEach(s => {
      const d = parseDate(s.date);
      if (d >= sevenDayStart && d <= sevenDayEnd) allWeekItems.push({ ...s, kind: 'small' });
    });
  }
  plannedDates.forEach(p => {
    const d = parseDate(p.date);
    if (d >= sevenDayStart && d <= sevenDayEnd) allWeekItems.push({
      id: p.id, date: p.date, ideaId: null, kind: 'planned', planned: p,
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

  // Today's items — the ones scheduled for TODAY, any scope
  const todayItems = weekItems.filter(w => w.status === 'today' || (w.status === 'done' && dateKey(w.date) === todayKey));
  const bigIsToday = schedule?.big && schedule.big.date === todayKey;
  const biweeklyToday = todayItems.filter(w => w.kind === 'biweekly').map(w => {
    const checks = state.biweeklyChecklist?.[w.id] || w.checklist || [];
    const prepTotal = checks.length;
    const prepDone = checks.filter(c => c.done).length;
    const prepPct = prepTotal ? Math.round((prepDone / prepTotal) * 100) : 0;
    return { ...w, prepTotal, prepPct };
  });
  const todayDone = todayItems.filter(w => completions[w.id]?.done).length;
  const todayTotal = todayItems.length;
  const todayListItems = todayItems.filter(w => w.kind !== 'big' && w.kind !== 'biweekly');

  // Tomorrow's items — scope across all
  const tomorrowItems = weekItems.filter(w => dateKey(w.date) === tomorrowKey);
  const bigIsTomorrow = schedule?.big && schedule.big.date === tomorrowKey;
  const biweeklyTomorrow = tomorrowItems.filter(w => w.kind === 'biweekly').map(w => {
    const checks = state.biweeklyChecklist?.[w.id] || w.checklist || [];
    const prepTotal = checks.length;
    const prepDone = checks.filter(c => c.done).length;
    const prepPct = prepTotal ? Math.round((prepDone / prepTotal) * 100) : 0;
    return { ...w, prepTotal, prepPct };
  });
  const tomorrowListItems = tomorrowItems.filter(w => w.kind !== 'big' && w.kind !== 'biweekly');

  const streakCount = computeStreakWeeks(state);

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

  // Upcoming special events within 90 days
  const upcomingSpecials = getUpcomingSpecials(profile).filter(e => e.daysUntil <= 90 && e.daysUntil >= 0);
  const todaySpecials = upcomingSpecials.filter(e => e.daysUntil === 0);
  const todaySpecialDone = todaySpecials.filter(e => completions[specialCompletionId(e.id)]?.done).length;
  const tomorrowSpecials = upcomingSpecials.filter(e => dateKey(e.date) === tomorrowKey);
  const weekSpecials = upcomingSpecials.filter(e => e.date >= sevenDayStart && e.date <= sevenDayEnd);
  const nextSpecial = upcomingSpecials.find(e => e.daysUntil > 1) || null;
  const tomorrowHasContent = tomorrowItems.length > 0 || bigIsTomorrow || tomorrowSpecials.length > 0;
  const weekSpecialsBeyondToday = weekSpecials.filter(e => e.daysUntil > 0);
  const todayHasContent = todayTotal > 0 || todaySpecials.length > 0;
  const todaySummary = [];
  if (todayTotal > 0) todaySummary.push(`${todayDone}/${todayTotal} done`);
  if (todaySpecials.length > 0) {
    todaySummary.push(`${todaySpecialDone}/${todaySpecials.length} special${todaySpecials.length === 1 ? '' : 's'} done`);
  }

  const greet = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  })();

  const recentMemories = [...state.memories].slice(-4).reverse();

  return (
    <div style={{ height: '100%', overflowY: 'auto', position: 'relative' }}>
      <div style={{ height: 30 }}/>

      <div className="bf-rise" style={{ padding: '16px 20px 0', display: 'flex', alignItems: 'center', gap: 12, position: 'relative', zIndex: 2 }}>
        <UserAvatar size={46} name={profile.userName || 'Y'}/>
        <div style={{ flex: 1 }}>
          <div style={{
            fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight,
            fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1.2,
          }}>
            {greet}{profile.userName ? ` · ${profile.userName}` : ''}
          </div>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 24, color: theme.plum, lineHeight: 1.05, marginTop: 2 }}>
            Week with <span style={{ fontStyle: 'italic', color: theme.coral }}>{profile.partnerName || p.obj}</span>
          </div>
        </div>
        <div onClick={() => go('streaks')}
          className="bf-press bf-card-glow"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: theme.card,
            borderRadius: 999,
            padding: '9px 14px 9px 11px',
            boxShadow:
              `0 4px 0 ${theme.rose}aa, ` +
              `0 14px 30px -12px ${theme.rose}50`,
            cursor: 'pointer',
          }}>
          <span style={{ fontSize: 17 }}>🔥</span>
          <span style={{ fontFamily: '"DM Serif Display", serif', fontWeight: 400, color: theme.plum, fontSize: 17 }}>{streakCount}</span>
        </div>
      </div>

      {/* Special event countdown */}
      {nextSpecial && (
        <div className="bf-rise-1" style={{ padding: '18px 20px 0', position: 'relative', zIndex: 2 }}>
          <div onClick={() => go('specialEvent', { eventId: nextSpecial.id, kind: nextSpecial.kind })}
            className="bf-press bf-card-glow"
            style={{
              background: theme.card,
              borderRadius: 22, padding: 14, cursor: 'pointer',
              boxShadow:
                `0 4px 0 ${theme.rose}aa, ` +
                `0 14px 30px -12px ${theme.rose}66`,
              border: `1.5px solid ${theme.rose}`,
              position: 'relative', overflow: 'hidden',
              display: 'flex', alignItems: 'center', gap: 12,
            }}>
            <div style={{
              width: 56, height: 56, flexShrink: 0,
              background: `linear-gradient(135deg, ${theme.butter} 0%, ${theme.rose} 100%)`,
              borderRadius: 18, display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 28,
            }}>
              {nextSpecial.kind === 'birthday' ? '🎂' : nextSpecial.kind === 'valentines' ? '🌹' : '💝'}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1, color: theme.coralDeep }}>
                {nextSpecial.kind === 'birthday' ? `${p.possCap} birthday` : nextSpecial.kind === 'valentines' ? "Valentine's Day" : 'Anniversary'} · {fmtDate(nextSpecial.date)}
              </div>
              <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 20, color: theme.plum, lineHeight: 1.1, margin: '3px 0 2px' }}>
                {specialLabel(nextSpecial, profile.partnerName, profile)}
              </div>
              <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, fontWeight: 600 }}>
                {nextSpecial.daysUntil === 0 ? 'Today 🎉' :
                  nextSpecial.daysUntil === 1 ? 'Tomorrow — final touches' :
                  nextSpecial.daysUntil <= 7 ? `${nextSpecial.daysUntil} days — time to lock it in` :
                  nextSpecial.daysUntil <= 30 ? `${nextSpecial.daysUntil} days — start planning` :
                  `${nextSpecial.daysUntil} days out`}
              </div>
            </div>
            <div style={{ fontSize: 18, color: theme.plumLight }}>›</div>
          </div>
        </div>
      )}
      {/* Today — the actionable glance, always up top */}
      <div className="bf-rise-2" style={{ padding: '16px 20px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 20, color: theme.plum, margin: 0 }}>
            Today <span style={{ fontSize: 13, color: theme.plumLight, fontStyle: 'italic' }}>· {fmtDay3[now.getDay()]}</span>
          </h3>
          {todaySummary.length > 0 && (
            <div style={{ fontFamily: 'Nunito', fontSize: 11.5, color: theme.plumLight, fontWeight: 800 }}>
              {todaySummary.join(' · ')}
            </div>
          )}
        </div>
        {!todayHasContent ? (
          <div style={{
            background: theme.card, borderRadius: 18, padding: '14px 16px',
            boxShadow: `0 2px 0 ${theme.peach}`, display: 'flex', alignItems: 'center', gap: 10,
          }}>
            <div style={{ fontSize: 26 }}>🌿</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontFamily: 'Nunito', fontSize: 13.5, color: theme.plum, fontWeight: 700, lineHeight: 1.3 }}>
                Nothing scheduled today.
              </div>
              <div style={{ fontFamily: 'Nunito', fontSize: 11.5, color: theme.plumLight, lineHeight: 1.3, marginTop: 2 }}>
                A good day for something spontaneous — or rest.
              </div>
            </div>
            <div onClick={() => go(aiEnabled ? 'ideas_small_ai' : 'ideas_small')} style={{
              padding: '7px 11px', borderRadius: 10, cursor: 'pointer',
              background: theme.coral, color: '#fff', boxShadow: `0 2px 0 ${theme.coralDeep}`,
              fontFamily: 'Nunito', fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap',
            }}>{aiEnabled ? '✨ Spark one' : '📚 Browse'}</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {todaySpecials.map(evt => {
              const locked = !!specialPlans[evt.id]?.ideaId;
              const done = !!completions[specialCompletionId(evt.id)]?.done;
              return (
                <div key={evt.id} onClick={() => go('specialEvent', { eventId: evt.id, kind: evt.kind })} style={{
                  background: theme.card,
                  borderRadius: 18,
                  padding: '12px 14px',
                  boxShadow: `0 3px 0 ${theme.rose}aa`,
                  border: `2px solid ${theme.rose}`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  cursor: 'pointer',
                }}>
                  <div style={{
                    width: 42,
                    height: 42,
                    borderRadius: 14,
                    flexShrink: 0,
                    background: `linear-gradient(135deg, ${theme.butter} 0%, ${theme.rose} 100%)`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 22,
                  }}>
                    {specialIcon(evt.kind)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontFamily: 'Nunito', fontSize: 10, color: theme.coralDeep, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7 }}>
                      Special event today
                    </div>
                    <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 16, color: theme.plum, lineHeight: 1.15, marginTop: 2 }}>
                      {specialLabel(evt, profile.partnerName, profile)}
                    </div>
                    <div style={{ fontFamily: 'Nunito', fontSize: 11.5, color: theme.plumLight, fontWeight: 700, marginTop: 2 }}>
                      {fmtDate(evt.date)} · today
                    </div>
                  </div>
                  <div style={{
                    padding: '7px 10px',
                    borderRadius: 999,
                    background: theme.cream,
                    color: theme.coralDeep,
                    fontFamily: 'Nunito',
                    fontSize: 11,
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                  }}>
                    {done ? '✓ done' : locked ? 'Open' : 'Plan →'}
                  </div>
                </div>
              );
            })}
            {bigIsToday && bigDate?.idea && (
              <div onClick={() => go('bigdate')} style={{
                background: bigDate.done ? theme.sage : `linear-gradient(135deg, ${theme.coral} 0%, ${theme.coralDeep} 100%)`,
                borderRadius: 18, padding: '12px 14px', color: '#fff', cursor: 'pointer',
                boxShadow: bigDate.done ? `` : `0 3px 0 ${theme.coralDeep}`,
                display: 'flex', alignItems: 'center', gap: 11,
              }}>
                <div style={{ fontSize: 28 }}>{bigDate.idea.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7, opacity: 0.85 }}>
                    Big date today ✨
                  </div>
                  <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 16, lineHeight: 1.15 }}>
                    {bigDate.idea.title}
                  </div>
                  {bigDate.prepTotal > 0 && (
                    <div style={{ marginTop: 6, height: 5, background: 'rgba(255,255,255,0.25)', borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{ width: `${bigDate.prepPct}%`, height: '100%', background: theme.card, transition: 'width 0.4s ease' }}/>
                    </div>
                  )}
                </div>
                <div style={{ fontSize: 18, opacity: 0.85 }}>›</div>
              </div>
            )}
            {biweeklyToday.map(w => w.idea && (
              <div key={w.id} onClick={() => openItem(go, w)} style={{
                background: w.status === 'done' ? theme.sage : `linear-gradient(135deg, ${theme.coral} 0%, ${theme.coralDeep} 100%)`,
                borderRadius: 18, padding: '12px 14px', color: '#fff', cursor: 'pointer',
                boxShadow: w.status === 'done' ? `` : `0 3px 0 ${theme.coralDeep}`,
                display: 'flex', alignItems: 'center', gap: 11,
              }}>
                <div style={{ fontSize: 28 }}>{w.idea.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7, opacity: 0.85 }}>
                    Biweekly date today ✨
                  </div>
                  <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 16, lineHeight: 1.15 }}>
                    {w.idea.title}
                  </div>
                  {w.prepTotal > 0 && (
                    <div style={{ marginTop: 6, height: 5, background: 'rgba(255,255,255,0.25)', borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{ width: `${w.prepPct}%`, height: '100%', background: theme.card, transition: 'width 0.4s ease' }}/>
                    </div>
                  )}
                </div>
                <div style={{ fontSize: 18, opacity: 0.85 }}>›</div>
              </div>
            ))}
            {todayListItems.map(w => w.idea && (
              <div key={w.id} style={{
                background: theme.card, borderRadius: 14, padding: '10px 12px',
                boxShadow: `0 2px 0 ${theme.peach}`,
                display: 'flex', alignItems: 'center', gap: 11,
                opacity: w.status === 'done' ? 0.6 : 1,
              }}>
                <div style={{ fontSize: 22 }}>{w.idea.icon}</div>
                <div onClick={() => openItem(go, w)} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                  <div style={{
                    fontFamily: '"DM Serif Display", serif', fontSize: 14, color: theme.plum, lineHeight: 1.2,
                    textDecoration: w.status === 'done' ? 'line-through' : 'none',
                  }}>{w.idea.title}</div>
                  <div style={{ fontFamily: 'Nunito', fontSize: 10, color: theme.plumLight, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 1 }}>
                    {kindLabel(w)}{w.idea.duration ? ` · ${w.idea.duration}` : ''}
                  </div>
                </div>
                <div
                  role="button"
                  aria-label={w.status === 'done' ? 'Mark as not done' : 'Mark as done'}
                  onClick={(e) => { e.stopPropagation(); toggleDone(w.id); }}
                  style={{
                    width: 44, height: 44, margin: '-5px -5px -5px 0',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    cursor: 'pointer', flexShrink: 0,
                  }}>
                  <div style={{
                    width: 32, height: 32, borderRadius: 16,
                    background: w.status === 'done' ? theme.coral : theme.cream,
                    color: w.status === 'done' ? '#fff' : theme.plumLight,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontWeight: 900, fontSize: 15,
                  }}>✓</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tomorrow — quick look-ahead so nothing sneaks up */}
      {tomorrowHasContent && (
        <div className="bf-rise-3" style={{ padding: '16px 20px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, margin: 0 }}>
              Tomorrow <span style={{ fontSize: 12, color: theme.plumLight, fontStyle: 'italic' }}>· {fmtDay3[tomorrow.getDay()]}</span>
            </h3>
            <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              look ahead
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {tomorrowSpecials.map(evt => (
              <div key={evt.id} onClick={() => go('specialEvent', { eventId: evt.id, kind: evt.kind })} style={{
                background: theme.card, borderRadius: 16, padding: '10px 12px', cursor: 'pointer',
                boxShadow: `0 2px 0 ${theme.rose}aa`, border: `2px solid ${theme.rose}`,
                display: 'flex', alignItems: 'center', gap: 11,
              }}>
                <div style={{
                  width: 38, height: 38, borderRadius: 12, flexShrink: 0,
                  background: `linear-gradient(135deg, ${theme.butter} 0%, ${theme.rose} 100%)`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20,
                }}>{specialIcon(evt.kind)}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: 'Nunito', fontSize: 9.5, color: theme.coralDeep, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7 }}>
                    Special event tomorrow
                  </div>
                  <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15, color: theme.plum, lineHeight: 1.15, marginTop: 2 }}>
                    {specialLabel(evt, profile.partnerName, profile)}
                  </div>
                </div>
                <div style={{ fontSize: 16, color: theme.plumLight }}>›</div>
              </div>
            ))}
            {bigIsTomorrow && bigDate?.idea && (
              <div onClick={() => go('bigdate')} style={{
                background: `linear-gradient(135deg, ${theme.coral} 0%, ${theme.coralDeep} 100%)`,
                borderRadius: 16, padding: '10px 12px', color: '#fff', cursor: 'pointer',
                boxShadow: `0 2px 0 ${theme.coralDeep}`,
                display: 'flex', alignItems: 'center', gap: 11,
              }}>
                <div style={{ fontSize: 24 }}>{bigDate.idea.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7, opacity: 0.85 }}>
                    Big date tomorrow ✨
                  </div>
                  <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15, lineHeight: 1.15 }}>
                    {bigDate.idea.title}
                  </div>
                  {bigDate.prepTotal > 0 && (
                    <div style={{ marginTop: 6, height: 4, background: 'rgba(255,255,255,0.25)', borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{ width: `${bigDate.prepPct}%`, height: '100%', background: theme.card, transition: 'width 0.4s ease' }}/>
                    </div>
                  )}
                </div>
                <div style={{ fontSize: 16, opacity: 0.85 }}>›</div>
              </div>
            )}
            {biweeklyTomorrow.map(w => w.idea && (
              <div key={w.id} onClick={() => openItem(go, w)} style={{
                background: `linear-gradient(135deg, ${theme.coral} 0%, ${theme.coralDeep} 100%)`,
                borderRadius: 16, padding: '10px 12px', color: '#fff', cursor: 'pointer',
                boxShadow: `0 2px 0 ${theme.coralDeep}`,
                display: 'flex', alignItems: 'center', gap: 11,
              }}>
                <div style={{ fontSize: 24 }}>{w.idea.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7, opacity: 0.85 }}>
                    Biweekly date tomorrow ✨
                  </div>
                  <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15, lineHeight: 1.15 }}>
                    {w.idea.title}
                  </div>
                  {w.prepTotal > 0 && (
                    <div style={{ marginTop: 6, height: 4, background: 'rgba(255,255,255,0.25)', borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{ width: `${w.prepPct}%`, height: '100%', background: theme.card, transition: 'width 0.4s ease' }}/>
                    </div>
                  )}
                </div>
                <div style={{ fontSize: 16, opacity: 0.85 }}>›</div>
              </div>
            ))}
            {tomorrowListItems.map(w => w.idea && (
              <div key={w.id} onClick={() => openItem(go, w)} style={{
                background: theme.card, borderRadius: 14, padding: '9px 12px', cursor: 'pointer',
                boxShadow: `0 2px 0 ${theme.peach}`,
                display: 'flex', alignItems: 'center', gap: 11,
              }}>
                <div style={{ fontSize: 20 }}>{w.idea.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 14, color: theme.plum, lineHeight: 1.2 }}>
                    {w.idea.title}
                  </div>
                  <div style={{ fontFamily: 'Nunito', fontSize: 10, color: theme.plumLight, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 1 }}>
                    {kindLabel(w)}{w.idea.duration ? ` · ${w.idea.duration}` : ''}
                  </div>
                </div>
                <div style={{ fontSize: 14, color: theme.plumLight }}>›</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Week        ress */}
      <div className="bf-rise-4" style={{ padding: '18px 20px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 20, color: theme.plum, margin: 0 }}>This week</h3>
          <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, fontWeight: 700 }}>
            {doneCount}/{weekItems.length} done
          </div>
        </div>

        {/* Day dots */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 14, cursor: 'pointer'}} onClick={() => go('calendar')}>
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
                  fontFamily: 'Nunito', fontSize: 9, fontWeight: 800,
                  color: isToday ? theme.coralDeep : theme.plumLight,
                  textTransform: 'uppercase', letterSpacing: 0.6,
                }}>{fmtDay3[d.getDay()]}</div>
                <div style={{
                  position: 'relative',
                  width: '100%', height: 32, borderRadius: 10,
                  background: isToday ? theme.coral : allDone ? theme.sage : hasItem ? theme.peach : special ? theme.butter : theme.card,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: isToday || allDone ? '#fff' : theme.plum,
                  fontFamily: 'Nunito', fontSize: 11, fontWeight: 800,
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

        {weekItems.length === 0 && weekSpecials.length === 0 && (
          <div style={{
            background: theme.card, borderRadius: 18, padding: 16, textAlign: 'center',
            boxShadow: `0 2px 0 ${theme.peach}`,
          }}>
            <div style={{ fontSize: 28, marginBottom: 4 }}>🌱</div>
            <div style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plum, fontWeight: 700 }}>No plans this week yet.</div>
            <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, marginTop: 2, marginBottom: 10 }}>
              Generate a fresh plan for the month.
            </div>
            <Btn size="sm" onClick={() => go('settings')}>Plan my month →</Btn>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[
            ...weekItems.map(w => ({ _sortDate: dateKey(w.date), _type: 'item', payload: w })),
            ...weekSpecials.map(s => ({ _sortDate: dateKey(s.date), _type: 'special', payload: s })),
          ]
            .sort((a, b) => a._sortDate.localeCompare(b._sortDate))
            .map(entry => {
              if (entry._type === 'special') {
                const plan = specialPlans[entry.payload.id];
                const title = plan?.ideaId ? ideaById(plan.ideaId, customIdeas)?.title : plan?.title;
                const checks = plan?.checklist || [];
                const prepTotal = checks.length;
                const prepPct = prepTotal ? Math.round((checks.filter(c => c.done).length / prepTotal) * 100) : 0;
                return (
                  <WeekSpecial key={entry.payload.id} evt={entry.payload}
                    done={!!completions[specialCompletionId(entry.payload.id)]?.done}
                    partnerName={profile.partnerName}
                    profile={profile}
                    title={title}
                    prepTotal={prepTotal}
                    prepPct={prepPct}
                    onOpen={() => go('specialEvent', { eventId: entry.payload.id, kind: entry.payload.kind })}/>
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
                <WeekItem key={entry.payload.id} item={entry.payload}
                  prepTotal={prepTotal}
                  prepPct={prepPct}
                  onOpen={() => openItem(go, entry.payload)}
                  onToggle={() => toggleDone(entry.payload.id)}/>
              );
            })}
        </div>
      </div>

      {/* Big date hero */}
      {bigDate && bigDate.idea && !bigIsToday && (() => {
        const checks = state.bigChecklist?.[bigDate.id] || bigDate.checklist || [];
        const prepDone = checks.filter(c => c.done).length;
        const prepTotal = checks.length;
        const prepPct = prepTotal ? Math.round((prepDone / prepTotal) * 100) : 0;
        const daysOut = Math.round((bigDate.dateObj - now) / (1000 * 60 * 60 * 24));
        return (
          <div className="bf-rise-3" style={{ padding: '18px 20px 0', position: 'relative', zIndex: 2 }}>
            <div onClick={() => go('bigdate')}
              className="bf-press"
              style={{
                background:
                  `radial-gradient(circle at 85% 0%, ${theme.butter}55 0%, transparent 45%), ` +
                  `radial-gradient(circle at 0% 100%, ${theme.rose}66 0%, transparent 50%), ` +
                  `linear-gradient(155deg, ${theme.coral} 0%, ${theme.coralDeep} 100%)`,
                borderRadius: 26, padding: 18, color: '#fff', cursor: 'pointer',
                boxShadow:
                  `0 6px 0 ${theme.coralDeep}, ` +
                  `0 24px 50px -16px ${theme.coral}aa, ` +
                  `inset 0 1px 0 rgba(255,255,255,0.22)`,
                position: 'relative', overflow: 'hidden',
              }}>
              <Sparkle className="bf-shimmer" size={22} color="rgba(255,255,255,0.55)" style={{ position: 'absolute', top: 16, right: 20 }}/>
              <Sparkle className="bf-shimmer" size={14} color="rgba(255,255,255,0.4)" style={{ position: 'absolute', top: 44, right: 50, animationDelay: '0.8s' }}/>
              <Sparkle className="bf-shimmer" size={10} color="rgba(255,255,255,0.5)" style={{ position: 'absolute', top: 24, right: 70, animationDelay: '1.6s' }}/>
              <div style={{ fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1.4, opacity: 0.92 }}>
                Monthly big date · {fmtDayShort[bigDate.dateObj.getDay()]} {fmtDate(bigDate.dateObj)}{daysOut > 0 ? ` · in ${daysOut}d` : ''}
              </div>
              <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 26, lineHeight: 1.1, margin: '6px 0 6px' }}>
                {bigDate.idea.title}
              </div>
              <div style={{ fontFamily: 'Nunito', fontSize: 13.5, opacity: 0.95, lineHeight: 1.4, marginBottom: 12 }}>
                {bigDate.idea.blurb}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <div style={pillStyle}>⏱ {bigDate.idea.duration}</div>
                <div style={pillStyle}>💰 {bigDate.idea.cost}</div>
                {bigDate.done && <div style={{ ...pillStyle, background: 'rgba(255,255,255,0.5)' }}>✓ done</div>}
              </div>

              {/* Prep checklist progress */}
              {prepTotal > 0 && (
                <div style={{ marginTop: 14, padding: '10px 12px', background: 'rgba(255,255,255,0.18)', borderRadius: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <span style={{ fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8, opacity: 0.95 }}>
                      Prep checklist
                    </span>
                    <span style={{ fontFamily: 'Nunito', fontSize: 12, fontWeight: 800 }}>
                      {prepDone}/{prepTotal} {prepDone === prepTotal && '🎉'}
                    </span>
                  </div>
                  <div style={{ height: 5, background: 'rgba(255,255,255,0.25)', borderRadius: 3, overflow: 'hidden' }}>
                    <div style={{ width: `${prepPct}%`, height: '100%', background: theme.card, transition: 'width 0.4s ease' }}/>
                  </div>
                  {prepDone < prepTotal && (
                    <div style={{ fontFamily: 'Nunito', fontSize: 11.5, opacity: 0.9, marginTop: 6, lineHeight: 1.3 }}>
                      Next: {checks.find(c => !c.done)?.label}
                    </div>
                  )}
                </div>
              )}

              <div style={{ marginTop: 10, fontFamily: 'Nunito', fontSize: 11.5, opacity: 0.9 }}>
                tap to plan →
              </div>
            </div>
          </div>
        );
      })()}

      {/* Quick actions */}
      <div className="bf-rise-5" style={{ padding: '20px 20px 0', position: 'relative', zIndex: 2 }}>
        <h3 style={{
          fontFamily: '"DM Serif Display", serif', fontSize: 20, color: theme.plum,
          margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 8,
        }}>
          Quick <span style={{ fontStyle: 'italic', color: theme.coral }}>spark</span>
          <Sparkle size={14} color={theme.butter} className="bf-shimmer"/>
        </h3>
        <div style={{ display: 'flex', gap: 8 }}>
          {aiEnabled && <QuickAction emoji="✨" label="AI pick" sub="Just one small gesture" onClick={() => go('ideas_small_ai')}/>}
          {!aiEnabled && <QuickAction emoji="📚" label="Browse" sub="Idea library" onClick={() => go('ideas_small')} primary/>}
          <QuickAction emoji="📅" label="Plan a date" sub="Your own date api" onClick={() => go('planDate')}/>
        </div>
      </div>

      {/* Recent memories */}
      {recentMemories.length > 0 && (
        <div style={{ padding: '20px 0 calc(120px + var(--bf-safe-bottom, 0px))', position: 'relative', zIndex: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '0 20px 8px' }}>
            <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 20, color: theme.plum, margin: 0 }}>Lately</h3>
            <div onClick={() => go('journal')} style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.coral, fontWeight: 800, cursor: 'pointer' }}>See all →</div>
          </div>
          <div style={{
            display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4,
            padding: '0 20px 4px',
            scrollSnapType: 'x proximity',
          }}>
            {recentMemories.map(m => (
              <div key={m.id} onClick={() => go('journal')} style={{
                minWidth: 130, background: theme.card, borderRadius: 18, padding: 10,
                boxShadow: `0 3px 0 ${theme.peach}`, cursor: 'pointer', flexShrink: 0,
                scrollSnapAlign: 'start',
              }}>
                <div style={{
                  height: 64, borderRadius: 12,
                  background: `linear-gradient(135deg, ${theme.peach}, ${theme.rose})`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 30, marginBottom: 6,
                }}>{m.emoji}</div>
                <div style={{ fontFamily: 'Nunito', fontSize: 9.5, color: theme.plumLight, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>{m.date}</div>
                <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plum, fontWeight: 800, lineHeight: 1.2, marginTop: 2 }}>{m.title}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {recentMemories.length === 0 && <div style={{ height: 'calc(120px + var(--bf-safe-bottom, 0px))' }}/>}
    </div>
  );
}


function WeekItem({ item, onOpen, onToggle, prepTotal, prepPct }) {
  const theme = useTheme();
  const isDone = item.status === 'done';
  const isToday = item.status === 'today';
  const isBig = item.kind === 'big';
  const isBiweekly = item.kind === 'biweekly'||item.kind === 'big';
  const typeColor = isBig ? theme.coral : isBiweekly ? theme.rose : theme.butter;
  return (
    <div onClick={onOpen} style={{
      display: 'flex', alignItems: 'center', gap: 10,
      background: isBiweekly ? theme.rose : theme.card, borderRadius: 18, padding: '10px 12px',
      boxShadow: isToday ? `0 3px 0 ${theme.coralDeep}` : `0 2px 0 ${theme.peach}`,
      border: isToday ? `2px solid ${theme.coral}` : isBig ? `2px solid ${theme.coral}` : '2px solid transparent',
      cursor: 'pointer', opacity: item.status === 'missed' ? 0.55 : 1,
    }}>
      <div style={{
        width: 42, height: 42, borderRadius: 12, flexShrink: 0,
        background: isDone ? theme.sage :  item.kind==='biweekly' ? theme.butter : item.kind=== 'planned'? theme.butter : typeColor,
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        color: isDone ? '#fff' : theme.plum,
      }}>
        <div style={{ fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800, letterSpacing: 0.3 }}>{fmtDayShort[item.date.getDay()].toUpperCase().slice(0,3)}</div>
        <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15, lineHeight: 1 }}>{item.date.getDate()}</div>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
          <div style={{ width: 8, height: 8, borderRadius: 4, background: isDone ? theme.sage : isToday ? theme.coral : typeColor }}/>
          <div style={{ fontFamily: 'Nunito', fontSize: 10, color: theme.plumLight, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.3 }}>
            {kindLabel(item)}
          </div>
        </div>
        <div style={{
          fontFamily: 'Nunito', fontSize: 14, color: theme.plum, fontWeight: 700,
          lineHeight: 1.25, textDecoration: isDone ? 'line-through' : 'none',
          opacity: isDone ? 0.65 : 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {item.idea?.icon} {item.idea?.title || '(idea missing)'}
        </div>
        {prepTotal > 0 && (
          <div style={{ marginTop: 6, height: 5, background: 'rgba(0,0,0,0.06)', borderRadius: 3, overflow: 'hidden' }}>
            <div style={{ width: `${prepPct}%`, height: '100%', background: isDone ? theme.sage : '#caffc5', transition: 'width 0.4s ease' }}/>
          </div>
        )}
      </div>
      <div onClick={(e) => { e.stopPropagation(); onToggle(); }} style={{
        width: 34, height: 34, borderRadius: 17,
        background: isDone ? theme.sage : `${theme.card}aa`,
        border: isDone ? `2px solid ${theme.sage}` : `2px dashed ${theme.plumLight}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, cursor: 'pointer',
      }}>
        {isDone
          ? <svg width="14" height="10" viewBox="0 0 14 10"><path d="M1 5 L5 9 L13 1" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>
          : <Heart size={12} color={theme.plumLight} filled={false}/>}
      </div>
    </div>
  );
}

function WeekSpecial({ evt, done, partnerName, profile, onOpen, title, prepTotal, prepPct }) {
  const theme = useTheme();
  const d = evt.date;
  return (
    <div onClick={onOpen} style={{
      display: 'flex', alignItems: 'center', gap: 10,
      background: theme.card, borderRadius: 18, padding: '10px 12px',
      boxShadow: `0 3px 0 ${theme.rose}aa`,
      border: `2px solid ${theme.rose}`, cursor: 'pointer',
    }}>
      <div style={{
        width: 42, height: 42, borderRadius: 12, flexShrink: 0,
        background: `linear-gradient(135deg, ${theme.butter} 0%, ${theme.rose} 100%)`,
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: theme.plum,
      }}>
        <div style={{ fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800, letterSpacing: 0.3 }}>{fmtDayShort[d.getDay()].toUpperCase().slice(0,3)}</div>
        <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15, lineHeight: 1 }}>{d.getDate()}</div>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
          <div style={{ width: 8, height: 8, borderRadius: 4, background: theme.coral }}/>
          <div style={{ fontFamily: 'Nunito', fontSize: 10, color: theme.coralDeep, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5 }}>
            Special event{evt.daysUntil === 0 ? ' · today' : evt.daysUntil === 1 ? ' · tomorrow' : ''}
          </div>
        </div>
        <div style={{
          fontFamily: 'Nunito', fontSize: 14, color: theme.plum, fontWeight: 800,
          lineHeight: 1.25, textDecoration: done ? 'line-through' : 'none',
          opacity: done ? 0.65 : 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {specialIcon(evt.kind)} {specialLabel(evt, partnerName, profile)}{title ? ` - ${title}` : null}
        </div>
        {prepTotal > 0 && (
          <div style={{ marginTop: 6, height: 5, background: 'rgba(0,0,0,0.06)', borderRadius: 3, overflow: 'hidden' }}>
            <div style={{ width: `${prepPct}%`, height: '100%', background: done ? theme.sage : theme.coral, transition: 'width 0.4s ease' }}/>
          </div>
        )}
      </div>
      <div style={{ fontSize: 18, color: theme.plumLight, flexShrink: 0 }}>›</div>
    </div>
  );
}

function QuickAction({ emoji, label, sub, onClick, primary }) {
  const theme = useTheme();
  return (
    <div onClick={onClick} style={{
      flex: 1, background: primary ? theme.plumBg : theme.card, color: primary ? '#fff' : theme.plum,
      borderRadius: 18, padding: 13, cursor: 'pointer',
      boxShadow: primary ? `0 4px 0 ${theme.inkBg}` : `0 3px 0 ${theme.peach}`,
    }}>
      <div style={{ fontSize: 22, marginBottom: 2 }}>{emoji}</div>
      <div style={{ fontFamily: 'Nunito', fontSize: 14, fontWeight: 800, lineHeight: 1.1 }}>{label}</div>
      <div style={{ fontFamily: 'Nunito', fontSize: 11.5, opacity: 0.7, marginTop: 2 }}>{sub}</div>
    </div>
  );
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

function openItem(go, w) {
  if (w.kind === 'big') go('bigdate');
  else if (w.kind === 'planned') go('planDate', { plannedId: w.id });
  else if (w.kind === 'biweekly') go('biweeklyDetail', { id: w.id });
  else go('smallDetail', { id: w.id });
}
