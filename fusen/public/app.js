/* fusen 付箋 — board client. Vanilla, no build. */

const $ = s => document.querySelector(s);
const COLUMNS = [
  { key: 'inbox', label: 'inbox', jp: '受信' },
  { key: 'doing', label: 'doing', jp: '作業中' },
  { key: 'review', label: 'review', jp: '確認' },
  { key: 'done', label: 'done', jp: '済' },
];
const COLORS = ['butter', 'blush', 'mint', 'sky', 'lilac'];
const SWATCH_HEX = { butter: '#FFE86B', blush: '#FFC2D1', mint: '#B8EBC6', sky: '#AEE0FF', lilac: '#DCC9FF' };

const state = {
  boards: [], notes: [], fake: false,
  boardId: localStorage.getItem('fusen.board') || null,
  tickers: {},          // noteId -> last thread event
  openNote: null,
  pickedColor: null,
  landing: null,
  es: null,
  renderQueued: false,
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rot = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return ((h % 45) / 10).toFixed(1); }; // -2.2..2.2
const fmtCost = n => n == null ? '' : `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;
const fmtDur = ms => ms == null ? '' : ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))}s` : `${Math.round(ms / 60000)}m`;
const fmtTime = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const ago = ts => {
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw Object.assign(new Error(data?.error || res.statusText), { status: res.status });
  return data;
}

function toast(msg, warn = false) {
  const el = document.createElement('div');
  el.className = `toast${warn ? ' warn' : ''}`;
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => { el.classList.add('bye'); setTimeout(() => el.remove(), 350); }, 2600);
}

const board = () => state.boards.find(b => b.id === state.boardId);
const notesOf = (status) => state.notes
  .filter(n => n.boardId === state.boardId && n.status === status)
  .sort((a, b) => a.order - b.order);
const isRunning = n => n.status === 'doing' && !n.stuck;

/* ── bootstrap + live ────────────────────────────────────────── */

async function bootstrap() {
  const data = await api('GET', '/api/boards');
  state.boards = data.boards; state.notes = data.notes; state.fake = data.fake;
  $('#fake-ribbon').hidden = !state.fake;
  if (!state.boards.find(b => b.id === state.boardId)) state.boardId = state.boards[0]?.id ?? null;
  if (!state.boardId) openBoardPanel('create');
  render();
  connectSSE();
  refreshDojoBadge();
  seedTickers();
}

function connectSSE() {
  state.es?.close();
  if (!state.boardId) return;
  const es = new EventSource(`/api/events?board=${state.boardId}`);
  state.es = es;
  let first = true;
  es.onopen = () => { if (!first) resync(); first = false; };
  es.onmessage = m => {
    let frame; try { frame = JSON.parse(m.data); } catch { return; }
    dispatch(frame);
  };
}

async function resync() {
  try {
    const data = await api('GET', '/api/boards');
    state.boards = data.boards; state.notes = data.notes;
    render();
  } catch { /* server will come back */ }
}

function dispatch({ type, data }) {
  if (type === 'board') {
    const i = state.boards.findIndex(b => b.id === data.id);
    i === -1 ? state.boards.push(data) : state.boards.splice(i, 1, data);
    scheduleRender();
  } else if (type === 'note') {
    const prev = state.notes.find(n => n.id === data.id);
    const wasDone = prev?.status === 'done';
    const i = state.notes.findIndex(n => n.id === data.id);
    i === -1 ? state.notes.push(data) : state.notes.splice(i, 1, data);
    if (!wasDone && data.status === 'done') celebrate(data.id);
    if (state.openNote === data.id) renderThreadMeta();
    scheduleRender();
  } else if (type === 'event') {
    state.tickers[data.noteId] = data;
    updateTicker(data.noteId);
    if (state.openNote === data.noteId) appendTimeline(data);
  } else if (type === 'note.deleted') {
    state.notes = state.notes.filter(n => n.id !== data.id);
    if (state.openNote === data.id) closeThread();
    scheduleRender();
  }
}

