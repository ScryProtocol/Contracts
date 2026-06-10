// 8-step onboarding → generates the first 4-week plan.
import React, { useEffect, useState } from 'react';
import { useApp, Momo, Seg, Spacer } from '../ui.jsx';
import TasteEditor from './Tastes.jsx';
import { LOVE_LANGUAGES } from '../data/presets.js';
import { BUDGETS } from '../lib/budget.js';
import { SMALL_CADENCES } from '../lib/cadence.js';
import { DATE_FREQUENCIES } from '../lib/dateFreq.js';
import { generateSchedule } from '../lib/schedule.js';
import { pronouns } from '../lib/pronouns.js';

const STEPS = 8;

export default function Onboarding() {
  const { state, set } = useApp();
  const [step, setStep] = useState(0);
  const [p, setP] = useState(state.profile);
  const [settings, setSettings] = useState(state.settings);

  const pr = pronouns(p);
  const upP = patch => setP(x => ({ ...x, ...patch }));

  // step 7: cook the plan, then flip onboarded
  useEffect(() => {
    if (step !== 7) return;
    const t = setTimeout(() => {
      const schedule = generateSchedule(p, state.customIdeas, new Date(), state.blacklist, settings.budget, settings.smallCadence, state.favorites, settings.dateFreq);
      set({ profile: p, settings, schedule, onboarded: true });
    }, 1600);
    return () => clearTimeout(t);
  }, [step]);

  const canNext = {
    1: p.partnerName.trim().length > 0,
    3: true, 4: true, 5: true, 6: true,
  }[step] ?? true;

  const Dots = () => (
    <div style={{ display: 'flex', gap: 6, justifyContent: 'center', margin: '14px 0 4px' }}>
      {Array.from({ length: STEPS }, (_, i) => (
        <i key={i} style={{
          width: i === step ? 22 : 7, height: 7, borderRadius: 99,
          background: i <= step ? 'linear-gradient(135deg,var(--acc-a),var(--acc-b))' : 'rgba(160,110,200,.2)',
          transition: 'all .3s var(--spring)',
        }} />
      ))}
    </div>
  );

  const Footer = ({ label = 'next' }) => (
    <div style={{ marginTop: 'auto', paddingTop: 18 }}>
      <button className="btn" disabled={!canNext} onClick={() => setStep(s => s + 1)}>{label}</button>
      {step > 0 && <button className="btn ghost" onClick={() => setStep(s => s - 1)}>back</button>}
      <Dots />
    </div>
  );

  const wrap = (inner) => (
    <div className="scroll" style={{ display: 'flex', flexDirection: 'column', paddingBottom: 30 }}>
      {inner}
    </div>
  );

  if (step === 0) return wrap(
    <div className="stagger" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', flex: 1, justifyContent: 'center', gap: 6 }}>
      <Momo size={150} mood="happy" />
      <div className="display" style={{ fontSize: 40, background: 'linear-gradient(135deg,var(--acc-a),var(--acc-b))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
        betterrr
      </div>
      <div className="sub" style={{ fontSize: 16, maxWidth: 260 }}>
        the tiny app that makes you ridiculously good at loving your person 🍡
      </div>
      <Spacer h={26} />
      <button className="btn" style={{ maxWidth: 280 }} onClick={() => setStep(1)}>let's gooo</button>
      <Dots />
    </div>
  );

  if (step === 1) return wrap(<>
    <div className="stagger">
      <Momo size={84} />
      <h1 className="screenTitle" style={{ fontSize: 30 }}>who's loving who?</h1>
      <Spacer h={18} />
      <div className="k" style={{ marginBottom: 8 }}>your name</div>
      <input className="input" placeholder="you" value={p.userName} onChange={e => upP({ userName: e.target.value })} />
      <Spacer h={14} />
      <div className="k" style={{ marginBottom: 8 }}>their name</div>
      <input className="input" placeholder="your favorite person" value={p.partnerName} onChange={e => upP({ partnerName: e.target.value })} />
    </div>
    <Footer />
  </>);

  if (step === 2) return wrap(<>
    <div className="stagger">
      <h1 className="screenTitle" style={{ fontSize: 30 }}>{p.partnerName || 'they'} is your…</h1>
      <Spacer h={18} />
      {[
        { id: 'girlfriend', emoji: '👧', label: 'girlfriend' },
        { id: 'boyfriend', emoji: '👦', label: 'boyfriend' },
        { id: 'neutral', emoji: '🌈', label: 'partner' },
      ].map(o => (
        <div
          key={o.id} className={'mochi squish' + (p.partnerKind === o.id ? ' tint' : '')}
          style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 14, '--tint': 'var(--acc-soft)', outline: p.partnerKind === o.id ? '3px solid var(--acc-a)' : 'none' }}
          onClick={() => upP({ partnerKind: o.id })}
        >
          <span style={{ fontSize: 30 }}>{o.emoji}</span>
          <span className="display" style={{ fontSize: 20 }}>{o.label}</span>
          {p.partnerKind === o.id && <span style={{ marginLeft: 'auto', fontSize: 22 }}>💖</span>}
        </div>
      ))}
    </div>
    <Footer />
  </>);

  if (step === 3) return wrap(<>
    <div className="stagger">
      <h1 className="screenTitle" style={{ fontSize: 30 }}>the big days 🎂</h1>
      <div className="sub">so nothing sneaks up on you. both optional.</div>
      <Spacer h={18} />
      <div className="k" style={{ marginBottom: 8 }}>{pr.poss} birthday</div>
      <input className="input" type="date" value={p.birthday} onChange={e => upP({ birthday: e.target.value })} />
      <Spacer h={14} />
      <div className="k" style={{ marginBottom: 8 }}>your anniversary</div>
      <input className="input" type="date" value={p.anniversary} onChange={e => upP({ anniversary: e.target.value })} />
      <Spacer h={14} />
      <div className="k" style={{ marginBottom: 8 }}>your city</div>
      <input className="input" placeholder="for date-spot vibes" value={p.city} onChange={e => upP({ city: e.target.value })} />
    </div>
    <Footer />
  </>);

  if (step === 4) return wrap(<>
    <div className="stagger">
      <h1 className="screenTitle" style={{ fontSize: 30 }}>how {pr.subj} feels loved 💌</h1>
      <div className="sub">pick up to two.</div>
      <Spacer h={18} />
      {LOVE_LANGUAGES.map(l => {
        const on = p.loveLanguages.includes(l.id);
        return (
          <div
            key={l.id} className={'mochi squish' + (on ? ' tint' : '')}
            style={{ marginBottom: 10, padding: 14, display: 'flex', alignItems: 'center', gap: 13, '--tint': 'var(--acc-soft)', outline: on ? '3px solid var(--acc-a)' : 'none' }}
            onClick={() => upP({
              loveLanguages: on ? p.loveLanguages.filter(x => x !== l.id)
                : [...p.loveLanguages, l.id].slice(-2),
            })}
          >
            <span style={{ fontSize: 24 }}>{l.emoji}</span>
            <div style={{ flex: 1 }}>
              <div className="display" style={{ fontSize: 15.5 }}>{l.id}</div>
              <div className="sub" style={{ fontSize: 12.5 }}>{l.desc}</div>
            </div>
            {on && <span style={{ fontSize: 20 }}>💖</span>}
          </div>
        );
      })}
    </div>
    <Footer />
  </>);

  if (step === 5) return wrap(<>
    <div className="fadeUp">
      <h1 className="screenTitle" style={{ fontSize: 30 }}>what {pr.subj} loves 🍜</h1>
      <div className="sub">tap a few in each — the planner matches ideas to these. you can always add more later.</div>
      <Spacer h={16} />
      <TasteEditor profile={p} openFirst onChange={(catId, cat) => upP({ categories: { ...p.categories, [catId]: cat } })} />
    </div>
    <Footer />
  </>);

  if (step === 6) return wrap(<>
    <div className="stagger">
      <h1 className="screenTitle" style={{ fontSize: 30 }}>your rhythm 🥁</h1>
      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 8 }}>dates each month</div>
      <Seg options={DATE_FREQUENCIES} value={settings.dateFreq} onChange={v => setSettings(s => ({ ...s, dateFreq: v }))} />
      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 8 }}>sweet little things</div>
      <Seg options={SMALL_CADENCES} value={settings.smallCadence} onChange={v => setSettings(s => ({ ...s, smallCadence: v }))} />
      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 8 }}>budget vibe</div>
      <Seg options={BUDGETS} value={settings.budget} onChange={v => setSettings(s => ({ ...s, budget: v }))} />
    </div>
    <Footer label="cook my plan 🍳" />
  </>);

  // step 7: generating
  return wrap(
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, textAlign: 'center', gap: 14 }}>
      <Momo size={130} mood="excited" />
      <div className="display" style={{ fontSize: 24 }}>cooking your month…</div>
      <div className="sub">matching {p.partnerName || 'their'}'s loves to 1,350 ideas</div>
    </div>
  );
}
