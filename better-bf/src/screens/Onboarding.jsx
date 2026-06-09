// First-run walkthrough. Steps: welcome → partner-kind (boyfriend/girlfriend
// you're dating) → theme pick → basics (names + dates) → AI choice →
// bio (optional) → likes per category → love languages → budget → cadence → ready. Theme,
// budget, and cadence steps mutate app state live.

import { useState, useEffect } from 'react';
import { useTheme, THEMES } from '../theme.js';
import { DEFAULT_STATE } from '../storage.js';
import { PRESETS, LOVE_LANGUAGES, getAllOptions, getRenderGroups } from '../data/presets.js';
import { BUDGETS, DEFAULT_BUDGET } from '../lib/budget.js';
import { SMALL_CADENCES, DEFAULT_CADENCE } from '../lib/cadence.js';
import { DATE_FREQUENCIES, DEFAULT_DATE_FREQ } from '../lib/dateFreq.js';
import { pronouns } from '../lib/pronouns.js';
import { generateAIProfile } from '../lib/ai.js';
import {
  Sparkle, Heart, Btn, Chip, PartnerAvatar, BackBtn,
  Field, inputStyle, MiniBtn,
} from '../components/primitives.jsx';
import { getGlass } from '../lib/aurora.jsx';

// Candy clay field — opaque white face + soft sand rim (the inputStyle token),
// with a faint inner top shadow so it reads as gently moulded, not flat.
const candyField = {
  ...inputStyle,
  boxShadow: 'inset 0 2px 4px rgba(74,47,64,0.05)',
};

// Handwritten accent — Shantell Sans italic in the brand deep colour, sized to
// the surrounding heading. The signature candy highlight for a key word.
const scribbleAccent = (theme) => ({
  fontFamily: "'Fraunces', Georgia, serif",
  fontStyle: 'italic',
  fontWeight: 600,
  color: theme.primaryDeep || theme.coralDeep,
});

// Selectable option row. Resting = puffy white clay (getGlass, dark-mode aware);
// selected = warm→coral gradient with a ledge glow.
const optionStyle = (theme, on) => {
  const s = theme.shadow || '238,61,127';
  return {
    cursor: 'pointer',
    display: 'flex', alignItems: 'center', gap: 14,
    transition: 'transform 0.16s var(--bf-boing), box-shadow 0.2s var(--bf-ease-soft)',
    ...(on
      ? {
          background: `linear-gradient(135deg, ${theme.warm}, ${theme.coral})`,
          color: '#fff',
          border: '2px solid transparent',
          boxShadow: `0 16px 34px -16px rgba(${s},0.7), 0 3px 0 ${theme.coralDeep}, inset 0 1px 0 rgba(255,255,255,0.4)`,
        }
      : getGlass(theme)),
    borderRadius: 18, padding: '14px 16px',
  };
};

