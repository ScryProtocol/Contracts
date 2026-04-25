// User-authored planned dates. Form for picking a title, date, optional
// time/place/notes, and an emoji. Lives in state.plannedDates and shows up
// on Home + Calendar alongside scheduled items. Reuses the completions dict
// for done-toggling so streak/journal logic keeps working.

import { useState } from 'react';
import { useTheme } from '../theme.js';
import { dateKey, addDays, fmtDate, fmtDayShort, parseDate } from '../lib/dates.js';
import {
  Blob, Btn, BackBtn, Field, inputStyle,
} from '../components/primitives.jsx';

const EMOJI_PALETTE = ['💘','💐','🌹','🍷','🍽️','🎬','🎶','🚗','🏞️','🌅','🍰','☕','🎁','🛌','🌙','✨'];

export function PlanDate({ state, setState, go, plannedId }) {
  const theme = useTheme();
  const existing = plannedId ? (state.plannedDates || []).find(p => p.id === plannedId) : null;
  const isEdit = !!existing;

  const defaultDate = dateKey(addDays(new Date(), 1));
  const [title, setTitle] = useState(existing?.title || '');
  const [date, setDate] = useState(existing?.date || defaultDate);
  const [time, setTime] = useState(existing?.time || '');
  const [place, setPlace] = useState(existing?.place || '');
  const [notes, setNotes] = useState(existing?.notes || '');
  const [icon, setIcon] = useState(existing?.icon || '💘');

  const done = existing ? !!state.completions[existing.id]?.done : false;
  const d = parseDate(date);

  const now = new Date(); now.setHours(0, 0, 0, 0);
  const todayKey = dateKey(now);
  const tomorrowKey = dateKey(addDays(now, 1));
  const relativeLabel = date === todayKey ? 'Today'
    : date === tomorrowKey ? 'Tomorrow'
    : `${fmtDayShort[d.getDay()]} ${fmtDate(d)}`;

  const save = () => {
    if (!title.trim()) return;
    const planned = {
      id: existing?.id || `pd_${Date.now()}`,
      title: title.trim(),
      date,
      time: time.trim(),
      place: place.trim(),
      notes: notes.trim(),
      icon: icon || '💘',
    };
    setState(prev => {
      const list = prev.plannedDates || [];
      const next = existing
        ? list.map(p => (p.id === planned.id ? planned : p))
        : [...list, planned];
      return { ...prev, plannedDates: next };
    });
    go('home');
  };

  const remove = () => {
    if (!existing) return;
    if (!confirm(`Delete "${existing.title}"?`)) return;
    setState(prev => {
      const c = { ...prev.completions };
      delete c[existing.id];
      return {
        ...prev,
        plannedDates: (prev.plannedDates || []).filter(p => p.id !== existing.id),
        completions: c,
      };
    });
    go('home');
  };

  const toggleDone = () => {
    if (!existing) return;
    setState(prev => {
      const c = { ...prev.completions };
      if (c[existing.id]?.done) {
        delete c[existing.id];
        return { ...prev, completions: c };
      }
      return {
        ...prev,
        completions: { ...prev.completions, [existing.id]: { done: true, completedAt: Date.now() } },
        memories: [
          ...prev.memories,
          {
            id: `mem_${Date.now()}`,
            date: fmtDate(new Date()),
            title: existing.title,
            type: 'planned',
            note: existing.notes || '',
            emoji: existing.icon || '💘',
          },
        ],
      };
    });
  };

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: theme.cream, position: 'relative' }}>
      <Blob color={theme.rose} size={220} style={{ position: 'absolute', top: -80, right: -70, opacity: 0.35 }}/>
      <Blob color={theme.butter} size={160} style={{ position: 'absolute', top: 320, left: -60, opacity: 0.3 }}/>

      <div style={{ padding: '28px 18px 0', display: 'flex', alignItems: 'center', gap: 10, position: 'relative', zIndex: 2 }}>
        <BackBtn onClick={() => go('home')}/>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.coral, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8 }}>
            {isEdit ? `${relativeLabel}${time ? ` · ${time}` : ''}` : `New · ${relativeLabel}`}
          </div>
          <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 24, color: theme.plum, margin: 0, lineHeight: 1.1 }}>
            {isEdit ? 'Your ' : 'Plan a '}
            <span style={{ fontStyle: 'italic', color: theme.coral }}>date</span>
          </h1>
        </div>
      </div>

      <div style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{
          background: theme.card, borderRadius: 22, padding: 16,
          boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.md}`,
          border: `1px solid ${theme.sand}66`,
        }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input
              value={icon}
              onChange={e => setIcon(e.target.value.slice(0, 2))}
              style={{ ...inputStyle, width: 64, flex: 'none', textAlign: 'center', fontSize: 22 }}
            />
            <input
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="What are you planning?"
              style={inputStyle}
              autoFocus={!isEdit}
            />
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
            {EMOJI_PALETTE.map(e => (
              <div key={e} onClick={() => setIcon(e)} className="bf-press" style={{
                width: 34, height: 34, borderRadius: 11, cursor: 'pointer',
                background: icon === e
                  ? `linear-gradient(180deg, ${theme.coral}, ${theme.coralDeep})`
                  : theme.cream,
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
                border: icon === e ? 'none' : `1px solid ${theme.sand}66`,
                boxShadow: icon === e
                  ? `0 1px 0 rgba(255,255,255,0.3) inset, 0 4px 10px ${theme.coralDeep}40`
                  : '0 1px 0 rgba(255,255,255,0.5) inset',
                transition: 'background 0.2s',
              }}>{e}</div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <Field label="Date" flex>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} style={inputStyle}/>
            </Field>
            <Field label="Time">
              <input type="time" value={time} onChange={e => setTime(e.target.value)} style={{ ...inputStyle, width: 130 }}/>
            </Field>
          </div>

          <div style={{ marginBottom: 12 }}>
            <Field label="Place">
              <input value={place} onChange={e => setPlace(e.target.value)} placeholder="Where?" style={inputStyle}/>
            </Field>
          </div>

          <Field label="Notes">
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Reservation details, outfit idea, what to bring…"
              style={{ ...inputStyle, minHeight: 80, resize: 'none' }}
            />
          </Field>
        </div>
      </div>

      {isEdit && (
        <div style={{ padding: '12px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{
            background: theme.card, borderRadius: 18, padding: '11px 13px',
            boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
            border: `1px solid ${theme.sand}66`,
            display: 'flex', gap: 10, alignItems: 'center',
          }}>
            <div style={{ fontSize: 24 }}>{done ? '✓' : '💭'}</div>
            <div style={{ flex: 1, fontFamily: 'Nunito', fontSize: 13, color: theme.plum, fontWeight: 700, lineHeight: 1.3 }}>
              {done ? 'Marked as done — saved to your journal.' : 'Mark as done when the date happens.'}
            </div>
            <Btn size="sm" onClick={toggleDone}>{done ? '↺ Undo' : '✓ Done'}</Btn>
          </div>
        </div>
      )}

      <div style={{ padding: '18px 18px calc(40px + var(--bf-safe-bottom, 0px))', display: 'flex', gap: 10, position: 'relative', zIndex: 2 }}>
        {isEdit && (
          <Btn variant="secondary" style={{ flex: 1 }} onClick={remove}>🗑 Delete</Btn>
        )}
        <Btn style={{ flex: isEdit ? 1.3 : 1, width: isEdit ? undefined : '100%' }}
          onClick={save} disabled={!title.trim()}>
          {isEdit ? 'Save changes' : 'Save date 💘'}
        </Btn>
      </div>
    </div>
  );
}
