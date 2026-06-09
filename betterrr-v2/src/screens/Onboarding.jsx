// First-run flow: 8 light steps, ends by generating the first 4-week plan.

import { useState, useEffect } from 'react';
import { Seg } from '../ui.jsx';
import { LOVE_LANGUAGES, getRenderGroups } from '../data/presets.js';
import { BUDGETS } from '../lib/budget.js';
import { SMALL_CADENCES } from '../lib/cadence.js';
import { DATE_FREQUENCIES } from '../lib/dateFreq.js';
import { generateSchedule } from '../lib/schedule.js';
import { pronouns } from '../lib/pronouns.js';

const TASTE_CATS = ['Food', 'Activities', 'Vibes', 'Gifts'];
const STEPS = 8; // 0..7

export function Onboarding({ ctx }) {
  const { state, set } = ctx;
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(() => structuredClone(state.profile));
  const [rhythm, setRhythm] = useState({ budget: 'relaxed', smallCadence: 'light', dateFreq: 'big_bw2' });
  const p = pronouns(draft);

  const patch = (k, v) => setDraft(d => ({ ...d, [k]: v }));
  const next = () => setStep(s => Math.min(STEPS - 1, s + 1));
  const back = () => setStep(s => Math.max(0, s - 1));

  /* final step: pretend to think, then generate + commit */
  useEffect(() => {
    if (step !== STEPS - 1) return;
    const t = setTimeout(() => {
      set(s => {
        const profile = { ...s.profile, ...draft };
        const settings = { ...s.settings, ...rhythm };
        const schedule = generateSchedule(
          profile, s.customIdeas, new Date(), s.blacklist,
          settings.budget, settings.smallCadence, s.favorites, settings.dateFreq,
        );
        return { ...s, profile, settings, schedule, onboarded: true };
      });
    }, 2400);
    return () => clearTimeout(t);
  }, [step]);

  const toggleLL = (id) => patch('loveLanguages',
    draft.loveLanguages.includes(id)
      ? draft.loveLanguages.filter(x => x !== id)
      : [...draft.loveLanguages, id]);

  const toggleLove = (cat, opt) => setDraft(d => {
    const c = d.categories[cat];
    const loves = c.loves.includes(opt) ? c.loves.filter(x => x !== opt) : [...c.loves, opt];
    return { ...d, categories: { ...d.categories, [cat]: { ...c, loves } } };
  });

  const dots = (
    <div className="row" style={{ gap: 5, justifyContent: 'center', marginBottom: 26 }}>
      {Array.from({ length: STEPS }).map((_, i) => (
        <span key={i} style={{
          width: i === step ? 22 : 6, height: 6, borderRadius: 99, transition: 'all .3s ease',
          background: i <= step ? 'linear-gradient(90deg,var(--acc-a),var(--acc-b))' : 'rgba(255,255,255,.12)',
        }} />
      ))}
    </div>
  );

  const nav = (label = 'Continue', disabled = false) => (
    <div className="row mt28" style={{ gap: 10 }}>
      {step > 0 && <button className="btn soft" onClick={back}>‹</button>}
      <button className="btn primary wide" disabled={disabled} onClick={next}>{label}</button>
    </div>
  );

  return (
    <div className="scr noTab rise" style={{ display: 'flex', flexDirection: 'column' }}>
      {step > 0 && step < STEPS - 1 && dots}

      {step === 0 && (
        <div className="col center" style={{ flex: 1, justifyContent: 'center', gap: 18, padding: '0 10px' }}>
          <div className="heroOrb" style={{ width: 110, height: 110, fontSize: 48, margin: '0 auto' }}>💞</div>
          <div>
            <span className="kicker accent">welcome to</span>
            <h1 className="h1" style={{ fontSize: 44, marginTop: 4 }}>betterrr</h1>
          </div>
          <p className="sub" style={{ maxWidth: 270, margin: '0 auto' }}>
            One big date a month. A couple of date nights. Little gestures every week —
            all tuned to the person you love.
          </p>
          <button className="btn primary wide mt12" onClick={next}>Let's gooo ✨</button>
          <span className="tiny">two minutes of setup, promise</span>
        </div>
      )}

      {step === 1 && (
        <div className="col" style={{ gap: 14 }}>
          <h2 className="h1">First things first 💌</h2>
          <p className="sub">Who's doing the loving here?</p>
          <div className="col" style={{ gap: 8 }}>
            <span className="kicker">your name</span>
            <input className="input" placeholder="You" value={draft.userName}
              onChange={e => patch('userName', e.target.value)} />
          </div>
          <div className="col" style={{ gap: 8 }}>
            <span className="kicker">their name</span>
            <input className="input" placeholder="Your favorite person" value={draft.partnerName}
              onChange={e => patch('partnerName', e.target.value)} />
          </div>
          {nav('Continue', !draft.partnerName.trim())}
        </div>
      )}

      {step === 2 && (
        <div className="col" style={{ gap: 14 }}>
          <h2 className="h1">{draft.partnerName || 'They'} is your… 💖</h2>
          <p className="sub">This tunes the ideas, the words, everything.</p>
          <div className="col" style={{ gap: 10 }}>
            {[
              { id: 'girlfriend', emoji: '👩‍❤️‍💋‍👨', label: 'Girlfriend' },
              { id: 'boyfriend',  emoji: '💪', label: 'Boyfriend' },
              { id: 'neutral',    emoji: '🌈', label: 'Partner' },
            ].map(k => (
              <div key={k.id}
                className={`card tap${draft.partnerKind === k.id ? ' glow' : ''}`}
                onClick={() => patch('partnerKind', k.id)}>
                <div className="row">
                  <span style={{ fontSize: 26 }}>{k.emoji}</span>
                  <span className="h2">{k.label}</span>
                  {draft.partnerKind === k.id && <span style={{ marginLeft: 'auto', fontSize: 18 }}>💘</span>}
                </div>
              </div>
            ))}
          </div>
          {nav()}
        </div>
      )}

      {step === 3 && (
        <div className="col" style={{ gap: 14 }}>
          <h2 className="h1">The big dates 🎂</h2>
          <p className="sub">So nothing important ever sneaks up on you.</p>
          <div className="col" style={{ gap: 8 }}>
            <span className="kicker">{p.poss} birthday</span>
            <input type="date" className="input" value={draft.birthday}
              onChange={e => patch('birthday', e.target.value)} />
          </div>
          <div className="col" style={{ gap: 8 }}>
            <span className="kicker">your anniversary</span>
            <input type="date" className="input" value={draft.anniversary}
              onChange={e => patch('anniversary', e.target.value)} />
          </div>
          <div className="col" style={{ gap: 8 }}>
            <span className="kicker">your city <span style={{ opacity: .5 }}>(optional)</span></span>
            <input className="input" placeholder="Where dates happen" value={draft.city}
              onChange={e => patch('city', e.target.value)} />
          </div>
          {nav()}
        </div>
      )}

      {step === 4 && (
        <div className="col" style={{ gap: 14 }}>
          <h2 className="h1">How {p.subj} feels loved 🫶</h2>
          <p className="sub">Pick all that ring true.</p>
          <div className="col" style={{ gap: 10 }}>
            {LOVE_LANGUAGES.map(l => {
              const on = draft.loveLanguages.includes(l.id);
              return (
                <div key={l.id} className={`card tap${on ? ' glow' : ''}`} onClick={() => toggleLL(l.id)}>
                  <div className="row">
                    <span style={{ fontSize: 24 }}>{l.emoji}</span>
                    <div className="col">
                      <span className="display" style={{ fontSize: 16 }}>{l.id}</span>
                      <span className="tiny">{l.desc}</span>
                    </div>
                    {on && <span style={{ marginLeft: 'auto' }}>💘</span>}
                  </div>
                </div>
              );
            })}
          </div>
          {nav()}
        </div>
      )}

      {step === 5 && (
        <div className="col" style={{ gap: 4 }}>
          <h2 className="h1">What {p.subj} loves 💝</h2>
          <p className="sub">Tap everything that sparks joy. You can fine-tune likes &amp; dislikes later.</p>
          {TASTE_CATS.map(cat => {
            const opts = getRenderGroups(cat).flatMap(g => g.options).slice(0, 14);
            return (
              <div key={cat} className="mt16">
                <span className="kicker accent">{cat}</span>
                <div className="wrap mt8">
                  {opts.map(o => (
                    <button key={o} className={`chip${draft.categories[cat].loves.includes(o) ? ' on' : ''}`}
                      onClick={() => toggleLove(cat, o)}>{o}</button>
                  ))}
                </div>
              </div>
            );
          })}
          {nav()}
        </div>
      )}

      {step === 6 && (
        <div className="col" style={{ gap: 18 }}>
          <h2 className="h1">Your rhythm 🥁</h2>
          <div className="col" style={{ gap: 8 }}>
            <span className="kicker">date budget</span>
            <Seg
              options={BUDGETS.map(b => ({ value: b.id, label: `${b.emoji} ${b.label}` }))}
              value={rhythm.budget} onChange={v => setRhythm(r => ({ ...r, budget: v }))} />
          </div>
          <div className="col" style={{ gap: 8 }}>
            <span className="kicker">small gestures</span>
            <Seg
              options={SMALL_CADENCES.map(c => ({ value: c.id, label: `${c.emoji} ${c.label}` }))}
              value={rhythm.smallCadence} onChange={v => setRhythm(r => ({ ...r, smallCadence: v }))} />
            <span className="tiny">{SMALL_CADENCES.find(c => c.id === rhythm.smallCadence)?.blurb}</span>
          </div>
          <div className="col" style={{ gap: 8 }}>
            <span className="kicker">dates per month</span>
            <Seg
              options={DATE_FREQUENCIES.map(f => ({ value: f.id, label: `${f.emoji} ${f.label}` }))}
              value={rhythm.dateFreq} onChange={v => setRhythm(r => ({ ...r, dateFreq: v }))} />
            <span className="tiny">{DATE_FREQUENCIES.find(f => f.id === rhythm.dateFreq)?.blurb}</span>
          </div>
          {nav('Build my plan ✨')}
        </div>
      )}

      {step === 7 && (
        <div className="col center" style={{ flex: 1, justifyContent: 'center', gap: 22 }}>
          <div style={{ position: 'relative', width: 130, height: 130, margin: '0 auto' }}>
            <div className="heroOrb" style={{ width: 130, height: 130, fontSize: 54 }}>💘</div>
            <span style={{
              position: 'absolute', inset: -14, borderRadius: '50%',
              border: '2px dashed rgba(var(--acc-glow),.5)',
              animation: 'spin 7s linear infinite',
            }} />
          </div>
          <div>
            <h2 className="h1 shimmer" style={{ fontSize: 24 }}>Crafting the first month…</h2>
            <p className="sub mt8">
              matching 1,350 ideas against everything<br />{draft.partnerName || p.subj} loves
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