export function Onboarding({ onDone, initial, setTheme, currentTheme, setBudget, currentBudget, setCadence, currentCadence, setDateFreq, currentDateFreq, setAiEnabled, currentAiEnabled }) {
  const theme = useTheme();
  const [step, setStep] = useState(0);
  const aiOn = currentAiEnabled !== false;
  const steps = ['welcome', 'partnerkind', 'theme', 'basics', 'bio', 'likes', 'lovelang', 'budget', 'datefreq', 'cadence', 'ai', 'ready'];
  const [partnerKind, setPartnerKind] = useState(initial?.profile?.partnerKind || 'girlfriend');
  const [partnerName, setPartnerName] = useState(initial?.profile?.partnerName || '');
  const [userName, setUserName] = useState(initial?.profile?.userName || '');
  const [birthday, setBirthday] = useState(initial?.profile?.birthday || '');
  const [anniversary, setAnniversary] = useState(initial?.profile?.anniversary || '');
  const [city, setCity] = useState(initial?.profile?.city || '');
  const [bio, setBio] = useState(initial?.profile?.bio || '');
  const [cats, setCats] = useState(() => initial?.profile?.categories || DEFAULT_STATE.profile.categories);
  const [loveLang, setLoveLang] = useState(() => new Set(initial?.profile?.loveLanguages || []));

  const p = pronouns({ partnerKind });

  const stepName = steps[step];
  const canAdvance =
    stepName === 'welcome' ? true :
    stepName === 'partnerkind' ? true :
    stepName === 'ai' ? true :
    stepName === 'theme' ? true :
    stepName === 'basics' ? partnerName.trim().length > 0 :
    stepName === 'bio' ? true :
    stepName === 'likes' ? true :
    stepName === 'lovelang' ? true :
    stepName === 'budget' ? true :
    stepName === 'datefreq' ? true :
    stepName === 'cadence' ? true : true;

  const finish = () => {
    const profile = {
      partnerKind,
      partnerName: partnerName.trim(),
      userName: userName.trim(),
      birthday, anniversary,
      city: city.trim(),
      bio: bio.trim(),
      loveLanguages: [...loveLang],
      categories: cats,
      aiEnabled: aiOn,
    };
    onDone(profile);
  };

  const lovesCount = Object.values(cats).reduce((n, c) => n + (c.loves?.length || 0), 0);
  const advance = async () => {
    if (stepName === 'ready') {
      finish();
      return;
    }

    setStep(s => Math.min(s + 1, steps.length - 1));
  };
  const nextLabel =
    stepName === 'ready' ? (initial?.partnerName ? 'Generate plan ✨' : "Let's go 💘") :
    stepName === 'welcome' ? 'Start' : 'Continue';

  return (
    <div style={{
      height: '100%', display: 'flex', flexDirection: 'column',
      position: 'relative', overflow: 'hidden',
    }}>
      <div style={{ padding: '28px 24px 16px', display: 'flex', alignItems: 'center', gap: 12, position: 'relative', zIndex: 2 }}>
        {step > 0 && <BackBtn onClick={() => setStep(s => s - 1)}/>}
        <div style={{ flex: 1, height: 8, background: theme.sand, borderRadius: 4, overflow: 'hidden' }}>
          <div style={{
            width: `${((step+1)/steps.length)*100}%`, height: '100%',
            background: `linear-gradient(90deg, ${theme.warm}, ${theme.coral})`,
            borderRadius: 4, transition: 'width 0.4s var(--bf-ease-soft)',
          }}/>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', position: 'relative', zIndex: 2 }}>
        {stepName === 'welcome' && <WelcomeStep p={p}/>}
        {stepName === 'partnerkind' && <PartnerKindStep partnerKind={partnerKind} setPartnerKind={setPartnerKind}/>}
        {stepName === 'ai' && <AIStep currentAiEnabled={aiOn} setAiEnabled={setAiEnabled}/>}
        {stepName === 'theme' && <ThemeStep currentTheme={currentTheme} setTheme={setTheme}/>}
        {stepName === 'basics' && <BasicsStep p={p} {...{partnerName, setPartnerName, userName, setUserName, birthday, setBirthday, anniversary, setAnniversary, city, setCity}}/>}
        {stepName === 'bio' && <BioStep p={p} name={partnerName || p.obj} bio={bio} setBio={setBio} />}
        {stepName === 'likes' && <LikesStep p={p} name={partnerName || p.obj} cats={cats} setCats={setCats}/>}
        {stepName === 'lovelang' && <LoveLangStep p={p} name={partnerName || p.obj} selected={loveLang} setSelected={setLoveLang}/>}
        {stepName === 'budget' && <BudgetStep currentBudget={currentBudget} setBudget={setBudget}/>}
        {stepName === 'datefreq' && <DateFreqStep currentDateFreq={currentDateFreq} setDateFreq={setDateFreq}/>}
        {stepName === 'cadence' && <CadenceStep currentCadence={currentCadence} setCadence={setCadence}/>}
        {stepName === 'ready' && <ReadyStep p={p} name={partnerName} lovesCount={lovesCount}/>}
      </div>

      <div style={{ padding: '16px 24px 24px', display: 'flex', gap: 12, position: 'relative', zIndex: 2 }}>
        <Btn size="lg" disabled={!canAdvance}
          onClick={advance}
          style={{ width: '100%' }}>
          {nextLabel}
        </Btn>
      </div>
    </div>
  );
}

