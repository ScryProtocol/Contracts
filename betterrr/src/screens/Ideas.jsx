// Browse the idea library: ranked to the profile, searchable, favoritable.

import { useMemo, useState } from 'react';
import { Tile, Seg, Sheet } from '../ui.jsx';
import { Icon } from '../icons.jsx';
import { ideasFor } from '../data/ideas.js';
import { rankIdeas } from '../lib/scoring.js';

const SCOPES = [
  { value: 'big', label: '🌹 Big' },
  { value: 'biweekly', label: '🌙 Nights' },
  { value: 'small', label: '💝 Small' },
];

export function Ideas({ ctx }) {
  const { state, set, p } = ctx;
  const [scope, setScope] = useState('big');
  const [q, setQ] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ title: '', blurb: '', cost: '', icon: '💡' });

  const pool = useMemo(() => {
    const base = ideasFor(state.profile.partnerKind);
    return {
      big:      [...base.big,      ...(state.customIdeas?.big || [])],
      biweekly: [...base.biweekly, ...(state.customIdeas?.biweekly || [])],
      small:    [...base.small,    ...(state.customIdeas?.small || [])],
    };
  }, [state.profile.partnerKind, state.customIdeas]);

  const totalCount = pool.big.length + pool.biweekly.length + pool.small.length;

  const ranked = useMemo(
    () => rankIdeas(pool[scope], state.profile, showHidden ? [] : state.blacklist, { favorites: state.favorites }),
    [pool, scope, state.profile, state.blacklist, state.favorites, showHidden],
  );

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let l = ranked;
    if (needle) {
      l = l.filter(i =>
        i.title.toLowerCase().includes(needle)
        || (i.blurb || '').toLowerCase().includes(needle)
        || (i.tags || []).some(t => t.toLowerCase().includes(needle)));
    }
    return l.slice(0, 60);
  }, [ranked, q]);

  const toggleFav = (id) => set(s => ({
    ...s,
    favorites: s.favorites.includes(id) ? s.favorites.filter(x => x !== id) : [...s.favorites, id],
  }));

  const toggleHide = (id) => {
    const hiding = !state.blacklist.includes(id);
    set(s => ({
      ...s,
      blacklist: s.blacklist.includes(id) ? s.blacklist.filter(x => x !== id) : [...s.blacklist, id],
    }));
    if (hiding) {
      ctx.toast?.('Hidden — won’t be suggested again', {
        undo: () => set(s => ({ ...s, blacklist: s.blacklist.filter(x => x !== id) })),
      });
    }
  };

  const addCustom = () => {
    if (!draft.title.trim()) return;
    const ni = {
      id: `cu_${Date.now()}`,
      title: draft.title.trim(),
      blurb: draft.blurb.trim(),
      cost: draft.cost.trim() || 'Varies',
      icon: draft.icon,
      tags: [],
    };
    set(s => ({
      ...s,
      customIdeas: { ...s.customIdeas, [scope]: [...(s.customIdeas[scope] || []), ni] },
    }));
    setDraft({ title: '', blurb: '', cost: '', icon: '💡' });
    setAdding(false);
  };

  return (
    <div className="scr rise">
      <div className="spread">
        <div className="col">
          <span className="kicker">{totalCount.toLocaleString()} ideas, tuned to {p.obj}</span>
          <h1 className="h1">Idea library</h1>
        </div>
        <button className="iconbtn" aria-label="Add your own idea" onClick={() => setAdding(true)}><Icon name="plus" size={18} stroke={2.4} /></button>
      </div>

      <div className="mt16"><Seg options={SCOPES} value={scope} onChange={setScope} /></div>

      <input className="input mt12" placeholder="Search vibes, places, food…"
        value={q} onChange={e => setQ(e.target.value)} />

      <div className="col mt12" style={{ gap: 8 }}>
        {list.map(i => {
          const fav = state.favorites.includes(i.id);
          const hidden = state.blacklist.includes(i.id);
          const match = i._score >= 6 ? 'perfect match 💘' : i._score >= 3 ? 'great match' : i._score >= 1 ? 'good match' : null;
          return (
            <div key={i.id} className="card" style={{ opacity: hidden ? .45 : 1 }}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <Tile size={46} pop={fav}>{i.icon || '✨'}</Tile>
                <div className="col" style={{ gap: 3, minWidth: 0, flex: 1 }}>
                  <span className="display" style={{ fontSize: 15.5 }}>{i.title}</span>
                  {i.blurb && <span className="sub" style={{ fontSize: 12.5 }}>{i.blurb}</span>}
                  <span className="tiny">
                    {[i.duration, i.cost].filter(Boolean).join(' · ')}
                    {match && <span style={{ color: '#C23A66' }}> · {match}</span>}
                  </span>
                </div>
                <div className="col" style={{ gap: 6 }}>
                  <button className="iconbtn" style={{ width: 34, height: 34, color: fav ? '#FF5C8F' : 'var(--ink-40)' }}
                    aria-label={fav ? 'Unfavorite' : 'Favorite'}
                    onClick={() => toggleFav(i.id)}><Icon name={fav ? 'heartFill' : 'heart'} size={15} stroke={2.4} /></button>
                  <button className="iconbtn faint" style={{ width: 34, height: 34 }}
                    aria-label={hidden ? 'Unhide' : 'Hide — never suggest'}
                    onClick={() => toggleHide(i.id)}><Icon name={hidden ? 'undo' : 'x'} size={14} stroke={2.4} /></button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {state.blacklist.length > 0 && (
        <button className="btn ghost wide mt16" onClick={() => setShowHidden(v => !v)}>
          {showHidden ? 'Tuck hidden ideas away' : `Show ${state.blacklist.length} hidden`}
        </button>
      )}

      <Sheet open={adding} onClose={() => setAdding(false)}>
        <h2 className="h2" style={{ marginBottom: 14 }}>Your own idea ✍️</h2>
        <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          {['💡', '🌹', '🍜', '🎬', '🏔️', '🎨', '🧺', '🎢', '🍰'].map(e => (
            <button key={e} className={`chip${draft.icon === e ? ' on' : ''}`}
              onClick={() => setDraft(d => ({ ...d, icon: e }))}>{e}</button>
          ))}
        </div>
        <input className="input" placeholder="Title — e.g. That taco truck crawl"
          value={draft.title} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} />
        <textarea className="area mt8" placeholder="What makes it great? (optional)"
          value={draft.blurb} onChange={e => setDraft(d => ({ ...d, blurb: e.target.value }))} />
        <input className="input mt8" placeholder="Cost — e.g. $40 (optional)"
          value={draft.cost} onChange={e => setDraft(d => ({ ...d, cost: e.target.value }))} />
        <button className="btn primary wide mt16" disabled={!draft.title.trim()} onClick={addCustom}>
          Add to {SCOPES.find(s => s.value === scope)?.label}
        </button>
      </Sheet>
    </div>
  );
}