async function seedTickers() {
  for (const n of state.notes.filter(n => n.boardId === state.boardId && n.status === 'doing')) {
    try {
      const thread = await api('GET', `/api/notes/${n.id}/thread`);
      const last = [...thread].reverse().find(e => !['status', 'note'].includes(e.kind));
      if (last) { state.tickers[n.id] = last; updateTicker(n.id); }
    } catch { /* fine */ }
  }
}

function scheduleRender() {
  if (state.renderQueued) return;
  state.renderQueued = true;
  requestAnimationFrame(() => { state.renderQueued = false; render(); });
}

/* ── rendering ───────────────────────────────────────────────── */

function render() {
  renderTabs();
  renderCooking();
  renderBoard();
}

function renderTabs() {
  $('#tabs').innerHTML = state.boards.map(b =>
    `<button class="tab${b.id === state.boardId ? ' active' : ''}" data-board="${b.id}">${esc(b.name)}${b.autonomy === 'beast' ? ' 🐗' : ''}</button>`
  ).join('') + `<button class="tab add" data-new-board>+ board</button>`;
}

function renderCooking() {
  const n = state.notes.filter(x => x.boardId === state.boardId && isRunning(x)).length;
  $('#cooking').hidden = n === 0;
  $('#cooking-count').textContent = n;
}

function tickerHtml(n) {
  const e = state.tickers[n.id];
  const line = !e ? 'agent warming up…'
    : e.kind === 'tool' ? `${e.name} · ${e.detail || '…'}`
    : e.kind === 'agent_text' ? e.text
    : e.kind === 'dojo' ? `道 consulted the dojo → ${e.pick?.uri ?? ''}`
    : e.kind === 'status' ? `→ ${e.status}`
    : e.kind === 'user_reply' ? `you: ${e.text}`
    : e.kind === 'result' ? 'finishing up…'
    : e.kind === 'error' ? 'hit a snag' : '…';
  return `<div class="ticker"><span class="scribble"></span><span class="t-line">${esc(line)}</span></div>`;
}

function noteFoot(n) {
  const cost = n.costUsd ? `<span class="chip">${fmtCost(n.costUsd)} · ${fmtDur(n.durationMs)}</span>` : '';
  if (n.stuck) return `<span class="stuck-label">✖ stuck</span><span style="flex:1"></span><button class="note-btn btn-retry">retry</button>`;
  switch (n.status) {
    case 'inbox': return `<span>${board()?.autoStart ? 'queued…' : 'parked'}</span><span style="flex:1"></span><button class="note-btn btn-start">▶ go</button>`;
    case 'doing': return `<span>agent on it — ${ago(n.startedAt ?? n.createdAt)}</span>`;
    case 'review': return `${cost}<span style="flex:1"></span><button class="note-btn stamp-btn btn-stamp">済 stamp done</button>`;
    case 'done': return `${cost}<span style="flex:1"></span><span>${ago(n.endedAt ?? n.createdAt)}</span>`;
  }
  return '';
}

function noteCard(n) {
  const peek = n.status === 'review' ? state.tickers[n.id] : null;
  const peekLine = peek?.kind === 'result' ? `<div class="peek">“${esc(peek.text.split('\n')[0].slice(0, 90))}”</div>` : '';
  return `<div class="note ${n.color} ${n.status}${n.stuck ? ' stuck' : ''}${n.id === state.landing ? ' landing' : ''}"
    data-id="${n.id}" style="--rot:${rot(n.id)}deg">
    <div class="note-text">${esc(n.text)}</div>
    ${isRunning(n) ? tickerHtml(n) : ''}
    ${peekLine}
    <div class="note-foot">${noteFoot(n)}</div>
    ${n.status === 'done' ? '<div class="stamp">済</div>' : ''}
  </div>`;
}