function mergeTagList(existing, generated, taken) {
  const out = Array.isArray(existing) ? [...existing] : [];
  for (const raw of generated || []) {
    const item = String(raw || '').trim();
    const key = item.toLowerCase();
    if (!item || taken.has(key)) continue;
    taken.add(key);
    out.push(item);
  }
  return out;
}

function mergeGeneratedCategories(current, generated = {}) {
  const merged = {};
  const categories = Object.keys(DEFAULT_STATE.profile.categories);
  for (const cat of categories) {
    const existing = current?.[cat] || DEFAULT_STATE.profile.categories[cat];
    const incoming = generated?.[cat] || {};
    const taken = new Set([
      ...(existing.loves || []),
      ...(existing.likes || []),
      ...(existing.dislikes || []),
    ].map(x => String(x).toLowerCase()));

    const loves = mergeTagList(existing.loves, incoming.loves, taken);
    const likes = mergeTagList(existing.likes, incoming.likes, taken);
    const dislikes = mergeTagList(existing.dislikes, incoming.dislikes, taken);
    merged[cat] = { loves, likes, dislikes };
  }
  return merged;
}

  function mergeLoveLanguages(existing, generated = []) {
    const next = new Set(existing || []);
    for (const raw of generated || []) {
      if (next.size >= 2) break;
      const item = String(raw || '').trim();
      if (item) next.add(item);
  }
  return next;
}

