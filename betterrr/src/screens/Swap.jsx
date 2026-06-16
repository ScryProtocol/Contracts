// Swap a scheduled item's idea for a ranked alternative.

import { useMemo, useState } from 'react';
import { Header, Tile } from '../ui.jsx';
import { Icon } from '../icons.jsx';
import { ideasFor } from '../data/ideas.js';
import { rankIdeas } from '../lib/scoring.js';
import { defaultChecklist } from '../lib/schedule.js';

export function Swap({ ctx, args }) {
  const { state, set, go } = ctx;
  const { sid, kind = 'small' } = args;
  const [reroll, setReroll] = useState(0);

  const s = state.schedule;
  const item = (s?.big?.id === sid && s.big)
    || s?.biweekly?.find(b => b.id === sid)
    || s?.small?.find(x => x.id === sid);

  const options = useMemo(() => {
    if (!item) return [];
    const base = ideasFor(state.profile.partnerKind);
    const pool = [...(base[kind] || []), ...(state.customIdeas?.[kind] || [])];
    const inUse = new Set([
      s?.big?.ideaId,
      ...(s?.biweekly || []).map(b => b.ideaId),
      ...(s?.small || []).map(x => x.ideaId),
    ]);
    const ranked = rankIdeas(pool, state.profile, state.blacklist, {
      budget: state.settings.budget, scope: kind, favorites: state.favorites,
    }).filter(i => !inUse.has(i.id));
    // top half stays ranked; reroll shuffles within it for variety
    const top = ranked.slice(0, 24);
    for (let i = top.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [top[i], top[j]] = [top[j], top[i]];
    }
    return top.slice(0, 8);
  }, [item, state, kind, reroll]);

  const pick = (ideaObj) => {
    set(st => {
      const apply = (it) => it.id === sid
        ? {
            ...it,
            ideaId: ideaObj.id,
            ...(kind !== 'small' ? { checklist: defaultChecklist(ideaObj, st.profile) } : {}),
          }
        : it;
      const sch = { ...st.schedule };
      if (sch.big?.id === sid) sch.big = apply(sch.big);
      sch.biweekly = sch.biweekly?.map(apply);
      sch.small = sch.small?.map(apply);
      return { ...st, schedule: sch };
    });
    go.back();
  };

  return (
    <div className="scr noTab rise">
      <Header kicker="pick a replacement" title="Swap the idea" onBack={go.back}
        right={<button className="iconbtn" aria-label="Shuffle options" onClick={() => setReroll(r => r + 1)}><Icon name="dice" size={17} /></button>} />

      <div className="col" style={{ gap: 8 }}>
        {options.map(i => (
          <div key={i.id} className="card tap" onClick={() => pick(i)}>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <Tile size={46}>{i.icon || '✨'}</Tile>
              <div className="col" style={{ gap: 3, minWidth: 0 }}>
                <span className="display" style={{ fontSize: 15.5 }}>{i.title}</span>
                {i.blurb && <span className="sub" style={{ fontSize: 12.5 }}>{i.blurb}</span>}
                <span className="tiny">
                  {[i.duration, i.cost].filter(Boolean).join(' · ')}
                  {i._score >= 3 && <span style={{ color: '#C23A66' }}> · {state.favorites.includes(i.id) ? 'favorite 💖' : 'strong match'}</span>}
                </span>
              </div>
              <span style={{ marginLeft: 'auto', display: 'inline-flex', color: 'var(--ink-40)' }}><Icon name="chevronR" size={16} stroke={2.6} /></span>
            </div>
          </div>
        ))}
      </div>

      <button className="btn ghost wide mt16" onClick={() => setReroll(r => r + 1)}>
        <Icon name="dice" size={15} /> Show me different ones
      </button>
    </div>
  );
}
