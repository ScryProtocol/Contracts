// Full ideas browser with AI and Browse modes, search, and a flow for adding
// custom ideas. Used for plain browsing and also as the "Browse all" fall-
// through from SwapPicker (in which case swapId is set and picking an idea
// replaces the current scheduled item).

import { useState, useMemo } from 'react';
import { useTheme } from '../theme.js';
import { SEED_IDEAS } from '../data/ideas.js';
import { rankIdeas, flattenProfile } from '../lib/scoring.js';
import { ideaById, defaultChecklist } from '../lib/schedule.js';
import { dateKey } from '../lib/dates.js';
import { BUDGETS, DEFAULT_BUDGET, fitsBudget } from '../lib/budget.js';
import { generateAIIdeas } from '../lib/ai.js';
import {
  Blob, Sparkle, Btn, Chip, BackBtn, Field, inputStyle,
} from '../components/primitives.jsx';

export function IdeasScreen({ state, setState, go, scope, aiMode, swapId }) {
  const theme = useTheme();
  const [mode, setMode] = useState(aiMode ? 'ai' : 'browse');
  const [query, setQuery] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiIdeas, setAiIdeas] = useState([]);   // transient AI suggestions; not persisted until user saves
  const [aiError, setAiError] = useState(null);

  const budgetId = state.settings?.budget || DEFAULT_BUDGET;
  const setBudget = (id) => setState(prev => ({ ...prev, settings: { ...prev.settings, budget: id } }));

  const pool = [
    ...(scope === 'big' ? SEED_IDEAS.big : scope === 'biweekly' ? SEED_IDEAS.biweekly : SEED_IDEAS.small),
    ...(state.customIdeas[scope] || []),
  ];

  const { loves, likes } = flattenProfile(state.profile);
  const ranked = rankIdeas(pool, state.profile, state.blacklist || [], { budget: budgetId, scope, favorites: state.favorites || [] });

  const filtered = useMemo(() => {
    const base = mode === 'ai' ? ranked.slice(0, 6) : pool;
    if (!query.trim()) return base;
    const q = query.toLowerCase();
    return base.filter(i =>
      i.title.toLowerCase().includes(q) ||
      i.tags?.some(t => t.toLowerCase().includes(q)) ||
      (i.blurb || '').toLowerCase().includes(q)
    );
  }, [mode, query, ranked, pool]);

  const title = scope === 'big' ? 'Big date' : scope === 'biweekly' ? 'Biweekly date' : 'Small gesture';
  const sub = scope === 'big' ? 'Monthly highlight' : scope === 'biweekly' ? 'Every other week' : 'A little touch';

  const pick = (idea) => {
    if (scope === 'big') {
      setState(prev => ({
        ...prev,
        schedule: {
          ...prev.schedule,
          big: {
            ...prev.schedule.big,
            ideaId: idea.id,
            checklist: defaultChecklist(idea),
          }
        },
        bigChecklist: { ...prev.bigChecklist, [prev.schedule.big.id]: defaultChecklist(idea) },
      }));
      go('bigdate');
      return;
    }
    // biweekly or small - if swapId, swap; otherwise add as extra
    if (swapId) {
      setState(prev => {
        const key = scope === 'biweekly' ? 'biweekly' : 'small';
        const list = prev.schedule[key].map(x => x.id === swapId ? { ...x, ideaId: idea.id } : x);
        return { ...prev, schedule: { ...prev.schedule, [key]: list } };
      });
    } else {
      // Find the next un-done item of this scope and swap
      setState(prev => {
        const key = scope === 'biweekly' ? 'biweekly' : 'small';
        const today = dateKey(new Date());
        const list = prev.schedule[key];
        const idx = list.findIndex(x => x.date >= today && !prev.completions[x.id]?.done);
        if (idx >= 0) {
          const next = [...list];
          next[idx] = { ...next[idx], ideaId: idea.id };
          return { ...prev, schedule: { ...prev.schedule, [key]: next } };
        }
        return prev;
      });
    }
    go('home');
  };

  const customsForScope = state.customIdeas[scope] || [];
  const editingIdea = editingId ? customsForScope.find(i => i.id === editingId) : null;

  const addOrUpdateCustom = (idea) => {
    setState(prev => {
      const list = prev.customIdeas[scope] || [];
      const exists = list.find(i => i.id === idea.id);
      const nextList = exists
        ? list.map(i => i.id === idea.id ? idea : i)
        : [...list, idea];
      return { ...prev, customIdeas: { ...prev.customIdeas, [scope]: nextList } };
    });
    setShowAdd(false);
    setEditingId(null);
  };

  const deleteCustom = (id) => {
    setState(prev => ({
      ...prev,
      customIdeas: {
        ...prev.customIdeas,
        [scope]: (prev.customIdeas[scope] || []).filter(i => i.id !== id),
      },
    }));
  };

  // Call the AI. Loading + error states are local to this screen.
  const runAIGenerate = async () => {
    setAiLoading(true);
    setAiError(null);
    const { ideas, error } = await generateAIIdeas({
      bio: state.profile.bio || '',
      profile: state.profile,
      scope, budget: budgetId,
    });
    if (error) {
      setAiError(error);
      setAiIdeas([]);
    } else {
      setAiIdeas(ideas);
    }
    setAiLoading(false);
  };

  // Persist one AI idea into customIdeas so it sticks around (and gets
  // ranked + scheduled like any other idea).
  const saveAIIdea = (idea) => {
    setState(prev => ({
      ...prev,
      customIdeas: {
        ...prev.customIdeas,
        [scope]: [...(prev.customIdeas[scope] || []), { ...idea, custom: true }],
      },
    }));
    // Remove it from the transient list so it's clear it was saved.
    setAiIdeas(ps => ps.filter(i => i.id !== idea.id));
  };

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: theme.cream, position: 'relative' }}>
      <Blob color={theme.butter} size={200} style={{ position: 'absolute', top: -60, right: -60, opacity: 0.35 }}/>

      <div style={{ padding: '28px 18px 0', display: 'flex', alignItems: 'center', gap: 10, position: 'relative', zIndex: 2 }}>
        <BackBtn onClick={() => go('home')}/>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.coral, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.8 }}>{sub}</div>
          <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 24, color: theme.plum, margin: 0, lineHeight: 1.1 }}>
            Pick a <span style={{ fontStyle: 'italic', color: theme.coral }}>{title.toLowerCase()}</span>
          </h1>
        </div>
        {/* Quick "+ new idea" button in the header so it's always reachable */}
        <div onClick={() => { setEditingId(null); setShowAdd(true); }}
          title="Add your own idea"
          className="bf-press"
          style={{
            width: 40, height: 40, borderRadius: 20,
            background: `linear-gradient(180deg, ${theme.coral}, ${theme.coralDeep})`,
            color: '#fff',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer',
            boxShadow: `0 1px 0 rgba(255,255,255,0.3) inset, 0 -2px 0 rgba(0,0,0,0.06) inset, 0 6px 14px ${theme.coralDeep}40`,
            fontFamily: 'Nunito', fontWeight: 900, fontSize: 22, lineHeight: 1,
          }}>+</div>
      </div>

      <div style={{ padding: '16px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{
          background: theme.card, borderRadius: 999, padding: 4, display: 'flex',
          boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
          border: `1px solid ${theme.sand}88`,
        }}>
          <div onClick={() => setMode('ai')} style={{
            flex: 1, padding: '9px 14px', borderRadius: 999, textAlign: 'center', cursor: 'pointer',
            background: mode === 'ai' ? `linear-gradient(180deg, ${theme.coral}, ${theme.coralDeep})` : 'transparent',
            color: mode === 'ai' ? '#fff' : theme.plum,
            boxShadow: mode === 'ai' ? `0 1px 0 rgba(255,255,255,0.3) inset, 0 4px 12px ${theme.coralDeep}33` : 'none',
            fontFamily: 'Nunito', fontWeight: 800, fontSize: 13.5,
            transition: 'background 0.25s, box-shadow 0.25s',
          }}>✨ Matched to her</div>
          <div onClick={() => setMode('browse')} style={{
            flex: 1, padding: '9px 14px', borderRadius: 999, textAlign: 'center', cursor: 'pointer',
            background: mode === 'browse' ? `linear-gradient(180deg, ${theme.coral}, ${theme.coralDeep})` : 'transparent',
            color: mode === 'browse' ? '#fff' : theme.plum,
            boxShadow: mode === 'browse' ? `0 1px 0 rgba(255,255,255,0.3) inset, 0 4px 12px ${theme.coralDeep}33` : 'none',
            fontFamily: 'Nunito', fontWeight: 800, fontSize: 13.5,
            transition: 'background 0.25s, box-shadow 0.25s',
          }}>📚 Browse all</div>
        </div>
      </div>

      {mode === 'ai' && (
        <div style={{ padding: '12px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{
            background: `linear-gradient(135deg, ${theme.lavender}, ${theme.rose})`,
            borderRadius: 16, padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 9, color: theme.plum,
          }}>
            <div style={{ fontSize: 20 }}>🧠</div>
            <div style={{ flex: 1, fontFamily: 'Nunito', fontSize: 12, lineHeight: 1.3, fontWeight: 600 }}>
              {loves.length + likes.length > 0
                ? <>Tuned to: {loves.slice(0, 3).map(l => <b key={l}>{l.toLowerCase()}</b>).reduce((a, b) => [a, ', ', b])}
                  {loves.length > 3 && '…'}</>
                : <>Add her loves in her profile for tailored picks.</>}
            </div>
          </div>
        </div>
      )}

      {mode === 'browse' && (
        <div style={{ padding: '12px 18px 0', position: 'relative', zIndex: 2 }}>
          <input value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Search ideas…" style={inputStyle}/>
        </div>
      )}

      {/* Budget chips — live filter (persists to settings) */}
      <div style={{ padding: '12px 18px 0', position: 'relative', zIndex: 2 }}>
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
          <div style={{
            fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, color: theme.plumLight,
            textTransform: 'uppercase', letterSpacing: 0.6, whiteSpace: 'nowrap',
            display: 'flex', alignItems: 'center',
          }}>Budget</div>
          {BUDGETS.map(b => {
            const active = budgetId === b.id;
            return (
              <div key={b.id} onClick={() => setBudget(b.id)} className="bf-press" style={{
                padding: '6px 12px', borderRadius: 999, cursor: 'pointer',
                background: active
                  ? `linear-gradient(180deg, ${theme.coral}, ${theme.coralDeep})`
                  : theme.card,
                color: active ? '#fff' : theme.plum,
                fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 800,
                boxShadow: active
                  ? `0 1px 0 rgba(255,255,255,0.3) inset, 0 4px 10px ${theme.coralDeep}40`
                  : `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
                border: active ? 'none' : `1px solid ${theme.sand}88`,
                whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 4,
                transition: 'background 0.25s',
              }}>
                <span>{b.emoji}</span>{b.label}
              </div>
            );
          })}
        </div>
      </div>

      {/* AI generator — surfaces bio-informed suggestions from Claude. */}
      <div style={{ padding: '12px 18px 0', position: 'relative', zIndex: 2 }}>
        <div onClick={runAIGenerate} className={state.profile.bio && !aiLoading ? 'bf-press' : ''} style={{
          background: state.profile.bio
            ? `linear-gradient(135deg, ${theme.lavender || theme.rose} 0%, ${theme.rose} 100%)`
            : theme.card,
          borderRadius: 18, padding: '13px 15px', cursor: state.profile.bio && !aiLoading ? 'pointer' : 'default',
          display: 'flex', alignItems: 'center', gap: 11,
          opacity: state.profile.bio ? 1 : 0.7,
          boxShadow: state.profile.bio
            ? `0 1px 0 rgba(255,255,255,0.4) inset, 0 8px 22px ${theme.rose}55, 0 2px 6px ${theme.rose}40`
            : `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
          border: state.profile.bio ? 'none' : `1px solid ${theme.sand}88`,
        }}>
          <div style={{ fontSize: 22 }}>{aiLoading ? '⏳' : '🪄'}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 15, color: theme.plum, lineHeight: 1.15 }}>
              {aiLoading ? 'Thinking…' : state.profile.bio ? 'Generate ideas from her bio' : 'Add her bio to unlock AI suggestions'}
            </div>
            <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, fontWeight: 600, marginTop: 2 }}>
              {state.profile.bio
                ? `3 fresh ${title.toLowerCase()} picks tuned to your bio + budget`
                : <>Edit her bio in <span onClick={(e) => { e.stopPropagation(); go('profile'); }} style={{ textDecoration: 'underline', cursor: 'pointer' }}>her profile</span></>}
            </div>
          </div>
          {state.profile.bio && !aiLoading && (
            <div style={{ color: theme.coralDeep, fontFamily: 'Nunito', fontWeight: 900, fontSize: 16 }}>→</div>
          )}
        </div>

        {aiError && (
          <div style={{
            marginTop: 8, padding: '8px 12px', borderRadius: 12,
            background: '#FCE2DA', color: '#C55',
            fontFamily: 'Nunito', fontSize: 12, fontWeight: 600, lineHeight: 1.4,
          }}>
            {aiError}
          </div>
        )}

        {aiIdeas.length > 0 && (
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, color: theme.coralDeep, textTransform: 'uppercase', letterSpacing: 0.8 }}>
              ✨ Fresh from Claude
            </div>
            {aiIdeas.map(idea => (
              <div key={idea.id} className="bf-fade-in" style={{
                background: theme.card, borderRadius: 20, padding: 14,
                border: `1.5px solid ${theme.rose}`,
                boxShadow: `0 1px 0 rgba(255,255,255,0.6) inset, 0 8px 22px ${theme.rose}40, 0 2px 6px rgba(38,22,38,0.05)`,
              }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <div style={{
                    width: 48, height: 48, flexShrink: 0,
                    background: `linear-gradient(135deg, ${theme.peach}, ${theme.rose})`,
                    borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24,
                  }}>{idea.icon}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 16, color: theme.plum, lineHeight: 1.2 }}>{idea.title}</div>
                    <div style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, lineHeight: 1.4, margin: '4px 0 6px' }}>{idea.blurb}</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <div style={{ background: theme.cream, borderRadius: 999, padding: '2px 8px', fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700, color: theme.plumLight }}>⏱ {idea.duration}</div>
                      <div style={{ background: theme.cream, borderRadius: 999, padding: '2px 8px', fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700, color: theme.plumLight }}>💰 {idea.cost}</div>
                      {idea.tags?.slice(0, 2).map(t => (
                        <div key={t} style={{ background: theme.cream, borderRadius: 999, padding: '2px 8px', fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 700, color: theme.coralDeep }}>#{t}</div>
                      ))}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                  <div onClick={() => pick(idea)} className="bf-press" style={{
                    flex: 1, textAlign: 'center', padding: '9px 0', borderRadius: 12,
                    background: `linear-gradient(180deg, ${theme.coral}, ${theme.coralDeep})`,
                    color: '#fff', cursor: 'pointer',
                    fontFamily: 'Nunito', fontSize: 12, fontWeight: 800,
                    boxShadow: `0 1px 0 rgba(255,255,255,0.3) inset, 0 4px 10px ${theme.coralDeep}40`,
                  }}>Pick this 💘</div>
                  <div onClick={() => saveAIIdea(idea)} className="bf-press" style={{
                    padding: '9px 13px', borderRadius: 12, cursor: 'pointer',
                    background: theme.cream, color: theme.plum,
                    fontFamily: 'Nunito', fontSize: 12, fontWeight: 800,
                    border: `1px solid ${theme.sand}88`,
                  }}>Save</div>
                  <div onClick={() => setAiIdeas(ps => ps.filter(x => x.id !== idea.id))} className="bf-press" style={{
                    padding: '9px 11px', borderRadius: 12, cursor: 'pointer',
                    background: theme.sand, color: theme.plumLight,
                    fontFamily: 'Nunito', fontSize: 12, fontWeight: 800,
                  }}>✕</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* "My ideas" management section — only when the user has added customs */}
      {customsForScope.length > 0 && !showAdd && (
        <div style={{ padding: '14px 18px 0', position: 'relative', zIndex: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <h3 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 16, color: theme.plum, margin: 0 }}>
              Your {title.toLowerCase()} ideas <span style={{ color: theme.plumLight, fontSize: 13 }}>· {customsForScope.length}</span>
            </h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {customsForScope.map(idea => (
              <div key={idea.id} style={{
                background: theme.card, borderRadius: 14, padding: '10px 12px',
                border: `2px dashed ${theme.rose}`,
                display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
              }}>
                <div style={{ fontSize: 22 }}>{idea.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: 'Nunito', fontSize: 13.5, color: theme.plum, fontWeight: 800, lineHeight: 1.2 }}>
                    {idea.title}
                  </div>
                  {idea.tags?.length > 0 && (
                    <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 600, marginTop: 2 }}>
                      {idea.tags.slice(0, 4).join(' · ')}
                    </div>
                  )}
                </div>
                <div onClick={() => pick(idea)} className="bf-press" style={{
                  padding: '7px 12px', borderRadius: 12, cursor: 'pointer',
                  background: `linear-gradient(180deg, ${theme.coral}, ${theme.coralDeep})`,
                  color: '#fff',
                  fontFamily: 'Nunito', fontSize: 11, fontWeight: 800,
                  boxShadow: `0 1px 0 rgba(255,255,255,0.3) inset, 0 4px 10px ${theme.coralDeep}40`,
                }}>{swapId || scope === 'big' ? 'Use this' : 'Pick'} 💘</div>
                <div onClick={() => { setEditingId(idea.id); setShowAdd(true); }} style={{
                  padding: '6px 9px', borderRadius: 10, cursor: 'pointer',
                  background: theme.cream,
                  fontFamily: 'Nunito', fontSize: 11, fontWeight: 800, color: theme.plum,
                }}>✏️</div>
                <div onClick={() => {
                  if (confirm(`Delete "${idea.title}"?`)) deleteCustom(idea.id);
                }} style={{
                  padding: '6px 9px', borderRadius: 10, cursor: 'pointer',
                  background: '#FCE2DA',
                  fontFamily: 'Nunito', fontSize: 11, fontWeight: 800, color: '#C55',
                }}>🗑</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ padding: '16px 18px 0', position: 'relative', zIndex: 2 }}>
        {!showAdd ? (
          <Btn variant="secondary" onClick={() => { setEditingId(null); setShowAdd(true); }} style={{ width: '100%' }}>
            + Add your own {title.toLowerCase()} idea
          </Btn>
        ) : (
          <AddIdeaForm
            scope={scope}
            initial={editingIdea}
            onAdd={addOrUpdateCustom}
            onCancel={() => { setShowAdd(false); setEditingId(null); }}/>
        )}
      </div>

      <div style={{ padding: '14px 18px 0', display: 'flex', flexDirection: 'column', gap: 10, position: 'relative', zIndex: 2 }}>
        {filtered.map((idea, idx) => (
          <IdeaCard key={idea.id} idea={idea}
            featured={mode === 'ai' && idx === 0}
            profile={state.profile}
            budget={budgetId} scope={scope}
            onPick={() => pick(idea)}/>
        ))}
        {filtered.length === 0 && (
          <div style={{ textAlign: 'center', padding: 30 }}>
            <div style={{ fontSize: 32, marginBottom: 8 }}>🔍</div>
            <div style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plumLight }}>No ideas match that search.</div>
          </div>
        )}
      </div>

      <div style={{ padding: '0 18px calc(120px + var(--bf-safe-bottom, 0px))', position: 'relative', zIndex: 2 }}/>
    </div>
  );
}

