// Streaks + points + levels — Aurora Glass variant. Hero is the only solid
// card on the screen (matches the big-date hero rule); everything else is
// glass.

import { useTheme } from '../theme.js';
import { addDays, startOfWeek, parseDate } from '../lib/dates.js';
import {
  computeStreakWeeks, computePoints, getLevel,
} from '../lib/streaks.js';
import { Sparkle, ProgressRing } from '../components/primitives.jsx';
import { getGlass, kicker, scribble } from '../lib/aurora.jsx';

export function Streaks({ state, go }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const weeks = computeStreakWeeks(state);
  const pts = computePoints(state);
  const { lvl, next, pct } = getLevel(pts);
  const bwDone = Object.entries(state.completions).filter(([id, c]) => c.done && id.startsWith('bw_')).length;
  const bigDone = Object.entries(state.completions).filter(([id, c]) => c.done && id.startsWith('big_')).length;
  const smallDone = Object.entries(state.completions).filter(([id, c]) => c.done && id.startsWith('sm_')).length;

  const now = new Date();
  const weekStart = startOfWeek(now);
  const weekEnd = addDays(weekStart, 6);
  const thisWeekSmall = state.schedule?.small.filter(x => {
    const d = parseDate(x.date);
    return d >= weekStart && d <= weekEnd;
  }) || [];
  const thisWeekSmallDone = thisWeekSmall.filter(x => state.completions[x.id]?.done).length;

  const badges = [
    { id: 'b1', name: 'First gesture', emoji: '🌸', earned: smallDone >= 1, desc: 'Do your first small gesture' },
    { id: 'b2', name: 'First date', emoji: '🍝', earned: bwDone >= 1, desc: 'Complete a biweekly date' },
    { id: 'b3', name: 'First big night', emoji: '💘', earned: bigDone >= 1, desc: 'Complete your first big date' },
    { id: 'b4', name: '10 gestures', emoji: '✨', earned: smallDone >= 10, desc: 'Do 10 small gestures' },
    { id: 'b5', name: '3-week streak', emoji: '🔥', earned: weeks >= 3, desc: 'Hit 3 weeks in a row' },
    { id: 'b6', name: '5 dates', emoji: '🌹', earned: bwDone >= 5, desc: 'Complete 5 biweekly dates' },
    { id: 'b7', name: '3 big nights', emoji: '👑', earned: bigDone >= 3, desc: 'Complete 3 big dates' },
    { id: 'b8', name: '25 gestures', emoji: '🌻', earned: smallDone >= 25, desc: 'Do 25 small gestures' },
  ];

  return (
    <div style={{ height: '100%', overflowY: 'auto', position: 'relative' }}>
      <div className="bf-rise" style={{ padding: '32px 20px 0', position: 'relative', zIndex: 2 }}>
        <div style={kicker(theme, theme.coralDeep)}>Your rhythm</div>
        <h1 style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 28, color: theme.plum, margin: '4px 0 0', lineHeight: 1.05 }}>
          The <span style={scribble(theme, 28)}>streak</span>
        </h1>
        <p style={{ fontFamily: 'Quicksand', fontSize: 13, color: theme.plumLight, margin: '4px 0 0', fontWeight: 700 }}>
          Consistency is the real love language.
        </p>
      </div>

      {/* Solid hero — only non-glass card on the screen, by spec */}
      <div className="bf-rise-1" style={{ padding: '18px 20px 0', position: 'relative', zIndex: 2 }}>
        <div style={{
          position: 'relative', borderRadius: 28, padding: 22, overflow: 'hidden',
          background: `linear-gradient(140deg, ${theme.coral}, ${theme.coralDeep})`,
          boxShadow: `0 20px 50px -16px ${theme.coral}cc`,
          color: '#fff',
        }}>
          <div style={{
            position: 'absolute', top: -60, right: -60, width: 200, height: 200, borderRadius: '50%',
            background: 'rgba(255,255,255,0.18)', filter: 'blur(30px)',
          }}/>
          <Sparkle className="bf-shimmer" size={18} color="rgba(255,216,138,0.6)" style={{ position: 'absolute', top: 18, right: 30 }}/>
          <Sparkle className="bf-shimmer" size={12} color="rgba(255,216,138,0.45)" style={{ position: 'absolute', top: 38, right: 56, animationDelay: '1s' }}/>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ fontSize: 46, filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.25))' }}>🔥</div>
            <div>
              <div style={{
                fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 48, lineHeight: 1, color: '#fff',
                textShadow: '0 2px 14px rgba(255,216,138,0.35)',
              }}>{weeks}</div>
              <div style={{
                fontFamily: 'Quicksand', fontSize: 11, opacity: 0.92, fontWeight: 800,
                textTransform: 'uppercase', letterSpacing: 1.2, marginTop: 2,
              }}>
                {weeks === 1 ? 'week of small gestures' : 'weeks of small gestures'}
              </div>
            </div>
          </div>
          <div style={{ position: 'relative', marginTop: 18, display: 'flex', gap: 8 }}>
            <MiniStat n={bwDone} label="biweekly dates"/>
            <MiniStat n={bigDone} label="big nights"/>
          </div>
        </div>
      </div>

      {/* Level glass card */}
      <div className="bf-rise-2" style={{ padding: '16px 20px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ ...glass, padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <div>
              <div style={kicker(theme)}>Level</div>
              <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 22, color: theme.plum, lineHeight: 1.05, marginTop: 2 }}>{lvl.name}</div>
            </div>
            <div style={{
              width: 52, height: 52, borderRadius: 16,
              background: `linear-gradient(135deg, ${theme.butter}, ${theme.coral})`,
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26,
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45), 0 10px 20px -10px var(--bf-shadow-tint)',
            }}>{lvl.emoji}</div>
          </div>
          <div style={{
            height: 11, background: 'rgba(61,43,61,0.08)', borderRadius: 999, overflow: 'hidden',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.4)',
          }}>
            <div style={{
              width: `${Math.round(pct * 100)}%`, height: '100%',
              background: `linear-gradient(90deg, ${theme.coral}, ${theme.rose})`,
              borderRadius: 999, transition: 'width 0.5s',
            }}/>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontFamily: 'Quicksand', fontSize: 12, fontWeight: 700 }}>
            <span style={{ color: theme.plum }}><b>{pts}</b> pts</span>
            <span style={{ color: theme.plumLight }}>
              {next.pts > lvl.pts ? <>{next.pts - pts} to <b style={{ color: theme.coralDeep }}>{next.name}</b></> : <>Max level ✨</>}
            </span>
          </div>
        </div>
      </div>

      {/* This week */}
      <div className="bf-rise-3" style={{ padding: '18px 20px 0', position: 'relative', zIndex: 2 }}>
        <h3 style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 22, color: theme.plum, margin: '0 0 10px' }}>This week</h3>
        <div style={{ ...glass, padding: 16, display: 'flex', alignItems: 'center', gap: 14 }}>
          <ProgressRing
            value={thisWeekSmallDone}
            total={Math.max(thisWeekSmall.length, 1)}
            size={64} stroke={7}
            color={theme.coral}
            bg="rgba(61,43,61,0.10)"
          >
            <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 18, color: theme.plum, lineHeight: 1 }}>
              {thisWeekSmallDone}/{thisWeekSmall.length}
            </div>
          </ProgressRing>
          <div style={{ flex: 1 }}>
            <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 18, color: theme.plum, lineHeight: 1.15 }}>
              {thisWeekSmallDone >= thisWeekSmall.length && thisWeekSmall.length > 0
                ? 'Week banked 💘'
                : 'Keep the streak alive'}
            </div>
            <div style={{ fontFamily: 'Quicksand', fontSize: 12.5, color: theme.plumLight, marginTop: 3, lineHeight: 1.4, fontWeight: 700 }}>
              {thisWeekSmall.length === 0
                ? 'No small gestures scheduled — plan some.'
                : thisWeekSmallDone >= thisWeekSmall.length
                  ? 'Nice work. See you next Monday.'
                  : `${thisWeekSmall.length - thisWeekSmallDone} small ${thisWeekSmall.length - thisWeekSmallDone === 1 ? 'gesture' : 'gestures'} left this week.`}
            </div>
          </div>
        </div>
      </div>

      {/* Badges */}
      <div className="bf-rise-4" style={{ padding: '20px 20px calc(120px + var(--bf-safe-bottom, 0px))', position: 'relative', zIndex: 2 }}>
        <h3 style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 22, color: theme.plum, margin: '0 0 10px' }}>Badges</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 8 }}>
          {badges.map(b => (
            <div key={b.id} title={b.desc} style={{
              ...glass,
              borderRadius: 18,
              padding: '12px 5px', textAlign: 'center',
              opacity: b.earned ? 1 : 0.5,
            }}>
              <div style={{ fontSize: 26, filter: b.earned ? 'none' : 'grayscale(1)' }}>{b.emoji}</div>
              <div style={{ fontFamily: 'Quicksand', fontSize: 9.5, fontWeight: 800, color: theme.plum, marginTop: 4, lineHeight: 1.15 }}>{b.name}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function MiniStat({ n, label }) {
  return (
    <div style={{
      flex: 1,
      background: 'rgba(255,255,255,0.18)',
      backdropFilter: 'blur(8px)',
      WebkitBackdropFilter: 'blur(8px)',
      border: '1px solid rgba(255,255,255,0.25)',
      borderRadius: 14, padding: '10px 12px',
    }}>
      <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: 22, lineHeight: 1, color: '#fff' }}>{n}</div>
      <div style={{ fontFamily: 'Quicksand', fontSize: 10.5, opacity: 0.85, fontWeight: 800, marginTop: 3, textTransform: 'uppercase', letterSpacing: 0.6 }}>{label}</div>
    </div>
  );
}
