// Screen-side helpers: resolve schedule items to ideas, complete/undo with
// memory + points side effects. Pure functions over state → patch objects.
import { ideaById } from './schedule.js';
import { dateKey } from './dates.js';

export function allScheduleItems(state) {
  const s = state.schedule;
  if (!s) return [];
  const out = [];
  if (s.big) out.push({ item: s.big, kind: 'big' });
  (s.biweekly || []).forEach(item => out.push({ item, kind: 'biweekly' }));
  (s.small || []).forEach(item => out.push({ item, kind: 'small' }));
  return out.map(x => ({ ...x, idea: ideaById(x.item.ideaId, state.customIdeas) })).filter(x => x.idea);
}

export function findItem(state, itemId) {
  return allScheduleItems(state).find(x => x.item.id === itemId) || null;
}

export function isDone(state, id) {
  return !!state.completions[id]?.done;
}

export function todayKey() {
  return dateKey(new Date());
}

// Patch that marks a schedule item complete and logs a memory.
export function completePatch(state, { id, date, title, icon, kind }) {
  return {
    completions: { ...state.completions, [id]: { done: true, ts: Date.now() } },
    memories: [
      { id: `mem_${id}`, ts: Date.now(), date: date || todayKey(), title, icon: icon || '💖', kind, note: '' },
      ...state.memories.filter(m => m.id !== `mem_${id}`),
    ],
  };
}

export function undoPatch(state, id) {
  const completions = { ...state.completions };
  delete completions[id];
  return { completions, memories: state.memories.filter(m => m.id !== `mem_${id}`) };
}
