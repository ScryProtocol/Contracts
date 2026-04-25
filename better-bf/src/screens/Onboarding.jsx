// First-run walkthrough. Nine steps: welcome → theme pick → basics (names +
// dates) → bio (optional) → likes per category → love languages → budget →
// cadence (small-gesture rhythm) → ready. Theme, budget, and cadence steps
// mutate app state live.

import { useState } from 'react';
import { useTheme, THEMES } from '../theme.js';
import { DEFAULT_STATE } from '../storage.js';
import { PRESETS, LOVE_LANGUAGES, getAllOptions, getRenderGroups } from '../data/presets.js';
import { BUDGETS, DEFAULT_BUDGET } from '../lib/budget.js';
import { SMALL_CADENCES, DEFAULT_CADENCE } from '../lib/cadence.js';
import {
  Blob, Sparkle, Heart, Btn, Chip, PartnerAvatar,
  Field, inputStyle, MiniBtn,
} from '../components/primitives.jsx';

export function Onboarding({ onDone, initial, setTheme, currentTheme, setBudget, currentBudget, setCadence, currentCadence }) {
  const theme = useTheme();
  const [step, setStep] = useState(0);
  const steps = ['welcome', 'theme', 'basics', 'bio', 'likes', 'lovelang', 'budget', 'cadence', 'ready'];
  const [partnerName, setPartnerName] = useState(initial?.profile?.partnerName || '');
  const [userName, setUserName] = useState(initial?.profile?.userName || '');
  const [birthday, setBirthday] = useState(initial?.profile?.birthday || '');
  const [anniversary, setAnniversary] = useState(initial?.profile?.anniversary || '');
  const [bio, setBio] = useState(initial?.profile?.bio || '');
  const [cats, setCats] = useState(() => initial?.profile?.categories || DEFAULT_STATE.profile.categories);
  const [loveLang, setLoveLang] = useState(() => new Set(initial?.profile?.loveLanguages || []));

  const stepName = steps[step];
  const canAdvance =
    stepName === 'welcome' ? true :
    stepName === 'theme' ? true :
    stepName === 'basics' ? partnerName.trim().length > 0 :
    stepName === 'bio' ? true :
    stepName === 'likes' ? true :
    stepName === 'lovelang' ? true :
    stepName === 'budget' ? true :
    stepName === 'cadence' ? true : true;

  const finish = () => {
    const profile = {
      partnerName: partnerName.trim(),
      userName: userName.trim(),
      birthday, anniversary,
      bio: bio.trim(),
      loveLanguages: [...loveLang],
      categories: cats,
    };
    onDone(profile);
  };

  const lovesCount = Object.values(cats).reduce((n, c) => n + (c.loves?.length || 0), 0);

  return (
    <div style={{
      height: '100%', display: 'flex', flexDirection: 'column',
      background: `linear-gradient(180deg, ${theme.cream} 0%, ${theme.peach} 100%)`,
      position: 'relative', overflow: 'hidden',
    }}>
      <Blob color={theme.rose} size={220} style={{ position: 'absolute', top: -60, right: -80, opacity: 0.35 }}/>
      <Blob color={theme.butter} size={160} style={{ position: 'absolute', bottom: 120, left: -50, opacity: 0.4 }}/>

      <div style={{ padding: '28px 24px 16px', display: 'flex', alignItems: 'center', gap: 12, position: 'relative', zIndex: 2 }}>
        {step > 0 && (
          <div onClick={() => setStep(s => s - 1)} className="bf-press" style={{
            width: 38, height: 38, borderRadius: 19, background: 'rgba(255,255,255,0.85)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
            boxShadow: `0 1px 0 rgba(255,255,255,0.7) inset, ${theme.shadow.sm}`,
            border: `1px solid ${theme.sand}66`,
          }}>
            <svg width="10" height="16" viewBox="0 0 10 16"><path d="M8 2 L2 8 L8 14" stroke={theme.plum} strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </div>
        )}
        <div style={{
          flex: 1, height: 8, background: 'rgba(255,255,255,0.6)', borderRadius: 4, overflow: 'hidden',
          boxShadow: '0 1px 2px rgba(38,22,38,0.06) inset',
        }}>
          <div style={{
            width: `${((step+1)/steps.length)*100}%`, height: '100%',
            background: `linear-gradient(90deg, ${theme.coral}, ${theme.coralDeep})`,
            borderRadius: 4, transition: 'width 0.4s cubic-bezier(.2,.7,.3,1)',
          }}/>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', position: 'relative', zIndex: 2 }}>
        {stepName === 'welcome' && <WelcomeStep/>}
        {stepName === 'theme' && <ThemeStep currentTheme={currentTheme} setTheme={setTheme}/>}
        {stepName === 'basics' && <BasicsStep {...{partnerName, setPartnerName, userName, setUserName, birthday, setBirthday, anniversary, setAnniversary}}/>}
        {stepName === 'bio' && <BioStep name={partnerName || 'her'} bio={bio} setBio={setBio}/>}
        {stepName === 'likes' && <LikesStep name={partnerName || 'her'} cats={cats} setCats={setCats}/>}
        {stepName === 'lovelang' && <LoveLangStep name={partnerName || 'her'} selected={loveLang} setSelected={setLoveLang}/>}
        {stepName === 'budget' && <BudgetStep currentBudget={currentBudget} setBudget={setBudget}/>}
        {stepName === 'cadence' && <CadenceStep currentCadence={currentCadence} setCadence={setCadence}/>}
        {stepName === 'ready' && <ReadyStep name={partnerName} lovesCount={lovesCount}/>}
      </div>

      <div style={{ padding: '16px 24px 24px', display: 'flex', gap: 12, position: 'relative', zIndex: 2 }}>
        <Btn size="lg" disabled={!canAdvance}
          onClick={() => stepName === 'ready' ? finish() : setStep(s => Math.min(s + 1, steps.length - 1))}
          style={{ width: '100%' }}>
          {stepName === 'ready' ? "Let's go 💘" : stepName === 'welcome' ? 'Start' : 'Continue'}
        </Btn>
      </div>
    </div>
  );
}

