// The firing log: one slip's thread — comments, whispers, the golem's own
// hand, streamed live while it works.
import { api, h, timeAgo } from './net.js';
import { state, toast } from './app.js';

const RANK = { visitor: 0, artisan: 1, foreman: 2 };

let openSlipId = null;
let panel = null;
let scrim = null;
let entriesEl = null;
let headEl = null;
let artifactsEl = null;
let composeEl = null;
let liveEl = null;
const seen = new Set();

function findSlip(id) {
  return state.board?.lanes.flatMap(l => l.slips).find(s => s.id === id) ?? null;
}
function myRank() {
  if (!state.board) return -1;
  return state.board.you.isKeeper ? 2 : (RANK[state.board.you.role] ?? -1);
}

function atBottom() {
  return entriesEl.scrollHeight - entriesEl.scrollTop - entriesEl.clientHeight < 60;
}
function stick() { entriesEl.scrollTop = entriesEl.scrollHeight; }

function entryEl(entry) {
  const who = entry.authorName ?? 'the golem';
  let body = entry.body;
  let extra = '';
  if (entry.kind === 'tool') {
    try {
      const t = JSON.parse(entry.body);
      body = `⚒ ${t.name}${t.input?.path ? ` — ${t.input.path}` : ''}`;
    } catch { /* leave raw */ }
  }
  if (entry.kind === 'result' && body.startsWith('cracked:')) extra = ' cracked';
  return h('div', { className: `entry ${entry.kind}${extra}`, dataset: { id: entry.id } },
    h('div.entry-head', {},
      h('span.entry-who', {}, entry.kind === 'whisper' ? `${who} whispers` : who),
      h('span.entry-when', {}, timeAgo(entry.ts)),
    ),
    h('div.entry-body', {}, body),
  );
}

function ensureLive() {
  if (liveEl) return liveEl;
  liveEl = h('div.entry.text.live', {},
    h('div.entry-head', {}, h('span.entry-who', {}, 'the golem')),
    h('div.entry-body', {}),
  );
  entriesEl.append(liveEl);
  return liveEl;
}

function actionsFor(slip) {
  const mine = slip.authorId === state.me.id;
  const running = slip.runState === 'firing' || slip.runState === 'queued';
  const rank = myRank();
  const bits = [];
  if (!running && rank >= 1) {
    bits.push(h('button.btn.ember', {
      onclick: () => api('POST', `/api/slips/${slip.id}/fire`).catch(e => toast(e.message)),
    }, slip.runState === 'idle' ? 'feed the golem' : 'fire again'));
  }
  if (running && (rank >= 2 || (slip.runBy === state.me.id && rank >= 1))) {
    bits.push(h('button.btn.danger', {
      onclick: () => api('POST', `/api/slips/${slip.id}/cancel`).catch(e => toast(e.message)),
    }, 'pull from the kiln'));
  }
  if (!running && (rank >= 2 || (mine && rank >= 1))) {
    bits.push(h('button.btn.ghost.danger', {
      onclick: () => {
        if (confirm('Tear up this slip?')) {
          api('DELETE', `/api/slips/${slip.id}`).then(() => thread.close()).catch(e => toast(e.message));
        }
      },
    }, 'tear it up'));
  }
  return bits;
}

function buildHead(slip) {
  const stateChip = slip.runState !== 'idle'
    ? h('span', { className: `slip-state ${slip.runState}` },
        { queued: 'queued', firing: 'firing…', cooled: '✓ cooled', cracked: '✕ cracked' }[slip.runState])
    : null;
  return h('div', { className: `thread-head hue-${slip.hue}` },
    h('span.thread-tape', { 'aria-hidden': 'true' }),
    h('div.thread-head-row', {},
      h('span.stamp', {}, 'firing log'),
      stateChip,
      h('span.spacer'),
      h('button.thread-close', { 'aria-label': 'close', onclick: () => thread.close() }, '✕'),
    ),
    h('div.thread-slip-text', {}, slip.text),
    h('div.thread-head-row', {},
      h('span.stamp', {}, `written by ${slip.authorName ?? '—'}`),
      h('span.spacer'),
      ...actionsFor(slip),
    ),
  );
}

