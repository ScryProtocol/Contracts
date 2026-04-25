// Her profile. Edit likes/dislikes/loves per category, see love languages,
// and access special-event planning (birthday / anniversary) for year-round
// access — the Home countdown card only shows when the date is within 90
// days, so this is the way in for longer-lead planning.

import { useState } from 'react';
import { useTheme } from '../theme.js';
import { PRESETS, LOVE_LANGUAGES, getAllOptions, getRenderGroups } from '../data/presets.js';
import { fmtDate, parseDate } from '../lib/dates.js';
import { getUpcomingSpecials, specialCompletionId, specialLabel } from '../lib/specials.js';
import {
  Blob, Btn, Chip, PartnerAvatar, Heart, MiniBtn, inputStyle,
} from '../components/primitives.jsx';

export function Profile({ state, setState, go }) {
  const theme = useTheme();
  const [active, setActive] = useState('Food');
  const [editing, setEditing] = useState(false);
  const cur = state.profile.categories[active] || { loves: [], likes: [], dislikes: [] };

  const update = (updater) => {
    setState(prev => ({
      ...prev,
      profile: {
        ...prev.profile,
        categories: {
          ...prev.profile.categories,
          [active]: updater(prev.profile.categories[active] || { loves: [], likes: [], dislikes: [] }),
        },
      },
    }));
  };

  const [newItem, setNewItem] = useState('');
  const [newKind, setNewKind] = useState('loves');
  const addItem = () => {
    const t = newItem.trim();
    if (!t) return;
    update(c => {
      const next = JSON.parse(JSON.stringify(c));
      next.loves = next.loves.filter(x => x !== t);
      next.likes = next.likes.filter(x => x !== t);
      next.dislikes = next.dislikes.filter(x => x !== t);
      next[newKind].push(t);
      return next;
    });
    setNewItem('');
  };
  const removeItem = (item, kind) => {
    update(c => ({ ...c, [kind]: c[kind].filter(x => x !== item) }));
  };

  // Tap a preset chip's heart/like/dislike to move it between buckets (or
  // toggle off if the same kind is tapped again).
  const togglePreset = (item, kind) => {
    update(c => {
      const next = JSON.parse(JSON.stringify(c));
      const wasIn = next[kind].includes(item);
      next.loves = next.loves.filter(x => x !== item);
      next.likes = next.likes.filter(x => x !== item);
      next.dislikes = next.dislikes.filter(x => x !== item);
      if (!wasIn) next[kind].push(item);
      return next;
    });
  };

  const allOptions = getAllOptions(active);
  const renderGroups = getRenderGroups(active);
  const customItems = [...cur.loves, ...cur.likes, ...cur.dislikes].filter(i => !allOptions.includes(i));

  const birthdayStr = state.profile.birthday ? fmtDate(parseDate(state.profile.birthday)) : '—';
  const anniversaryStr = state.profile.anniversary ? fmtDate(parseDate(state.profile.anniversary)) : '—';

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: theme.cream, position: 'relative' }}>
      <Blob color={theme.rose} size={240} style={{ position: 'absolute', top: -100, left: -80, opacity: 0.35 }}/>

      <div style={{ padding: '30px 18px 0', position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 14 }}>
        <PartnerAvatar size={72} name={state.profile.partnerName}/>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8 }}>Her profile</div>
          <h1 style={{ fontFamily: '"DM Serif Display", serif', fontWeight: 400, fontSize: 30, color: theme.plum, margin: '2px 0 3px', lineHeight: 1, letterSpacing: '-0.01em' }}>{state.profile.partnerName || '—'}</h1>
          <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, fontWeight: 600 }}>
            🎂 {birthdayStr} · 💞 {anniversaryStr}
          </div>
        </div>
        <div onClick={() => go('onboarding_edit')} className="bf-press" style={{
          width: 38, height: 38, borderRadius: 19, background: theme.card,
          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
          boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
          border: `1px solid ${theme.sand}66`,
        }}>
          <svg width="14" height="14" viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34a.9959.9959 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" fill={theme.plum}/></svg>
        </div>
      </div>

      {/* Bio — the freeform "about her" used for AI-generated ideas */}
      <BioEditor state={state} setState={setState}/>

      {state.profile.loveLanguages?.length > 0 && (
        <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ background: theme.card, borderRadius: 18, padding: 14, boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.md}`, border: `1px solid ${theme.sand}66` }}>
            <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 6 }}>Love languages</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {state.profile.loveLanguages.map(l => {
                const spec = LOVE_LANGUAGES.find(x => x.id === l);
                return <Chip key={l} color={theme.rose} textColor={theme.plum}>{spec?.emoji} {l}</Chip>;
              })}
            </div>
          </div>
        </div>
      )}

      {(() => {
        const upcoming = getUpcomingSpecials(state.profile);
        if (upcoming.length === 0) return null;
        return (
          <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
            <div style={{ background: theme.card, borderRadius: 18, padding: 14, boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.md}`, border: `1px solid ${theme.sand}66` }}>
              <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 }}>Special events</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {upcoming.map(evt => {
                  const plan = state.specialPlans?.[evt.id];
                  const locked = !!plan?.ideaId;
                  const done = !!state.completions?.[specialCompletionId(evt.id)]?.done;
                  const soon = evt.daysUntil <= 30;
                  return (
                    <div key={evt.id} onClick={() => go('specialEvent', { eventId: evt.id, kind: evt.kind })} style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '10px 12px', borderRadius: 14,
                      background: soon ? `${theme.peach}80` : theme.cream,
                      cursor: 'pointer',
                    }}>
                      <div style={{ fontSize: 22 }}>{evt.kind === 'birthday' ? '🎂' : evt.kind === 'valentines' ? '🌹' : '💝'}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontFamily: 'Nunito', fontSize: 13.5, fontWeight: 800, color: theme.plum, lineHeight: 1.2 }}>
                          {specialLabel(evt, state.profile.partnerName)}
                        </div>
                        <div style={{ fontFamily: 'Nunito', fontSize: 11.5, color: theme.plumLight, fontWeight: 600, marginTop: 1 }}>
                          {fmtDate(evt.date)} · {evt.daysUntil === 0 ? 'today' : evt.daysUntil === 1 ? '1 day' : `${evt.daysUntil} days`}
                          {locked && ' · ✓ plan locked'}
                          {done && ' · ✓ done'}
                        </div>
                      </div>
                      <div style={{
                        fontFamily: 'Nunito', fontSize: 11, fontWeight: 800,
                        color: theme.coralDeep,
                        background: theme.card, borderRadius: 999, padding: '5px 10px',
                      }}>
                        {done ? '✓ done' : locked ? 'Open' : 'Plan →'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ display: 'flex', gap: 5, overflowX: 'auto' }}>
          {Object.entries(PRESETS).map(([id, p]) => (
            <div key={id} onClick={() => setActive(id)} className="bf-press" style={{
              padding: '9px 14px', borderRadius: 999,
              background: active === id
                ? `linear-gradient(180deg, ${theme.coral}, ${theme.coralDeep})`
                : theme.card,
              color: active === id ? '#fff' : theme.plum,
              fontFamily: 'Nunito', fontWeight: 800, fontSize: 13,
              cursor: 'pointer', flexShrink: 0, whiteSpace: 'nowrap',
              boxShadow: active === id
                ? `0 1px 0 rgba(255,255,255,0.3) inset, 0 4px 10px ${theme.coralDeep}40`
                : `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
              border: active === id ? 'none' : `1px solid ${theme.sand}66`,
              transition: 'background 0.2s',
            }}>{p.emoji} {id}</div>
          ))}
        </div>
      </div>


      <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ background: theme.card, borderRadius: 18, padding: 14, boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.md}`, border: `1px solid ${theme.sand}66` }}>
          <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 6 }}>Summary — {active}</div>
          <LikesGroup title="Loves" items={cur.loves} emoji="💘" color={theme.coral} onRemove={(i) => removeItem(i, 'loves')}/>
          <LikesGroup title="Likes" items={cur.likes} emoji="👍" color={theme.sage} onRemove={(i) => removeItem(i, 'likes')}/>
          <LikesGroup title="Dislikes" items={cur.dislikes} emoji="🚫" color={theme.plumLight} onRemove={(i) => removeItem(i, 'dislikes')}/>
        </div>
      </div>

      <div style={{ padding: '8px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ background: theme.card, borderRadius: 18, padding: 14, border: `2px dashed ${theme.coral}` }}>
          <div style={{ fontFamily: 'Nunito', fontSize: 12, fontWeight: 800, color: theme.plumLight, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>Add to her {active}</div>
          <input value={newItem} onChange={e => setNewItem(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && addItem()}
            placeholder="e.g. orchids, climbing gym…"
            style={{ ...inputStyle, marginBottom: 8 }}/>
          <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
            {['loves', 'likes', 'dislikes'].map(k => (
              <div key={k} onClick={() => setNewKind(k)} style={{
                flex: 1, padding: '7px 10px', borderRadius: 999, textAlign: 'center',
                background: newKind === k ? theme.coral : theme.peach,
                color: newKind === k ? '#fff' : theme.plum,
                fontFamily: 'Nunito', fontSize: 12, fontWeight: 800, cursor: 'pointer', textTransform: 'capitalize',
              }}>{k}</div>
            ))}
          </div>
          <Btn size="sm" style={{ width: '100%' }} onClick={addItem} disabled={!newItem.trim()}>+ Save</Btn>
        </div>
      </div>

      <div style={{ height: 'calc(120px + var(--bf-safe-bottom, 0px))' }}/>
    </div>
  );
}

function LikesGroup({ title, items, emoji, color, onRemove }) {
  const theme = useTheme();
  if (items.length === 0) {
    return (
      <div style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
          <div style={{ fontSize: 14 }}>{emoji}</div>
          <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7 }}>{title}</div>
          <div style={{ flex: 1, height: 1, background: 'rgba(0,0,0,0.06)' }}/>
        </div>
        <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, fontStyle: 'italic', padding: '6px 0' }}>— none yet —</div>
      </div>
    );
  }
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <div style={{ fontSize: 14 }}>{emoji}</div>
        <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7 }}>{title}</div>
        <div style={{ flex: 1, height: 1, background: 'rgba(0,0,0,0.06)' }}/>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        {items.map(i => (
          <div key={i} style={{
            background: theme.card, borderRadius: 999, padding: '6px 6px 6px 12px',
            fontFamily: 'Nunito', fontSize: 12.5, fontWeight: 700, color: theme.plum,
            border: `1.5px solid ${color}`, opacity: title === 'Dislikes' ? 0.7 : 1,
            display: 'flex', alignItems: 'center', gap: 4,
          }}>
            {i}
            <div onClick={() => onRemove(i)} style={{
              width: 18, height: 18, borderRadius: 9, background: 'rgba(0,0,0,0.05)', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', color: theme.plumLight, fontSize: 13,
            }}>×</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Sub-group of presets (e.g. "Cuisines", "MOBAs & esports"). Each chip shows
// love/like/dislike mini-buttons that toggle the partner's current bucket.
function PresetGroup({ group, current, toggle, theme, isCustomGroup, onRemove }) {
  return (
    <div style={{ marginBottom: 14 }}>
      {group.groupName && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0 8px' }}>
          <span style={{ fontSize: 14 }}>{group.emoji}</span>
          <span style={{ fontFamily: 'Nunito', fontSize: 11, fontWeight: 800, color: theme.plumLight, textTransform: 'uppercase', letterSpacing: 0.7 }}>
            {group.groupName}
          </span>
          <div style={{ flex: 1, height: 1, background: 'rgba(0,0,0,0.06)' }}/>
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {group.options.map(opt => {
          const isLove = current.loves.includes(opt);
          const isLike = current.likes.includes(opt);
          const isDislike = current.dislikes.includes(opt);
          const borderColor = isLove ? theme.coral : isDislike ? theme.plumLight : isLike ? theme.sage : 'transparent';
          return (
            <div key={opt} style={{
              display: 'flex', alignItems: 'center',
              background: theme.card, borderRadius: 999,
              padding: '3px 4px 3px 12px',
              border: `2px solid ${borderColor}`,
            }}>
              <span style={{ fontFamily: 'Nunito', fontWeight: 700, fontSize: 12.5, color: theme.plum, marginRight: 6 }}>
                {opt}
                {isCustomGroup && <span style={{ color: theme.coral, marginLeft: 3 }}>*</span>}
              </span>
              <MiniBtn active={isLove} color={theme.coral} onClick={() => toggle(opt, 'loves')}>
                <Heart size={10} color={isLove ? '#fff' : theme.coral}/>
              </MiniBtn>
              <MiniBtn active={isLike} color={theme.sage} onClick={() => toggle(opt, 'likes')}>
                <span style={{ fontSize: 10, color: isLike ? '#fff' : theme.sage }}>👍</span>
              </MiniBtn>
              <MiniBtn active={isDislike} color={theme.plumLight} onClick={() => toggle(opt, 'dislikes')}>
                <svg width="10" height="10" viewBox="0 0 12 12"><path d="M2 2 L10 10 M10 2 L2 10" stroke={isDislike ? '#fff' : theme.plumLight} strokeWidth="2" strokeLinecap="round"/></svg>
              </MiniBtn>
              {isCustomGroup && onRemove && (
                <div onClick={() => onRemove(opt)} style={{
                  width: 20, height: 20, borderRadius: 10, background: 'transparent', color: theme.plumLight,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', marginLeft: 1, fontSize: 14,
                }}>×</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Collapsible bio editor. Short summary when collapsed, full textarea when
// expanded. Saves on blur (no explicit save button — fewer taps).
function BioEditor({ state, setState }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(state.profile.bio || '');
  const bio = state.profile.bio || '';
  const preview = bio ? (bio.length > 90 ? bio.slice(0, 90) + '…' : bio) : null;

  const save = () => {
    if (draft.trim() === bio.trim()) return;
    setState(prev => ({ ...prev, profile: { ...prev.profile, bio: draft.trim().slice(0, 2000) } }));
  };

  return (
    <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
      <div style={{ background: theme.card, borderRadius: 18, padding: 14, boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.md}`, border: `1px solid ${theme.sand}66` }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8 }}>
            Her bio <span style={{ color: theme.coral }}>· powers AI suggestions</span>
          </div>
          <div onClick={() => setOpen(o => !o)} style={{
            fontFamily: 'Nunito', fontSize: 11, fontWeight: 800, color: theme.coral, cursor: 'pointer',
          }}>
            {open ? 'Close' : bio ? 'Edit' : 'Add'}
          </div>
        </div>
        {!open && (
          preview
            ? <div style={{ fontFamily: '"Caveat", cursive', fontSize: 16, color: theme.plum, lineHeight: 1.3 }}>"{preview}"</div>
            : <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, fontStyle: 'italic' }}>
                No bio yet. Add 2-3 sentences about her and the relationship to get AI-generated idea suggestions.
              </div>
        )}
        {open && (
          <>
            <textarea
              value={draft}
              onChange={e => setDraft(e.target.value.slice(0, 2000))}
              onBlur={save}
              placeholder="How you met, her personality, inside jokes, anything that makes the relationship yours…"
              style={{
                width: '100%', minHeight: 140, resize: 'vertical',
                background: theme.cream, border: 'none', borderRadius: 12,
                padding: 12, outline: 'none', boxSizing: 'border-box',
                fontFamily: 'Nunito, system-ui', fontSize: 13.5, color: theme.plum, fontWeight: 500,
                lineHeight: 1.5, marginTop: 4,
              }}/>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
              <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: draft.length > 1800 ? '#C55' : theme.plumLight, fontWeight: 600 }}>
                {draft.length}/2000 · auto-saves on blur
              </div>
              <div onClick={() => { save(); setOpen(false); }} style={{
                fontFamily: 'Nunito', fontSize: 11, fontWeight: 800, color: theme.coralDeep, cursor: 'pointer',
                padding: '4px 10px', background: theme.peach, borderRadius: 999,
              }}>Done</div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
