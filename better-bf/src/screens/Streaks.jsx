// Streaks + points + levels. Hero card shows current weekly streak, level
// tier with progress bar to next, this-week progress ring, and badge grid
// (badges unlock based on completion counts).

import { useTheme } from '../theme.js';
import { addDays, startOfWeek, parseDate } from '../lib/dates.js';
import {
  computeStreakWeeks, computePoints, getLevel,
} from '../lib/streaks.js';
import {
  Sparkle, ProgressRing, MiniStat,
} from '../components/primitives.jsx';

export function Streaks({ state, go }) {
  const theme = useTheme();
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
      <div className="bf-rise" style={{ padding: '32px 18px 0', position: 'relative', zIndex: 2 }}>
        <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 28, color: theme.plum, margin: 0, lineHeight: 1.05 }}>
          Your <span style={{ fontStyle: 'italic', color: theme.coral }}>streak</span>
        </h1>
        <p style={{ fontFamily: 'Nunito', fontSize: 13, color: theme.plumLight, margin: '3px 0 0' }}>
          Consistency is the real love language.
        </p>
      </div>

      <div className="bf-rise-1" style={{ padding: '16px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{
          background:
            `radial-gradient(circle at 18% 12%, ${theme.coral}66 0%, transparent 45%), ` +
            `radial-gradient(circle at 90% 100%, ${theme.butter}33 0%, transparent 50%), ` +
            `linear-gradient(160deg, ${theme.plumBg} 0%, ${theme.inkBg} 100%)`,
          borderRadius: 26, padding: 20, color: '#fff', position: 'relative', overflow: 'hidden',
          boxShadow:
            `0 6px 0 ${theme.inkBg}, ` +
            `0 24px 50px -16px rgba(0,0,0,0.4), ` +
            `inset 0 1px 0 rgba(255,255,255,0.08)`,
        }}>
          <Sparkle className="bf-shimmer" size={18} color="rgba(255,216,138,0.55)" style={{ position: 'absolute', top: 18, right: 30 }}/>
          <Sparkle className="bf-shimmer" size={12} color="rgba(255,216,138,0.4)" style={{ position: 'absolute', top: 38, right: 56, animationDelay: '1s' }}/>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{
              fontSize: 46,
              filter: 'drop-shadow(0 4px 12px rgba(255,122,92,0.5))',
            }}>🔥</div>
            <div>
              <div style={{
                fontFamily: '"DM Serif Display", serif', fontSize: 44, lineHeight: 1,
                color: theme.butter,
                textShadow: '0 2px 14px rgba(255,216,138,0.35)',
              }}>{weeks}</div>
              <div style={{
                fontFamily: 'Nunito', fontSize: 11, opacity: 0.78, fontWeight: 800,
                textTransform: 'uppercase', letterSpacing: 1, marginTop: 2,
              }}>
                {weeks === 1 ? 'week of small gestures' : 'weeks of small gestures'}
              </div>
            </div>
          </div>
          <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
            <MiniStat n={bwDone} label="biweekly dates"/>
            <MiniStat n={bigDone} label="big nights"/>
          </div>
        </div>
      </div>

      <div className="bf-rise-2" style={{ padding: '16px 18px 0', position: 'relative', zIndex: 2 }}>
        <div className="bf-card-glow" style={{
          background: theme.card, borderRadius: 22, padding: 16,
          boxShadow:
            `0 3px 0 ${theme.peach}, ` +
            `0 14px 28px -12px rgba(20,14,22,0.12)`,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <div>
              <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8 }}>Level</div>
              <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, color: theme.plum, lineHeight: 1 }}>{lvl.name}</div>
            </div>
            <div style={{
              width: 48, height: 48, borderRadius: 14,
              background: `linear-gradient(135deg, ${theme.butter}, ${theme.coral})`,
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24,
              boxShadow: `0 3px 0 ${theme.coralDeep}`,
            }}>{lvl.emoji}</div>
          </div>
          <div style={{ height: 11, background: theme.peach, borderRadius: 5.5, overflow: 'hidden' }}>
            <div style={{
              width: `${Math.round(pct * 100)}%`, height: '100%',
              background: `linear-gradient(90deg, ${theme.coral}, ${theme.rose})`,
              borderRadius: 5.5, transition: 'width 0.5s',
            }}/>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 700 }}>
            <span style={{ color: theme.plum }}><b>{pts}</b> pts</span>
            <span style={{ color: theme.plumLight }}>
              {next.pts > lvl.pts ? <>{next.pts - pts} to <b style={{ color: theme.coral }}>{next.name}</b></> : <>Max level ✨</>}
            </span>
          </div>
        </div>
      </div>

      <div className="bf-rise-3" style={{ padding: '16px 18px 0', position: 'relative', zIndex: 2 }}>
        <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, margin: '0 0 8px' }}>This week</h3>
        <div style={{ background: theme.card, borderRadius: 20, padding: 16, display: 'flex', alignItems: 'center', gap: 14, boxShadow: `0 3px 0 ${theme.peach}` }}>
          <ProgressRing value={thisWeekSmallDone} total={Math.max(thisWeekSmall.length, 1)} size={62} stroke={7} color={theme.coral} bg={theme.peach}>
            <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum }}>
              {thisWeekSmallDone}/{thisWeekSmall.length}
            </div>
          </ProgressRing>
          <div style={{ flex: 1 }}>
            <div style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plum, fontWeight: 800, lineHeight: 1.2 }}>
              {thisWeekSmallDone >= thisWeekSmall.length && thisWeekSmall.length > 0
                ? 'Week banked 💘'
                : 'Keep the streak alive'}
            </div>
            <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, marginTop: 2, lineHeight: 1.35 }}>
              {thisWeekSmall.length === 0
                ? 'No small gestures scheduled — plan some.'
                : thisWeekSmallDone >= thisWeekSmall.length
                  ? 'Nice work. See you next Monday.'
                  : `${thisWeekSmall.length - thisWeekSmallDone} small ${thisWeekSmall.length - thisWeekSmallDone === 1 ? 'gesture' : 'gestures'} left this week.`}
            </div>
          </div>
        </div>
      </div>

      <div className="bf-rise-4" style={{ padding: '18px 18px calc(120px + var(--bf-safe-bottom, 0px))', position: 'relative', zIndex: 2 }}>
        <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, margin: '0 0 8px' }}>Badges</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 8 }}>
          {badges.map(b => (
            <div key={b.id} title={b.desc} style={{
              background: b.earned ? '#fff' : 'rgba(255,255,255,0.5)',
              borderRadius: 16, padding: '11px 5px', textAlign: 'center',
              boxShadow: b.earned ? `0 2px 0 ${theme.peach}` : 'none',
              opacity: b.earned ? 1 : 0.45,
            }}>
              <div style={{ fontSize: 26, filter: b.earned ? 'none' : 'grayscale(1)' }}>{b.emoji}</div>
              <div style={{ fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800, color: theme.plum, marginTop: 2, lineHeight: 1.1 }}>{b.name}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