function WelcomeStep() {
  const theme = useTheme();
  return (
    <div style={{ padding: '8px 28px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
      <div style={{ position: 'relative', marginTop: 12 }}>
        <Blob color={theme.coral} size={150} style={{ position: 'absolute', top: -15, left: -15 }}/>
        <div style={{ position: 'relative', zIndex: 1, width: 120, height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Heart size={70} color="#fff"/>
        </div>
      </div>
      <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 38, fontWeight: 400, color: theme.plum, margin: '22px 0 8px', lineHeight: 1.05, letterSpacing: -0.5 }}>
        Be a<br/><span style={{ fontStyle: 'italic', color: theme.coral }}>betterrr boyfriend</span>.
      </h1>
      <p style={{ fontFamily: 'Nunito, system-ui', fontSize: 16, color: theme.plumLight, maxWidth: 300, lineHeight: 1.5, margin: '10px 0 0' }}>
        Helps you plan one big date a month, a date every other week, and small gestures every week — <em>tailored to her</em>.
      </p>
      <div style={{ marginTop: 28, display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
        {[['🗓️', 'A full month planned for you'], ['✨', 'Ideas matched to what she loves'], ['🔥', 'Streaks so you stay consistent']].map(([e, t]) => (
          <div key={t} style={{
            display: 'flex', gap: 12, alignItems: 'center',
            background: theme.card, borderRadius: 18, padding: '11px 15px',
            boxShadow: `0 1px 0 rgba(255,255,255,0.7) inset, ${theme.shadow.sm}`,
            border: `1px solid ${theme.sand}66`,
          }}>
            <div style={{ fontSize: 22 }}>{e}</div>
            <div style={{ fontFamily: 'Nunito', fontSize: 15, color: theme.plum, fontWeight: 600 }}>{t}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ThemeStep({ currentTheme, setTheme }) {
  const theme = useTheme();
  const themes = Object.keys(THEMES);
  const labels = { coral: 'Coral', berry: 'Berry', sage: 'Sage', ocean: 'Ocean', plum: 'Plum', sunset: 'Sunset', dark: 'Dark' };

  return (
    <div style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 30, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        Pick your <span style={{ fontStyle: 'italic', color: theme.coral }}>vibe</span>.
      </h2>
      <p style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plumLight, margin: '0 0 20px' }}>
        Tap to preview. You can change this later in Settings.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {themes.map(name => {
          const t = THEMES[name];
          const active = currentTheme === name;
          return (
            <div key={name} onClick={() => setTheme && setTheme(name)} className="bf-press" style={{
              borderRadius: 20, padding: 13, cursor: 'pointer',
              background: theme.card,
              border: active ? `2px solid ${t.primary}` : `1px solid ${theme.sand}66`,
              boxShadow: active
                ? `0 1px 0 rgba(255,255,255,0.6) inset, 0 8px 22px ${t.primary}33, 0 2px 6px ${t.primary}26`
                : `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
              opacity: active ? 1 : 0.78,
              transform: active ? 'translateY(-1px)' : 'none',
              transition: 'all 0.25s cubic-bezier(.2,.7,.3,1)',
            }}>
              <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
                <div style={{ flex: 2, height: 28, borderRadius: 8, background: t.primary }}/>
                <div style={{ flex: 1, height: 28, borderRadius: 8, background: t.rose }}/>
                <div style={{ flex: 1, height: 28, borderRadius: 8, background: t.butter }}/>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontFamily: 'Nunito', fontSize: 14, fontWeight: 800, color: theme.plum }}>{labels[name]}</div>
                {active && <div style={{ fontSize: 14, color: t.primary, fontWeight: 900 }}>✓</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BasicsStep({ partnerName, setPartnerName, userName, setUserName, birthday, setBirthday, anniversary, setAnniversary }) {
  const theme = useTheme();
  return (
    <div style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 30, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        Tell me about <span style={{ fontStyle: 'italic', color: theme.coral }}>her</span>.
      </h2>
      <p style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plumLight, margin: '0 0 20px' }}>
        Only used to tailor ideas. Everything stays on your device.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label="Her name"><input value={partnerName} onChange={e => setPartnerName(e.target.value)} placeholder="e.g. Ashley" style={inputStyle}/></Field>
        <Field label="Your name (for headers)"><input value={userName} onChange={e => setUserName(e.target.value)} placeholder="e.g. Bob" style={inputStyle}/></Field>
        <div style={{ display: 'flex', gap: 10 }}>
          <Field label="Her birthday" flex><input type="date" value={birthday} onChange={e => setBirthday(e.target.value)} style={inputStyle}/></Field>
          <Field label="Anniversary" flex><input type="date" value={anniversary} onChange={e => setAnniversary(e.target.value)} style={inputStyle}/></Field>
        </div>
        <div style={{ fontFamily: 'Nunito', fontSize: 11.5, color: theme.plumLight, lineHeight: 1.4, marginTop: -4 }}>
          💡 With these dates, we'll add countdowns + special planning for her birthday and your anniversary.
        </div>
      </div>
    </div>
  );
}

function BioStep({ name, bio, setBio }) {
  const theme = useTheme();
  const chars = bio.length;
  return (
    <div style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 28, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        Tell me about <span style={{ fontStyle: 'italic', color: theme.coral }}>{name}</span> & you.
      </h2>
      <p style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plumLight, margin: '0 0 14px', lineHeight: 1.4 }}>
        Freeform. How you met, her personality, inside jokes, what makes the relationship <em>yours</em>. The AI uses this to tailor ideas beyond the tag matching — skip if you'd rather.
      </p>
      <textarea
        value={bio}
        onChange={e => setBio(e.target.value.slice(0, 2000))}
        placeholder={`e.g. ${name} is an architect who collects vintage Pyrex and drags me to every indie bookstore in town. We met at a jazz show three years ago and still go to the same Sunday coffee spot — she always orders a cortado with a side of whatever pastry looks saddest. Hates mornings but tolerates them if there's a croissant involved.`}
        style={{
          ...inputStyle,
          minHeight: 200, resize: 'vertical',
          padding: '12px 14px',
          fontSize: 14, fontWeight: 500, lineHeight: 1.5,
        }}/>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
        <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: theme.plumLight, fontWeight: 600 }}>
          Optional · stays on your device
        </div>
        <div style={{ fontFamily: 'Nunito', fontSize: 10.5, color: chars > 1800 ? '#C55' : theme.plumLight, fontWeight: 600 }}>
          {chars}/2000
        </div>
      </div>
    </div>
  );
}

const CUSTOM_PLACEHOLDERS = {
  Food: 'poke bowls, natural wine…',
  Activities: 'climbing gym, bookstore crawl…',
  Gaming: 'Elden Ring, Palia…',
  Anime: 'Frieren, Vinland Saga…',
  Movies: 'K-dramas, A24 horror…',
  Music: 'Mitski, boygenius…',
  Places: 'that speakeasy on 5th…',
  Gifts: 'peonies, small plants…',
  Vibes: 'slow Sundays, cottagecore…',
};

function LikesStep({ name, cats, setCats }) {
  const theme = useTheme();
  const [activeCat, setActiveCat] = useState('Food');
  const [newItem, setNewItem] = useState('');
  const current = cats[activeCat] || { loves: [], likes: [], dislikes: [] };

  const toggle = (item, kind) => {
    setCats(prev => {
      const next = JSON.parse(JSON.stringify(prev));
      const c = next[activeCat] || (next[activeCat] = { loves: [], likes: [], dislikes: [] });
      c.loves = c.loves.filter(x => x !== item);
      c.likes = c.likes.filter(x => x !== item);
      c.dislikes = c.dislikes.filter(x => x !== item);
      const wasIn = current[kind].includes(item);
      if (!wasIn) c[kind].push(item);
      return next;
    });
  };

  const addCustom = () => {
    const t = newItem.trim();
    if (!t) return;
    if (!current.loves.includes(t) && !current.likes.includes(t) && !current.dislikes.includes(t)) {
      setCats(prev => {
        const next = JSON.parse(JSON.stringify(prev));
        const c = next[activeCat] || (next[activeCat] = { loves: [], likes: [], dislikes: [] });
        c.loves.push(t);
        return next;
      });
    }
    setNewItem('');
  };

  const removeItem = (item) => {
    setCats(prev => {
      const next = JSON.parse(JSON.stringify(prev));
      const c = next[activeCat];
      if (!c) return next;
      c.loves = c.loves.filter(x => x !== item);
      c.likes = c.likes.filter(x => x !== item);
      c.dislikes = c.dislikes.filter(x => x !== item);
      return next;
    });
  };

  const allOptions = getAllOptions(activeCat);
  const groups = getRenderGroups(activeCat);
  const customItems = [...current.loves, ...current.likes, ...current.dislikes]
    .filter(i => !allOptions.includes(i));

  return (
    <div style={{ padding: '8px 22px' }}>
      <h2 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 26, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        What does <span style={{ fontStyle: 'italic', color: theme.coral }}>{name}</span> love?
      </h2>
      <p style={{ fontFamily: 'Nunito', fontSize: 13, color: theme.plumLight, margin: '0 0 14px' }}>
        Tap 💘 for <b>love</b>, 👍 for <b>like</b>, 🚫 for <b>dislike</b>. Add your own too.
      </p>

      <div style={{ display: 'flex', gap: 6, marginBottom: 14, overflowX: 'auto', paddingBottom: 4 }}>
        {Object.entries(PRESETS).map(([id, p]) => (
          <Chip key={id} onClick={() => setActiveCat(id)} active={activeCat === id}>
            {p.emoji} {id}
          </Chip>
        ))}
      </div>

      {groups.map(g => (
        <GroupedOptions
          key={g.groupName || 'flat'}
          group={g}
          current={current}
          toggle={toggle}
          theme={theme}
        />
      ))}

      {customItems.length > 0 && (
        <GroupedOptions
          group={{ groupName: 'Your additions', emoji: '✍️', options: customItems }}
          current={current}
          toggle={toggle}
          theme={theme}
          isCustomGroup
          onRemove={removeItem}
        />
      )}

      <div style={{ marginTop: 14, display: 'flex', gap: 6 }}>
        <input
          value={newItem} onChange={e => setNewItem(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && addCustom()}
          placeholder={`Add your own — e.g. "${CUSTOM_PLACEHOLDERS[activeCat] || 'anything she loves'}"`}
          style={{ ...inputStyle, padding: '11px 14px', fontSize: 14 }}
        />
        <Btn size="sm" onClick={addCustom}>+ Add</Btn>
      </div>

      <div style={{ marginTop: 16, background: 'rgba(255,255,255,0.55)', padding: 12, borderRadius: 14, display: 'flex', gap: 10, alignItems: 'center' }}>
        <div style={{ fontSize: 20 }}>💡</div>
        <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, lineHeight: 1.4 }}>
          The more you add, the better ideas match. You can edit this anytime from her profile.
        </div>
      </div>
    </div>
  );
}

function GroupedOptions({ group, current, toggle, theme, isCustomGroup, onRemove }) {
  return (
    <div style={{ marginBottom: 14 }}>
      {group.groupName && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '10px 0 8px' }}>
          <span style={{ fontSize: 14 }}>{group.emoji}</span>
          <span style={{ fontFamily: 'Nunito', fontSize: 11, fontWeight: 800, color: theme.plumLight, textTransform: 'uppercase', letterSpacing: 0.7 }}>
            {group.groupName}
          </span>
          <div style={{ flex: 1, height: 1, background: 'rgba(0,0,0,0.06)' }}/>
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {group.options.map(opt => {
          const isLove = current.loves.includes(opt);
          const isLike = current.likes.includes(opt);
          const isDislike = current.dislikes.includes(opt);
          const borderColor = isLove ? theme.coral : isDislike ? theme.plumLight : isLike ? theme.sage : 'transparent';
          return (
            <div key={opt} style={{
              display: 'flex', alignItems: 'center',
              background: theme.card, borderRadius: 999,
              padding: '3px 4px 3px 12px',
              border: `2px solid ${borderColor}`,
            }}>
              <span style={{ fontFamily: 'Nunito', fontWeight: 700, fontSize: 12.5, color: theme.plum, marginRight: 6 }}>
                {opt}
                {isCustomGroup && <span style={{ color: theme.coral, marginLeft: 3 }}>*</span>}
              </span>
              <MiniBtn active={isLove} color={theme.coral} onClick={() => toggle(opt, 'loves')}>
                <Heart size={10} color={isLove ? '#fff' : theme.coral}/>
              </MiniBtn>
              <MiniBtn active={isLike} color={theme.sage} onClick={() => toggle(opt, 'likes')}>
                <span style={{ fontSize: 10, color: isLike ? '#fff' : theme.sage }}>👍</span>
              </MiniBtn>
              <MiniBtn active={isDislike} color={theme.plumLight} onClick={() => toggle(opt, 'dislikes')}>
                <svg width="10" height="10" viewBox="0 0 12 12"><path d="M2 2 L10 10 M10 2 L2 10" stroke={isDislike ? '#fff' : theme.plumLight} strokeWidth="2" strokeLinecap="round"/></svg>
              </MiniBtn>
              {isCustomGroup && (
                <div onClick={() => onRemove(opt)} style={{
                  width: 20, height: 20, borderRadius: 10, background: 'transparent', color: theme.plumLight,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', marginLeft: 1, fontSize: 14,
                }}>×</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function LoveLangStep({ name, selected, setSelected }) {
  const theme = useTheme();
  const toggle = (id) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };
  return (
    <div style={{ padding: '8px 24px' }}>
      <h2 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 28, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        Her <span style={{ fontStyle: 'italic', color: theme.coral }}>love languages</span>?
      </h2>
      <p style={{ fontFamily: 'Nunito', fontSize: 13, color: theme.plumLight, margin: '0 0 18px' }}>
        Pick up to two. Guess if you don't know — you can refine later.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        {LOVE_LANGUAGES.map(l => {
          const isSel = selected.has(l.id);
          return (
            <div key={l.id} onClick={() => toggle(l.id)} style={{
              display: 'flex', alignItems: 'center', gap: 14,
              background: theme.card,
              border: isSel ? `2.5px solid ${theme.coral}` : '2.5px solid transparent',
              borderRadius: 20, padding: '12px 14px', cursor: 'pointer',
              opacity: isSel ? 1 : 0.75,
            }}>
              <div style={{ fontSize: 28 }}>{l.emoji}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: 'Nunito', fontWeight: 800, fontSize: 15, color: theme.plum }}>{l.id}</div>
                <div style={{ fontFamily: 'Nunito', fontSize: 12.5, color: theme.plumLight, marginTop: 1 }}>{l.desc}</div>
              </div>
              <div style={{
                width: 24, height: 24, borderRadius: 12,
                background: isSel ? theme.coral : 'rgba(0,0,0,0.05)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                {isSel && <svg width="12" height="9" viewBox="0 0 14 10"><path d="M1 5 L5 9 L13 1" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BudgetStep({ currentBudget, setBudget }) {
  const theme = useTheme();
  const active = currentBudget || DEFAULT_BUDGET;
  return (
    <div style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 30, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        What's your <span style={{ fontStyle: 'italic', color: theme.coral }}>budget</span>?
      </h2>
      <p style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plumLight, margin: '0 0 16px' }}>
        Applies to the planner. You can change it any time in Settings, and over-budget ideas are still pickable.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {BUDGETS.map(b => {
          const on = active === b.id;
          return (
            <div key={b.id} onClick={() => setBudget && setBudget(b.id)} className="bf-press" style={{
              borderRadius: 18, padding: '13px 15px', cursor: 'pointer',
              background: theme.card,
              border: on ? `2px solid ${theme.coral}` : `1px solid ${theme.sand}66`,
              boxShadow: on
                ? `0 1px 0 rgba(255,255,255,0.6) inset, 0 8px 22px ${theme.coralDeep}33, 0 2px 6px ${theme.coralDeep}26`
                : `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
              transition: 'all 0.25s cubic-bezier(.2,.7,.3,1)',
              transform: on ? 'translateY(-1px)' : 'none',
              display: 'flex', alignItems: 'center', gap: 12,
              opacity: on ? 1 : 0.78,
            }}>
              <div style={{ fontSize: 26 }}>{b.emoji}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, lineHeight: 1.1 }}>{b.label}</div>
                <div style={{ fontFamily: 'Nunito', fontSize: 11.5, color: theme.plumLight, fontWeight: 600, marginTop: 2 }}>
                  {b.caps
                    ? `small ≤$${b.caps.small} · biweekly ≤$${b.caps.biweekly} · big ≤$${b.caps.big}`
                    : 'No caps — show everything'}
                </div>
              </div>
              {on && <div style={{ color: theme.coral, fontSize: 18, fontWeight: 900 }}>✓</div>}
            </div>
          );
        })}
      </div>
      <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, lineHeight: 1.4, marginTop: 12 }}>
        💡 Ideas with unclear cost ("Varies", "Gift") are never filtered — you'll always see those.
      </div>
    </div>
  );
}

function CadenceStep({ currentCadence, setCadence }) {
  const theme = useTheme();
  const active = currentCadence || DEFAULT_CADENCE;
  return (
    <div style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 28, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        How often <span style={{ fontStyle: 'italic', color: theme.coral }}>small gestures</span>?
      </h2>
      <p style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plumLight, margin: '0 0 16px', lineHeight: 1.4 }}>
        Tiny things — morning coffee, a hand-written note, a specific compliment. Pick a rhythm that feels sustainable; you can change it later.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {SMALL_CADENCES.map(c => {
          const on = active === c.id;
          return (
            <div key={c.id} onClick={() => setCadence && setCadence(c.id)} className="bf-press" style={{
              borderRadius: 18, padding: '13px 15px', cursor: 'pointer',
              background: theme.card,
              border: on ? `2px solid ${theme.coral}` : `1px solid ${theme.sand}66`,
              boxShadow: on
                ? `0 1px 0 rgba(255,255,255,0.6) inset, 0 8px 22px ${theme.coralDeep}33, 0 2px 6px ${theme.coralDeep}26`
                : `0 1px 0 rgba(255,255,255,0.6) inset, ${theme.shadow.sm}`,
              transition: 'all 0.25s cubic-bezier(.2,.7,.3,1)',
              transform: on ? 'translateY(-1px)' : 'none',
              display: 'flex', alignItems: 'center', gap: 12,
              opacity: on ? 1 : 0.78,
            }}>
              <div style={{ fontSize: 26 }}>{c.emoji}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 18, color: theme.plum, lineHeight: 1.1 }}>
                  {c.label} <span style={{ fontFamily: 'Nunito', fontSize: 12, color: theme.plumLight, fontWeight: 700 }}>· {c.perWeek}×/week</span>
                </div>
                <div style={{ fontFamily: 'Nunito', fontSize: 11.5, color: theme.plumLight, fontWeight: 600, marginTop: 2 }}>
                  {c.blurb}
                </div>
              </div>
              {on && <div style={{ color: theme.coral, fontSize: 18, fontWeight: 900 }}>✓</div>}
            </div>
          );
        })}
      </div>
      <div style={{ fontFamily: 'Nunito', fontSize: 11, color: theme.plumLight, lineHeight: 1.4, marginTop: 12 }}>
        💡 Start with what feels doable — you can always go up.
      </div>
    </div>
  );
}

function ReadyStep({ name, lovesCount }) {
  const theme = useTheme();
  return (
    <div style={{ padding: '32px 28px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
      <div style={{ position: 'relative', marginTop: 10 }}>
        <Sparkle size={26} color={theme.butter} style={{ position: 'absolute', top: -8, right: -24 }}/>
        <Sparkle size={18} color={theme.rose} style={{ position: 'absolute', top: 24, left: -24 }}/>
        <Sparkle size={20} color={theme.coral} style={{ position: 'absolute', bottom: 4, right: -14 }}/>
        <PartnerAvatar size={120} name={name}/>
      </div>
      <h1 style={{ fontFamily: '"DM Serif Display", serif', fontSize: 30, color: theme.plum, margin: '22px 0 6px', lineHeight: 1.1 }}>
        {name || 'Her'}'s profile is <span style={{ fontStyle: 'italic', color: theme.coral }}>ready</span>.
      </h1>
      <p style={{ fontFamily: 'Nunito', fontSize: 14, color: theme.plumLight, maxWidth: 280, lineHeight: 1.5 }}>
        {lovesCount > 0
          ? `${lovesCount} things she loves logged. I'll plan the next 4 weeks based on her vibe.`
          : `I'll start with a general plan — you can add her loves anytime from her profile.`}
      </p>
    </div>
  );
}