function PartnerKindStep({ partnerKind, setPartnerKind }) {
  const theme = useTheme();
  const opts = [
    { id: 'girlfriend', emoji: '👩', label: 'Girlfriend', sub: 'I want to be a betterrr boyfriend' },
    { id: 'boyfriend',  emoji: '👨', label: 'Boyfriend',  sub: 'I want to be a betterrr girlfriend' },
  ];
  return (
    <div className="bf-rise" style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 30, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        I want to be <span style={scribbleAccent(theme)}>better</span> for my
      </h2>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 14, color: theme.plumLight, margin: '0 0 18px' }}>
        This helps us tailor date ideas and suggestions to your relationship. You can change this later in Settings.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {opts.map(o => {
          const on = partnerKind === o.id;
          return (
            <div key={o.id} onClick={() => setPartnerKind(o.id)} className="bf-press" style={optionStyle(theme, on)}>
              <div style={{ fontSize: 32 }}>{o.emoji}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 19, color: on ? '#fff' : theme.plum, lineHeight: 1.1 }}>{o.label}</div>
                <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 12.5, color: on ? 'rgba(255,255,255,0.92)' : theme.plumLight, fontWeight: 700, marginTop: 3 }}>{o.sub}</div>
              </div>
              {on && <div style={{ color: '#fff', fontSize: 18, fontWeight: 900 }}>✓</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AIStep({ currentAiEnabled, setAiEnabled }) {
  const theme = useTheme();
  const opts = [
    { id: true,  emoji: '🪄', label: 'Use AI',     sub: 'Custom ideas grounded in your bio + likes' },
    { id: false, emoji: '📚', label: 'Skip AI',    sub: 'Just the built-in idea library — fully offline' },
  ];
  return (
    <div className="bf-rise" style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 30, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        Want a <span style={scribbleAccent(theme)}>personalized</span> experience with AI-generated date ideas?
      </h2>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 14, color: theme.plumLight, margin: '0 0 18px' }}>
AI suggestions are generated based on your partner's profile and your relationship details, providing personalized date ideas. If you prefer a more traditional approach, you can skip AI and explore our built-in idea library, which is fully offline and doesn't require any data input.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {opts.map(o => {
          const on = currentAiEnabled === o.id;
          return (
            <div key={String(o.id)} onClick={() => setAiEnabled && setAiEnabled(o.id)} className="bf-press" style={optionStyle(theme, on)}>
              <div style={{ fontSize: 32 }}>{o.emoji}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 19, color: on ? '#fff' : theme.plum, lineHeight: 1.1 }}>{o.label}</div>
                <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 12.5, color: on ? 'rgba(255,255,255,0.92)' : theme.plumLight, fontWeight: 700, marginTop: 3 }}>{o.sub}</div>
              </div>
              {on && <div style={{ color: '#fff', fontSize: 18, fontWeight: 900 }}>✓</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function WelcomeStep({ p }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  return (
    <div className="bf-rise" style={{ padding: '8px 28px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
      <div style={{ position: 'relative', marginTop: 16 }}>
        <Sparkle className="bf-shimmer" size={20} color={theme.butter} style={{ position: 'absolute', top: -6, right: -28 }}/>
        <Sparkle className="bf-shimmer" size={14} color={theme.rose} style={{ position: 'absolute', top: 28, left: -28, animationDelay: '0.7s' }}/>
        <Sparkle className="bf-shimmer" size={16} color={theme.coral} style={{ position: 'absolute', bottom: 8, right: -14, animationDelay: '1.4s' }}/>
        <div className="bf-bob" style={{
          position: 'relative', zIndex: 1, width: 132, height: 132,
          borderRadius: '50%',
          background: theme.coral,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: `0 22px 46px -18px ${theme.coral}cc, inset 0 2px 0 rgba(255,255,255,0.45)`,
        }}>
          <Heart size={70} color="#fff" style={{ filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.18))' }}/>
        </div>
      </div>
      <h1 style={{ fontFamily: "'Fraunces', Georgia, serif", fontSize: 40, fontWeight: 700, color: theme.plum, margin: '26px 0 8px', lineHeight: 1.02, letterSpacing: -0.6 }}>
        Be a<br/><span style={scribbleAccent(theme)}>betterrr <Brand></Brand></span>.
      </h1>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 15.5, color: theme.plumLight, maxWidth: 300, lineHeight: 1.55, margin: '10px 0 0' }}>
        Helps you plan one big date a month, a date every other week, and small gestures every week — <em>tailored to {p.obj}</em>.
      </p>
      <div style={{ marginTop: 28, display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
        {[['🗓️', 'A full month planned for you'], ['✨', `Ideas matched to what ${p.subj} loves`], ['🔥', 'Streaks so you stay consistent']].map(([e, t], i) => (
          <div
            key={t}
            className={`bf-rise-${i+1}`}
            style={{
              ...glass, borderRadius: 16,
              display: 'flex', gap: 12, alignItems: 'center',
              padding: '12px 14px',
            }}>
            <div style={{ fontSize: 22 }}>{e}</div>
            <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 14.5, color: theme.plum, fontWeight: 700, textAlign: 'left' }}>{t}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ThemeStep({ currentTheme, setTheme }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const themes = Object.keys(THEMES);
  const labels = { coral: 'Coral', berry: 'Berry', sage: 'Sage', ocean: 'Ocean', plum: 'Plum', sunset: 'Sunset', dark: 'Dark', blue: 'Blue', cobalt: 'Cobalt', midnight: 'Midnight' };
  const labelFor = (name) => labels[name] || name.charAt(0).toUpperCase() + name.slice(1);

  return (
    <div className="bf-rise" style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 30, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        Pick your <span style={scribbleAccent(theme)}>vibe</span>.
      </h2>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 14, color: theme.plumLight, margin: '0 0 20px' }}>
        Tap to preview. You can change this later in Settings.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {themes.map(name => {
          const t = THEMES[name];
          const active = currentTheme === name;
          return (
            <div key={name} onClick={() => setTheme && setTheme(name)} className="bf-press" style={{
              ...(active
                ? {
                    background: `linear-gradient(135deg, ${t.coral || t.primary}, ${t.coralDeep || t.primary})`,
                    border: '2px solid transparent',
                    boxShadow: `0 16px 34px -16px ${t.primary}aa, inset 0 1px 0 rgba(255,255,255,0.4)`,
                  }
                : glass),
              borderRadius: 18, padding: 12, cursor: 'pointer',
              transition: 'transform 0.16s var(--bf-boing), box-shadow 0.2s var(--bf-ease-soft)',
            }}>
              <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
                <div style={{ flex: 2, height: 28, borderRadius: 8, background: t.primary }}/>
                <div style={{ flex: 1, height: 28, borderRadius: 8, background: t.rose }}/>
                <div style={{ flex: 1, height: 28, borderRadius: 8, background: t.butter }}/>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 14, fontWeight: 800, color: active ? '#fff' : theme.plum }}>{labelFor(name)}</div>
                {active && <div style={{ fontSize: 14, color: '#fff', fontWeight: 900 }}>✓</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BasicsStep({ p, partnerName, setPartnerName, userName, setUserName, birthday, setBirthday, anniversary, setAnniversary, city, setCity }) {
  const theme = useTheme();
  const examplePartner = p.kind === 'boyfriend' ? 'Alex' : 'Ashley';
  const exampleUser = p.kind === 'boyfriend' ? 'Sam' : 'Bob';
  return (
    <div className="bf-rise" style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 30, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        Tell me about <span style={scribbleAccent(theme)}>{p.obj}</span>.
      </h2>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 14, color: theme.plumLight, margin: '0 0 20px' }}>
        Only used to tailor ideas. You'll choose whether AI can use it next.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label={`${p.possCap} name`}><input value={partnerName} onChange={e => setPartnerName(e.target.value)} placeholder={`e.g. ${examplePartner}`} style={candyField}/></Field>
        <Field label="Your name (for headers)"><input value={userName} onChange={e => setUserName(e.target.value)} placeholder={`e.g. ${exampleUser}`} style={candyField}/></Field>
        <Field label="Your city (for date spots)"><input value={city} onChange={e => setCity(e.target.value)} placeholder="e.g. Brooklyn, NY" style={candyField}/></Field>
        <div style={{ display: 'flex', gap: 10 }}>
          <Field label={`${p.possCap} birthday`} flex><input type="date" value={birthday} onChange={e => setBirthday(e.target.value)} style={candyField}/></Field>
          <Field label="Anniversary" flex><input type="date" value={anniversary} onChange={e => setAnniversary(e.target.value)} style={candyField}/></Field>
        </div>
        <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 11.5, color: theme.plumLight, lineHeight: 1.4, marginTop: -4 }}>
          💡 With these dates, we'll add countdowns + special planning for {p.poss} birthday and your anniversary.
        </div>
      </div>
    </div>
  );
}

function BioStep({ p, name, bio, setBio }) {
  const theme = useTheme();
  const chars = bio.length;
  const examplePlaceholder = p.kind === 'boyfriend'
    ? `e.g. ${name} is an architect who collects vintage Leicas and drags me to every record store in town. We met at a basement show three years ago and still go to the same Sunday coffee spot — he always orders a black drip with whatever pastry looks saddest. Hates mornings but tolerates them if there's a croissant involved.`
    : `e.g. ${name} is an architect who collects vintage Pyrex and drags me to every indie bookstore in town. We met at a jazz show three years ago and still go to the same Sunday coffee spot — she always orders a cortado with a side of whatever pastry looks saddest. Hates mornings but tolerates them if there's a croissant involved.`;
  return (
    <div className="bf-rise" style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 28, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        Tell me about <span style={scribbleAccent(theme)}>{name}</span> & you.
      </h2>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 14, color: theme.plumLight, margin: '0 0 14px', lineHeight: 1.4 }}>
        Freeform. How you met, {p.poss} personality, inside jokes, what makes the relationship <em>yours</em>. Optional · stays on your device.
      </p>
      <textarea
        value={bio}
        onChange={e => setBio(e.target.value.slice(0, 2000))}
        placeholder={examplePlaceholder}
        style={{
          ...candyField,
          minHeight: 200, resize: 'vertical',
          padding: '12px 14px',
          fontSize: 14, fontWeight: 700, lineHeight: 1.5,
        }}/>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
        <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 10.5, color: chars > 1800 ? theme.danger : theme.plumLight, fontWeight: 700 }}>
          {chars}/2000
        </div>
      </div>
    </div>
  );
}

const CUSTOM_PLACEHOLDERS_FEM = {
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

const CUSTOM_PLACEHOLDERS_MASC = {
  Food: 'smash burgers, bourbon flights…',
  Activities: 'climbing gym, top-golf…',
  Gaming: 'Elden Ring, Helldivers…',
  Anime: 'Vinland Saga, Berserk…',
  Movies: 'A24, kung-fu flicks…',
  Music: 'Tyler the Creator, Phoebe Bridgers…',
  Places: 'that speakeasy on 5th…',
  Gifts: 'mechanical watches, cast iron…',
  Vibes: 'gym rat, gearhead…',
};

function LikesStep({ p, name, cats, setCats }) {
  const theme = useTheme();
  const glass = getGlass(theme);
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
    <div className="bf-rise" style={{ padding: '8px 22px' }}>
      <h2 style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 26, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        What does <span style={scribbleAccent(theme)}>{name}</span> love?
      </h2>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 13, color: theme.plumLight, margin: '0 0 14px' }}>
        Tap 💘 for <b>love</b>, 👍 for <b>like</b>, 🚫 for <b>dislike</b>. Add your own too.
      </p>

      <div className="bf-chip-strip" style={{ display: 'flex', gap: 6, marginBottom: 14, overflowX: 'auto', paddingBottom: 4 }}>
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
          placeholder={`Add your own — e.g. "${(p.kind === 'boyfriend' ? CUSTOM_PLACEHOLDERS_MASC : CUSTOM_PLACEHOLDERS_FEM)[activeCat] || `anything ${p.subj} loves`}"`}
          style={{ ...candyField, padding: '11px 14px', fontSize: 14 }}
        />
        <Btn size="sm" onClick={addCustom}>+ Add</Btn>
      </div>

      <div style={{
        ...glass, borderRadius: 16,
        marginTop: 16,
        padding: 12, display: 'flex', gap: 10, alignItems: 'center',
      }}>
        <div style={{ fontSize: 20 }}>💡</div>
        <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 12.5, color: theme.plumLight, lineHeight: 1.4, fontWeight: 700 }}>
          The more you add, the better ideas match. You can edit this anytime from {p.poss} profile.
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
          <span style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 11, fontWeight: 800, color: theme.plumLight, textTransform: 'uppercase', letterSpacing: 0.7 }}>
            {group.groupName}
          </span>
          <div style={{ flex: 1, height: 2, background: theme.sand, borderRadius: 2 }}/>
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
              background: theme.card,
              borderRadius: 999,
              padding: '3px 4px 3px 12px',
              border: borderColor === 'transparent'
                ? `2px solid ${theme.sand}`
                : `1.5px solid ${borderColor}`,
              boxShadow: `0 4px 10px -6px rgba(${theme.shadow || '238,61,127'},0.25)`,
            }}>
              <span style={{ fontFamily: "'Karla', system-ui, sans-serif", fontWeight: 700, fontSize: 12.5, color: theme.plum, marginRight: 6 }}>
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

