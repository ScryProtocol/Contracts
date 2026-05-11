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
import { getGlass, kicker, tileGradient } from '../lib/aurora.jsx';

const EMOJI_PALETTE = ['💘','💐','🌹','🍷','🍽️','🎬','🎶','🚗','🏞️','🌅','🍰','☕','🎁','🛌','🌙','✨'];

const normChecklist = (raw) => {
  if (!Array.isArray(raw)) return [];
  return raw.map(c => typeof c === 'string'
    ? { label: c, done: false }
    : { label: String(c?.label || ''), done: !!c?.done });
};

const linksFromSpot = (spot, city) => {
  if (!spot) return [];
  const out = [];
  if (spot.url) out.push({ label: `${spot.name} site`, url: spot.url });
  const mu = spotMapsUrl(spot, city);
  if (mu) out.push({ label: `${spot.name} on Maps`, url: mu });
  return out;
};

export function PlanDate({ state, setState, go, plannedId }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const fieldStyle = {
    ...inputStyle,
    background: 'rgba(255,255,255,0.55)',
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
    border: '1px solid rgba(255,255,255,0.7)',
    color: theme.plum,
  };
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
  const [checklist, setChecklist] = useState(normChecklist(existing?.checklist));
  const [newCheck, setNewCheck] = useState('');
  const [links, setLinks] = useState(Array.isArray(existing?.links) ? existing.links : []);
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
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

  const applyIdea = (idea, spot) => {
    setAiPickedId(idea.id);
    setAiPickedSpot(spot || null);
    setTitle(idea.title);
    setIcon(idea.icon || '✨');
    setNotes(idea.blurb || '');
    setChecklist(normChecklist(idea.checklist));
    setLinks(linksFromSpot(spot, city));
    if (spot) {
      const loc = [spot.name, spot.neighborhood].filter(Boolean).join(' · ');
      setPlace(loc);
    }
  };

  const pickAiOption = (idea) => {
    const firstSpot = Array.isArray(idea.spots) && idea.spots[0] ? idea.spots[0] : null;
    applyIdea(idea, firstSpot);
  };

  const pickAiSpot = (idea, spot) => applyIdea(idea, spot);

  const addCheck = () => {
    const label = newCheck.trim();
    if (!label) return;
    setChecklist(prev => [...prev, { label, done: false }]);
    setNewCheck('');
  };
  const toggleCheck = (i) => setChecklist(prev => prev.map((c, j) => j === i ? { ...c, done: !c.done } : c));
  const removeCheck = (i) => setChecklist(prev => prev.filter((_, j) => j !== i));

  const addLink = () => {
    const url = newLinkUrl.trim();
    if (!url) return;
    const label = newLinkLabel.trim() || url.replace(/^https?:\/\//, '').slice(0, 40);
    setLinks(prev => [...prev, { label, url }]);
    setNewLinkLabel('');
    setNewLinkUrl('');
  };
  const removeLink = (i) => setLinks(prev => prev.filter((_, j) => j !== i));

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
      checklist: checklist.filter(c => c.label.trim()).map(c => ({ label: c.label.trim(), done: !!c.done })),
      links: links.filter(l => l.url?.trim()).map(l => ({ label: (l.label || '').trim(), url: l.url.trim() })),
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
      <div className="bf-rise" style={{ padding: '28px 18px 0', display: 'flex', alignItems: 'center', gap: 10, position: 'relative', zIndex: 2 }}>
        <BackBtn onClick={() => go('home')}/>
        <div style={{ flex: 1 }}>
          <div style={kicker(theme)}>
            {isEdit ? `${relativeLabel}${time ? ` · ${time}` : ''}` : `New · ${relativeLabel}`}
          </div>
          <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 24, color: theme.plum, margin: '4px 0 0', lineHeight: 1.1 }}>
            {isEdit ? 'Your ' : 'Plan a '}
            <span style={{
              fontStyle: 'italic',
              backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
              WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
            }}>date</span>
          </h1>
        </div>
      </div>

      {aiEnabled && !isEdit && (
        <div className="bf-rise-1" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ ...glass, padding: '12px 14px', border: `1.5px dashed ${theme.coral}80` }}>
            <div onClick={aiLoading ? undefined : aiSuggest} style={{
              cursor: aiLoading ? 'default' : 'pointer',
              display: 'flex', alignItems: 'center', gap: 10, opacity: aiLoading ? 0.75 : 1,
            }}>
              <div style={{
                width: 38, height: 38, borderRadius: 12, flexShrink: 0,
                background: tileGradient(theme, 'special'),
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 20, color: '#fff',
                boxShadow: `0 8px 18px -8px ${theme.coral}aa`,
              }}>{aiLoading ? '⏳' : '🪄'}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15, color: theme.plum, lineHeight: 1.15 }}>
                  {aiLoading
                    ? 'Dreaming up 3 dates…'
                    : aiOptions.length > 0 ? 'Shuffle 3 fresh ideas' : <>Suggest a <span style={{
                        fontStyle: 'italic',
                        backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
                        WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
                      }}>date</span> with AI</>}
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
              style={{ ...fieldStyle, marginTop: 10, fontSize: 13, padding: '10px 12px' }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !aiLoading) { e.preventDefault(); aiSuggest(); } }}
            />
          </div>
          {aiError && (
            <div style={{
              marginTop: 8, padding: '8px 12px', borderRadius: 12,
              background: 'rgba(252, 226, 218, 0.85)',
              backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
              color: '#C55',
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
                    ...glass,
                    padding: 12, cursor: 'pointer',
                    border: active ? `1.5px solid ${theme.coral}` : '1px solid rgba(255,255,255,0.6)',
                    boxShadow: active
                      ? `0 18px 38px -16px ${theme.coral}88, inset 0 1px 0 rgba(255,255,255,0.7)`
                      : '0 8px 24px -12px rgba(60,40,90,0.18), inset 0 1px 0 rgba(255,255,255,0.65)',
                    display: 'flex', gap: 10, alignItems: 'flex-start',
                  }}>
                    <div style={{
                      width: 44, height: 44, flexShrink: 0,
                      background: tileGradient(theme, 'biweekly'), borderRadius: 13,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22,
                      color: '#fff',
                      boxShadow: `0 10px 22px -10px ${theme.coral}88`,
                    }}>{idea.icon || '✨'}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15.5, color: theme.plum, lineHeight: 1.2 }}>
                        {idea.title}
                      </div>
                      {idea.blurb && (
                        <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, lineHeight: 1.4, margin: '3px 0 6px', fontWeight: 600 }}>
                          {idea.blurb}
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        <div style={{ ...pillStyle, background: 'rgba(255,255,255,0.65)', backdropFilter: 'blur(8px)', color: theme.plumLight, border: '1px solid rgba(255,255,255,0.7)' }}>⏱ {idea.duration}</div>
                        <div style={{ ...pillStyle, background: 'rgba(255,255,255,0.65)', backdropFilter: 'blur(8px)', color: theme.plumLight, border: '1px solid rgba(255,255,255,0.7)' }}>💰 {idea.cost}</div>
                        {idea.tags?.slice(0, 2).map(t => (
                          <div key={t} style={{ ...pillStyle, background: `${theme.coral}22`, color: theme.coralDeep }}>#{t}</div>
                        ))}
                      </div>
                      {active && spots.length > 0 && (
                        <div style={{ marginTop: 10 }} onClick={e => e.stopPropagation()}>
                          <div style={kicker(theme)}>
                            📍 Pick a spot · {spots.length}
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                            {spots.map((s, i) => {
                              const on = aiPickedSpot?.name === s.name;
                              const mapsUrl = spotMapsUrl(s, city);
                              return (
                                <div key={`${s.name}_${i}`} onClick={() => pickAiSpot(idea, s)} style={{
                                  background: on
                                    ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
                                    : 'rgba(255,255,255,0.55)',
                                  backdropFilter: on ? 'none' : 'blur(8px)',
                                  WebkitBackdropFilter: on ? 'none' : 'blur(8px)',
                                  color: on ? '#fff' : theme.plum,
                                  borderRadius: 12, padding: '8px 10px', cursor: 'pointer',
                                  border: on ? 'none' : '1px solid rgba(255,255,255,0.6)',
                                  boxShadow: on ? `0 8px 18px -8px ${theme.coral}aa` : 'none',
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

      <div className="bf-rise-2" style={{ padding: '18px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 16 }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input
              value={icon}
              onChange={e => setIcon(e.target.value.slice(0, 2))}
              style={{ ...fieldStyle, width: 64, flex: 'none', textAlign: 'center', fontSize: 22 }}
            />
            <input
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="What are you planning?"
              style={fieldStyle}
              autoFocus={!isEdit}
            />
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
            {EMOJI_PALETTE.map(e => {
              const on = icon === e;
              return (
                <div key={e} onClick={() => setIcon(e)} style={{
                  width: 32, height: 32, borderRadius: 10, cursor: 'pointer',
                  background: on
                    ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
                    : 'rgba(255,255,255,0.55)',
                  backdropFilter: on ? 'none' : 'blur(8px)',
                  WebkitBackdropFilter: on ? 'none' : 'blur(8px)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
                  border: on ? 'none' : '1px solid rgba(255,255,255,0.6)',
                  boxShadow: on ? `0 6px 14px -6px ${theme.coral}aa` : 'none',
                }}>{e}</div>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <Field label="Date" flex>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} style={fieldStyle}/>
            </Field>
            <Field label="Time">
              <input type="time" value={time} onChange={e => setTime(e.target.value)} style={{ ...fieldStyle, width: 130 }}/>
            </Field>
          </div>

          <div style={{ marginBottom: 12 }}>
            <Field label="Place">
              <input value={place} onChange={e => setPlace(e.target.value)} placeholder="Where?" style={fieldStyle}/>
            </Field>
          </div>

          <Field label="Notes">
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Reservation details, outfit idea, what to bring…"
              style={{ ...fieldStyle, minHeight: 80, resize: 'none' }}
            />
          </Field>
        </div>
      </div>

      <div className="bf-rise-3" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum }}>
              Prep <span style={{
                fontStyle: 'italic',
                backgroundImage: `linear-gradient(110deg, ${theme.coral}, ${theme.coralDeep})`,
                WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
              }}>checklist</span>
            </div>
            <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 800 }}>
              {checklist.filter(c => c.done).length}/{checklist.length}
            </div>
          </div>
          {checklist.length > 0 && (
            <div style={{
              background: 'rgba(255,255,255,0.45)',
              backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
              border: '1px solid rgba(255,255,255,0.55)',
              borderRadius: 14, padding: 4, marginBottom: 10,
            }}>
              {checklist.map((c, i) => (
                <div key={i} style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px',
                  borderBottom: i < checklist.length - 1 ? `1px dashed ${theme.coral}40` : 'none',
                }}>
                  <div onClick={() => toggleCheck(i)} style={{
                    width: 20, height: 20, borderRadius: 8, cursor: 'pointer', flexShrink: 0,
                    background: c.done
                      ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
                      : 'rgba(255,255,255,0.6)',
                    border: c.done ? 'none' : `1.5px solid ${theme.plumLight}80`,
                    boxShadow: c.done ? `0 4px 10px -4px ${theme.coral}aa` : 'none',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    {c.done && <svg width="10" height="8" viewBox="0 0 12 9"><path d="M1 4 L4 7 L11 1" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                  </div>
                  <input
                    value={c.label}
                    onChange={e => setChecklist(prev => prev.map((p, j) => j === i ? { ...p, label: e.target.value } : p))}
                    style={{
                      flex: 1, background: 'transparent', border: 'none', outline: 'none',
                      fontFamily: 'Nunito', fontSize: 13.5, color: theme.plum, fontWeight: 600,
                      textDecoration: c.done ? 'line-through' : 'none', opacity: c.done ? 0.55 : 1,
                    }}
                  />
                  <div onClick={() => removeCheck(i)} style={{
                    cursor: 'pointer', color: theme.plumLight, fontSize: 16, fontWeight: 800, padding: '0 4px',
                  }}>×</div>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              value={newCheck}
              onChange={e => setNewCheck(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCheck(); } }}
              placeholder="Add a prep step…"
              style={{ ...fieldStyle, fontSize: 13 }}
            />
            <Btn size="sm" variant="secondary" onClick={addCheck} disabled={!newCheck.trim()}>+ Add</Btn>
          </div>
        </div>
      </div>

      <div className="bf-rise-4" style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 16 }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, marginBottom: 8 }}>Links</div>
          {links.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
              {links.map((l, i) => (
                <div key={i} style={{
                  background: 'rgba(255,255,255,0.55)',
                  backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
                  border: '1px solid rgba(255,255,255,0.6)',
                  borderRadius: 12, padding: '8px 10px',
                  display: 'flex', gap: 8, alignItems: 'center',
                }}>
                  <div style={{ fontSize: 14 }}>🔗</div>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" style={{
                    flex: 1, minWidth: 0, fontFamily: 'Nunito', fontSize: 12.5, fontWeight: 800,
                    color: theme.coralDeep, textDecoration: 'underline', textUnderlineOffset: 2,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>{l.label || l.url}</a>
                  <div onClick={() => removeLink(i)} style={{
                    cursor: 'pointer', color: theme.plumLight, fontSize: 16, fontWeight: 800, padding: '0 4px',
                  }}>×</div>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <input
              value={newLinkLabel}
              onChange={e => setNewLinkLabel(e.target.value)}
              placeholder="Label (optional)"
              style={{ ...fieldStyle, flex: 1, minWidth: 100, fontSize: 13 }}
            />
            <input
              value={newLinkUrl}
              onChange={e => setNewLinkUrl(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }}
              placeholder="https://…"
              style={{ ...fieldStyle, flex: 2, minWidth: 140, fontSize: 13 }}
            />
            <Btn size="sm" variant="secondary" onClick={addLink} disabled={!newLinkUrl.trim()}>+ Add</Btn>
          </div>
        </div>
      </div>

      {isEdit && (
        <div style={{ padding: '12px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{
            ...glass, padding: '10px 12px',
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
