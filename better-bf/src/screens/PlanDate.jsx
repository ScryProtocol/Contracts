// User-authored planned dates. Form for picking a title, date, optional
// time/place/notes, and an emoji. Lives in state.plannedDates and shows up
// on Home + Calendar alongside scheduled items. Reuses the completions dict
// for done-toggling so streak/journal logic keeps working.

import { useState } from 'react';
import { useTheme } from '../theme.js';
import { dateKey, addDays, fmtDate, fmtDayShort, parseDate } from '../lib/dates.js';
import { generateAIIdeas } from '../lib/ai.js';
import { spotMapsUrl } from '../lib/spots.js';
import { DEFAULT_BUDGET } from '../lib/budget.js';
import {
  Btn, BackBtn, Field, inputStyle, pillStyle,
} from '../components/primitives.jsx';

const EMOJI_PALETTE = ['💘','💐','🌹','🍷','🍽️','🎬','🎶','🚗','🏞️','🌅','🍰','☕','🎁','🛌','🌙','✨'];

export function PlanDate({ state, setState, go, plannedId }) {
  const theme = useTheme();
  const existing = plannedId ? (state.plannedDates || []).find(p => p.id === plannedId) : null;
  const isEdit = !!existing;
  const aiEnabled = state.settings?.aiEnabled !== false;

  const defaultDate = dateKey(addDays(new Date(), 1));
  const [title, setTitle] = useState(existing?.title || '');
  const [date, setDate] = useState(existing?.date || defaultDate);
  const [time, setTime] = useState(existing?.time || '');
  const [place, setPlace] = useState(existing?.place || '');
  const [notes, setNotes] = useState(existing?.notes || '');
  const [icon, setIcon] = useState(existing?.icon || '💘');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState(null);
  const [aiOptions, setAiOptions] = useState([]);
  const [aiPickedId, setAiPickedId] = useState(null);
  const [aiPickedSpot, setAiPickedSpot] = useState(null);
  const [wish, setWish] = useState('');

  const city = (state.profile?.city || '').trim();

  const aiSuggest = async () => {
    setAiLoading(true);
    setAiError(null);
    const { ideas, error } = await generateAIIdeas({
      bio: state.profile?.bio || '',
      profile: state.profile,
      scope: 'biweekly',
      budget: state.settings?.budget || DEFAULT_BUDGET,
      wish: wish.trim(),
    });
    setAiLoading(false);
    if (error) { setAiError(error); return; }
    if (!ideas || ideas.length === 0) { setAiError('No ideas came back — try again.'); return; }
    setAiOptions(ideas);
    setAiPickedId(null);
    setAiPickedSpot(null);
  };

  const pickAiOption = (idea) => {
    setAiPickedId(idea.id);
    setTitle(idea.title);
    setIcon(idea.icon || '✨');
    setNotes(idea.blurb || '');
    const firstSpot = Array.isArray(idea.spots) && idea.spots[0] ? idea.spots[0] : null;
    setAiPickedSpot(firstSpot);
    if (firstSpot) {
      const loc = [firstSpot.name, firstSpot.neighborhood].filter(Boolean).join(' · ');
      setPlace(loc);
    }
  };

  const pickAiSpot = (idea, spot) => {
    setAiPickedId(idea.id);
    setAiPickedSpot(spot);
    setTitle(idea.title);
    setIcon(idea.icon || '✨');
    setNotes(idea.blurb || '');
    const loc = [spot.name, spot.neighborhood].filter(Boolean).join(' · ');
    setPlace(loc);
  };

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
    <div style={{ height: '100%', overflowY: 'auto', position: 'relative' }}>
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

      {aiEnabled && !isEdit && (
        <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{
            background: `linear-gradient(135deg, ${theme.lavender || theme.rose}, ${theme.rose})`,
            borderRadius: 16, padding: '11px 13px',
            color: theme.plum, boxShadow: `0 3px 0 ${theme.peach}`,
          }}>
            <div onClick={aiLoading ? undefined : aiSuggest} style={{
              cursor: aiLoading ? 'default' : 'pointer',
              display: 'flex', alignItems: 'center', gap: 10, opacity: aiLoading ? 0.75 : 1,
            }}>
              <div style={{ fontSize: 20 }}>{aiLoading ? '⏳' : '🪄'}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15, color: theme.plum, lineHeight: 1.15 }}>
                  {aiLoading
                    ? 'Dreaming up 3 dates…'
                    : aiOptions.length > 0 ? 'Shuffle 3 fresh ideas' : 'Suggest a date with AI'}
                </div>
                <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 600, marginTop: 2 }}>
                  {aiOptions.length > 0
                    ? 'Pick one below — spot auto-fills the place'
                    : city
                      ? `3 ideas in ${city} tuned to ${state.profile?.partnerName || 'your partner'}`
                      : `3 ideas tuned to ${state.profile?.partnerName || 'your partner'} — set a city in Settings for real venues`}
                </div>
              </div>
              {!aiLoading && <div style={{ color: theme.coralDeep, fontFamily: 'Nunito', fontWeight: 900, fontSize: 16 }}>{aiOptions.length > 0 ? '↻' : '→'}</div>}
            </div>
            <input
              value={wish}
              onChange={e => setWish(e.target.value)}
              placeholder="What do you want? (optional — e.g. cozy bookshop, sushi, hike)"
              style={{
                ...inputStyle, marginTop: 10, fontSize: 13,
                background: 'rgba(255,255,255,0.75)', padding: '10px 12px',
              }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !aiLoading) { e.preventDefault(); aiSuggest(); } }}
            />
          </div>
          {aiError && (
            <div style={{
              marginTop: 8, padding: '8px 12px', borderRadius: 12,
              background: '#FCE2DA', color: '#C55',
              fontFamily: 'Nunito', fontSize: 12, fontWeight: 600, lineHeight: 1.4,
            }}>{aiError}</div>
          )}
          {aiOptions.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
              {aiOptions.map(idea => {
                const active = idea.id === aiPickedId;
                const spots = Array.isArray(idea.spots) ? idea.spots : [];
                return (
                  <div key={idea.id} onClick={() => pickAiOption(idea)} style={{
                    background: active ? `linear-gradient(135deg, ${theme.peach}, ${theme.rose}55)` : theme.card,
                    borderRadius: 18, padding: 12, cursor: 'pointer',
                    boxShadow: active ? `0 3px 0 ${theme.coralDeep}` : `0 2px 0 ${theme.peach}`,
                    border: active ? `2px solid ${theme.coral}` : '2px solid transparent',
                    display: 'flex', gap: 10, alignItems: 'flex-start',
                  }}>
                    <div style={{
                      width: 44, height: 44, flexShrink: 0,
                      background: theme.cream, borderRadius: 13,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22,
                    }}>{idea.icon || '✨'}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15.5, color: theme.plum, lineHeight: 1.2 }}>
                        {idea.title}
                      </div>
                      {idea.blurb && (
                        <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, lineHeight: 1.4, margin: '3px 0 6px' }}>
                          {idea.blurb}
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        <div style={{ ...pillStyle, background: theme.card, color: theme.plumLight }}>⏱ {idea.duration}</div>
                        <div style={{ ...pillStyle, background: theme.card, color: theme.plumLight }}>💰 {idea.cost}</div>
                        {idea.tags?.slice(0, 2).map(t => (
                          <div key={t} style={{ ...pillStyle, background: theme.cream, color: theme.coralDeep }}>#{t}</div>
                        ))}
                      </div>
                      {active && spots.length > 0 && (
                        <div style={{ marginTop: 10 }} onClick={e => e.stopPropagation()}>
                          <div style={{ fontFamily: 'Nunito', fontSize: 10, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 }}>
                            📍 Pick a spot · {spots.length}
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {spots.map((s, i) => {
                              const on = aiPickedSpot?.name === s.name;
                              const mapsUrl = spotMapsUrl(s, city);
                              return (
                                <div key={`${s.name}_${i}`} onClick={() => pickAiSpot(idea, s)} style={{
                                  background: on ? theme.coral : 'rgba(255,255,255,0.65)',
                                  color: on ? '#fff' : theme.plum,
                                  borderRadius: 12, padding: '8px 10px', cursor: 'pointer',
                                  border: on ? `2px solid ${theme.coralDeep}` : '2px solid transparent',
                                  display: 'flex', gap: 8, alignItems: 'flex-start',
                                }}>
                                  <div style={{ fontSize: 14, lineHeight: 1.1, marginTop: 1 }}>{on ? '📌' : '📍'}</div>
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontFamily: 'Nunito', fontSize: 12.5, fontWeight: 800, lineHeight: 1.2 }}>
                                      {s.name}
                                      {s.neighborhood && (
                                        <span style={{ fontWeight: 600, opacity: on ? 0.85 : 0.7 }}> · {s.neighborhood}</span>
                                      )}
                                    </div>
                                    {s.why && (
                                      <div style={{ fontFamily: 'Nunito', fontSize: 11, fontWeight: 600, lineHeight: 1.35, marginTop: 2, opacity: on ? 0.92 : 0.78 }}>
                                        {s.why}
                                      </div>
                                    )}
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
                                      {s.url && (
                                        <a href={s.url} target="_blank" rel="noopener noreferrer"
                                          onClick={e => e.stopPropagation()}
                                          style={{
                                            fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800,
                                            color: on ? '#fff' : theme.coralDeep,
                                            textDecoration: 'underline', textUnderlineOffset: 2,
                                          }}>Open site ↗</a>
                                      )}
                                      {mapsUrl && (
                                        <a href={mapsUrl} target="_blank" rel="noopener noreferrer"
                                          onClick={e => e.stopPropagation()}
                                          style={{
                                            fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800,
                                            color: on ? '#fff' : theme.coralDeep,
                                            textDecoration: 'underline', textUnderlineOffset: 2,
                                          }}>Open in Maps ↗</a>
                                      )}
                                    </div>
                                  </div>
                                  {on && <div style={{ fontSize: 12, fontWeight: 900 }}>✓</div>}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                    {active && <div style={{ fontSize: 14, color: theme.coralDeep, fontWeight: 900 }}>✓</div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ background: theme.card, borderRadius: 22, padding: 16, boxShadow: `0 3px 0 ${theme.peach}` }}>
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
              <div key={e} onClick={() => setIcon(e)} style={{
                width: 32, height: 32, borderRadius: 10, cursor: 'pointer',
                background: icon === e ? theme.coral : theme.cream,
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
                border: icon === e ? `2px solid ${theme.coralDeep}` : '2px solid transparent',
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
            background: theme.card, borderRadius: 18, padding: '10px 12px',
            boxShadow: `0 2px 0 ${theme.peach}`,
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