function renderBoard() {
  const el = $('#board');
  if (!state.boardId) {
    el.innerHTML = `<div class="empty-board"><span class="big">付箋</span>make a board and start sticking notes</div>`;
    return;
  }
  const hint = state.notes.filter(n => n.boardId === state.boardId).length === 0
    ? `<div class="note butter" style="--rot:-1.6deg; border:2px dashed rgba(0,0,0,.25); background:transparent; box-shadow:none; pointer-events:none;">
         <div class="note-text" style="color:var(--ink-soft)">your first note goes here —<br>press <b>N</b> and say what you need done</div></div>`
    : '';
  el.innerHTML = COLUMNS.map(c => `
    <div class="column" data-status="${c.key}">
      <div class="col-head">${c.label} <span class="jp">${c.jp}</span><span class="col-count">${notesOf(c.key).length}</span></div>
      <div class="col-rule"></div>
      <div class="notes">${c.key === 'inbox' ? hint : ''}${notesOf(c.key).map(noteCard).join('')}</div>
    </div>`).join('');
}

function updateTicker(noteId) {
  const note = state.notes.find(n => n.id === noteId);
  if (!note) return;
  const card = document.querySelector(`.note[data-id="${noteId}"]`);
  if (!card) return;
  if (isRunning(note)) {
    const holder = card.querySelector('.ticker');
    if (holder) holder.outerHTML = tickerHtml(note);
  }
}

/* ── celebrations ────────────────────────────────────────────── */

function celebrate(noteId) {
  requestAnimationFrame(() => {
    const card = document.querySelector(`.note[data-id="${noteId}"]`);
    const stamp = card?.querySelector('.stamp');
    stamp?.classList.add('slam');
    if (!card) return;
    const r = card.getBoundingClientRect();
    for (let i = 0; i < 10; i++) {
      const bit = document.createElement('div');
      bit.className = 'bit';
      bit.style.left = `${r.left + r.width / 2}px`;
      bit.style.top = `${r.top + r.height / 2}px`;
      bit.style.background = SWATCH_HEX[COLORS[i % COLORS.length]];
      bit.style.setProperty('--dx', `${(Math.random() - .5) * 220}px`);
      bit.style.setProperty('--dy', `${-30 - Math.random() * 160}px`);
      bit.style.setProperty('--dr', `${(Math.random() - .5) * 540}deg`);
      document.body.append(bit);
      setTimeout(() => bit.remove(), 800);
    }
  });
}

/* ── note actions ────────────────────────────────────────────── */

async function moveNote(noteId, status) {
  const target = state.notes.filter(n => n.boardId === state.boardId && n.status === status);
  const order = target.reduce((m, n) => Math.max(m, n.order), 0) + 1;
  try {
    const updated = await api('PATCH', `/api/notes/${noteId}`, { status, order });
    dispatch({ type: 'note', data: updated });
  } catch (err) {
    toast(err.message, true);
    const card = document.querySelector(`.note[data-id="${noteId}"]`);
    card?.classList.add('bounce');
    setTimeout(() => card?.classList.remove('bounce'), 350);
  }
}

/* ── drag, click ─────────────────────────────────────────────── */

let drag = null;

document.addEventListener('pointerdown', e => {
  const card = e.target.closest('.note[data-id]');
  if (!card || e.target.closest('button') || e.button !== 0) return;
  const rect = card.getBoundingClientRect();
  drag = { id: card.dataset.id, card, rect, x0: e.clientX, y0: e.clientY, clone: null };
});

document.addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.clone) {
    if (Math.hypot(dx, dy) < 7) return;
    const clone = drag.card.cloneNode(true);
    clone.classList.add('drag-clone');
    clone.style.setProperty('--w', `${drag.rect.width}px`);
    document.body.append(clone);
    drag.card.classList.add('ghost');
    drag.clone = clone;
  }
  drag.clone.style.left = `${drag.rect.left + dx}px`;
  drag.clone.style.top = `${drag.rect.top + dy}px`;
  const col = document.elementFromPoint(e.clientX, e.clientY)?.closest('.column');
  document.querySelectorAll('.column').forEach(c => c.classList.toggle('drop-hot', c === col));
});

