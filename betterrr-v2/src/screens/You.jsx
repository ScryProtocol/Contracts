// You: profile, their tastes, rhythm, flavor, reset.
import React, { useState } from 'react';
import { useApp, Header, Seg, Sheet, Spacer, Momo } from '../ui.jsx';
import { FLAVORS } from '../theme.js';
import TasteEditor from './Tastes.jsx';
import { LOVE_LANGUAGES } from '../data/presets.js';
import { BUDGETS } from '../lib/budget.js';
import { SMALL_CADENCES } from '../lib/cadence.js';
import { DATE_FREQUENCIES } from '../lib/dateFreq.js';
import { generateSchedule } from '../lib/schedule.js';
import { pronouns } from '../lib/pronouns.js';

export default function You() {
  const { state, set, reset } = useApp();
  const [confirmReset, setConfirmReset] = useState(false);
  const [tastesOpen, setTastesOpen] = useState(false);
  const p = state.profile;
  const pr = pronouns(p);

  const upP = patch => set(s => ({ profile: { ...s.profile, ...patch } }));
  const upSet = patch => set(s => ({ settings: { ...s.settings, ...patch } }));

  const regen = () => {
    const schedule = generateSchedule(p, state.customIdeas, new Date(), state.blacklist, state.settings.budget, state.settings.smallCadence, state.favorites, state.settings.dateFreq);
    set({ schedule });
  };

  return (
    <div className="scroll stagger">
      <Header title="you two 🫶" />

      {/* couple card */}
      <div className="mochi tint" style={{ '--tint': 'var(--acc-soft)', padding: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <Momo size={66} />
          <div style={{ flex: 1 }}>
            <div className="display" style={{ fontSize: 19 }}>
              {p.userName || 'you'} <span style={{ color: 'var(--acc-a)' }}>♥</span> {p.partnerName || `your ${pr.partner}`}
            </div>
            <div className="sub" style={{ fontSize: 12.5 }}>{p.city ? `${p.city} · ` : ''}being a betterrr {pr.user} since today</div>
          </div>
        </div>
      </div>

      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 9 }}>the basics</div>
      <div className="mochi" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', gap: 10 }}>
          <input className="input" placeholder="your name" value={p.userName} onChange={e => upP({ userName: e.target.value })} />
          <input className="input" placeholder="their name" value={p.partnerName} onChange={e => upP({ partnerName: e.target.value })} />
        </div>
        <Seg options={[
          { id: 'girlfriend', label: 'girlfriend', emoji: '👧' },
          { id: 'boyfriend', label: 'boyfriend', emoji: '👦' },
          { id: 'neutral', label: 'partner', emoji: '🌈' },
        ]} value={p.partnerKind} onChange={v => upP({ partnerKind: v })} />
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ flex: 1 }}>
            <div className="k" style={{ margin: '2px 0 6px' }}>birthday</div>
            <input className="input" type="date" value={p.birthday} onChange={e => upP({ birthday: e.target.value })} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="k" style={{ margin: '2px 0 6px' }}>anniversary</div>
            <input className="input" type="date" value={p.anniversary} onChange={e => upP({ anniversary: e.target.value })} />
          </div>
        </div>
        <input className="input" placeholder="your city" value={p.city} onChange={e => upP({ city: e.target.value })} />
        <textarea className="input" rows={2} placeholder={`about ${p.partnerName || 'them'} — anything that helps pick better ideas`}
          value={p.bio} onChange={e => upP({ bio: e.target.value })} />
      </div>

      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 9 }}>how {pr.subj} feels loved</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
        {LOVE_LANGUAGES.map(l => {
          const on = p.loveLanguages.includes(l.id);
          return (
            <button key={l.id} className={`chip ${on ? 'love' : ''}`}
              onClick={() => upP({ loveLanguages: on ? p.loveLanguages.filter(x => x !== l.id) : [...p.loveLanguages, l.id].slice(-2) })}>
              {l.emoji} {l.id}
            </button>
          );
        })}
      </div>

      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 9 }}>{p.partnerName ? `${p.partnerName}'s` : 'their'} tastes</div>
      <button className="btn soft" onClick={() => setTastesOpen(o => !o)}>
        {tastesOpen ? 'tuck the tastes away ▴' : 'open the taste editor 🍜'}
      </button>
      {tastesOpen && (
        <>
          <Spacer h={12} />
          <TasteEditor profile={p} onChange={(catId, cat) => upP({ categories: { ...p.categories, [catId]: cat } })} />
        </>
      )}

      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 9 }}>your rhythm</div>
      <div className="mochi" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <div className="k" style={{ marginBottom: 6 }}>dates / month</div>
          <Seg options={DATE_FREQUENCIES} value={state.settings.dateFreq} onChange={v => upSet({ dateFreq: v })} />
        </div>
        <div>
          <div className="k" style={{ marginBottom: 6 }}>little things</div>
          <Seg options={SMALL_CADENCES} value={state.settings.smallCadence} onChange={v => upSet({ smallCadence: v })} />
        </div>
        <div>
          <div className="k" style={{ marginBottom: 6 }}>budget</div>
          <Seg options={BUDGETS} value={state.settings.budget} onChange={v => upSet({ budget: v })} />
        </div>
        <button className="btn mini soft" onClick={regen}>re-cook the plan with these 🍳</button>
      </div>

      <Spacer h={16} />
      <div className="k" style={{ marginBottom: 9 }}>mochi flavor</div>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between' }}>
        {FLAVORS.map(f => (
          <div key={f.id} className="squish" style={{ textAlign: 'center', flex: 1 }} onClick={() => upSet({ accent: f.id })}>
            <div style={{
              width: 52, height: 52, margin: '0 auto', borderRadius: '40% 60% 55% 45% / 50% 45% 55% 50%',
              background: `linear-gradient(180deg, rgba(255,255,255,.45), rgba(255,255,255,0) 50%), linear-gradient(135deg, ${f.a}, ${f.b})`,
              boxShadow: `inset 0 2px 2px rgba(255,255,255,.55), 0 10px 18px -8px ${f.glow}`,
              outline: state.settings.accent === f.id ? '3.5px solid var(--ink)' : 'none',
              outlineOffset: 3,
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22,
            }}>{f.emoji}</div>
            <div className="k" style={{ fontSize: 9.5, marginTop: 6 }}>{f.label}</div>
          </div>
        ))}
      </div>

      <Spacer h={24} />
      <button className="btn ghost" style={{ color: '#E2557B' }} onClick={() => setConfirmReset(true)}>start completely over 🗑️</button>

      <Sheet open={confirmReset} onClose={() => setConfirmReset(false)}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 40 }}>🥺</div>
          <div className="display" style={{ fontSize: 20, margin: '6px 0' }}>wipe everything?</div>
          <div className="sub" style={{ marginBottom: 16 }}>profile, plan, memories, streak — all of it. no take-backs.</div>
          <button className="btn" style={{ background: 'linear-gradient(180deg, rgba(255,255,255,.4), rgba(255,255,255,0) 46%), linear-gradient(135deg, #FF5C6C, #FF8A5C)' }} onClick={reset}>yes, wipe it</button>
          <button className="btn ghost" onClick={() => setConfirmReset(false)}>keep us 💖</button>
        </div>
      </Sheet>
    </div>
  );
}
