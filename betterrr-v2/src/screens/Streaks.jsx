// Streaks & points: level ring, weekly streak, breakdown, level ladder.
import React from 'react';
import { useApp, Header, Ring, Spacer } from '../ui.jsx';
import { computeStreakWeeks, computePoints, getLevel, LEVELS, POINTS } from '../lib/streaks.js';

export default function Streaks() {
  const { state, back } = useApp();
  const weeks = computeStreakWeeks(state);
  const pts = computePoints(state);
  const { lvl, next, idx, pct } = getLevel(pts);

  const counts = { big: 0, biweekly: 0, small: 0, special: 0 };
  Object.entries(state.completions).forEach(([id, c]) => {
    if (!c.done) return;
    if (id.startsWith('big_')) counts.big++;
    else if (id.startsWith('bw_')) counts.biweekly++;
    else if (id.startsWith('sm_')) counts.small++;
    else if (id.startsWith('sp_')) counts.special++;
  });

  const rows = [
    { emoji: '🌟', label: 'big dates', n: counts.big, each: POINTS.big },
    { emoji: '💜', label: 'date nights', n: counts.biweekly, each: POINTS.biweekly },
    { emoji: '🍬', label: 'sweet little things', n: counts.small, each: POINTS.small },
    { emoji: '🎂', label: 'special days', n: counts.special, each: POINTS.special },
  ];

  return (
    <div className="scroll stagger">
      <Header title="your glow-up 📈" onBack={back} />

      <div className="mochi" style={{ display: 'flex', alignItems: 'center', gap: 18, padding: 20 }}>
        <Ring size={108} stroke={13} pct={pct}>
          <span style={{ fontSize: 30 }}>{lvl.emoji}</span>
        </Ring>
        <div>
          <div className="k">level {idx + 1}</div>
          <div className="display" style={{ fontSize: 24 }}>{lvl.name}</div>
          <div className="sub" style={{ fontSize: 13 }}>
            {pts} pts{next.pts > lvl.pts ? ` · ${next.pts - pts} to ${next.name} ${next.emoji}` : ' · max level!! 👑'}
          </div>
        </div>
      </div>

      <Spacer h={14} />
      <div className="heroBlob" style={{ padding: '22px 24px', textAlign: 'center' }}>
        <div style={{ fontSize: 34 }}>🔥</div>
        <div className="display" style={{ fontSize: 26, textShadow: '0 2px 8px rgba(110,20,80,.25)' }}>
          {weeks} week{weeks === 1 ? '' : 's'}
        </div>
        <div style={{ fontWeight: 700, fontSize: 13.5, opacity: .95 }}>
          {weeks === 0 ? 'do one sweet little thing to spark the streak' : 'of showing up with sweet little things'}
        </div>
      </div>

      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 9 }}>where the points came from</div>
      <div className="mochi" style={{ padding: '6px 16px' }}>
        {rows.map(r => (
          <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderBottom: '1.5px dashed rgba(170,130,210,.18)' }}>
            <span style={{ fontSize: 22 }}>{r.emoji}</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 800, fontSize: 14.5 }}>{r.label}</div>
              <div className="sub" style={{ fontSize: 12 }}>{r.n} done · {r.each} pts each</div>
            </div>
            <div className="display" style={{ fontSize: 17, color: 'var(--acc-a)' }}>{r.n * r.each}</div>
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '13px 0 9px' }}>
          <div className="display" style={{ fontSize: 16 }}>total</div>
          <div className="display" style={{ fontSize: 17 }}>{pts} pts</div>
        </div>
      </div>

      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 9 }}>the ladder</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        {LEVELS.map((l, i) => (
          <div key={l.name} className="row" style={{ cursor: 'default', opacity: pts >= l.pts ? 1 : .55 }}>
            <div className="emo" style={{ '--emo-bg': pts >= l.pts ? 'var(--acc-soft)' : '#EFEAF5' }}>{l.emoji}</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 800, fontSize: 14.5 }}>{l.name}</div>
              <div className="sub" style={{ fontSize: 12 }}>{l.pts} pts</div>
            </div>
            {i === idx && <span className="display" style={{ color: 'var(--acc-a)', fontSize: 13 }}>← you</span>}
            {pts >= l.pts && i !== idx && <span>✓</span>}
          </div>
        ))}
      </div>
    </div>
  );
}