function buildArtifacts(slip) {
  if (!slip.artifacts.length) return h('div.thread-artifacts');
  return h('div.thread-artifacts', {},
    h('span.stamp', {}, 'off the shelf:'),
    ...slip.artifacts.map(name => h('a.artifact-chip', {
      href: `/api/slips/${slip.id}/artifacts/${name.split('/').map(encodeURIComponent).join('/')}`,
      target: '_blank', rel: 'noopener',
    }, name)),
  );
}

function buildCompose(slip) {
  const running = slip.runState === 'firing' || slip.runState === 'queued';
  const whispering = running && myRank() >= 1;
  const text = h('textarea', {
    placeholder: whispering ? 'whisper to the golem…' : 'leave a note in the log…',
    maxLength: 2000, rows: 2,
    onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } },
  });
  const send = async () => {
    const value = text.value.trim();
    if (!value) return;
    text.value = '';
    try { await api('POST', `/api/slips/${slip.id}/comments`, { text: value }); }
    catch (err) { toast(err.message); }
  };
  return h('div', { className: `thread-compose${whispering ? ' whispering' : ''}` },
    text,
    h('div.thread-compose-row', {},
      h('span.stamp', {}, whispering ? 'the golem is listening' : ''),
      h('button.btn', { onclick: send }, whispering ? 'whisper' : 'add to the log'),
    ),
  );
}

export const thread = {
  async open(slipId) {
    const slip = findSlip(slipId);
    if (!slip) return;
    this.close();
    openSlipId = slipId;
    seen.clear();
    liveEl = null;

    headEl = buildHead(slip);
    artifactsEl = buildArtifacts(slip);
    entriesEl = h('div.thread-entries');
    composeEl = buildCompose(slip);
    scrim = h('div.thread-scrim', { onclick: () => this.close() });
    panel = h('aside.thread', { role: 'dialog', 'aria-label': 'firing log' },
      headEl, artifactsEl, entriesEl, composeEl);
    document.body.append(scrim, panel);
    document.addEventListener('keydown', escClose);

    try {
      const log = await api('GET', `/api/slips/${slipId}/log`);
      if (openSlipId !== slipId) return;
      for (const entry of log.entries) {
        seen.add(entry.id);
        entriesEl.append(entryEl(entry));
      }
      if (!log.entries.length) {
        entriesEl.append(h('div.empty-note', {}, 'nothing in the log yet — feed the slip to the golem, or leave a note.'));
      }
      stick();
    } catch (err) { toast(err.message); }
  },

  close() {
    openSlipId = null;
    panel?.remove(); scrim?.remove();
    panel = scrim = entriesEl = headEl = artifactsEl = composeEl = liveEl = null;
    document.removeEventListener('keydown', escClose);
  },

  // re-sync header/actions/artifacts after any board refresh
  sync() {
    if (!openSlipId || !panel) return;
    const slip = findSlip(openSlipId);
    if (!slip) { this.close(); return; }
    const newHead = buildHead(slip);
    const newArtifacts = buildArtifacts(slip);
    const newCompose = buildCompose(slip);
    headEl.replaceWith(newHead); headEl = newHead;
    artifactsEl.replaceWith(newArtifacts); artifactsEl = newArtifacts;
    composeEl.replaceWith(newCompose); composeEl = newCompose;
    if (slip.runState !== 'firing' && slip.runState !== 'queued' && liveEl) {
      liveEl.remove(); liveEl = null;
    }
  },

  entry(ev) {
    if (ev.slipId !== openSlipId || !entriesEl || seen.has(ev.id)) return;
    seen.add(ev.id);
    entriesEl.querySelector('.empty-note')?.remove();
    const wasBottom = atBottom();
    if (liveEl && (ev.kind === 'text' || ev.kind === 'result')) {
      liveEl.remove();
      liveEl = null;
    }
    entriesEl.append(entryEl(ev));
    if (wasBottom) stick();
  },

  delta(ev) {
    if (ev.slipId !== openSlipId || !entriesEl) return;
    const wasBottom = atBottom();
    ensureLive().querySelector('.entry-body').append(ev.chunk);
    if (wasBottom) stick();
  },
};

function escClose(e) {
  if (e.key === 'Escape') thread.close();
}