function LoveLangStep({ p, name, selected, setSelected }) {
  const theme = useTheme();
  const toggle = (id) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };
  return (
    <div className="bf-rise" style={{ padding: '8px 24px' }}>
      <h2 style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 28, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        {p.possCap} <span style={scribbleAccent(theme)}>love languages</span>?
      </h2>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 13, color: theme.plumLight, margin: '0 0 18px' }}>
        Pick up to two. Guess if you don't know — you can refine later.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        {LOVE_LANGUAGES.map(l => {
          const isSel = selected.has(l.id);
          return (
            <div key={l.id} onClick={() => toggle(l.id)} className="bf-press" style={{
              ...optionStyle(theme, isSel),
              borderRadius: 20, padding: '12px 14px',
            }}>
              <div style={{ fontSize: 28 }}>{l.emoji}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontWeight: 800, fontSize: 15, color: isSel ? '#fff' : theme.plum }}>{l.id}</div>
                <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 12.5, color: isSel ? 'rgba(255,255,255,0.92)' : theme.plumLight, marginTop: 1, fontWeight: 700 }}>{l.desc}</div>
              </div>
              <div style={{
                width: 24, height: 24, borderRadius: 12,
                background: isSel ? 'rgba(255,255,255,0.3)' : 'transparent',
                border: isSel ? 'none' : `2px solid ${theme.sand}`,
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
    <div className="bf-rise" style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 30, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        What's your <span style={scribbleAccent(theme)}>budget</span>?
      </h2>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 14, color: theme.plumLight, margin: '0 0 16px' }}>
        Applies to the planner. You can change it any time in Settings, and over-budget ideas are still pickable.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {BUDGETS.map(b => {
          const on = active === b.id;
          return (
            <div key={b.id} onClick={() => setBudget && setBudget(b.id)} className="bf-press" style={{
              ...optionStyle(theme, on),
              borderRadius: 18, padding: '12px 14px',
            }}>
              <div style={{ fontSize: 26 }}>{b.emoji}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 18, color: on ? '#fff' : theme.plum, lineHeight: 1.1 }}>{b.label}</div>
                <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 11.5, color: on ? 'rgba(255,255,255,0.92)' : theme.plumLight, fontWeight: 700, marginTop: 2 }}>
                  {b.caps
                    ? `small ≤$${b.caps.small} · biweekly ≤$${b.caps.biweekly} · big ≤$${b.caps.big}`
                    : 'No caps — show everything'}
                </div>
              </div>
              {on && <div style={{ color: '#fff', fontSize: 18, fontWeight: 900 }}>✓</div>}
            </div>
          );
        })}
      </div>
      <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 11, color: theme.plumLight, lineHeight: 1.4, marginTop: 12 }}>
        💡 Ideas with unclear cost ("Varies", "Gift") are never filtered — you'll always see those.
      </div>
    </div>
  );
}

