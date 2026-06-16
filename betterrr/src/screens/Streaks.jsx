// Streak, points, and the level ladder.

import { Ring } from '../ui.jsx';
import { computeStreakWeeks, computePoints, getLevel, LEVELS, POINTS } from '../lib/streaks.js';

export function Streaks({ ctx }) {
  const { state, p } = ctx;
  const pts = computePoints(state);
  const streak = computeStreakWeeks(state);
  const { lvl, next, idx, pct } = getLevel(pts);
  const name = state.profile.partnerName || p.objCap;

  const doneCounts = Object.entries(state.completions || {}).filter(([, c]) => c.done);
  const counts = {
    big: doneCounts.filter(([id]) => id.startsWith('big_')).length,
    bw: doneCounts.filter(([id]) => id.startsWith('bw_')).length,
    sm: doneCounts.filter(([id]) => id.startsWith('sm_')).length,
    sp: doneCounts.filter(([id]) => id.startsWith('sp_')).length,
  };

  return (
    <div className="scr rise">
      <div className="col">
        <span className="kicker">your devotion, quantified</span>
        <h1 className="h1">Streak &amp; level</h1>
      </div>

      <div className="card mt16 center" style={{ padding: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <Ring pct={pct} size={150} stroke={13}>
            <span style={{ fontSize: 30 }}>{lvl.emoji}</span>
            <span className="display" style={{ fontSize: 17 }}>{lvl.name}</span>
            <span className="tiny">{pts.toLocaleString()} pts</span>
          </Ring>
        </div>
        {lvl !== next ? (
          <p className="sub mt12" style={{ margin: 0 }}>
            <b style={{ color: 'var(--ink)' }}>{(next.pts - pts).toLocaleString()} pts</b> to {next.emoji} {next.name}
          </p>
        ) : (
          <p className="sub mt12" style={{ margin: 0 }}>Top of the mountain. {name} won the lottery. 👑</p>
        )}
      </div>

      <div className="row mt12" style={{ gap: 10 }}>
        <div className="card center" style={{ flex: 1, padding: 14 }}>
          <span style={{ fontSize: 24 }}>🔥</span>
          <div className="display tnum" style={{ fontSize: 24 }}>{streak}</div>
          <span className="tiny">week streak</span>
        </div>
        <div className="card center" style={{ flex: 1, padding: 14 }}>
          <span style={{ fontSize: 24 }}>💝</span>
          <div className="display tnum" style={{ fontSize: 24 }}>{counts.sm}</div>
          <span className="tiny">gestures done</span>
        </div>
        <div className="card center" style={{ flex: 1, padding: 14 }}>
          <span style={{ fontSize: 24 }}>🌹</span>
          <div className="display tnum" style={{ fontSize: 24 }}>{counts.big + counts.bw + counts.sp}</div>
          <span className="tiny">dates done</span>
        </div>
      </div>

      <div className="spread mt20" style={{ marginBottom: 10 }}>
        <span className="kicker">the ladder</span>
      </div>
      <div className="ladder">
        {LEVELS.map((l, i) => (
          <div key={l.name} className={`rung${i === idx ? ' now' : ''}${i > idx ? ' locked' : ''}`}>
            <span style={{ fontSize: 22 }}>{l.emoji}</span>
            <div className="col" style={{ flex: 1 }}>
              <span className="display" style={{ fontSize: 15 }}>{l.name}</span>
              <span className="tiny">{l.pts.toLocaleString()}+ pts</span>
            </div>
            {i < idx && <span>💚</span>}
            {i === idx && <span className="chip static" style={{ fontSize: 11, padding: '4px 10px', background: 'var(--cream)', color: 'var(--ink)' }}>you</span>}
          </div>
        ))}
      </div>

      <div className="card mt16">
        <span className="kicker">how points work</span>
        <div className="col mt8" style={{ gap: 7, fontSize: 13.5 }}>
          <div className="spread"><span className="sub">💝 Small gesture</span><b className="display tnum">+{POINTS.small}</b></div>
          <div className="spread"><span className="sub">🌙 Date night</span><b className="display tnum">+{POINTS.biweekly}</b></div>
          <div className="spread"><span className="sub">🌹 Big date</span><b className="display tnum">+{POINTS.big}</b></div>
          <div className="spread"><span className="sub">🎂 Special day</span><b className="display tnum">+{POINTS.special}</b></div>
        </div>
      </div>
    </div>
  );
}
