// Swap a scheduled item's idea for another from the ranked pool (same scope,
// same date). New idea gets a fresh prep checklist.
import React, { useMemo } from 'react';
import { useApp, Header, niceDay, Tag, Spacer } from '../ui.jsx';
import { KIND } from '../theme.js';
import { findItem } from '../lib/items.js';
import { ideasFor } from '../data/ideas.js';
import { rankIdeas } from '../lib/scoring.js';
import { defaultChecklist } from '../lib/schedule.js';

export default function Swap({ args }) {
  const { state, set, back } = useApp();
  const sched = findItem(state, args.itemId);

  const pool = useMemo(() => {
    if (!sched) return [];
    const base = ideasFor(state.profile.partnerKind);
    const all = [...base[sched.kind], ...(state.customIdeas?.[sched.kind] || [])];
    const usedIds = new Set([
      state.schedule?.big?.ideaId,
      ...(state.schedule?.biweekly || []).map(x => x.ideaId),
      ...(state.schedule?.small || []).map(x => x.ideaId),
    ].filter(Boolean));
    usedIds.delete(sched.item.ideaId);
    return rankIdeas(all, state.profile, state.blacklist, {
      budget: state.settings.budget, scope: sched.kind, favorites: state.favorites,
    }).filter(i => i.id !== sched.item.ideaId && !usedIds.has(i.id)).slice(0, 30);
  }, [sched?.item.id]);

  if (!sched) return <div className="scroll"><Header title="hmm" onBack={back} /><div className="sub">nothing to swap 🫧</div></div>;

  const pick = idea => {
    set(s => {
      const sc = structuredClone(s.schedule);
      const apply = it => ({ ...it, ideaId: idea.id, checklist: sched.kind === 'small' ? undefined : defaultChecklist(idea, s.profile) });
      if (sched.kind === 'big' && sc.big?.id === sched.item.id) sc.big = apply(sc.big);
      if (sched.kind === 'biweekly') sc.biweekly = sc.biweekly.map(it => it.id === sched.item.id ? apply(it) : it);
      if (sched.kind === 'small') sc.small = sc.small.map(it => it.id === sched.item.id ? apply(it) : it);
      const ck = { ...s[sched.kind === 'big' ? 'bigChecklist' : 'biweeklyChecklist'] };
      delete ck[sched.item.id];
      return sched.kind === 'small' ? { schedule: sc } : {
        schedule: sc,
        [sched.kind === 'big' ? 'bigChecklist' : 'biweeklyChecklist']: ck,
      };
    });
    back();
  };

  return (
    <div className="scroll stagger">
      <Header title="swap it 🔄" onBack={back} />
      <div className="mochi tint" style={{ '--tint': KIND[sched.kind].soft, display: 'flex', alignItems: 'center', gap: 12, padding: 15 }}>
        <span style={{ fontSize: 28 }}>{sched.idea.icon}</span>
        <div>
          <div className="sub" style={{ fontSize: 11.5, textTransform: 'uppercase', letterSpacing: 1, fontWeight: 800 }}>currently · {niceDay(sched.item.date)}</div>
          <div className="display" style={{ fontSize: 16 }}>{sched.idea.title}</div>
        </div>
      </div>
      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 9 }}>swap for…</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        {pool.map(idea => (
          <div key={idea.id} className="row" onClick={() => pick(idea)}>
            <div className="emo" style={{ '--emo-bg': KIND[sched.kind].soft }}>{idea.icon}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 14.5 }}>{idea.title}</div>
              <div className="sub" style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{idea.blurb}</div>
            </div>
            {idea._score >= 3 && <Tag bg="var(--acc-soft)" ink="var(--acc-a)">match ✨</Tag>}
          </div>
        ))}
      </div>
    </div>
  );
}
