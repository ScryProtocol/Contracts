// Partner profile. Edit likes/dislikes/loves per category, see love languages,
// and access special-event planning (birthday / anniversary) for year-round
// access — the Home countdown card only shows when the date is within 90
// days, so this is the way in for longer-lead planning.

import { useState } from 'react';
import { useTheme } from '../theme.js';
import { PRESETS, LOVE_LANGUAGES, getAllOptions, getRenderGroups } from '../data/presets.js';
import { fmtDate, parseDate } from '../lib/dates.js';
import { getUpcomingSpecials, specialCompletionId, specialLabel } from '../lib/specials.js';
import { pronouns } from '../lib/pronouns.js';
import {
  Btn, Chip, PartnerAvatar, Heart, MiniBtn, inputStyle,
} from '../components/primitives.jsx';
import { getGlass, kicker, scribble } from '../lib/aurora.jsx';

export function Profile({ state, setState, go }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const p = pronouns(state.profile);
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
    <div style={{ height: '100%', overflowY: 'auto', position: 'relative' }}>
      <div className="bf-rise" style={{ padding: '30px 20px 0', position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 14 }}>
        <PartnerAvatar size={72} name={state.profile.partnerName}/>
        <div style={{ flex: 1 }}>
          <div style={kicker(theme, theme.coralDeep)}>{p.possCap} profile</div>
          <h1 style={{
            fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600,
            fontSize: 28, color: theme.plum, margin: '4px 0 4px', lineHeight: 1,
          }}><span style={scribble(theme, 28)}>{state.profile.partnerName || '—'}</span></h1>
          <div style={{ fontFamily: 'Quicksand', fontSize: 12.5, color: theme.plumLight, fontWeight: 700 }}>
            🎂 {birthdayStr} · 💞 {anniversaryStr}
          </div>
        </div>
        <div onClick={() => go('settings')} className="bf-press" style={{
          ...glass, width: 38, height: 38, borderRadius: 19, padding: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
        }}>
          ⚙️
        </div>
        <div onClick={() => go('onboarding_edit')} className="bf-press" style={{
          ...glass, width: 38, height: 38, borderRadius: 19, padding: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
        }}>
          <svg width="14" height="14" viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34a.9959.9959 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" fill={theme.plum}/></svg>
        </div>
      </div>

      {/* Bio — the freeform "about partner" used for AI-generated ideas */}
      <div className="bf-rise-1"><BioEditor state={state} setState={setState}/></div>

      {state.profile.loveLanguages?.length > 0 && (
        <div className="bf-rise-2" style={{ padding: '14px 20px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ ...glass, padding: 16 }}>
            <div style={{ ...kicker(theme), marginBottom: 8 }}>Love languages</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {state.profile.loveLanguages.map(l => {
                const spec = LOVE_LANGUAGES.find(x => x.id === l);
                return <Chip key={l} color={`${theme.rose}cc`} textColor={theme.plum}>{spec?.emoji} {l}</Chip>;
              })}
            </div>
          </div>
        </div>
      )}

      {(() => {
        const upcoming = getUpcomingSpecials(state.profile);
        if (upcoming.length === 0) return null;
        return (
          <div className="bf-rise-3" style={{ padding: '14px 20px 0', position: 'relative', zIndex: 2 }}>
            <div style={{ ...glass, padding: 16 }}>
              <div style={{ ...kicker(theme), marginBottom: 10 }}>Special events</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {upcoming.map(evt => {
                  const plan = state.specialPlans?.[evt.id];
                  const locked = !!plan?.ideaId;
                  const done = !!state.completions?.[specialCompletionId(evt.id)]?.done;
                  const soon = evt.daysUntil <= 30;
                  return (
                    <div key={evt.id} onClick={() => go('specialEvent', { eventId: evt.id, kind: evt.kind })} className="bf-press" style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '10px 12px', borderRadius: 14,
                      background: soon
                        ? theme.coral + 'bb'
                        : theme.coral + '50',
                      border: '1px solid var(--bf-edge-soft, rgba(255,255,255,0.5))',
                      cursor: 'pointer',
                    }}>
                      <div style={{ fontSize: 22 }}>{evt.kind === 'birthday' ? '🎂' : evt.kind === 'valentines' ? '🌹' : '💝'}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 16, color: theme.plum, lineHeight: 1.15 }}>
                          {specialLabel(evt, state.profile.partnerName, state.profile)}
                        </div>
                        <div style={{ fontFamily: 'Quicksand', fontSize: 11.5, color: theme.plumLight, fontWeight: 700, marginTop: 2 }}>
                          {fmtDate(evt.date)} · {evt.daysUntil === 0 ? 'today' : evt.daysUntil === 1 ? '1 day' : `${evt.daysUntil} days`}
                          {locked && ' · ✓ plan locked'}
                          {done && ' · ✓ done'}
                        </div>
                      </div>
                      <div style={{
                        fontFamily: 'Quicksand', fontSize: 11, fontWeight: 800,
                        color: theme.coralDeep,
                        background: 'var(--bf-fill-strong)', borderRadius: 999, padding: '5px 10px',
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

      <div className="bf-rise-4" style={{ padding: '14px 20px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }} className="bf-chip-strip">
          {Object.entries(PRESETS).map(([id, pr]) => (
            <div key={id} onClick={() => setActive(id)} className="bf-press" style={{
              padding: '9px 14px', borderRadius: 999,
              background: active === id
                ? `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`
                : 'var(--bf-fill, rgba(255,255,255,0.6))',
              backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
              border: '1px solid var(--bf-edge, rgba(255,255,255,0.6))',
              color: active === id ? '#fff' : theme.plum,
              fontFamily: 'Quicksand', fontWeight: 800, fontSize: 13,
              cursor: 'pointer', flexShrink: 0, whiteSpace: 'nowrap',
              boxShadow: active === id ? `0 6px 18px -8px ${theme.coral}aa` : 'none',
            }}>{pr.emoji} {id}</div>
          ))}
        </div>
      </div>


      <div className="bf-rise-5" style={{ padding: '14px 20px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 16 }}>
          <div style={{ ...kicker(theme), marginBottom: 8 }}>Summary — {active}</div>
          <LikesGroup title="Loves" items={cur.loves} emoji="💘" color={theme.coral} onRemove={(i) => removeItem(i, 'loves')}/>
          <LikesGroup title="Likes" items={cur.likes} emoji="👍" color={theme.sage} onRemove={(i) => removeItem(i, 'likes')}/>
          <LikesGroup title="Dislikes" items={cur.dislikes} emoji="🚫" color={theme.plumLight} onRemove={(i) => removeItem(i, 'dislikes')}/>
        </div>
      </div>

      <div style={{ padding: '8px 20px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 14, border: `1.5px dashed ${theme.coral}` }}>
          <div style={{ fontFamily: 'Quicksand', fontSize: 12, fontWeight: 800, color: theme.plumLight, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>Add to {p.poss} {active}</div>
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
                fontFamily: 'Quicksand', fontSize: 12, fontWeight: 800, cursor: 'pointer', textTransform: 'capitalize',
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
          <div style={{ fontFamily: 'Quicksand', fontSize: 11, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7 }}>{title}</div>
          <div style={{ flex: 1, height: 1, background: 'var(--bf-edge)' }}/>
        </div>
        <div style={{ fontFamily: 'Quicksand', fontSize: 12.5, color: theme.plumLight, fontStyle: 'italic', padding: '6px 0' }}>— none yet —</div>
      </div>
    );
  }
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <div style={{ fontSize: 14 }}>{emoji}</div>
        <div style={{ fontFamily: 'Quicksand', fontSize: 11, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.7 }}>{title}</div>
        <div style={{ flex: 1, height: 1, background: 'var(--bf-edge)' }}/>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        {items.map(i => (
          <div key={i} style={{
            background: 'var(--bf-fill, rgba(255,255,255,0.6))',
            backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
            borderRadius: 999, padding: '6px 6px 6px 12px',
            fontFamily: 'Quicksand', fontSize: 12.5, fontWeight: 700, color: theme.plum,
            border: `1.5px solid ${color}`, opacity: title === 'Dislikes' ? 0.75 : 1,
            display: 'flex', alignItems: 'center', gap: 4,
          }}>
            {i}
            <div onClick={() => onRemove(i)} style={{
              width: 18, height: 18, borderRadius: 9, background: 'var(--bf-edge)', cursor: 'pointer',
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
          <span style={{ fontFamily: 'Quicksand', fontSize: 11, fontWeight: 800, color: theme.plumLight, textTransform: 'uppercase', letterSpacing: 0.7 }}>
            {group.groupName}
          </span>
          <div style={{ flex: 1, height: 1, background: 'var(--bf-edge)' }}/>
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
              background: 'var(--bf-fill, rgba(255,255,255,0.6))',
              backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
              borderRadius: 999,
              padding: '3px 4px 3px 12px',
              border: `2px solid ${borderColor === 'transparent' ? 'var(--bf-fill, rgba(255,255,255,0.55))' : borderColor}`,
            }}>
              <span style={{ fontFamily: 'Quicksand', fontWeight: 700, fontSize: 12.5, color: theme.plum, marginRight: 6 }}>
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
  const glass = getGlass(theme);
  const p = pronouns(state.profile);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(state.profile.bio || '');
  const bio = state.profile.bio || '';
  const preview = bio ? (bio.length > 90 ? bio.slice(0, 90) + '…' : bio) : null;

  const save = () => {
    if (draft.trim() === bio.trim()) return;
    setState(prev => ({ ...prev, profile: { ...prev.profile, bio: draft.trim().slice(0, 2000) } }));
  };

  return (
    <div style={{ padding: '14px 20px 0', position: 'relative', zIndex: 2 }}>
      <div style={{ ...glass, padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <div style={kicker(theme)}>
            {p.possCap} bio <span style={{ color: theme.coralDeep }}>· powers AI</span>
          </div>
          <div onClick={() => setOpen(o => !o)} style={{
            fontFamily: 'Quicksand', fontSize: 11, fontWeight: 800, color: theme.coralDeep, cursor: 'pointer',
          }}>
            {open ? 'Close' : bio ? 'Edit' : 'Add'}
          </div>
        </div>
        {!open && (
          preview
            ? <div style={{ ...scribble(theme, 16, theme.plumLight), lineHeight: 1.3 }}>"{preview}"</div>
            : <div style={{ fontFamily: 'Quicksand', fontSize: 12.5, color: theme.plumLight, fontStyle: 'italic' }}>
                No bio yet. Add 2-3 sentences about {p.obj} and the relationship to get AI-generated idea suggestions.
              </div>
        )}
        {open && (
          <>
            <textarea
              value={draft}
              onChange={e => setDraft(e.target.value.slice(0, 2000))}
              onBlur={save}
              placeholder={`How you met, ${p.poss} personality, inside jokes, anything that makes the relationship yours…`}
              style={{
                width: '100%', minHeight: 140, resize: 'vertical',
                background: 'var(--bf-fill, rgba(255,255,255,0.6))', border: '1px solid var(--bf-edge-strong, rgba(255,255,255,0.7))', borderRadius: 14,
                padding: 12, outline: 'none', boxSizing: 'border-box',
                fontFamily: 'Quicksand, system-ui', fontSize: 13.5, color: theme.plum, fontWeight: 700,
                lineHeight: 1.5, marginTop: 6,
              }}/>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
              <div style={{ fontFamily: 'Quicksand', fontSize: 10.5, color: draft.length > 1800 ? theme.danger : theme.plumLight, fontWeight: 700 }}>
                {draft.length}/2000 · auto-saves on blur
              </div>
              <div onClick={() => { save(); setOpen(false); }} style={{
                fontFamily: 'Quicksand', fontSize: 11, fontWeight: 800, color: '#fff', cursor: 'pointer',
                padding: '4px 12px',
                background: `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`,
                borderRadius: 999,
              }}>Done</div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
