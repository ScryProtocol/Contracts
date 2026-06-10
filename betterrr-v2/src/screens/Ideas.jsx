// Browse the full idea library, ranked to the profile. Favorite, hide,
// schedule into the plan, or add your own.
import React, { useMemo, useState } from 'react';
import { useApp, Header, Seg, Sheet, niceDay, Tag, Spacer, useBurst } from '../ui.jsx';
import { KIND } from '../theme.js';
import { ideasFor } from '../data/ideas.js';
import { rankIdeas } from '../lib/scoring.js';
import { defaultChecklist } from '../lib/schedule.js';
import { isDone, todayKey } from '../lib/items.js';

const SCOPES = [
  { id: 'big', label: 'big dates', emoji: '🌟' },
  { id: 'biweekly', label: 'date nights', emoji: '💜' },
  { id: 'small', label: 'lil things', emoji: '🍬' },
];

export default function Ideas() {
  const { state, set, nav } = useApp();
  const [scope, setScope] = useState('big');
  const [q, setQ] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [picked, setPicked] = useState(null); // idea in action-sheet
  const [burst, fire] = useBurst();
  const [form, setForm] = useState({ title: '', icon: '💡', tags: '', cost: '' });

  const ranked = useMemo(() => {
    const base = ideasFor(state.profile.partnerKind);
    const all = [...base[scope], ...(state.customIdeas?.[scope] || [])];
    return rankIdeas(all, state.profile, state.blacklist, { favorites: state.favorites });
  }, [scope, state.profile, state.blacklist, state.favorites, state.customIdeas]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const xs = needle
      ? ranked.filter(i => (i.title + ' ' + (i.tags || []).join(' ')).toLowerCase().includes(needle))
      : ranked;
    return xs.slice(0, 60);
  }, [ranked, q]);

  const fav = id => state.favorites.includes(id);
  const toggleFav = id => set(s => ({
    favorites: fav(id) ? s.favorites.filter(x => x !== id) : [...s.favorites, id],
  }));

  // Replace the next upcoming not-done slot of this scope with the idea.
  const nextSlot = useMemo(() => {
    const tk = todayKey();
    const sc = state.schedule;
    if (!sc) return null;
    if (scope === 'big') return sc.big && sc.big.date >= tk && !isDone(state, sc.big.id) ? sc.big : null;
    const arr = scope === 'biweekly' ? sc.biweekly : sc.small;
    return (arr || []).filter(it => it.date >= tk && !isDone(state, it.id)).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
  }, [state.schedule, state.completions, scope]);

  const useIdea = idea => {
    if (!nextSlot) return;
    set(s => {
      const sc = structuredClone(s.schedule);
      const apply = it => ({ ...it, ideaId: idea.id, checklist: scope === 'small' ? undefined : defaultChecklist(idea, s.profile) });
      if (scope === 'big') sc.big = apply(sc.big);
      else {
        const key = scope === 'biweekly' ? 'biweekly' : 'small';
        sc[key] = sc[key].map(it => it.id === nextSlot.id ? apply(it) : it);
      }
      return { schedule: sc };
    });
    setPicked(null);
    fire(['✨', '📅', '💖']);
  };

  const hideIdea = idea => {
    set(s => ({ blacklist: [...new Set([...s.blacklist, idea.id])] }));
    setPicked(null);
  };

  const addCustom = () => {
    if (!form.title.trim()) return;
    const idea = {
      id: `cu_${Date.now()}`,
      title: form.title.trim(),
      icon: form.icon || '💡',
      blurb: '',
      cost: form.cost || undefined,
      tags: form.tags.split(',').map(t => t.trim()).filter(Boolean),
      audience: 'neutral',
    };
    set(s => ({ customIdeas: { ...s.customIdeas, [scope]: [...(s.customIdeas[scope] || []), idea] } }));
    setForm({ title: '', icon: '💡', tags: '', cost: '' });
    setAddOpen(false);
    fire(['💡', '✨']);
  };

  return (
    <div className="scroll stagger">
      {burst}
      <Header title="idea jar 💡" right={
        <button className="backPuff" style={{ fontSize: 22 }} onClick={() => setAddOpen(true)}>+</button>
      } />

      <Seg options={SCOPES} value={scope} onChange={setScope} />
      <Spacer h={12} />
      <input className="input" placeholder="search the jar…" value={q} onChange={e => setQ(e.target.value)} />
      <Spacer h={14} />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        {list.map(idea => (
          <div key={idea.id} className="row" onClick={() => setPicked(idea)}>
            <div className="emo" style={{ '--emo-bg': KIND[scope].soft }}>{idea.icon}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 14.5 }}>{idea.title}</div>
              <div className="sub" style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {idea.blurb || (idea.tags || []).slice(0, 3).join(' · ')}
              </div>
            </div>
            {idea._score >= 3 && <Tag bg="var(--acc-soft)" ink="var(--acc-a)">✨</Tag>}
            <button
              className="backPuff" style={{ width: 38, height: 38, fontSize: 16, flex: 'none' }}
              onClick={e => { e.stopPropagation(); toggleFav(idea.id); }}
            >{fav(idea.id) ? '💖' : '🤍'}</button>
          </div>
        ))}
      </div>

      {/* idea action sheet */}
      <Sheet open={!!picked} onClose={() => setPicked(null)}>
        {picked && (
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 44 }}>{picked.icon}</div>
            <div className="display" style={{ fontSize: 20, margin: '6px 0 4px' }}>{picked.title}</div>
            {picked.blurb && <div className="sub" style={{ marginBottom: 8 }}>{picked.blurb}</div>}
            <div style={{ display: 'flex', gap: 7, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
              {picked.duration && <Tag bg="#DEF0FF" ink="#1D7FC9">⏱ {picked.duration}</Tag>}
              {picked.cost && <Tag bg="#DDF6E8" ink="#16915F">💸 {picked.cost}</Tag>}
              {picked._score >= 3 && <Tag bg="var(--acc-soft)" ink="var(--acc-a)">strong match ✨</Tag>}
            </div>
            {nextSlot && (
              <button className="btn" onClick={() => useIdea(picked)}>
                slot it in — {niceDay(nextSlot.date)} 📅
              </button>
            )}
            <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
              <button className="btn mini soft" style={{ flex: 1 }} onClick={() => { toggleFav(picked.id); }}>
                {fav(picked.id) ? 'unfavorite 💔' : 'favorite 💖'}
              </button>
              <button className="btn mini soft" style={{ flex: 1 }} onClick={() => hideIdea(picked)}>never show 🙅</button>
            </div>
          </div>
        )}
      </Sheet>

      {/* add-your-own sheet */}
      <Sheet open={addOpen} onClose={() => setAddOpen(false)}>
        <div className="display" style={{ fontSize: 20, textAlign: 'center', marginBottom: 14 }}>your own idea 💡</div>
        <div style={{ display: 'flex', gap: 10 }}>
          <input className="input" style={{ width: 70, textAlign: 'center', fontSize: 22 }} value={form.icon}
            onChange={e => setForm(f => ({ ...f, icon: e.target.value }))} />
          <input className="input" placeholder="what's the move?" value={form.title}
            onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
        </div>
        <Spacer h={10} />
        <input className="input" placeholder="tags (comma separated — matches their loves)" value={form.tags}
          onChange={e => setForm(f => ({ ...f, tags: e.target.value }))} />
        <Spacer h={10} />
        <input className="input" placeholder="rough cost ($40, $100-150…)" value={form.cost}
          onChange={e => setForm(f => ({ ...f, cost: e.target.value }))} />
        <Spacer h={14} />
        <div className="sub" style={{ textAlign: 'center', marginBottom: 10 }}>lands in “{SCOPES.find(s => s.id === scope).label}”</div>
        <button className="btn" onClick={addCustom}>into the jar 🫙</button>
      </Sheet>
    </div>
  );
}