document.addEventListener('pointerup', e => {
  if (!drag) return;
  const { id, card, clone } = drag;
  document.querySelectorAll('.column').forEach(c => c.classList.remove('drop-hot'));
  if (clone) {
    clone.remove();
    card.classList.remove('ghost');
    const col = document.elementFromPoint(e.clientX, e.clientY)?.closest('.column');
    const note = state.notes.find(n => n.id === id);
    if (col && note && col.dataset.status !== note.status) moveNote(id, col.dataset.status);
  } else {
    openThread(id);
  }
  drag = null;
});

document.addEventListener('click', async e => {
  const card = e.target.closest('.note[data-id]');
  const noteId = card?.dataset.id;
  try {
    if (e.target.closest('.btn-start')) return void await api('POST', `/api/notes/${noteId}/start`);
    if (e.target.closest('.btn-retry')) return void await api('POST', `/api/notes/${noteId}/retry`);
    if (e.target.closest('.btn-stamp')) return void moveNote(noteId, 'done');
    const tab = e.target.closest('.tab[data-board]');
    if (tab) return switchBoard(tab.dataset.board);
    if (e.target.closest('[data-new-board]')) return openBoardPanel('create');
  } catch (err) { toast(err.message, true); }
});

function switchBoard(id) {
  state.boardId = id;
  localStorage.setItem('fusen.board', id);
  render();
  connectSSE();
  refreshDojoBadge();
  seedTickers();
}

/* ── composer ────────────────────────────────────────────────── */

function renderPalette() {
  $('#palette').innerHTML = COLORS.map(c =>
    `<button type="button" class="swatch${state.pickedColor === c ? ' picked' : ''}" data-color="${c}" style="background:${SWATCH_HEX[c]}" title="${c}"></button>`
  ).join('');
}
$('#palette').addEventListener('click', e => {
  const sw = e.target.closest('.swatch');
  if (!sw) return;
  state.pickedColor = state.pickedColor === sw.dataset.color ? null : sw.dataset.color;
  renderPalette();
});

$('#composer').addEventListener('submit', async e => {
  e.preventDefault();
  const input = $('#composer-input');
  const text = input.value.trim();
  if (!text) return;
  if (!state.boardId) return openBoardPanel('create');
  try {
    const note = await api('POST', `/api/boards/${state.boardId}/notes`, { text, color: state.pickedColor ?? undefined });
    state.landing = note.id;
    dispatch({ type: 'note', data: note });
    input.value = '';
    setTimeout(() => { state.landing = null; }, 700);
  } catch (err) { toast(err.message, true); }
});

/* ── thread modal ────────────────────────────────────────────── */

function eventEl(e) {
  const div = document.createElement('div');
  const time = `<div class="ev-time">${fmtTime(e.ts)}</div>`;
  if (e.kind === 'note' || e.kind === 'user_reply') {
    div.className = 'ev ev-user';
    div.innerHTML = `${time}<div class="ev-body">${esc(e.text)}${e.queued ? '<span class="q-badge">queued</span>' : ''}</div>`;
  } else if (e.kind === 'agent_text') {
    div.className = 'ev ev-agent';
    div.innerHTML = `${time}<div class="ev-body">${esc(e.text)}</div>`;
  } else if (e.kind === 'tool') {
    div.className = 'ev ev-tool';
    div.innerHTML = `<span>⚙</span><b>${esc(e.name)}</b><span class="t-detail">${esc(e.detail || '')}</span>`;
  } else if (e.kind === 'status') {
    div.className = 'ev ev-status';
    div.textContent = `→ ${e.status}`;
  } else if (e.kind === 'dojo') {
    div.className = 'ev ev-dojo';
    const alts = (e.alternatives ?? []).map(a => a.uri).filter(u => u !== e.pick?.uri).slice(0, 3);
    div.innerHTML = `<div class="ev-body">道 consulted the dojo → <span class="dojo-uri">${esc(e.pick?.uri ?? '')}</span>
      ${alts.length ? `<div class="dojo-alt">also weighed: ${alts.map(esc).join(' · ')}</div>` : ''}</div>`;
  } else if (e.kind === 'result') {
    div.className = `ev ev-result${e.isError ? ' is-error' : ''}`;
    div.innerHTML = `${time}<div class="ev-body"><span class="r-tag">${e.isError ? 'ended with an error' : 'outcome'}</span>${esc(e.text || '(no summary)')}</div>`;
  } else if (e.kind === 'files') {
    div.className = 'ev ev-files';
    div.innerHTML = `<div class="ev-body">📎 touched ${e.touched.map(f => `<span class="file-chip">${esc(f)}</span>`).join('')}</div>`;
  } else if (e.kind === 'error') {
    div.className = 'ev ev-error';
    div.innerHTML = `${time}<div class="ev-body">${esc(e.text)}</div>`;
  } else {
    div.className = 'ev ev-system';
    div.textContent = e.text ?? e.kind;
  }
  return div;
}

