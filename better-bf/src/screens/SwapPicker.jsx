// Focused 5-option swap flow. When the user taps "Swap idea" on a date
// detail, we show the top 5 ranked alternatives (excluding the current
// pick and anything in the blacklist), each with a why-match rationale and
// a 🚫 button to blacklist. "Browse all" falls through to IdeasScreen.

import { useTheme } from '../theme.js';
import { SEED_IDEAS } from '../data/ideas.js';
import { rankIdeas, flattenProfile } from '../lib/scoring.js';
import { ideaById } from '../lib/schedule.js';
import { DEFAULT_BUDGET } from '../lib/budget.js';
import { Blob, Btn, BackBtn } from '../components/primitives.jsx';

export function SwapPicker({ state, setState, go, scope, currentIdeaId, swapId, bigId }) {
  const theme = useTheme();
  const { profile, customIdeas, blacklist = [] } = state;
  const budgetId = state.settings?.budget || DEFAULT_BUDGET;

  const pool = [
    ...(scope === 'big' ? SEED_IDEAS.big : scope === 'biweekly' ? SEED_IDEAS.biweekly : SEED_IDEAS.small),
    ...(customIdeas[scope] || []),
  ];

  const currentIdea = ideaById(currentIdeaId, customIdeas);

  // Exclude current idea + blacklist from suggestions, respect budget for scope
  const excludedSet = new Set([currentIdeaId, ...blacklist]);
  const ranked = rankIdeas(pool, profile, [...excludedSet], { budget: budgetId, scope, favorites: state.favorites || [] }).slice(0, 5);

  // If nothing ranks, pad with random non-excluded picks
  if (ranked.length < 5) {
    const extras = pool
      .filter(i => !excludedSet.has(i.id) && !ranked.find(r => r.id === i.id))
      .sort(() => Math.random() - 0.5)
      .slice(0, 5 - ranked.length);
    ranked.push(...extras);
  }

  const doSwap = (ideaId) => {
    setState(prev => {
      if (scope === 'big' && bigId) {
        return { ...prev, schedule: { ...prev.schedule, big: { ...prev.schedule.big, ideaId } } };
      }
      if (!prev.schedule) return prev;
      const key = scope === 'biweekly' ? 'biweekly' : 'small';
      const list = (prev.schedule[key] || []).map(x => x.id === swapId ? { ...x, ideaId } : x);
      return { ...prev, schedule: { ...prev.schedule, [key]: list } };
    });
    // Return to where you were
    if (scope === 'big') go('bigdate');
    else if (scope === 'biweekly') go('biweeklyDetail', { id: swapId });
    else go('smallDetail', { id: swapId });
  };

  const blacklistIdea = (ideaId, e) => {
    e?.stopPropagation();
    setState(prev => ({ ...prev, blacklist: [...(prev.blacklist || []), ideaId] }));
  };

  const goBrowseAll = () => {
    if (scope === 'big') go('ideas_big');
    else if (scope === 'biweekly') go('ideas_biweekly', { swapId });
    else go('ideas_small', { swapId });
  };

  const scopeLabel = scope === 'big' ? 'big date' : scope === 'biweekly' ? 'biweekly date' : 'small gesture';

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: theme.cream, position: 'relative', paddingBottom: 'calc(40px + var(--bf-safe-bottom, 0px))' }}>
      <Blob color={theme.rose} size={220} style={{ position: 'absolute', top: -80, right: -60, opacity: 0.3 }}/>

      <div style={{ padding: '28px 18px 0', position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 10 }}>
        <BackBtn onClick={() => {
          if (scope === 'big') go('bigdate');
          else if (scope === 'biweekly') go('biweeklyDetail', { id: swapId });
          else go('smallDetail', { id: swapId });
        }}/>
        <div>
          <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1 }}>
            Swap this {scopeLabel}
          </div>
          <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, color: theme.plum, margin: '2px 0 0', lineHeight: 1.1 }}>
            Pick a <span style={{ fontStyle: 'italic', color: theme.coral }}>better fit</span>
          </h1>
        </div>
      </div>

      {/* Currently-picked idea */}
      {currentIdea && (
        <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{
            background: theme.card, borderRadius: 16, padding: 12,
            border: `2px dashed ${theme.plumLight}33`,
            display: 'flex', alignItems: 'center', gap: 10,
          }}>
            <div style={{ fontSize: 24 }}>{currentIdea.icon}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: 'Nunito', fontSize: 9.5, color: theme.plumLight, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8 }}>Currently</div>
              <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15, color: theme.plum, lineHeight: 1.15 }}>{currentIdea.title}</div>
            </div>
            <div onClick={(e) => { blacklistIdea(currentIdeaId, e); }} style={{
              background: theme.cream, borderRadius: 999, padding: '6px 10px', cursor: 'pointer',
              fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, color: theme.plumLight,
            }}>
              🚫 never again
            </div>
          </div>
        </div>
      )}

      {/* Top 5 picks */}
      <div style={{ padding: '16px 18px 0', position: 'relative', zIndex: 2 }}>
        <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, margin: '0 0 8px' }}>
          Top 5 matches for <span style={{ fontStyle: 'italic', color: theme.coral }}>{profile.partnerName || 'her'}</span>
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {ranked.length === 0 ? (
            <div style={{ background: theme.card, borderRadius: 18, padding: 18, textAlign: 'center' }}>
              <div style={{ fontSize: 30, marginBottom: 4 }}>🤔</div>
              <div style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plum, fontWeight: 700, marginBottom: 6 }}>No alternatives matched</div>
              <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, marginBottom: 10, lineHeight: 1.4 }}>
                You may have blacklisted too many, or her loves don't match the {scopeLabel} pool yet.
              </div>
              <Btn size="sm" onClick={goBrowseAll}>Browse all →</Btn>
            </div>
          ) : (
            ranked.map((idea, i) => (
              <SwapCard key={idea.id} idea={idea} featured={i === 0} profile={profile}
                onPick={() => doSwap(idea.id)}
                onBlacklist={(e) => blacklistIdea(idea.id, e)}/>
            ))
          )}
        </div>
      </div>

      {/* Browse all fallback */}
      {ranked.length > 0 && (
        <div style={{ padding: '16px 18px 0', position: 'relative', zIndex: 2 }}>
          <Btn variant="secondary" style={{ width: '100%' }} onClick={goBrowseAll}>
            Browse all {scopeLabel} ideas →
          </Btn>
        </div>
      )}
    </div>
  );
}

