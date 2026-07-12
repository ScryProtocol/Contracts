// You: the partner profile, taste tuning, rhythm settings, ink flavor, data.

import { useState } from 'react';
import { Seg, Sheet } from '../ui.jsx';
import { Icon } from '../icons.jsx';
import { INKS, PALETTES, WORLD_SLOTS, getPalette, getInk } from '../theme.js';
import { LOVE_LANGUAGES, getRenderGroups } from '../data/presets.js';
import { BUDGETS } from '../lib/budget.js';
import { SMALL_CADENCES } from '../lib/cadence.js';
import { DATE_FREQUENCIES } from '../lib/dateFreq.js';
import { generateSchedule } from '../lib/schedule.js';
import { deleteState, DEFAULT_STATE } from '../storage.js';
import { parseDate } from '../lib/dates.js';

const CATS = ['Food', 'Activities', 'Vibes', 'Places', 'Gifts', 'Movies', 'Music', 'Gaming', 'Anime'];
const CAT_EMOJI = { Food: '🍜', Activities: '🎢', Vibes: '🫶', Places: '🗺️', Gifts: '🎁', Movies: '🎬', Music: '🎧', Gaming: '🎮', Anime: '🌸' };

export function You({ ctx }) {
  const { state, set, go, p } = ctx;
  const [openCat, setOpenCat] = useState(null);
  const [editing, setEditing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const prof = state.profile;
  const name = prof.partnerName || p.objCap;

  const patchProfile = (k, v) => set(s => ({ ...s, profile: { ...s.profile, [k]: v } }));
  const patchSettings = (k, v) => set(s => ({ ...s, settings: { ...s.settings, [k]: v } }));

  /* cycle: none → love → like → dislike → none */
  const cycle = (cat, opt) => set(s => {
    const c = s.profile.categories[cat];
    const cur = c.loves.includes(opt) ? 'loves' : c.likes.includes(opt) ? 'likes' : c.dislikes.includes(opt) ? 'dislikes' : null;
    const strip = {
      loves: c.loves.filter(x => x !== opt),
      likes: c.likes.filter(x => x !== opt),
      dislikes: c.dislikes.filter(x => x !== opt),
    };
    const nextKey = cur === null ? 'loves' : cur === 'loves' ? 'likes' : cur === 'likes' ? 'dislikes' : null;
    if (nextKey) strip[nextKey] = [...strip[nextKey], opt];
    return { ...s, profile: { ...s.profile, categories: { ...s.profile.categories, [cat]: strip } } };
  });

  const toggleLL = (id) => patchProfile('loveLanguages',
    prof.loveLanguages.includes(id)
      ? prof.loveLanguages.filter(x => x !== id)
      : [...prof.loveLanguages, id]);

  const regenerate = () => set(s => ({
    ...s,
    schedule: generateSchedule(
      s.profile, s.customIdeas, new Date(), s.blacklist,
      s.settings.budget, s.settings.smallCadence, s.favorites, s.settings.dateFreq,
    ),
    nextSchedule: null,
  }));

  const reset = () => {
    deleteState();
    set(() => structuredClone(DEFAULT_STATE));
    setConfirmReset(false);
  };

  const sinceYear = prof.anniversary ? parseDate(prof.anniversary).getFullYear() : null;

  const stateOf = (cat, opt) => {
    const c = prof.categories[cat];
    if (c.loves.includes(opt)) return 'love';
    if (c.likes.includes(opt)) return 'like';
    if (c.dislikes.includes(opt)) return 'dislike';
    return '';
  };

  return (
    <div className="scr rise">
      <span className="kicker">the favorite person</span>
      <h1 className="h1">You &amp; {name}</h1>

      {/* partner card — ink slab */}
      <div className="card hero mt16">
        <div className="row">
          <div className="tile" style={{
            width: 60, height: 60, borderRadius: '50%', fontSize: 24,
            fontFamily: 'var(--font-display)',
          }}>
            {name?.[0]?.toUpperCase() || '💘'}
          </div>
          <div className="col" style={{ gap: 2 }}>
            <span className="h2">{name}</span>
            <span className="tiny">
              your {p.partner}{sinceYear ? ` · since ${sinceYear}` : ''}{prof.city ? ` · ${prof.city}` : ''}
            </span>
          </div>
          <button className="iconbtn" style={{ marginLeft: 'auto' }} aria-label="Edit profile" onClick={() => setEditing(true)}><Icon name="pencil" size={17} stroke={2.3} /></button>
        </div>
        <div className="wrap mt12">
          {prof.loveLanguages.length === 0 && <span className="tiny">Tap the pencil to add love languages</span>}
          {prof.loveLanguages.map(l => {
            const ll = LOVE_LANGUAGES.find(x => x.id === l);
            return <span key={l} className="chip static" style={{ fontSize: 12, background: 'rgba(255,255,255,.18)', color: 'var(--cream)' }}>{ll?.emoji} {l}</span>;
          })}
        </div>
      </div>

      {/* tastes */}
      <div className="spread mt20" style={{ marginBottom: 8 }}>
        <span className="kicker">what {p.subj} loves</span>
        <span className="tiny">tap: 💖 → 👍 → 🙅</span>
      </div>
      <div className="col" style={{ gap: 8 }}>
        {CATS.map((cat, ci) => {
          const c = prof.categories[cat];
          const n = c.loves.length + c.likes.length + c.dislikes.length;
          const open = openCat === cat;
          const w = getPalette(state.settings.palette).worlds[WORLD_SLOTS[ci % WORLD_SLOTS.length]];
          return (
            <div key={cat} className="card" style={{ padding: open ? 16 : '10px 16px 10px 12px' }}>
              <div className="row" style={{ cursor: 'pointer', gap: 10 }} onClick={() => setOpenCat(open ? null : cat)}>
                <span className="tile" style={{
                  width: 38, height: 38, fontSize: 18, borderRadius: 14,
                  background: w.soft,
                  boxShadow: `inset 0 -3px 0 color-mix(in srgb, ${w.edge} 30%, transparent)`,
                }}>{CAT_EMOJI[cat]}</span>
                <span className="display" style={{ fontSize: 15, flex: 1 }}>{cat}</span>
                <span className="tiny" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  {n > 0 ? `${n} set` : '—'}
                  <Icon name="caret" size={12} stroke={2.8} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .25s cubic-bezier(.34,1.4,.64,1)' }} />
                </span>
              </div>
              {open && (
                <div className="wrap mt12">
                  {getRenderGroups(cat).flatMap(g => g.options).map(opt => {
                    const st = stateOf(cat, opt);
                    return (
                      <button key={opt} className={`chip ${st}`} onClick={() => cycle(cat, opt)}>
                        {st === 'love' ? '💖 ' : st === 'like' ? '👍 ' : st === 'dislike' ? '🙅 ' : ''}{opt}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* rhythm */}
      <div className="spread mt20" style={{ marginBottom: 8 }}>
        <span className="kicker">rhythm</span>
      </div>
      <div className="card">
        <span className="tiny">date budget</span>
        <div className="mt8"><Seg options={BUDGETS.map(b => ({ value: b.id, label: `${b.emoji} ${b.label}` }))}
          value={state.settings.budget} onChange={v => patchSettings('budget', v)} /></div>
        <span className="tiny mt12" style={{ display: 'block' }}>small gestures</span>
        <div className="mt8"><Seg options={SMALL_CADENCES.map(c => ({ value: c.id, label: `${c.emoji} ${c.label}` }))}
          value={state.settings.smallCadence} onChange={v => patchSettings('smallCadence', v)} /></div>
        <span className="tiny mt12" style={{ display: 'block' }}>dates per month</span>
        <div className="mt8"><Seg options={DATE_FREQUENCIES.map(f => ({ value: f.id, label: f.label }))}
          value={state.settings.dateFreq} onChange={v => patchSettings('dateFreq', v)} /></div>
        <button className="btn soft wide mt16" onClick={regenerate}><Icon name="dice" size={16} /> Re-spin this month's plan</button>
        <span className="tiny mt8" style={{ display: 'block', textAlign: 'center' }}>
          completions and points stay — only upcoming picks change
        </span>
      </div>

      {/* looks: candy set + ink flavor */}
      <div className="spread mt20" style={{ marginBottom: 8 }}>
        <span className="kicker">make it yours</span>
        <span className="tiny">repaints everything, instantly</span>
      </div>
      <div className="card">
        <span className="tiny">candy set — the mood of every world</span>
        <div className="palgrid mt8">
          {PALETTES.map(pal => (
            <button
              key={pal.id}
              className={`palcard${state.settings.palette === pal.id ? ' on' : ''}`}
              onClick={() => patchSettings('palette', pal.id)}
              aria-label={`${pal.label} — ${pal.blurb}`}
            >
              <span className="pj">{pal.emoji}</span>
              <span className="paldots">
                {WORLD_SLOTS.map(slot => <i key={slot} style={{ background: pal.worlds[slot].bg }} />)}
              </span>
              {pal.label}
            </button>
          ))}
        </div>
        <p className="tiny center mt8" style={{ margin: '8px 0 0' }}>
          {getPalette(state.settings.palette).emoji} {getPalette(state.settings.palette).blurb}
        </p>
        <hr className="dashline" />
        <span className="tiny">ink — the color of everything bold</span>
        <div className="inkgrid mt8">
          {INKS.map(a => (
            <div key={a.id} className="col center" style={{ gap: 6, alignItems: 'center' }}>
              <button
                className={`swatch${state.settings.accent === a.id ? ' on' : ''}`}
                style={{ background: a.ink }}
                onClick={() => patchSettings('accent', a.id)}
                aria-label={`${a.label} ink`}
              />
              <span className="tiny">{a.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* data */}
      <div className="col mt20" style={{ gap: 10 }}>
        <button className="btn soft wide" onClick={() => go('memories')}><Icon name="jar" size={16} /> Memory jar</button>
        {!confirmReset ? (
          <button className="btn ghost wide" onClick={() => setConfirmReset(true)}>Start completely over…</button>
        ) : (
          <div className="card">
            <p className="sub" style={{ margin: 0 }}>Wipes everything — profile, plan, points, memories. No undo.</p>
            <div className="row mt12" style={{ gap: 10 }}>
              <button className="btn soft wide" onClick={() => setConfirmReset(false)}>Keep it</button>
              <button className="btn primary wide" onClick={reset}>Wipe it 💔</button>
            </div>
          </div>
        )}
      </div>
      <p className="tiny center mt16">
        betterrr v3 · {getPalette(state.settings.palette).label.toLowerCase()} × {getInk(state.settings.accent).label.toLowerCase()}
      </p>

      {/* edit profile sheet */}
      <Sheet open={editing} onClose={() => setEditing(false)}>
        <h2 className="h2" style={{ marginBottom: 14 }}>Edit profile ✏️</h2>
        <span className="kicker">your name</span>
        <input className="input mt4" value={prof.userName} onChange={e => patchProfile('userName', e.target.value)} />
        <span className="kicker mt12" style={{ display: 'block' }}>their name</span>
        <input className="input mt4" value={prof.partnerName} onChange={e => patchProfile('partnerName', e.target.value)} />
        <span className="kicker mt12" style={{ display: 'block' }}>they are your</span>
        <div className="mt4">
          <Seg options={[
            { value: 'girlfriend', label: 'Girlfriend' },
            { value: 'boyfriend', label: 'Boyfriend' },
            { value: 'neutral', label: 'Partner' },
          ]} value={prof.partnerKind} onChange={v => patchProfile('partnerKind', v)} />
        </div>
        <div className="row mt12" style={{ gap: 8 }}>
          <div className="col" style={{ flex: 1 }}>
            <span className="kicker">birthday</span>
            <input type="date" className="input mt4" value={prof.birthday} onChange={e => patchProfile('birthday', e.target.value)} />
          </div>
          <div className="col" style={{ flex: 1 }}>
            <span className="kicker">anniversary</span>
            <input type="date" className="input mt4" value={prof.anniversary} onChange={e => patchProfile('anniversary', e.target.value)} />
          </div>
        </div>
        <span className="kicker mt12" style={{ display: 'block' }}>city</span>
        <input className="input mt4" value={prof.city} onChange={e => patchProfile('city', e.target.value)} />
        <span className="kicker mt12" style={{ display: 'block' }}>about {prof.partnerName || 'them'} <span style={{ opacity: .5 }}>(the AI reads this)</span></span>
        <textarea className="area mt4" placeholder="Quirks, obsessions, inside jokes, dream dates…"
          value={prof.bio || ''} onChange={e => patchProfile('bio', e.target.value)} />
        <span className="kicker mt12" style={{ display: 'block' }}>love languages</span>
        <div className="wrap mt8">
          {LOVE_LANGUAGES.map(l => (
            <button key={l.id} className={`chip${prof.loveLanguages.includes(l.id) ? ' on' : ''}`}
              onClick={() => toggleLL(l.id)}>{l.emoji} {l.id}</button>
          ))}
        </div>
        <button className="btn primary wide mt16" onClick={() => setEditing(false)}>Done 💖</button>
      </Sheet>
    </div>
  );
}
