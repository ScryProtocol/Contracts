// The kiln: a FIFO queue of firings. Each firing is the classic tool loop —
// step, run tools, feed results back — with whispers spliced in between
// steps so watchers can steer a run that is already underway.
import { newId } from '../lib/store.js';
import { createToolbox } from './toolbox.js';

const MAX_STEPS = 8;

function systemPrompt({ workshop, lane, user }) {
  return [
    'You are the golem of a small workshop: a diligent worker animated by a written note.',
    `Workshop: "${workshop.name}". The note sits in the "${lane?.title ?? 'unsorted'}" lane` +
      (user ? `, fed to you by ${user.name}.` : '.'),
    'Do exactly what the note asks. Deliver files with write_file whenever a file makes sense;',
    'otherwise answer in prose. Keep progress remarks brief and workmanlike.',
    'Messages beginning "whisper:" are live steering from the humans watching — heed them.',
  ].join('\n');
}

export function createRunner({ store, provider, artifactsRoot, concurrency = 2, maxSteps = MAX_STEPS, emit }) {
  const queue = [];                 // slipIds waiting
  const firing = new Map();         // slipId → AbortController
  const whispers = new Map();       // slipId → [text]
  const idleWaiters = [];
  let active = 0;

  const log = (slipId, kind, body, authorId = null) =>
    store.append('log.entry', { id: newId(), slipId, kind, authorId, body });

  function settleIdle() {
    if (active === 0 && queue.length === 0) {
      while (idleWaiters.length) idleWaiters.shift()();
    }
  }

  function finish(slipId, status, errorMessage) {
    if (status === 'cracked') log(slipId, 'result', `cracked: ${errorMessage}`);
    store.append('run.finished', { slipId, status, ...(errorMessage ? { error: errorMessage } : {}) });
  }

  async function runOne(slipId) {
    const slip = store.state.slips.get(slipId);
    if (!slip) return;
    const controller = new AbortController();
    firing.set(slipId, controller);
    store.append('run.started', { slipId });
    log(slipId, 'status', 'the golem stirs');

    const toolbox = createToolbox(artifactsRoot, slipId);
    const workshop = store.state.workshops.get(slip.workshopId) ?? { name: 'workshop' };
    const lane = store.state.lanes.get(slip.laneId);
    const user = store.state.users.get(slip.runBy);
    const system = systemPrompt({ workshop, lane, user });
    const messages = [{ role: 'user', content: slip.text }];

    try {
      for (let stepNo = 0; stepNo < maxSteps; stepNo++) {
        if (controller.signal.aborted) throw new Error('pulled from the kiln');
        const { text, toolUses, stopReason } = await provider.step({
          system, messages, tools: toolbox.defs,
          signal: controller.signal,
          onDelta: chunk => emit?.({ type: 'run.delta', slipId, chunk }),
        });
        if (controller.signal.aborted) throw new Error('pulled from the kiln');

        if (stopReason !== 'tool_use') {
          if (text) log(slipId, 'result', text);
          else log(slipId, 'result', 'the golem finished without a word');
          finish(slipId, 'cooled');
          return;
        }

        if (text) log(slipId, 'text', text);
        const assistantContent = [];
        if (text) assistantContent.push({ type: 'text', text });
        for (const t of toolUses) assistantContent.push({ type: 'tool_use', id: t.id, name: t.name, input: t.input });
        messages.push({ role: 'assistant', content: assistantContent });

        const resultBlocks = [];
        for (const t of toolUses) {
          log(slipId, 'tool', JSON.stringify({ name: t.name, input: t.input }));
          try {
            const result = await toolbox.exec(t.name, t.input);
            if (t.name === 'write_file' && t.input?.path) {
              store.append('artifact.added', { slipId, name: String(t.input.path) });
            }
            resultBlocks.push({ type: 'tool_result', tool_use_id: t.id, content: result });
          } catch (err) {
            resultBlocks.push({ type: 'tool_result', tool_use_id: t.id, content: String(err.message), is_error: true });
          }
        }

        // splice in any whispers gathered while the step ran
        const pending = whispers.get(slipId) ?? [];
        whispers.delete(slipId);
        const content = [...resultBlocks, ...pending.map(w => ({ type: 'text', text: `whisper: ${w}` }))];
        messages.push({ role: 'user', content });
      }
      throw new Error('the golem wandered too long (step limit)');
    } catch (err) {
      finish(slipId, 'cracked', err?.message ?? String(err));
    } finally {
      firing.delete(slipId);
      whispers.delete(slipId);
    }
  }

  function pump() {
    while (active < concurrency && queue.length) {
      const slipId = queue.shift();
      active++;
      runOne(slipId)
        .catch(() => {})
        .finally(() => { active--; pump(); settleIdle(); });
    }
    settleIdle();
  }

  return {
    fire(slipId, userId) {
      const slip = store.state.slips.get(slipId);
      if (!slip || slip.runState === 'queued' || slip.runState === 'firing') return false;
      store.append('run.queued', { slipId, by: userId });
      queue.push(slipId);
      queueMicrotask(pump);
      return true;
    },
    cancel(slipId) {
      const queuedAt = queue.indexOf(slipId);
      if (queuedAt !== -1) {
        queue.splice(queuedAt, 1);
        finish(slipId, 'cracked', 'pulled from the kiln');
        queueMicrotask(settleIdle);
        return true;
      }
      const controller = firing.get(slipId);
      if (controller) { controller.abort(); return true; }
      return false;
    },
    whisper(slipId, text) {
      if (!whispers.has(slipId)) whispers.set(slipId, []);
      whispers.get(slipId).push(text);
    },
    idle() {
      if (active === 0 && queue.length === 0) return Promise.resolve();
      return new Promise(resolve => idleWaiters.push(resolve));
    },
  };
}