function renderThreadMeta() {
  const n = state.notes.find(x => x.id === state.openNote);
  if (!n) return;
  const bits = [
    `<b>${esc(board()?.name ?? '')}</b>`,
    `status <b>${n.status}${n.stuck ? ' · stuck' : ''}</b>`,
    n.costUsd ? `spent <b>${fmtCost(n.costUsd)}</b>` : '',
    n.durationMs ? `worked <b>${fmtDur(n.durationMs)}</b>` : '',
    n.sessionId ? `session <b>${esc(String(n.sessionId).slice(0, 8))}</b>` : '',
    `posted ${new Date(n.createdAt).toLocaleString()}`,
  ].filter(Boolean);
  $('#thread-meta').innerHTML = bits.join(' · ');
  $('#reply-input').placeholder = isRunning(n)
    ? 'agent is cooking — your reply will queue for the same session…'
    : 'talk to the worker — replies land in the same session…';
  const card = $('#thread-card');
  card.style.setProperty('--paper-c', SWATCH_HEX[n.color] ?? SWATCH_HEX.butter);
}

async function openThread(noteId) {
  const n = state.notes.find(x => x.id === noteId);
  if (!n) return;
  state.openNote = noteId;
  $('#thread-note-text').textContent = n.text;
  renderThreadMeta();
  const tl = $('#timeline');
  tl.innerHTML = '<div class="ev ev-system">opening the thread…</div>';
  $('#thread-modal').hidden = false;
  try {
    const thread = await api('GET', `/api/notes/${noteId}/thread`);
    tl.innerHTML = '';
    for (const e of thread) tl.append(eventEl(e));
    tl.scrollTop = tl.scrollHeight;
  } catch (err) {
    tl.innerHTML = `<div class="ev ev-error"><div class="ev-body">${esc(err.message)}</div></div>`;
  }
}

function appendTimeline(e) {
  const tl = $('#timeline');
  const nearBottom = tl.scrollHeight - tl.scrollTop - tl.clientHeight < 80;
  tl.append(eventEl(e));
  if (nearBottom) tl.scrollTop = tl.scrollHeight;
}

function closeThread() {
  state.openNote = null;
  $('#thread-modal').hidden = true;
}

$('#thread-close').addEventListener('click', closeThread);
$('#thread-modal').addEventListener('pointerdown', e => { if (e.target === e.currentTarget) closeThread(); });

$('#reply-form').addEventListener('submit', async e => {
  e.preventDefault();
  const input = $('#reply-input');
  const text = input.value.trim();
  if (!text || !state.openNote) return;
  try {
    await api('POST', `/api/notes/${state.openNote}/reply`, { text });
    input.value = '';
  } catch (err) { toast(err.message, true); }
});

/* ── board panel (create/settings) ───────────────────────────── */

let panelMode = 'create';

