// Taste editor shared by Onboarding and You. Each chip cycles
// neutral → like 💛 → love 💖 → nope 🙅 → neutral, writing into
// profile.categories[cat].{likes,loves,dislikes}.
import React, { useState } from 'react';
import { PRESETS, getRenderGroups } from '../data/presets.js';

function stateOf(cat, opt) {
  if (cat.loves.includes(opt)) return 'love';
  if (cat.likes.includes(opt)) return 'like';
  if (cat.dislikes.includes(opt)) return 'no';
  return '';
}

function cycle(cat, opt) {
  const cur = stateOf(cat, opt);
  const without = {
    loves: cat.loves.filter(x => x !== opt),
    likes: cat.likes.filter(x => x !== opt),
    dislikes: cat.dislikes.filter(x => x !== opt),
  };
  if (cur === '') return { ...without, likes: [...without.likes, opt] };
  if (cur === 'like') return { ...without, loves: [...without.loves, opt] };
  if (cur === 'love') return { ...without, dislikes: [...without.dislikes, opt] };
  return without;
}

const FACE = { like: '💛', love: '💖', no: '🙅' };

export default function TasteEditor({ profile, onChange, openFirst = false }) {
  const [open, setOpen] = useState(() => (openFirst ? { Food: true } : {}));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {Object.entries(PRESETS).map(([catId, preset]) => {
        const cat = profile.categories[catId] || { loves: [], likes: [], dislikes: [] };
        const picked = cat.loves.length + cat.likes.length + cat.dislikes.length;
        const isOpen = !!open[catId];
        return (
          <div key={catId} className="mochi" style={{ padding: 14 }}>
            <div
              className="squish"
              style={{ display: 'flex', alignItems: 'center', gap: 10 }}
              onClick={() => setOpen(o => ({ ...o, [catId]: !isOpen }))}
            >
              <span style={{ fontSize: 22 }}>{preset.emoji}</span>
              <span className="display" style={{ fontSize: 16, flex: 1 }}>{preset.label}</span>
              {picked > 0 && (
                <span className="tag" style={{ '--tag-bg': 'var(--acc-soft)', '--tag-ink': 'var(--acc-a)' }}>{picked} picked</span>
              )}
              <span style={{ color: 'var(--ink-faint)', fontSize: 14, transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }}>▸</span>
            </div>
            {isOpen && (
              <div style={{ marginTop: 12 }}>
                {getRenderGroups(catId).map(g => (
                  <div key={g.groupName || 'all'} style={{ marginBottom: 10 }}>
                    {g.groupName && <div className="k" style={{ margin: '8px 0 8px 2px' }}>{g.emoji} {g.groupName}</div>}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                      {g.options.map(opt => {
                        const st = stateOf(cat, opt);
                        return (
                          <button
                            key={opt}
                            className={`chip ${st}`}
                            onClick={() => onChange(catId, cycle(cat, opt))}
                          >
                            {st && <span>{FACE[st]}</span>}{opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <div className="sub" style={{ marginTop: 4, fontSize: 12 }}>
                  tap cycles: like 💛 → love 💖 → nope 🙅
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