function SwapCard({ idea, featured, profile, onPick, onBlacklist }) {
  const theme = useTheme();
  const why = (() => {
    const { loves, likes } = flattenProfile(profile);
    const ll = profile.loveLanguages || [];
    const matches = [];
    const all = [...loves, ...likes, ...ll];
    for (const l of all) {
      const lowL = l.toLowerCase();
      for (const t of idea.tags || []) {
        if (lowL.includes(t.toLowerCase()) || t.toLowerCase().includes(lowL)) {
          matches.push(l); break;
        }
      }
    }
    return [...new Set(matches)].slice(0, 3);
  })();

  return (
    <div onClick={onPick} className="bf-press" style={{
      background: featured ? `linear-gradient(135deg, ${theme.peach} 0%, ${theme.rose}55 100%)` : theme.card,
      borderRadius: 20, padding: 14, cursor: 'pointer',
      boxShadow: featured
        ? `0 1px 0 rgba(255,255,255,0.5) inset, 0 8px 18px ${theme.coral}33`
        : `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.md}`,
      border: featured ? `2px solid ${theme.coral}` : `1px solid ${theme.sand}66`,
      display: 'flex', gap: 12, alignItems: 'flex-start',
      transition: 'background 0.2s, box-shadow 0.2s',
    }}>
      <div style={{
        width: 50, height: 50, flexShrink: 0,
        background: theme.cream, borderRadius: 14,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 26,
      }}>{idea.icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 2 }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 16, color: theme.plum, lineHeight: 1.15 }}>
            {idea.title}
          </div>
          {featured && <div style={{ background: theme.coral, color: '#fff', fontFamily: 'Nunito', fontSize: 9, fontWeight: 900, padding: '2px 6px', borderRadius: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>Top</div>}
        </div>
        {idea.blurb && (
          <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, lineHeight: 1.4, marginBottom: 6 }}>
            {idea.blurb}
          </div>
        )}
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: why.length ? 6 : 0 }}>
          <div style={{ background: theme.card, borderRadius: 999, padding: '2px 8px', fontFamily: 'Nunito', fontSize: 10, fontWeight: 700, color: theme.plumLight }}>⏱ {idea.duration}</div>
          <div style={{ background: theme.card, borderRadius: 999, padding: '2px 8px', fontFamily: 'Nunito', fontSize: 10, fontWeight: 700, color: theme.plumLight }}>💰 {idea.cost}</div>
        </div>
        {why.length > 0 && (
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
            {why.map(w => (
              <div key={w} style={{ background: theme.cream, color: theme.coralDeep, borderRadius: 999, padding: '2px 8px', fontFamily: 'Nunito', fontSize: 10, fontWeight: 700 }}>
                ✓ {w}
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
          <div onClick={onPick} style={{
            flex: 1, background: theme.coral, color: '#fff', textAlign: 'center',
            borderRadius: 10, padding: '7px 0', fontFamily: 'Nunito', fontSize: 12, fontWeight: 800, cursor: 'pointer',
          }}>
            Pick this
          </div>
          <div onClick={onBlacklist} style={{
            background: '#F4E8D8', color: theme.plumLight,
            borderRadius: 10, padding: '7px 12px', fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 800, cursor: 'pointer',
          }} title="Never suggest again">
            🚫
          </div>
        </div>
      </div>
    </div>
  );
}