function IdeaCard({ idea, featured, profile, budget, scope, onPick }) {
  const theme = useTheme();
  const { loves, likes } = flattenProfile(profile);
  const whyMatch = idea.tags?.find(t => loves.some(l => l.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(l.toLowerCase())))
    || idea.tags?.find(t => likes.some(l => l.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(l.toLowerCase())));
  const overBudget = budget && scope && !fitsBudget(idea, budget, scope);
  return (
    <div style={{
      background: theme.card, borderRadius: 22, padding: 14,
      boxShadow: featured
        ? `0 1px 0 rgba(255,255,255,0.6) inset, 0 12px 28px ${theme.coral}33, 0 3px 8px ${theme.coral}26`
        : `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
      border: featured
        ? `1.5px solid ${theme.coral}`
        : idea.custom
          ? `1.5px dashed ${theme.rose}`
          : `1px solid ${theme.sand}66`,
      position: 'relative',
    }}>
      {featured && (
        <div style={{
          position: 'absolute', top: -10, left: 12,
          background: theme.coral, color: '#fff',
          padding: '3px 10px', borderRadius: 999,
          fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5,
        }}>Top pick ✨</div>
      )}
      {idea.custom && !featured && (
        <div style={{
          position: 'absolute', top: -10, right: 12,
          background: theme.rose, color: theme.plum,
          padding: '3px 10px', borderRadius: 999,
          fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5,
        }}>✏️ yours</div>
      )}
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <div style={{
          width: 56, height: 56, borderRadius: 16, flexShrink: 0,
          background: `linear-gradient(135deg, ${theme.peach}, ${theme.rose})`,
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28,
        }}>{idea.icon}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 17, color: theme.plum, lineHeight: 1.2, margin: '0 0 4px' }}>{idea.title}</div>
          <div style={{ display: 'flex', gap: 8, fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 700, alignItems: 'center' }}>
            <span style={{ color: theme.plumLight }}>⏱ {idea.duration}</span>
            <span style={{ color: theme.plumLight }}>·</span>
            <span style={{
              color: overBudget ? '#C55' : theme.plumLight,
              fontWeight: overBudget ? 900 : 700,
            }}>💰 {idea.cost}{overBudget ? ' ⚠' : ''}</span>
          </div>
        </div>
      </div>
      {whyMatch && (
        <div style={{
          marginTop: 10, padding: '9px 11px', background: theme.sand, borderRadius: 12,
          fontFamily: 'Nunito', fontSize: 12, color: theme.plum, lineHeight: 1.4,
        }}>💡 Matches her <b>{whyMatch}</b></div>
      )}
      {overBudget && (
        <div style={{
          marginTop: 8, padding: '7px 11px', background: '#FCE2DA', borderRadius: 12,
          fontFamily: 'Nunito', fontSize: 11.5, color: '#C55', fontWeight: 700, lineHeight: 1.4,
        }}>Over your {scope === 'big' ? 'big-date' : scope === 'biweekly' ? 'biweekly' : 'small-gesture'} budget — still pickable if you want it.</div>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <Btn size="sm" style={{ flex: 1 }} onClick={onPick}>Pick this 💘</Btn>
      </div>
    </div>
  );
}

function AddIdeaForm({ scope, initial, onAdd, onCancel }) {
  const theme = useTheme();
  const isEdit = !!initial;
  const [title, setTitle] = useState(initial?.title || '');
  const [icon, setIcon] = useState(initial?.icon || '💖');
  const [blurb, setBlurb] = useState(initial?.blurb || '');
  const [duration, setDuration] = useState(initial?.duration || (scope === 'big' ? '3h' : scope === 'biweekly' ? '2h' : '15 min'));
  const [cost, setCost] = useState(initial?.cost || '');
  const [tags, setTags] = useState(initial?.tags?.join(', ') || '');

  const save = () => {
    if (!title.trim()) return;
    const idea = {
      id: initial?.id || `custom_${scope}_${Date.now()}`,
      title: title.trim(), icon, blurb: blurb.trim(),
      duration, cost: cost.trim() || 'Free',
      tags: tags.split(',').map(t => t.trim().toLowerCase()).filter(Boolean),
      custom: true,
    };
    onAdd(idea);
  };

  return (
    <div style={{ background: theme.card, borderRadius: 22, padding: 16, border: `2px dashed ${theme.coral}` }}>
      <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, marginBottom: 10 }}>
        {isEdit ? 'Edit your idea' : 'Your idea'}
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <input value={icon} onChange={e => setIcon(e.target.value.slice(0, 2))} style={{ ...inputStyle, width: 60, flex: 'none', textAlign: 'center', fontSize: 22 }}/>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title" style={inputStyle}/>
      </div>
      <textarea value={blurb} onChange={e => setBlurb(e.target.value)} placeholder="Quick description (optional)"
        style={{ ...inputStyle, marginBottom: 10, minHeight: 50, resize: 'none' }}/>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <input value={duration} onChange={e => setDuration(e.target.value)} placeholder="Duration" style={inputStyle}/>
        <input value={cost} onChange={e => setCost(e.target.value)} placeholder="Cost (e.g. $40)" style={inputStyle}/>
      </div>
      <input value={tags} onChange={e => setTags(e.target.value)}
        placeholder="Tags for matching (comma sep): cook, cozy, pasta" style={{ ...inputStyle, marginBottom: 6 }}/>
      <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, lineHeight: 1.4, marginBottom: 12 }}>
        💡 Tags get matched against her loves/likes. Use words like <i>cozy, thai, flowers, romantic</i> so the idea surfaces when it fits.
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <Btn variant="secondary" size="sm" style={{ flex: 1 }} onClick={onCancel}>Cancel</Btn>
        <Btn size="sm" style={{ flex: 1 }} onClick={save} disabled={!title.trim()}>
          {isEdit ? 'Save changes' : 'Add idea'}
        </Btn>
      </div>
    </div>
  );
}
