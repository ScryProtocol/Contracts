// Home: hero countdown blob, today's sweet thing, the week ahead,
// specials radar, planned dates, quick actions.
import React, { useMemo, useState } from 'react';
import { useApp, Momo, Ring, Sheet, useBurst, niceDay, Spacer, Tag } from '../ui.jsx';
import { KIND } from '../theme.js';
import { allScheduleItems, isDone, todayKey, completePatch } from '../lib/items.js';
import { parseDate, MS_DAY, fmtDate } from '../lib/dates.js';
import { getUpcomingSpecials, specialLabel } from '../lib/specials.js';
import { generateSchedule } from '../lib/schedule.js';
import { computeStreakWeeks, computePoints, getLevel } from '../lib/streaks.js';
import { pronouns } from '../lib/pronouns.js';

export default function Home() {
  const { state, set, nav } = useApp();
  const [burst, fire] = useBurst();
  const [regenOpen, setRegenOpen] = useState(false);

  const p = state.profile;
  const pr = pronouns(p);
  const tk = todayKey();
  const items = useMemo(() => allScheduleItems(state), [state.schedule, state.customIdeas]);

  const daysOut = dk => Math.round((parseDate(dk) - parseDate(tk)) / MS_DAY);

  const todays = items.filter(x => x.item.date === tk && !isDone(state, x.item.id));
  const week = items
    .filter(x => { const d = daysOut(x.item.date); return d > 0 && d <= 7 && !isDone(state, x.item.id); })
    .sort((a, b) => a.item.date.localeCompare(b.item.date))
    .slice(0, 5);

  // hero = nearest upcoming big or biweekly
  const hero = items
    .filter(x => x.kind !== 'small' && daysOut(x.item.date) >= 0 && !isDone(state, x.item.id))
    .sort((a, b) => a.item.date.localeCompare(b.item.date))[0];

  const specials = getUpcomingSpecials(p).filter(e => e.daysUntil <= 45);
  const planned = state.plannedDates
    .filter(d => d.date >= tk)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 3);

  const weeks = computeStreakWeeks(state);
  const pts = computePoints(state);
  const lvl = getLevel(pts);

  const doneSmall = x => {
    set(s => completePatch(s, { id: x.item.id, date: x.item.date, title: x.idea.title, icon: x.idea.icon, kind: x.kind }));
    fire();
  };

  const regen = () => {
    const schedule = generateSchedule(p, state.customIdeas, new Date(), state.blacklist, state.settings.budget, state.settings.smallCadence, state.favorites, state.settings.dateFreq);
    set({ schedule });
    setRegenOpen(false);
    fire(['🍳', '✨', '📅', '💖']);
  };

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'morning' : hour < 18 ? 'hiya' : 'evening';

  return (
    <div className="scroll stagger">
      {burst}

      {/* header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ flex: 1 }}>
          <div className="k">{greet}, {p.userName || pr.user} 🍡</div>
          <div className="display" style={{ fontSize: 27, lineHeight: 1.15 }}>
            make {p.partnerName || `your ${pr.partner}`}'s day
          </div>
        </div>
        <div className="squish" onClick={() => nav('streaks')}>
          <Ring size={62} stroke={8} pct={lvl.pct}>
            <span style={{ fontSize: 19 }}>{lvl.lvl.emoji}</span>
          </Ring>
        </div>
      </div>

      <Spacer h={18} />

      {/* hero blob */}
      {hero ? (
        <div className="heroBlob squish" style={{ padding: '30px 26px', textAlign: 'center' }} onClick={() => nav('detail', { itemId: hero.item.id })}>
          <div style={{ fontSize: 38 }}>{hero.idea.icon}</div>
          <div className="display" style={{ fontSize: 22, margin: '6px 0 2px', textShadow: '0 2px 8px rgba(110,20,80,.25)' }}>{hero.idea.title}</div>
          <div style={{ fontWeight: 700, fontSize: 14, opacity: .95 }}>
            {KIND[hero.kind].emoji} {KIND[hero.kind].label} · {niceDay(hero.item.date)}
          </div>
          <div className="display" style={{ marginTop: 12, fontSize: 15, background: 'rgba(255,255,255,.28)', display: 'inline-block', padding: '7px 16px', borderRadius: 99, boxShadow: 'inset 0 1.5px 1px rgba(255,255,255,.4)' }}>
            {daysOut(hero.item.date) === 0 ? "it's today!! 🎉" : `${daysOut(hero.item.date)} days to prep`}
          </div>
        </div>
      ) : (
        <div className="mochi" style={{ textAlign: 'center', padding: 26 }}>
          <Momo size={88} />
          <div className="display" style={{ fontSize: 19, marginTop: 6 }}>no plan cooking yet</div>
          <div className="sub" style={{ margin: '4px 0 14px' }}>let Momo whip up a fresh month of dates + little gestures</div>
          <button className="btn" onClick={regen}>cook this month 🍳</button>
        </div>
      )}

      <Spacer h={16} />

      {/* today */}
      {todays.length > 0 && (
        <>
          <div className="k" style={{ marginBottom: 9 }}>today's sweet thing</div>
          {todays.map(x => (
            <div key={x.item.id} className="mochi tint" style={{ '--tint': KIND[x.kind].soft, display: 'flex', alignItems: 'center', gap: 13, marginBottom: 10, padding: 15 }}>
              <span className="wiggle" style={{ fontSize: 30 }}>{x.idea.icon}</span>
              <div style={{ flex: 1 }} className="squish" onClick={() => nav('detail', { itemId: x.item.id })}>
                <div className="display" style={{ fontSize: 15.5, lineHeight: 1.2 }}>{x.idea.title}</div>
                <div className="sub" style={{ fontSize: 12.5 }}>{x.idea.blurb}</div>
              </div>
              <button className="btn mini" style={{ flex: 'none' }} onClick={() => doneSmall(x)}>did it ✓</button>
            </div>
          ))}
        </>
      )}

      {/* the week */}
      {week.length > 0 && (
        <>
          <Spacer h={8} />
          <div className="k" style={{ marginBottom: 9 }}>coming up</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {week.map(x => (
              <div key={x.item.id} className="row" onClick={() => nav('detail', { itemId: x.item.id })}>
                <div className="emo" style={{ '--emo-bg': KIND[x.kind].soft }}>{x.idea.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: 14.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.idea.title}</div>
                  <div className="sub" style={{ fontSize: 12 }}>{KIND[x.kind].emoji} {niceDay(x.item.date)}</div>
                </div>
                <span style={{ color: 'var(--ink-faint)' }}>›</span>
              </div>
            ))}
          </div>
        </>
      )}

      {/* specials radar */}
      {specials.length > 0 && (
        <>
          <Spacer h={16} />
          <div className="k" style={{ marginBottom: 9 }}>big days radar 🚨</div>
          {specials.map(evt => (
            <div key={evt.id} className="mochi tint squish" style={{ '--tint': KIND.special.soft, display: 'flex', alignItems: 'center', gap: 13, marginBottom: 10, padding: 15 }}
              onClick={() => nav('special', { eventId: evt.id })}>
              <span style={{ fontSize: 28 }}>{evt.kind === 'birthday' ? '🎂' : evt.kind === 'valentines' ? '💘' : '💍'}</span>
              <div style={{ flex: 1 }}>
                <div className="display" style={{ fontSize: 16 }}>{specialLabel(evt, p.partnerName, p)}</div>
                <div className="sub" style={{ fontSize: 12.5 }}>
                  {fmtDate(evt.date)} · {evt.daysUntil === 0 ? 'TODAY!!' : `${evt.daysUntil} days away`}
                  {state.specialPlans[evt.id]?.ideaId ? ' · plan locked 🔒' : ' · no plan yet!'}
                </div>
              </div>
              <Tag bg="#FFEFD6" ink="#B07800">{state.specialPlans[evt.id]?.ideaId ? 'ready' : 'plan it'}</Tag>
            </div>
          ))}
        </>
      )}

      {/* planned dates */}
      {planned.length > 0 && (
        <>
          <Spacer h={16} />
          <div className="k" style={{ marginBottom: 9 }}>your planned dates 📌</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {planned.map(d => (
              <div key={d.id} className="row" onClick={() => nav('detail', { plannedId: d.id })}>
                <div className="emo" style={{ '--emo-bg': KIND.planned.soft }}>{d.icon || '📌'}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 800, fontSize: 14.5 }}>{d.title}</div>
                  <div className="sub" style={{ fontSize: 12 }}>{niceDay(d.date)}{d.time ? ` · ${d.time}` : ''}{d.place ? ` · ${d.place}` : ''}</div>
                </div>
                <span style={{ color: 'var(--ink-faint)' }}>›</span>
              </div>
            ))}
          </div>
        </>
      )}

      <Spacer h={20} />
      <button className="btn soft" onClick={() => nav('plan')}>plan something yourself 📌</button>
      {state.schedule && (
        <button className="btn ghost" onClick={() => setRegenOpen(true)}>shuffle a fresh month 🔄</button>
      )}

      <Sheet open={regenOpen} onClose={() => setRegenOpen(false)}>
        <div style={{ textAlign: 'center', padding: '6px 4px 2px' }}>
          <Momo size={84} mood="excited" />
          <div className="display" style={{ fontSize: 20, margin: '6px 0' }}>cook a fresh month?</div>
          <div className="sub" style={{ marginBottom: 16 }}>
            today's plan gets replaced with a new mix matched to {p.partnerName || pr.obj}'s loves. finished moments stay in memories.
          </div>
          <button className="btn" onClick={regen}>yes, fresh plan 🍳</button>
          <button className="btn ghost" onClick={() => setRegenOpen(false)}>never mind</button>
        </div>
      </Sheet>
    </div>
  );
}
