// Special day HQ: pick an idea for the birthday / anniversary / Valentine's,
// work the prep checklist, celebrate day-of.
import React, { useMemo, useState } from 'react';
import { useApp, Header, Sheet, CheckRow, useBurst, Spacer, Tag, Momo } from '../ui.jsx';
import { KIND } from '../theme.js';
import { getUpcomingSpecials, specialLabel, specialCompletionId, specialPrepChecklist } from '../lib/specials.js';
import { specialIdeasFor } from '../data/specialIdeas.js';
import { rankIdeas } from '../lib/scoring.js';
import { ideaById } from '../lib/schedule.js';
import { fmtDate } from '../lib/dates.js';
import { isDone, completePatch, undoPatch, todayKey } from '../lib/items.js';
import { dateKey } from '../lib/dates.js';

const FACE = { birthday: '🎂', anniversary: '💍', valentines: '💘' };

export default function Special({ args }) {
  const { state, set, back } = useApp();
  const [burst, fire] = useBurst();
  const [pickOpen, setPickOpen] = useState(false);
  const p = state.profile;

  const evt = useMemo(
    () => getUpcomingSpecials(p).find(e => e.id === args.eventId),
    [p, args.eventId],
  );

  if (!evt) return <div className="scroll"><Header title="hmm" onBack={back} /><div className="sub">that day floated away 🫧</div></div>;

  const plan = state.specialPlans[evt.id];
  const idea = plan?.ideaId ? ideaById(plan.ideaId, state.customIdeas) : null;
  const cid = specialCompletionId(evt.id);
  const done = isDone(state, cid);
  const label = specialLabel(evt, p.partnerName, p);

  const options = useMemo(() => {
    const pool = specialIdeasFor(evt.kind, p.partnerKind);
    return rankIdeas(pool, p, state.blacklist, { favorites: state.favorites }).slice(0, 20);
  }, [evt.kind, p, state.blacklist, state.favorites]);

  const pickIdea = chosen => {
    set(s => ({
      specialPlans: {
        ...s.specialPlans,
        [evt.id]: { ideaId: chosen.id, checklist: specialPrepChecklist(chosen, evt, s.profile), locked: true },
      },
    }));
    setPickOpen(false);
    fire(['🎂', '✨', '💖']);
  };

  const toggleCheck = i => set(s => {
    const pl = s.specialPlans[evt.id];
    const checklist = pl.checklist.map((c, j) => (j === i ? { ...c, done: !c.done } : c));
    return { specialPlans: { ...s.specialPlans, [evt.id]: { ...pl, checklist } } };
  });

  const celebrate = () => {
    set(s => completePatch(s, { id: cid, date: dateKey(evt.date), title: `${label} — ${idea?.title || 'celebrated'}`, icon: FACE[evt.kind], kind: 'special' }));
    fire(['🎉', '🎂', '💖', '✨', '🥳']);
  };

  const checklist = plan?.checklist || [];
  const prepDone = checklist.filter(c => c.done).length;

  return (
    <div className="scroll stagger">
      {burst}
      <Header title="" onBack={back} />

      <div className="mochi tint" style={{ '--tint': KIND.special.soft, textAlign: 'center', padding: 26 }}>
        <div style={{ fontSize: 52 }} className="wiggle">{FACE[evt.kind]}</div>
        <div className="display" style={{ fontSize: 24, margin: '8px 0 4px' }}>{label}</div>
        <div className="sub">{fmtDate(evt.date)}</div>
        <div className="display" style={{
          marginTop: 12, fontSize: 15, display: 'inline-block', padding: '7px 16px', borderRadius: 99,
          color: '#fff',
          background: 'linear-gradient(180deg, rgba(255,255,255,.35), rgba(255,255,255,0) 50%), linear-gradient(135deg, var(--lemon), #FF7E5C)',
          boxShadow: 'inset 0 1.5px 1.5px rgba(255,255,255,.5), 0 8px 16px -7px rgba(255,150,61,.5)',
        }}>
          {evt.daysUntil === 0 ? "it's TODAY 🥳" : `${evt.daysUntil} days to go`}
        </div>
      </div>

      <Spacer h={16} />

      {!idea ? (
        <div className="mochi" style={{ textAlign: 'center', padding: 24 }}>
          <Momo size={84} />
          <div className="display" style={{ fontSize: 18, margin: '6px 0 4px' }}>no plan yet!</div>
          <div className="sub" style={{ marginBottom: 14 }}>pick the move now — future you will be so grateful</div>
          <button className="btn" onClick={() => setPickOpen(true)}>pick the plan 🎁</button>
        </div>
      ) : (
        <>
          <div className="mochi" style={{ padding: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
              <span style={{ fontSize: 34 }}>{idea.icon}</span>
              <div style={{ flex: 1 }}>
                <div className="k">the plan 🔒</div>
                <div className="display" style={{ fontSize: 17, lineHeight: 1.2 }}>{idea.title}</div>
              </div>
            </div>
            {idea.blurb && <div className="sub" style={{ marginTop: 8 }}>{idea.blurb}</div>}
            <div style={{ display: 'flex', gap: 7, marginTop: 10, flexWrap: 'wrap' }}>
              {idea.cost && <Tag bg="#DDF6E8" ink="#16915F">💸 {idea.cost}</Tag>}
              {idea.prepDays && <Tag bg="#EEE3FF" ink="#7C4DD9">⏳ start ~{idea.prepDays}d before</Tag>}
            </div>
            <button className="btn ghost" style={{ marginTop: 6 }} onClick={() => setPickOpen(true)}>switch idea 🔄</button>
          </div>

          {checklist.length > 0 && (
            <>
              <Spacer h={14} />
              <div className="mochi" style={{ padding: '10px 16px' }}>
                <div className="k" style={{ margin: '8px 0 2px' }}>operation: perfect day ({prepDone}/{checklist.length})</div>
                {checklist.map((c, i) => (
                  <CheckRow key={i} label={c.label} done={c.done} onToggle={() => toggleCheck(i)} />
                ))}
              </div>
            </>
          )}

          <Spacer h={18} />
          {done ? (
            <button className="btn soft" onClick={() => set(s => undoPatch(s, cid))}>undo ↩️</button>
          ) : (
            <button className="btn" onClick={celebrate}>we celebrated!! 🥳</button>
          )}
        </>
      )}

      <Sheet open={pickOpen} onClose={() => setPickOpen(false)}>
        <div className="display" style={{ fontSize: 19, textAlign: 'center', marginBottom: 12 }}>ideas for {label} 💝</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          {options.map(o => (
            <div key={o.id} className="row" onClick={() => pickIdea(o)}>
              <div className="emo" style={{ '--emo-bg': KIND.special.soft }}>{o.icon}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 14.5 }}>{o.title}</div>
                <div className="sub" style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.blurb}</div>
              </div>
              {o._score >= 3 && <Tag bg="var(--acc-soft)" ink="var(--acc-a)">✨</Tag>}
            </div>
          ))}
        </div>
      </Sheet>
    </div>
  );
}
