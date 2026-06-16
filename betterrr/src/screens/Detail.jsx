// Detail for any scheduled item (big / biweekly / small) or a user-planned
// date. Checklist, complete-with-confetti, swap, reschedule, where-to-go,
// why-they'll-love-it, and a memory prompt.

import { useState } from 'react';
import { Header, Tile, CheckRow, Burst, useBurst, fmtNice } from '../ui.jsx';
import { Icon } from '../icons.jsx';
import { parseDate, dateKey } from '../lib/dates.js';
import { POINTS } from '../lib/streaks.js';
import { flattenProfile } from '../lib/scoring.js';
import { spotMapsUrl } from '../lib/spots.js';

const KIND_LABEL = { big: 'the big one', biweekly: 'date night', small: 'small gesture', planned: 'your plan' };
const KIND_PTS = { big: POINTS.big, biweekly: POINTS.biweekly, small: POINTS.small, planned: POINTS.small };

export function Detail({ ctx, args }) {
  const { state, set, go, idea, p } = ctx;
  const { sid, pid, kind = 'small' } = args;
  const [burst, fire] = useBurst();
  const [note, setNote] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);

  /* resolve the item */
  let item = null, theIdea = null, planned = null;
  if (pid) {
    planned = (state.plannedDates || []).find(d => d.id === pid);
  } else if (sid && state.schedule) {
    const s = state.schedule;
    item = (s.big?.id === sid && s.big)
      || s.biweekly?.find(b => b.id === sid)
      || s.small?.find(x => x.id === sid)
      || null;
    theIdea = item && idea(item.ideaId);
  }

  const title = planned?.title || theIdea?.title || 'Gone already';
  const icon = planned?.icon || theIdea?.icon || '🫧';
  const date = planned?.date || item?.date;
  const checklist = planned?.checklist || item?.checklist || [];
  const completionId = planned?.id || item?.id;
  const done = !!state.completions[completionId]?.done;
  const days = date ? Math.round((parseDate(date) - parseDate(dateKey(new Date()))) / 86400000) : null;
  const ckDone = checklist.filter(c => c.done).length;

  const favored = !!theIdea && (state.favorites || []).includes(theIdea.id);
  const spot = theIdea?.spot;
  const mapsUrl = spot ? spotMapsUrl(spot, state.profile?.city) : null;

  /* which of their loves this idea hits */
  const overlap = (a, b) => a.toLowerCase().includes(b.toLowerCase()) || b.toLowerCase().includes(a.toLowerCase());
  const { loves } = theIdea ? flattenProfile(state.profile) : { loves: [] };
  const hits = theIdea
    ? [...new Set(theIdea.tags.map(t => loves.find(l => overlap(t, l))).filter(Boolean))].slice(0, 3)
    : [];

  if (!planned && !item) {
    return (
      <div className="scr noTab rise">
        <Header title="Hmm" onBack={go.back} />
        <div className="card center" style={{ padding: 30 }}>
          <span style={{ fontSize: 34 }}>🫧</span>
          <p className="sub">This one floated away — probably from an old plan.</p>
        </div>
      </div>
    );
  }

  const toggleCheck = (idx) => set(s => {
    if (planned) {
      return {
        ...s,
        plannedDates: s.plannedDates.map(d => d.id === pid
          ? { ...d, checklist: d.checklist.map((c, i) => i === idx ? { ...c, done: !c.done } : c) }
          : d),
      };
    }
    const flip = (it) => it.id === sid
      ? { ...it, checklist: it.checklist.map((c, i) => i === idx ? { ...c, done: !c.done } : c) }
      : it;
    const sch = { ...s.schedule };
    if (sch.big?.id === sid) sch.big = flip(sch.big);
    sch.biweekly = sch.biweekly?.map(flip);
    sch.small = sch.small?.map(flip);
    return { ...s, schedule: sch };
  });

  const toggleFav = () => set(s => ({
    ...s,
    favorites: s.favorites.includes(theIdea.id)
      ? s.favorites.filter(x => x !== theIdea.id)
      : [...s.favorites, theIdea.id],
  }));

  const moveDate = (nd) => {
    if (!nd) return;
    set(s => {
      if (planned) {
        return { ...s, plannedDates: s.plannedDates.map(d => d.id === pid ? { ...d, date: nd } : d) };
      }
      const bump = (it) => it.id === sid ? { ...it, date: nd } : it;
      const sch = { ...s.schedule };
      if (sch.big?.id === sid) sch.big = bump(sch.big);
      sch.biweekly = sch.biweekly?.map(bump);
      sch.small = sch.small?.map(bump);
      return { ...s, schedule: sch };
    });
  };

  const complete = () => {
    fire();
    set(s => ({
      ...s,
      completions: { ...s.completions, [completionId]: { done: true, at: Date.now() } },
    }));
  };

  const undo = () => set(s => {
    const c = { ...s.completions };
    delete c[completionId];
    return { ...s, completions: c };
  });

  const saveMemory = () => {
    if (!note.trim()) return;
    set(s => ({
      ...s,
      memories: [
        { id: `mem_${Date.now()}`, date: date || dateKey(new Date()), title, note: note.trim(), icon },
        ...s.memories,
      ],
    }));
    setNoteSaved(true);
  };

  const removePlanned = () => {
    set(s => ({ ...s, plannedDates: s.plannedDates.filter(d => d.id !== pid) }));
    go.back();
  };

  return (
    <div className="scr noTab rise">
      <Header
        kicker={KIND_LABEL[kind]}
        title={date ? fmtNice(parseDate(date)) : 'Sometime soon'}
        onBack={go.back}
        right={days != null && days >= 0 && !done && (
          <span className="chip static" style={{ background: 'var(--cream)', boxShadow: 'var(--ledge-sm)' }}>
            {days === 0 ? 'today 🎉' : `in ${days}d`}
          </span>
        )}
      />

      {/* hero */}
      <div className={`card${done ? '' : ' hero'}`} style={{ padding: 20, position: 'relative' }}>
        <Burst seed={burst} />
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Tile pop={done} size={62}>{icon}</Tile>
          <div className="col" style={{ gap: 4, minWidth: 0 }}>
            <h2 className="h2" style={{ fontSize: 21 }}>{title}</h2>
            {(theIdea?.blurb || planned?.notes) && (
              <span className="sub">{theIdea?.blurb || planned?.notes}</span>
            )}
            <div className="row mt4" style={{ gap: 6, flexWrap: 'wrap' }}>
              {theIdea?.duration && <span className="chip static" style={{ fontSize: 11.5, padding: '4px 10px' }}><Icon name="clock" size={12} stroke={2.4} /> {theIdea.duration}</span>}
              {theIdea?.cost && <span className="chip static" style={{ fontSize: 11.5, padding: '4px 10px' }}><Icon name="tag" size={12} stroke={2.4} /> {theIdea.cost}</span>}
              {planned?.time && <span className="chip static" style={{ fontSize: 11.5, padding: '4px 10px' }}><Icon name="clock" size={12} stroke={2.4} /> {planned.time}</span>}
              {planned?.place && (
                <a className="chip" href={spotMapsUrl({ name: planned.place }, state.profile?.city)}
                  target="_blank" rel="noopener noreferrer"
                  style={{ fontSize: 11.5, padding: '4px 10px', textDecoration: 'none' }}><Icon name="pin" size={12} stroke={2.4} /> {planned.place} ↗</a>
              )}
              {theIdea && (
                <button className={`chip${favored ? ' on' : ''}`} style={{ fontSize: 11.5, padding: '4px 10px' }}
                  title={favored ? 'Unfavorite — stop boosting this idea' : 'Favorite — boosts this idea in future plans'}
                  onClick={toggleFav}><Icon name={favored ? 'heartFill' : 'heart'} size={12} stroke={2.4} /> favorite</button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* where to go */}
      {spot && (
        <div className="card mt12">
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <Tile size={42}>📍</Tile>
            <div className="col" style={{ gap: 3, minWidth: 0, flex: 1 }}>
              <span className="kicker">where to go</span>
              <span className="display" style={{ fontSize: 15 }}>{spot.name}</span>
              {spot.neighborhood && <span className="tiny">{spot.neighborhood}</span>}
              {spot.why && <span className="sub" style={{ fontSize: 13.5 }}>{spot.why}</span>}
              {(spot.url || mapsUrl) && (
                <div className="row mt4" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {spot.url && (
                    <a className="chip" href={spot.url} target="_blank" rel="noopener noreferrer"
                      style={{ fontSize: 11.5, padding: '4px 10px', textDecoration: 'none' }}>open site ↗</a>
                  )}
                  {mapsUrl && (
                    <a className="chip" href={mapsUrl} target="_blank" rel="noopener noreferrer"
                      style={{ fontSize: 11.5, padding: '4px 10px', textDecoration: 'none' }}>open in maps ↗</a>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* why they'll love it */}
      {hits.length > 0 && (
        <div className="card mt12">
          <span className="kicker">why {state.profile.partnerName || p.subj}&apos;ll love it</span>
          {hits.map((h, i) => (
            <div key={i} className="row mt8" style={{ gap: 10 }}>
              <span>💘</span>
              <span style={{ flex: 1, fontSize: 14 }}>On {p.poss} loves list: <b>{h}</b></span>
            </div>
          ))}
        </div>
      )}

      {/* checklist */}
      {checklist.length > 0 && (
        <div className="card mt12">
          <div className="spread" style={{ marginBottom: 6 }}>
            <span className="kicker">prep checklist</span>
            <span className="tiny">{ckDone}/{checklist.length}</span>
          </div>
          <div className="bar" style={{ marginBottom: 6 }}>
            <i style={{ width: `${checklist.length ? (ckDone / checklist.length) * 100 : 0}%` }} />
          </div>
          {checklist.map((c, i) => (
            <CheckRow key={i} label={c.label} done={c.done} onToggle={() => toggleCheck(i)} />
          ))}
        </div>
      )}

      {/* reschedule */}
      {!done && date && (
        <div className="card mt12">
          <div className="row" style={{ gap: 10 }}>
            <span className="kicker" style={{ flex: 1 }}>life happens — move it</span>
            <input type="date" className="input" style={{ width: 'auto', flex: 'none', padding: '8px 12px', fontSize: 13 }}
              value={date} onChange={e => moveDate(e.target.value)} />
          </div>
        </div>
      )}

      {/* actions */}
      {!done ? (
        <div className="col mt16" style={{ gap: 10 }}>
          <button className="btn primary wide" onClick={complete}>
            We did it 💖 <span style={{ opacity: .7 }}>+{KIND_PTS[kind]} pts</span>
          </button>
          <div className="row" style={{ gap: 10 }}>
            {item && (
              <button className="btn soft wide" onClick={() => go('swap', { sid, kind })}><Icon name="swap" size={16} /> Swap idea</button>
            )}
            {planned && (
              <button className="btn ghost wide" onClick={removePlanned}>Delete plan</button>
            )}
          </div>
        </div>
      ) : (
        <div className="card mt16 center" style={{ padding: 18 }}>
          <span style={{ fontSize: 26 }}>💚</span>
          <div className="display" style={{ fontSize: 16 }}>Completed · +{KIND_PTS[kind]} pts</div>
          {!noteSaved ? (
            <>
              <p className="sub mt8" style={{ margin: 0 }}>Bottle the moment for the memory jar?</p>
              <textarea className="area mt8" placeholder="What made it good…"
                value={note} onChange={e => setNote(e.target.value)} />
              <button className="btn soft wide mt8" disabled={!note.trim()} onClick={saveMemory}>
                Save memory 🫙
              </button>
            </>
          ) : (
            <p className="sub mt8" style={{ margin: 0 }}>Tucked into the jar 🫙✨</p>
          )}
          <button className="btn ghost wide mt8" onClick={undo}><Icon name="undo" size={14} stroke={2.4} /> Undo — didn&apos;t happen yet</button>
        </div>
      )}
    </div>
  );
}
