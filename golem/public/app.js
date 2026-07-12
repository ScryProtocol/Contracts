// golem frontend — no build, no dependencies. app.js owns state, the hash
// router, and the SSE feed; views render from state and call back into it.
import { api, openFeed, h } from './net.js';
import { renderGate } from './gate.js';
import { renderHall } from './hall.js';
import { renderBoard, boardLive } from './board.js';
import { thread } from './thread.js';

const root = document.getElementById('root');

export const state = {
  me: null,
  hall: null,        // {mine, open}
  board: null,       // GET /api/workshops/:id payload
  composerLane: null,
  drawerOpen: false,
  feed: null,
};

// ---------- small shared pieces ----------

export function toast(message) {
  document.querySelector('.toast')?.remove();
  const el = h('div.toast', {}, message);
  document.body.append(el);
  setTimeout(() => el.remove(), 3200);
}

export function wordmark() {
  return h('span.wordmark', {}, ...'golem'.split('').map(c => h('span', {}, c)));
}

export function topbar(middle = [], right = [], klass = '') {
  return h('header', { className: `topbar${klass ? ' ' + klass : ''}` },
    h('a', { href: '#/', 'aria-label': 'to the hall' }, wordmark()),
    ...middle,
    h('span.topbar-spacer'),
    ...right,
    state.me && h('span.stamp', {}, state.me.name),
    state.me && h('button.btn.ghost', {
      onclick: async () => {
        await api('POST', '/api/logout').catch(() => {});
        state.me = null;
        state.feed?.close();
        location.hash = '';
        render();
      },
    }, 'leave'),
  );
}

// ---------- routing + data ----------

function routedWorkshopId() {
  const m = location.hash.match(/^#\/w\/([^/]+)/);
  return m ? m[1] : null;
}

export async function sync() {
  if (!state.me) { render(); return; }
  const wsId = routedWorkshopId();
  try {
    if (wsId) {
      state.board = await api('GET', `/api/workshops/${wsId}`);
    } else {
      state.board = null;
      thread.close();
      state.hall = await api('GET', '/api/workshops');
    }
  } catch (err) {
    if (wsId) { toast(err.message); location.hash = '#/'; return; }
    toast(err.message);
  }
  render();
}

let drawQueued = false;
export function render() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    root.replaceChildren();
    if (!state.me) {
      document.title = 'golem — write it a note';
      renderGate(root);
    } else if (state.board) {
      document.title = `${state.board.workshop.name} · golem`;
      renderBoard(root);
    } else {
      document.title = 'the hall · golem';
      renderHall(root);
    }
    thread.sync();
  });
}

// ---------- live feed ----------

let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => sync(), 140);
}

export function startFeed() {
  state.feed?.close();
  state.feed = openFeed((name, data) => {
    if (name === 'hello') return;
    if (name === 'run.delta') { thread.delta(data); boardLive(name, data); return; }
    if (name === 'log.entry') { thread.entry(data); boardLive(name, data); return; }
    if (name === 'run.finished') boardLive(name, data); // confetti before the refresh repaints the card
    // structural change somewhere visible to me — refetch the current view
    scheduleRefresh();
  });
}

export async function onAuthed(user) {
  state.me = user;
  startFeed();
  await sync();
}

window.addEventListener('hashchange', sync);

(async function boot() {
  try { state.me = (await api('GET', '/api/me')).user; } catch { state.me = null; }
  if (state.me) startFeed();
  await sync();
})();