function DateFreqStep({ currentDateFreq, setDateFreq }) {
  const theme = useTheme();
  const active = currentDateFreq || DEFAULT_DATE_FREQ;
  return (
    <div className="bf-rise" style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 28, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        How many <span style={scribbleAccent(theme)}>dates per month</span>?
      </h2>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 14, color: theme.plumLight, margin: '0 0 16px', lineHeight: 1.4 }}>
        Big date is always on. Pick how many biweekly dates you want layered in. You can change this later.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {DATE_FREQUENCIES.map(f => {
          const on = active === f.id;
          return (
            <div key={f.id} onClick={() => setDateFreq && setDateFreq(f.id)} className="bf-press" style={{
              ...optionStyle(theme, on),
              borderRadius: 18, padding: '12px 14px',
            }}>
              <div style={{ fontSize: 26 }}>{f.emoji}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 18, color: on ? '#fff' : theme.plum, lineHeight: 1.1 }}>
                  {f.label}
                </div>
                <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 11.5, color: on ? 'rgba(255,255,255,0.92)' : theme.plumLight, fontWeight: 700, marginTop: 2 }}>
                  {f.blurb}
                </div>
              </div>
              {on && <div style={{ color: '#fff', fontSize: 18, fontWeight: 900 }}>✓</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CadenceStep({ currentCadence, setCadence }) {
  const theme = useTheme();
  const active = currentCadence || DEFAULT_CADENCE;
  return (
    <div className="bf-rise" style={{ padding: '8px 28px' }}>
      <h2 style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 28, color: theme.plum, margin: '4px 0 4px', lineHeight: 1.15 }}>
        How often <span style={scribbleAccent(theme)}>small gestures</span>?
      </h2>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 14, color: theme.plumLight, margin: '0 0 16px', lineHeight: 1.4 }}>
        Tiny things — morning coffee, a hand-written note, a specific compliment. Pick a rhythm that feels sustainable; you can change it later.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {SMALL_CADENCES.map(c => {
          const on = active === c.id;
          return (
            <div key={c.id} onClick={() => setCadence && setCadence(c.id)} className="bf-press" style={{
              ...optionStyle(theme, on),
              borderRadius: 18, padding: '12px 14px',
            }}>
              <div style={{ fontSize: 26 }}>{c.emoji}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 18, color: on ? '#fff' : theme.plum, lineHeight: 1.1 }}>
                  {c.label} <span style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 12, color: on ? 'rgba(255,255,255,0.85)' : theme.plumLight, fontWeight: 700 }}>· {c.perWeek}×/week</span>
                </div>
                <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 11.5, color: on ? 'rgba(255,255,255,0.92)' : theme.plumLight, fontWeight: 700, marginTop: 2 }}>
                  {c.blurb}
                </div>
              </div>
              {on && <div style={{ color: '#fff', fontSize: 18, fontWeight: 900 }}>✓</div>}
            </div>
          );
        })}
      </div>
      <div style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 11, color: theme.plumLight, lineHeight: 1.4, marginTop: 12 }}>
        💡 Start with what feels doable — you can always go up.
      </div>
    </div>
  );
}