function openBoardPanel(mode) {
  panelMode = mode;
  const form = $('#board-form');
  const b = board();
  $('#board-modal-title').textContent = mode === 'create' ? 'new board' : `settings — ${b?.name ?? ''}`;
  $('#board-form-submit').textContent = mode === 'create' ? 'create board' : 'save settings';
  $('#follow-zone').hidden = mode === 'create';
  $('#follow-output').hidden = true;
  if (mode === 'edit' && b) {
    form.name.value = b.name;
    form.dojoRoot.value = b.dojoRoot ?? '';
    form.model.value = b.model ?? '';
    form.maxAgents.value = b.maxAgents;
    form.autoStart.checked = b.autoStart;
    form.autonomy.value = b.autonomy;
  } else {
    form.reset();
    api('GET', '/api/boards').then(() => { /* noop, warm */ });
  }
  $('#board-modal').hidden = false;
  form.name.focus();
}

$('#settings-btn').addEventListener('click', () => board() ? openBoardPanel('edit') : openBoardPanel('create'));
$('#board-modal-close').addEventListener('click', () => { $('#board-modal').hidden = true; });
$('#board-modal').addEventListener('pointerdown', e => { if (e.target === e.currentTarget) $('#board-modal').hidden = true; });

$('#board-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const payload = {
    name: f.name.value,
    dojoRoot: f.dojoRoot.value.trim() || null,
    model: f.model.value.trim() || null,
    maxAgents: Number(f.maxAgents.value) || 2,
    autoStart: f.autoStart.checked,
    autonomy: f.autonomy.value,
  };
  try {
    if (panelMode === 'create') {
      if (!f.dojoRoot.value.trim()) delete payload.dojoRoot; // let the server offer its default graph
      const b = await api('POST', '/api/boards', payload);
      state.boards.push(b);
      switchBoard(b.id);
      toast(`board “${b.name}” is live — stick a note`);
    } else {
      const b = await api('PATCH', `/api/boards/${state.boardId}`, payload);
      dispatch({ type: 'board', data: b });
      refreshDojoBadge();
      toast('settings saved');
    }
    $('#board-modal').hidden = true;
  } catch (err) { toast(err.message, true); }
});

$('#follow-btn').addEventListener('click', async () => {
  const handle = $('#follow-input').value.trim();
  if (!handle || !state.boardId) return;
  const btn = $('#follow-btn');
  btn.disabled = true; btn.textContent = 'pulling…';
  const out = $('#follow-output');
  try {
    const res = await api('POST', `/api/boards/${state.boardId}/dojo/follow`, { handle });
    out.textContent = res.output || '(no output)';
    out.hidden = false;
    toast(`following ${handle}`);
    refreshDojoBadge();
  } catch (err) {
    out.textContent = err.message;
    out.hidden = false;
    toast('follow failed — see output', true);
  } finally {
    btn.disabled = false; btn.textContent = 'follow + pull';
  }
});

async function refreshDojoBadge() {
  const el = $('#dojo-count');
  if (!state.boardId) { el.textContent = '–'; return; }
  el.textContent = '…';
  try {
    const stats = await api('GET', `/api/dojo/stats?board=${state.boardId}`);
    el.textContent = stats.available ? `${stats.nodes} nodes` : 'no dojo';
    $('#dojo-badge').title = stats.available
      ? `this board's dojo: ${stats.nodes} nodes across ${stats.ecosystems?.length ?? '?'} ecosystems — agents consult it before acting`
      : 'no dojo wired to this board — set a dojo root in settings';
  } catch { el.textContent = 'no dojo'; }
}
$('#dojo-badge').addEventListener('click', () => board() && openBoardPanel('edit'));

/* ── keyboard ────────────────────────────────────────────────── */

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('#thread-modal').hidden) closeThread();
    else $('#board-modal').hidden = true;
  }
  if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey
      && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    $('#composer-input').focus();
  }
});

/* ── tick relative times ─────────────────────────────────────── */
setInterval(() => { if (document.visibilityState === 'visible') scheduleRender(); }, 30000);

renderPalette();
bootstrap().catch(err => toast(`could not reach the fusen server: ${err.message}`, true));