function ReadyStep({ p, name, lovesCount }) {
  const theme = useTheme();
  return (
    <div className="bf-rise" style={{ padding: '32px 28px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
      <div style={{ position: 'relative', marginTop: 10 }}>
        <Sparkle className="bf-shimmer" size={26} color={theme.butter} style={{ position: 'absolute', top: -8, right: -24 }}/>
        <Sparkle className="bf-shimmer" size={18} color={theme.rose} style={{ position: 'absolute', top: 24, left: -24, animationDelay: '0.6s' }}/>
        <Sparkle className="bf-shimmer" size={20} color={theme.coral} style={{ position: 'absolute', bottom: 4, right: -14, animationDelay: '1.2s' }}/>
        <PartnerAvatar size={120} name={name}/>
      </div>
      <h1 style={{ fontFamily: "'Fraunces', Georgia, serif", fontWeight: 600, fontSize: 30, color: theme.plum, margin: '22px 0 6px', lineHeight: 1.1 }}>
        {name || p.objCap}'s profile is <span style={scribbleAccent(theme)}>ready</span>.
      </h1>
      <p style={{ fontFamily: "'Karla', system-ui, sans-serif", fontSize: 14, color: theme.plumLight, maxWidth: 280, lineHeight: 1.5 }}>
        {lovesCount > 0
          ? `${lovesCount} things ${p.subj} loves logged. I'll plan the next 4 weeks based on ${p.poss} vibe.`
          : `I'll start with a general plan — you can add ${p.poss} loves anytime from ${p.poss} profile.`}
      </p>
    </div>
  );
}// --- The Brand Flip Animation ---
const Brand = () => {
  const [index, setIndex] = useState(0);
  const roles = ["boyfriend", "girlfriend"];
  const theme = useTheme();

  useEffect(() => {
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % roles.length);
    }, 2800);
    return () => clearInterval(timer);
  }, []);

  return (
    <span style={{
      display: 'inline-grid',
      position: 'relative',
      overflow: 'hidden',
      verticalAlign: 'bottom',
      color: theme.primaryDeep || theme.coralDeep,
    }}>
      {roles.map((role, i) => {
        const isActive = i === index;
        const isPrev = i === (index - 1 + roles.length) % roles.length;

        let transform = 'translateY(100%)';
        let opacity = 0;

        if (isActive) {
          transform = 'translateY(0)';
          opacity = 1;
        } else if (isPrev) {
          transform = 'translateY(-100%)';
          opacity = 0;
        }

        return (
          <span
            key={role}
            style={{
              gridArea: '1 / 1',
              transform,
              opacity,
              transition: 'transform 1.6s cubic-bezier(0.34, 1.56, 1.64, 1), opacity 1.6s ease-out',
              display: 'inline-block',
              paddingBottom: '2px' // optical alignment
            }}
          >
            {role}
          </span>
        );
      })}
    </span>
  );
};
