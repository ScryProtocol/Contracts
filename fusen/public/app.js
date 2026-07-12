/* fusen 付箋 — board client. Vanilla, no build.
   Identity is a hanko seal: press yours at the genkan to sit down. */

const $ = s => document.querySelector(s);
const BUILTIN_COLUMNS = [
  { key: 'inbox', label: 'inbox', jp: '受信' },
  { key: 'doing', label: 'doing', jp: '作業中' },
  { key: 'review', label: 'review', jp: '確認' },
  { key: 'done', label: 'done', jp: '済' },
];
const COLORS = ['butter', 'blush', 'mint', 'sky', 'lilac'];
const SWATCH_HEX = { butter: '#FFE86B', blush: '#FFC2D1', mint: '#B8EBC6', sky: '#AEE0FF', lilac: '#DCC9FF' };
const INKS = ['shu', 'ai', 'matsu', 'kaki', 'fuji', 'sumi'];
const TAPES = ['plain', 'stripes', 'dots'];

/* The pencil tray: which model a worker gets. Grades run like pencil
   leads — harder is lighter and quicker, softer is deeper and darker. */
const MODELS = [
  { id: null, grade: '～', name: 'omakase', hint: 'leave it to the board default' },
  { id: 'claude-haiku-4-5', grade: 'H', name: 'haiku', hint: 'light & quick' },
  { id: 'claude-sonnet-5', grade: 'HB', name: 'sonnet', hint: 'the everyday workhorse' },
  { id: 'claude-opus-4-8', grade: '2B', name: 'opus', hint: 'deep & dark' },
  { id: 'claude-fable-5', grade: '4B', name: 'fable', hint: 'the master stroke' },
];
const modelMeta = id => MODELS.find(m => m.id === id)
  ?? { id, grade: '✎', name: String(id).replace(/^claude-/, '').slice(0, 16), hint: id };
const gradeOf = id => modelMeta(id).grade;
const ATT_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const IMG_EXT = /\.(png|jpe?g|gif|webp)$/i;

const state = {
  me: null,
  users: [],            // public profiles, everyone
  online: new Set(),    // userIds at this board right now
  boards: [], notes: [], fake: false,
  boardId: localStorage.getItem('fusen.board') || null,
  tickers: {},          // noteId -> last thread event
  openNote: null,
  pickedColor: null,
  composerModel: null,  // this note's pencil; null = board default
  pendingShots: [],     // pictures pinned to the composer, waiting to stick
  landing: null,
  es: null,
  renderQueued: false,
  pendingSeal: null,    // seal awaiting its PIN at the genkan
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hash = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const rot = id => (((hash(id) % 45) / 10) - 2.2).toFixed(1);            // -2.2..2.2 (note tilt)
const sealRot = id => (((hash(id) % 130) / 10) - 6.5).toFixed(1);       // -6.5..6.5 (seal press)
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
  if (res.status === 401 && !path.startsWith('/api/login') && !path.startsWith('/api/users')) {
    showGenkan();
  }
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
const userOf = uid => state.users.find(u => u.id === uid);
const columnsOf = b => b?.kind === 'paper'
  ? (b.columns ?? []).map(c => ({ key: c.id, label: c.name, jp: '', custom: true }))
  : [...BUILTIN_COLUMNS, ...(b?.columns ?? []).map(c => ({ key: c.id, label: c.name, jp: '', custom: true }))];
const notesOf = (status) => state.notes
  .filter(n => n.boardId === state.boardId && n.status === status)
  .sort((a, b) => a.order - b.order);
const isRunning = n => n.status === 'doing' && !n.stuck;

/* my role on a board — mirror of the server's roleOf; the server enforces */
const roleOn = b => b?.members?.[state.me?.id]
  ?? (b?.access === 'open' && state.me ? 'editor' : null);
const myRole = () => roleOn(board());
const canEdit = () => ['owner', 'editor'].includes(myRole());
const canDelete = n => myRole() === 'owner' || (canEdit() && n.createdBy === state.me?.id);

/* ── seals ───────────────────────────────────────────────────── */

function sealHtml(user, extra = '') {
  if (!user) return '';
  return `<span class="seal ${extra}" data-ink="${esc(user.ink)}" style="--seal-rot:${sealRot(user.id)}deg"
    title="${esc(user.name)}"><span>${esc(user.mark)}</span></span>`;
}

/* ── theme: day desk / night desk ────────────────────────────── */

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#night-ico').textContent = theme === 'night' ? '☀' : '☾';
  $('#night-btn').title = theme === 'night' ? 'lights up — day desk' : 'pull the lamp low — night desk';
}
function initTheme() {
  const saved = localStorage.getItem('fusen.theme');
  const theme = saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day');
  applyTheme(theme);
}
$('#night-btn').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'night' ? 'day' : 'night';
  localStorage.setItem('fusen.theme', next);
  applyTheme(next);
});

/* ── the genkan: sign in by pressing your seal ───────────────── */

let carve = { mark: '', markTouched: false, ink: null };

function showGenkan() {
  state.es?.close();
  $('#app').hidden = true;
  $('#genkan').hidden = false;
  loadTray();
}

async function loadTray() {
  let users = [];
  try { users = (await api('GET', '/api/users')).users; } catch { /* server offline; tray stays bare */ }
  state.users = users;
  if (!carve.ink) pickInk(INKS[users.length % INKS.length]);
  $('#tray').innerHTML = users.map(u => `
    <button type="button" class="tray-seal" data-user="${u.id}">
      ${sealHtml(u)}
      <span class="tray-name">${esc(u.name)}${u.hasPin ? ' <span class="tray-lock">🔒</span>' : ''}</span>
    </button>`).join('');
  $('#tray-hint').textContent = users.length
    ? 'press your seal to sit down at the desk'
    : 'a fresh desk — carve the first seal below';
}

$('#tray').addEventListener('click', async e => {
  const btn = e.target.closest('.tray-seal');
  if (!btn) return;
  const user = userOf(btn.dataset.user);
  if (!user) return;
  if (user.hasPin) {
    state.pendingSeal = user;
    $('#pin-who').innerHTML = `${sealHtml(user)} <span>${esc(user.name)}</span>`;
    $('#pin-error').textContent = '';
    $('#pin-gate').hidden = false;
    $('#pin-input').value = '';
    $('#pin-input').focus();
    return;
  }
  try { enterDesk(await api('POST', '/api/login', { userId: user.id })); }
  catch (err) { toast(err.message, true); }
});

$('#pin-gate').addEventListener('submit', async e => {
  e.preventDefault();
  if (!state.pendingSeal) return;
  try {
    enterDesk(await api('POST', '/api/login', { userId: state.pendingSeal.id, pin: $('#pin-input').value }));
  } catch (err) {
    $('#pin-error').textContent = err.message;
  }
});
$('#pin-cancel').addEventListener('click', () => { $('#pin-gate').hidden = true; state.pendingSeal = null; });

function pickInk(ink) {
  carve.ink = ink;
  $('#ink-row').innerHTML = INKS.map(i =>
    `<button type="button" class="ink-dot${i === ink ? ' picked' : ''}" data-ink-pick="${i}"
       style="--dot-ink: var(--ink-${i})" title="${i}" role="radio" aria-checked="${i === ink}"></button>`).join('');
  renderCarvePreview();
}
$('#ink-row').addEventListener('click', e => {
  const dot = e.target.closest('[data-ink-pick]');
  if (dot) pickInk(dot.dataset.inkPick);
});

function renderCarvePreview() {
  const name = $('#carve-name').value.trim();
  const mark = carve.markTouched && $('#carve-mark').value.trim()
    ? $('#carve-mark').value.trim()
    : (name ? [...name][0].toUpperCase() : '?');
  const seal = $('#carve-preview-seal');
  seal.dataset.ink = carve.ink ?? 'shu';
  seal.style.setProperty('--seal-rot', '-4deg');
  seal.firstElementChild.textContent = mark;
  $('#carve-preview-name').textContent = name || ' ';
}
$('#carve-name').addEventListener('input', () => {
  if (!carve.markTouched) $('#carve-mark').value = '';
  renderCarvePreview();
});
$('#carve-mark').addEventListener('input', () => {
  carve.markTouched = $('#carve-mark').value.trim() !== '';
  renderCarvePreview();
});

$('#carve-form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#carve-name').value.trim();
  if (!name) return;
  const payload = {
    name,
    ink: carve.ink ?? undefined,
    mark: ($('#carve-mark').value.trim() || undefined),
    pin: ($('#carve-pin').value || undefined),
  };
  try {
    enterDesk(await api('POST', '/api/users', payload));
    $('#carve-form').reset();
    carve = { mark: '', markTouched: false, ink: null };
  } catch (err) {
    $('#carve-error').textContent = err.message;
  }
});

function enterDesk({ user }) {
  state.me = user;
  $('#genkan').hidden = true;
  $('#app').hidden = false;
  bootstrap().catch(err => toast(`could not reach the fusen server: ${err.message}`, true));
}

/* ── bootstrap + live ────────────────────────────────────────── */

async function bootstrap() {
  const data = await api('GET', '/api/boards');
  state.boards = data.boards; state.notes = data.notes; state.fake = data.fake;
  state.users = data.users ?? state.users;
  state.me = data.me ?? state.me;
  $('#fake-ribbon').hidden = !state.fake;
  $('#my-seal-btn').innerHTML = sealHtml(state.me);
  $('#me-name').innerHTML = `${sealHtml(state.me)} <span style="margin-left:6px">${esc(state.me.name)}</span>`;
  if (!state.boards.find(b => b.id === state.boardId)) state.boardId = state.boards[0]?.id ?? null;
  if (!state.boardId) openBoardPanel('create');
  render();
  connectSSE();
  refreshDojoBadge();
  seedTickers();
}

function connectSSE() {
  state.es?.close();
  state.online = new Set();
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
    state.boards = data.boards; state.notes = data.notes; state.users = data.users ?? state.users;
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
    if (prev && (data.rev ?? 0) < (prev.rev ?? 0)) return; // stale frame from an older write
    const wasDone = prev?.status === 'done';
    const i = state.notes.findIndex(n => n.id === data.id);
    i === -1 ? state.notes.push(data) : state.notes.splice(i, 1, data);
    if (!wasDone && data.status === 'done') celebrate(data.id);
    if (state.openNote === data.id) { renderThreadMeta(); renderShotStrip(); renderChecklist(); }
    scheduleRender();
  } else if (type === 'event') {
    state.tickers[data.noteId] = data;
    updateTicker(data.noteId);
    if (state.openNote === data.noteId) appendTimeline(data);
  } else if (type === 'note.deleted') {
    state.notes = state.notes.filter(n => n.id !== data.id);
    if (state.openNote === data.id) closeThread();
    scheduleRender();
  } else if (type === 'presence') {
    if (data.boardId !== state.boardId) return;
    const fresh = data.online.filter(uid => !state.online.has(uid));
    state.online = new Set(data.online);
    renderPresence(fresh);
  } else if (type === 'user') {
    const i = state.users.findIndex(u => u.id === data.id);
    i === -1 ? state.users.push(data) : state.users.splice(i, 1, data);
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
  renderPresence();
  renderComposerAccess();
  renderBoard();
}

function renderTabs() {
  $('#tabs').innerHTML = state.boards.map(b =>
    `<button class="tab${b.id === state.boardId ? ' active' : ''}" data-board="${b.id}">${esc(b.name)}${b.autonomy === 'beast' ? ' 🐗' : ''}${b.access === 'invite' ? ' <span class="tab-lock">🔒</span>' : ''}</button>`
  ).join('') + `<button class="tab add" data-new-board>+ board</button>`;
}

function renderCooking() {
  const n = state.notes.filter(x => x.boardId === state.boardId && isRunning(x)).length;
  $('#cooking').hidden = n === 0;
  $('#cooking-count').textContent = n;
}

function renderPresence(freshIds = []) {
  const el = $('#presence');
  const here = [...state.online].map(userOf).filter(Boolean)
    .sort((a, b) => (a.id === state.me?.id ? -1 : b.id === state.me?.id ? 1 : a.createdAt - b.createdAt));
  const shown = here.slice(0, 7);
  el.innerHTML = shown.map(u =>
    sealHtml(u, `${u.id === state.me?.id ? 'me-here' : ''} ${freshIds.includes(u.id) ? 'just-in' : ''}`)
  ).join('') + (here.length > 7 ? `<span class="presence-more">+${here.length - 7}</span>` : '');
  el.title = here.length ? `at the desk: ${here.map(u => u.name).join(', ')}` : 'nobody else at the desk';
}

function renderComposerAccess() {
  const viewer = myRole() === 'viewer';
  $('#composer').hidden = viewer || !state.boardId;
  $('#viewer-note').hidden = !viewer;
  const paper = board()?.kind === 'paper';
  composerInput.placeholder = paper
    ? 'write it down — this side of the desk is all yours…'
    : 'stick a note — an agent will take it from here…';
  renderModelChip();
}

/* which pencil the next note's worker gets */
function renderModelChip() {
  const chip = $('#model-chip');
  const b = board();
  chip.hidden = b?.kind === 'paper';
  if (chip.hidden) return;
  if (state.composerModel === null) {
    const fallback = b?.model ? modelMeta(b.model) : null;
    chip.innerHTML = `<span class="grade">${esc(fallback?.grade ?? '～')}</span><span class="pname">${esc(fallback?.name ?? 'omakase')}</span>`;
    chip.title = `this note rides the board default${b?.model ? ` (${b.model})` : ' — the machine picks'} · click for a different pencil`;
  } else {
    const m = modelMeta(state.composerModel);
    chip.innerHTML = `<span class="grade">${esc(m.grade)}</span><span class="pname">${esc(m.name)}</span>`;
    chip.title = `${m.hint} (${m.id}) · click to change`;
  }
}

function tickerHtml(n) {
  const e = state.tickers[n.id];
  const line = !e ? 'agent warming up…'
    : e.kind === 'tool' ? `${e.name} · ${e.detail || '…'}`
    : e.kind === 'agent_text' ? e.text
    : e.kind === 'dojo' ? `道 consulted the dojo → ${e.pick?.uri ?? ''}`
    : e.kind === 'status' ? `→ ${e.status}`
    : e.kind === 'user_reply' ? `${userOf(e.by)?.name ?? 'you'}: ${e.text}`
    : e.kind === 'result' ? 'finishing up…'
    : e.kind === 'error' ? 'hit a snag' : '…';
  return `<div class="ticker"><span class="scribble"></span><span class="t-line">${esc(line)}</span></div>`;
}

function checkPips(n) {
  const total = n.checklist.length;
  const done = n.checklist.filter(i => i.done).length;
  return `<span class="check-pips" title="checklist: ${done} of ${total} done">${
    n.checklist.slice(0, 8).map(i => `<span class="pip${i.done ? ' done' : ''}"></span>`).join('')
  }<span class="pip-count">${done}/${total}</span></span>`;
}

function noteFoot(n, col) {
  const lead = [
    n.createdBy ? sealHtml(userOf(n.createdBy)) : '',
    n.checklist?.length ? checkPips(n) : '',
    n.model ? `<span class="note-model" title="this note's pencil: ${esc(n.model)}">${esc(gradeOf(n.model))}</span>` : '',
  ].join('');
  const cost = n.costUsd ? `<span class="chip">${fmtCost(n.costUsd)} · ${fmtDur(n.durationMs)}</span>` : '';
  const editor = canEdit();
  if (n.stuck) {
    return `${lead}<span class="stuck-label">✖ stuck</span><span style="flex:1"></span>${editor ? '<button class="note-btn btn-retry">retry</button>' : ''}`;
  }
  if (col?.custom) return `${lead}${cost}<span style="flex:1"></span><span>${ago(n.createdAt)}</span>`;
  switch (n.status) {
    case 'inbox': return `${lead}<span>${board()?.autoStart ? 'queued…' : 'parked'}</span><span style="flex:1"></span>${editor ? '<button class="note-btn btn-start">▶ go</button>' : ''}`;
    case 'doing': return `${lead}<span>agent on it — ${ago(n.startedAt ?? n.createdAt)}</span>`;
    case 'review': return `${lead}${cost}<span style="flex:1"></span>${editor ? `<button class="note-btn stamp-btn btn-stamp">${esc(state.me?.mark ?? '済')} stamp done</button>` : ''}`;
    case 'done': return `${lead}${cost}<span style="flex:1"></span><span>${ago(n.endedAt ?? n.createdAt)}</span>`;
  }
  return lead;
}

function stampHtml(n) {
  if (n.status !== 'done') return '';
  const stamper = n.stampedBy ? userOf(n.stampedBy) : null;
  const ink = stamper?.ink ?? 'shu';
  const mark = stamper?.mark ?? '済';
  const title = stamper ? `${stamper.name} stamped this done` : 'done';
  return `<div class="stamp" data-ink="${esc(ink)}" title="${esc(title)}">${esc(mark)}</div>`;
}

function noteCard(n, col) {
  const peek = n.status === 'review' ? state.tickers[n.id] : null;
  const peekLine = peek?.kind === 'result' ? `<div class="peek">“${esc(peek.text.split('\n')[0].slice(0, 90))}”</div>` : '';
  const tape = TAPES[hash(n.id + 't') % TAPES.length];
  const tapeRot = (((hash(n.id + 'r') % 70) / 10) - 3.5).toFixed(1);
  const tapeX = ((hash(n.id + 'x') % 44) - 22);
  return `<div class="note ${n.color} ${n.status}${n.stuck ? ' stuck' : ''}${n.id === state.landing ? ' landing' : ''}"
    data-id="${n.id}" data-tape="${tape}"
    style="--rot:${rot(n.id)}deg; --tape-rot:${tapeRot}deg; --tape-x:${tapeX}px">
    ${n.status === 'review' ? '<span class="review-tab">review</span>' : ''}
    <div class="note-text">${esc(n.text)}</div>
    ${n.attachments?.length ? `<div class="note-shots">${
      n.attachments.slice(0, 3).map(a => `<span class="mini-shot" style="--shot-rot:${(((hash(a.id) % 60) / 10) - 3).toFixed(1)}deg"><img src="/files/att/${n.id}/${a.id}" alt="${esc(a.name)}" loading="lazy"></span>`).join('')
    }${n.attachments.length > 3 ? `<span class="more-shots">+${n.attachments.length - 3}</span>` : ''}</div>` : ''}
    ${isRunning(n) ? tickerHtml(n) : ''}
    ${peekLine}
    <div class="note-foot">${noteFoot(n, col)}</div>
    ${stampHtml(n)}
    ${canDelete(n) && !isRunning(n) ? '<button class="note-peel" title="peel this note off">✕</button>' : ''}
  </div>`;
}

function renderBoard() {
  const el = $('#board');
  const b = board();
  if (!b) {
    el.innerHTML = `<div class="empty-board"><span class="big">付箋</span>make a board and start sticking notes</div>`;
    return;
  }
  const editor = canEdit();
  const cols = columnsOf(b);
  const hint = state.notes.filter(n => n.boardId === state.boardId).length === 0 && editor
    ? `<div class="note butter" style="--rot:-1.6deg; border:2px dashed rgba(0,0,0,.25); background:transparent; box-shadow:none; pointer-events:none;">
         <div class="note-text" style="color:var(--ink-soft)">your first note goes here —<br>press <b>N</b> and say what you need done</div></div>`
    : '';
  const colHtml = (c, i) => `
    <div class="column${c.custom ? ' hand' : ''}" data-status="${esc(c.key)}">
      <div class="col-head"><span class="col-name">${esc(c.label)}</span> ${c.jp ? `<span class="jp">${c.jp}</span>` : ''}
        ${c.custom && b.kind !== 'paper' ? '<span class="col-hand-mark" title="hand column — agents keep out">手</span>' : ''}
        ${c.custom && editor ? `<span class="col-tools">
          <button class="col-tool col-edit" data-col="${esc(c.key)}" title="rename this column">✎</button>
          <button class="col-tool col-kill" data-col="${esc(c.key)}" title="remove this column">✕</button></span>` : ''}
        <span class="col-count">${notesOf(c.key).length}</span></div>
      <div class="col-rule"></div>
      <div class="notes">${i === 0 ? hint : ''}${notesOf(c.key).map(n => noteCard(n, c)).join('')}</div>
    </div>`;

  const agentCols = cols.filter(c => !c.custom);
  const handCols = cols.filter(c => c.custom);
  const pieces = agentCols.map(colHtml);
  if (b.kind !== 'paper' && (handCols.length || editor)) {
    pieces.push('<div class="hand-divider"><span class="hand-divider-label">手 the paper side — no agents past this line</span></div>');
  }
  pieces.push(...handCols.map((c, i) => colHtml(c, agentCols.length + i)));
  if (editor) {
    pieces.push(`<div class="column col-add-stub" id="col-add" role="button" tabindex="0">
      <div class="col-add-face"><span class="big">＋</span>${handCols.length || b.kind === 'paper' ? 'another column' : 'a hand column — yours alone'}</div>
    </div>`);
  }
  el.innerHTML = pieces.join('');
}

/* ── hand columns: add, rename, remove ───────────────────────── */

function startAddColumn() {
  const stub = $('#col-add');
  if (!stub || stub.querySelector('input')) return;
  stub.innerHTML = '<div class="col-add-face"><input class="col-rename" id="col-add-input" maxlength="40" placeholder="name the column…"></div>';
  const input = $('#col-add-input');
  input.focus();
  let settled = false;
  const commit = async () => {
    if (settled) return;
    settled = true;
    const name = input.value.trim();
    if (!name) return renderBoard();
    try { await api('POST', `/api/boards/${state.boardId}/columns`, { name }); }
    catch (err) { toast(err.message, true); renderBoard(); }
  };
  input.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
    if (ev.key === 'Escape') { settled = true; renderBoard(); }
  });
  input.addEventListener('blur', commit);
}

function startRenameColumn(cid) {
  const nameEl = document.querySelector(`.column[data-status="${cid}"] .col-name`);
  if (!nameEl || nameEl.querySelector('input')) return;
  const current = nameEl.textContent;
  nameEl.innerHTML = `<input class="col-rename" value="${esc(current)}" maxlength="40">`;
  const input = nameEl.querySelector('input');
  input.focus();
  input.select();
  let settled = false;
  const commit = async () => {
    if (settled) return;
    settled = true;
    const name = input.value.trim();
    if (!name || name === current) return renderBoard();
    try { await api('PATCH', `/api/boards/${state.boardId}/columns/${cid}`, { name }); }
    catch (err) { toast(err.message, true); renderBoard(); }
  };
  input.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
    if (ev.key === 'Escape') { settled = true; renderBoard(); }
  });
  input.addEventListener('blur', commit);
}

/* removing a column asks twice, right there on the button */
async function killColumn(btn, cid) {
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1';
    btn.textContent = '?';
    btn.title = 'click again to remove this column';
    setTimeout(() => { if (btn.isConnected) { btn.dataset.armed = ''; btn.textContent = '✕'; } }, 1800);
    return;
  }
  try {
    await api('DELETE', `/api/boards/${state.boardId}/columns/${cid}`);
    toast('column removed');
  } catch (err) { toast(err.message, true); }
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

async function moveNote(noteId, status, order = null) {
  if (order === null) {
    const target = state.notes.filter(n => n.boardId === state.boardId && n.status === status);
    order = target.reduce((m, n) => Math.max(m, n.order), 0) + 1;
  }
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

async function peelNote(noteId) {
  const card = document.querySelector(`.note[data-id="${noteId}"]`);
  card?.classList.add('peeling');
  try {
    await api('DELETE', `/api/notes/${noteId}`);
    // the note.deleted frame does the re-render
  } catch (err) {
    card?.classList.remove('peeling');
    toast(err.message, true);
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
    if (!canEdit()) { drag = null; return; } // viewers browse, not drag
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

/* fractional order: the note lands between the cards your pointer is between */
function orderAt(colEl, status, y, draggedId) {
  const siblings = notesOf(status).filter(n => n.id !== draggedId);
  const cards = [...colEl.querySelectorAll('.note[data-id]')].filter(c => c.dataset.id !== draggedId);
  let i = cards.findIndex(c => {
    const r = c.getBoundingClientRect();
    return y < r.top + r.height / 2;
  });
  if (i === -1) i = siblings.length;
  const before = siblings[i - 1]?.order;
  const after = siblings[i]?.order;
  if (before === undefined && after === undefined) return 1;
  if (before === undefined) return after - 1;
  if (after === undefined) return before + 1;
  return (before + after) / 2;
}

document.addEventListener('pointerup', e => {
  if (!drag) return;
  const { id, card, clone } = drag;
  document.querySelectorAll('.column').forEach(c => c.classList.remove('drop-hot'));
  if (clone) {
    clone.remove();
    card.classList.remove('ghost');
    const col = document.elementFromPoint(e.clientX, e.clientY)?.closest('.column[data-status]');
    const note = state.notes.find(n => n.id === id);
    if (col && note) {
      const status = col.dataset.status;
      const order = orderAt(col, status, e.clientY, id);
      if (status !== note.status || order !== note.order) moveNote(id, status, order);
    }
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
    if (e.target.closest('.note-peel')) return void peelNote(noteId);
    const colEdit = e.target.closest('.col-edit');
    if (colEdit) return startRenameColumn(colEdit.dataset.col);
    const colKill = e.target.closest('.col-kill');
    if (colKill) return void killColumn(colKill, colKill.dataset.col);
    if (e.target.closest('#col-add')) return startAddColumn();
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

/* ── me menu ─────────────────────────────────────────────────── */

$('#my-seal-btn').addEventListener('click', e => {
  e.stopPropagation();
  $('#me-menu').hidden = !$('#me-menu').hidden;
});
document.addEventListener('click', e => {
  if (!e.target.closest('.me-menu') && !e.target.closest('#my-seal-btn')) $('#me-menu').hidden = true;
});
$('#logout-btn').addEventListener('click', async () => {
  try { await api('POST', '/api/logout'); } catch { /* the seal goes back either way */ }
  $('#me-menu').hidden = true;
  state.me = null;
  showGenkan();
});

/* ── composer: the sticky pad ────────────────────────────────── */

function renderPalette() {
  $('#palette').innerHTML = COLORS.map(c =>
    `<button type="button" class="swatch${state.pickedColor === c ? ' picked' : ''}" data-color="${c}" style="background:${SWATCH_HEX[c]}" title="${c}"></button>`
  ).join('');
  const padColor = state.pickedColor ?? 'butter';
  const pad = $('#composer .pad');
  pad.style.setProperty('--pad-c', `var(--${padColor})`);       // theme vars: night dims the pad too
  pad.style.setProperty('--pad-deep', `var(--${padColor}-deep)`);
}
$('#palette').addEventListener('click', e => {
  const sw = e.target.closest('.swatch');
  if (!sw) return;
  state.pickedColor = state.pickedColor === sw.dataset.color ? null : sw.dataset.color;
  renderPalette();
});

const composerInput = $('#composer-input');
composerInput.addEventListener('input', () => {
  composerInput.style.height = 'auto';
  composerInput.style.height = `${Math.min(composerInput.scrollHeight, 180)}px`;
});
composerInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    $('#composer').requestSubmit();
  }
});

$('#model-chip').addEventListener('click', () => {
  const ids = MODELS.map(m => m.id);
  state.composerModel = ids[(ids.indexOf(state.composerModel) + 1) % ids.length];
  renderModelChip();
});

/* pin pictures: file button, paste, or drop — straight onto the pad */
function renderPendShots() {
  const holder = $('#pend-shots');
  holder.hidden = state.pendingShots.length === 0;
  holder.innerHTML = state.pendingShots.map((s, i) =>
    `<span class="pend"><img src="${s.url}" alt="${esc(s.name)}"><button type="button" data-unpend="${i}" title="unpin ${esc(s.name)}">✕</button></span>`).join('');
}
$('#pend-shots').addEventListener('click', e => {
  const btn = e.target.closest('[data-unpend]');
  if (!btn) return;
  const [gone] = state.pendingShots.splice(Number(btn.dataset.unpend), 1);
  if (gone) URL.revokeObjectURL(gone.url);
  renderPendShots();
});

const readAsB64 = f => new Promise(resolve => {
  const rd = new FileReader();
  rd.onload = () => resolve(String(rd.result).split(',')[1] ?? '');
  rd.readAsDataURL(f);
});

/* toNote set → pin straight onto that note; otherwise queue on the composer */
async function pinFiles(files, toNote = null) {
  for (const f of [...files]) {
    if (!ATT_TYPES.includes(f.type)) { toast('pictures only — png, jpeg, gif, or webp', true); continue; }
    if (f.size > 6 * 1024 * 1024) { toast(`${f.name} is over 6 MB — shrink it first`, true); continue; }
    if (!toNote && state.pendingShots.length >= 8) { toast('a note carries at most 8 pictures', true); break; }
    const dataB64 = await readAsB64(f);
    if (toNote) {
      try { await api('POST', `/api/notes/${toNote}/attachments`, { name: f.name, type: f.type, dataB64 }); }
      catch (err) { toast(err.message, true); }
    } else {
      state.pendingShots.push({ name: f.name, type: f.type, dataB64, url: URL.createObjectURL(f) });
    }
  }
  renderPendShots();
}

$('#attach-btn').addEventListener('click', () => {
  const input = $('#attach-input');
  delete input.dataset.note;
  input.click();
});
$('#attach-input').addEventListener('change', e => {
  pinFiles(e.target.files, e.target.dataset.note || null);
  e.target.value = '';
  delete e.target.dataset.note;
});
composerInput.addEventListener('paste', e => {
  const files = [...(e.clipboardData?.files ?? [])].filter(f => f.type.startsWith('image/'));
  if (files.length) { e.preventDefault(); pinFiles(files); }
});
const composerPad = $('#composer .pad');
composerPad.addEventListener('dragover', e => e.preventDefault());
composerPad.addEventListener('drop', e => {
  e.preventDefault();
  if (e.dataTransfer?.files?.length) pinFiles(e.dataTransfer.files);
});

$('#composer').addEventListener('submit', async e => {
  e.preventDefault();
  const text = composerInput.value.trim();
  if (!text) return;
  if (!state.boardId) return openBoardPanel('create');
  try {
    const note = await api('POST', `/api/boards/${state.boardId}/notes`, {
      text,
      color: state.pickedColor ?? undefined,
      model: board()?.kind === 'paper' ? undefined : state.composerModel ?? undefined,
      attachments: state.pendingShots.map(({ name, type, dataB64 }) => ({ name, type, dataB64 })),
    });
    state.landing = note.id;
    for (const s of state.pendingShots) URL.revokeObjectURL(s.url);
    state.pendingShots = [];
    renderPendShots();
    const sheet = $('#pad-top');
    sheet.classList.add('peel');
    setTimeout(() => {
      sheet.classList.remove('peel');
      composerInput.value = '';
      composerInput.style.height = 'auto';
      dispatch({ type: 'note', data: note });
      setTimeout(() => { state.landing = null; }, 700);
    }, 300);
  } catch (err) { toast(err.message, true); }
});

/* ── thread modal ────────────────────────────────────────────── */

function eventEl(e) {
  const div = document.createElement('div');
  const who = e.by ? userOf(e.by) : null;
  const time = `<div class="ev-time">${who ? sealHtml(who) : ''}${who ? `${esc(who.name)} · ` : ''}${fmtTime(e.ts)}</div>`;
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
    div.textContent = `→ ${e.status}${e.by && userOf(e.by) ? ` · ${userOf(e.by).name}` : ''}`;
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
    const bId = state.notes.find(x => x.id === e.noteId)?.boardId ?? state.boardId;
    div.innerHTML = `<div class="ev-body">📎 touched ${e.touched.map(f => {
      const href = `/files/ws/${bId}/${f.split('/').map(encodeURIComponent).join('/')}`;
      return IMG_EXT.test(f)
        ? `<a class="file-shot" href="${href}" data-shot="${href}" data-cap="${esc(f)}"><img src="${href}" loading="lazy" alt="${esc(f)}"><span class="cap">${esc(f)}</span></a>`
        : `<a class="file-chip" href="${href}" target="_blank" rel="noopener">${esc(f)}</a>`;
    }).join('')}</div>`;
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
  const author = n.createdBy ? userOf(n.createdBy) : null;
  const stamper = n.stampedBy ? userOf(n.stampedBy) : null;
  const bits = [
    `<b>${esc(board()?.name ?? '')}</b>`,
    author ? `<span class="meta-who">${sealHtml(author)} stuck by <b>${esc(author.name)}</b></span>` : '',
    `status <b>${n.status}${n.stuck ? ' · stuck' : ''}</b>`,
    stamper ? `<span class="meta-who">${sealHtml(stamper)} stamped by <b>${esc(stamper.name)}</b></span>` : '',
    n.model ? `<span class="note-model" title="${esc(n.model)}">${esc(gradeOf(n.model))} ${esc(modelMeta(n.model).name)}</span>` : '',
    n.modelUsed ? `ran on <b>${esc(String(n.modelUsed).replace(/^claude-/, ''))}</b>` : '',
    n.costUsd ? `spent <b>${fmtCost(n.costUsd)}</b>` : '',
    n.durationMs ? `worked <b>${fmtDur(n.durationMs)}</b>` : '',
    n.sessionId ? `session <b>${esc(String(n.sessionId).slice(0, 8))}</b>` : '',
    `posted ${new Date(n.createdAt).toLocaleString()}`,
  ].filter(Boolean);
  $('#thread-meta').innerHTML = bits.join(' · ');
  const viewer = myRole() === 'viewer';
  $('#reply-input').disabled = viewer;
  $('#reply-input').placeholder = viewer
    ? 'viewers watch — ask the owner for an editor seal to join in'
    : isRunning(n)
      ? 'agent is cooking — your reply will queue for the same session…'
      : 'talk to the worker — replies land in the same session…';
  const card = $('#thread-card');
  card.style.setProperty('--paper-c', `var(--${COLORS.includes(n.color) ? n.color : 'butter'})`);
}

/* pictures pinned to the open note — click one to hold it under the lamp */
function renderShotStrip() {
  const n = state.notes.find(x => x.id === state.openNote);
  const el = $('#shot-strip');
  if (!n) { el.hidden = true; return; }
  const shots = n.attachments ?? [];
  const editor = canEdit();
  el.hidden = shots.length === 0 && !editor;
  if (el.hidden) return;
  el.innerHTML = shots.map(a => `
    <button type="button" class="shot" style="--shot-rot:${(((hash(a.id) % 50) / 10) - 2.5).toFixed(1)}deg"
      data-shot="/files/att/${n.id}/${a.id}" data-cap="${esc(a.name)}">
      <img src="/files/att/${n.id}/${a.id}" alt="${esc(a.name)}" loading="lazy">
      ${editor ? `<span class="unpin" data-unpin="${a.id}" title="unpin ${esc(a.name)}">✕</span>` : ''}
    </button>`).join('')
    + (editor && shots.length < 8 ? '<button type="button" class="shot-add" id="shot-add" title="pin a picture to this note">📎</button>' : '');
}

$('#shot-strip').addEventListener('click', async e => {
  const unpin = e.target.closest('[data-unpin]');
  if (unpin) {
    e.stopPropagation();
    try { await api('DELETE', `/api/notes/${state.openNote}/attachments/${unpin.dataset.unpin}`); }
    catch (err) { toast(err.message, true); }
    return;
  }
  if (e.target.closest('#shot-add')) {
    const input = $('#attach-input');
    input.dataset.note = state.openNote;
    input.click();
  }
});

/* the checklist: squares to tick, one line to add the next thing */
function renderChecklist() {
  const n = state.notes.find(x => x.id === state.openNote);
  const el = $('#checklist');
  if (!n) { el.hidden = true; return; }
  const items = n.checklist ?? [];
  const editor = canEdit();
  if (!items.length && !editor) { el.hidden = true; return; }
  el.hidden = false;
  if (!items.length && el.dataset.open !== '1') {
    el.innerHTML = '<button type="button" class="checklist-toggle" id="check-open">＋ add a checklist</button>';
    return;
  }
  const adder = el.querySelector('#check-add-input');
  const keep = adder && document.activeElement === adder ? adder.value : '';
  const done = items.filter(i => i.done).length;
  el.innerHTML = `
    <div class="checklist-head">checklist · ${done}/${items.length}</div>
    ${items.map(i => `
      <div class="check-row${i.done ? ' done' : ''}" data-check="${esc(i.id)}">
        <button type="button" class="tickbox${i.done ? ' on' : ''}" ${editor ? '' : 'disabled'}
          title="${i.done ? 'not done after all' : 'tick it off'}">${i.done ? '✓' : ''}</button>
        <span class="check-text">${esc(i.text)}</span>
        ${editor ? '<button type="button" class="check-kill" title="strike it from the list">✕</button>' : ''}
      </div>`).join('')}
    ${editor ? '<div class="check-add"><input id="check-add-input" maxlength="300" placeholder="add an item — Enter keeps it"></div>' : ''}`;
  if (keep) {
    const fresh = el.querySelector('#check-add-input');
    if (fresh) { fresh.value = keep; fresh.focus(); }
  }
}

async function patchChecklist(next) {
  try {
    const updated = await api('PATCH', `/api/notes/${state.openNote}`, { checklist: next });
    dispatch({ type: 'note', data: updated });
  } catch (err) { toast(err.message, true); }
}

$('#checklist').addEventListener('click', e => {
  const el = $('#checklist');
  const n = state.notes.find(x => x.id === state.openNote);
  if (!n) return;
  if (e.target.closest('#check-open')) {
    el.dataset.open = '1';
    renderChecklist();
    el.querySelector('#check-add-input')?.focus();
    return;
  }
  const row = e.target.closest('[data-check]');
  if (!row) return;
  const items = n.checklist ?? [];
  if (e.target.closest('.tickbox')) {
    patchChecklist(items.map(i => i.id === row.dataset.check ? { ...i, done: !i.done } : i));
  } else if (e.target.closest('.check-kill')) {
    patchChecklist(items.filter(i => i.id !== row.dataset.check));
  }
});
$('#checklist').addEventListener('keydown', e => {
  if (e.target.id !== 'check-add-input' || e.key !== 'Enter') return;
  e.preventDefault();
  const text = e.target.value.trim();
  if (!text) return;
  const n = state.notes.find(x => x.id === state.openNote);
  e.target.value = '';
  patchChecklist([...(n?.checklist ?? []), { text, done: false }]);
});

async function openThread(noteId) {
  const n = state.notes.find(x => x.id === noteId);
  if (!n) return;
  state.openNote = noteId;
  delete $('#checklist').dataset.open;
  $('#thread-note-text').textContent = n.text;
  renderThreadMeta();
  renderShotStrip();
  renderChecklist();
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

/* paste a picture into the reply box → it pins to the note */
$('#reply-input').addEventListener('paste', e => {
  const files = [...(e.clipboardData?.files ?? [])].filter(f => f.type.startsWith('image/'));
  if (files.length && state.openNote && canEdit()) {
    e.preventDefault();
    pinFiles(files, state.openNote);
    toast('pinned to the note — mention it in your reply so the worker looks');
  }
});

/* ── the lightbox: hold one picture under the lamp ───────────── */

function openLightbox(src, cap) {
  $('#lightbox-img').src = src;
  $('#lightbox-img').alt = cap;
  $('#lightbox-cap').textContent = cap;
  $('#lightbox').hidden = false;
}
function closeLightbox() {
  $('#lightbox').hidden = true;
  $('#lightbox-img').src = '';
}
$('#lightbox').addEventListener('click', closeLightbox);
document.addEventListener('click', e => {
  const shot = e.target.closest('[data-shot]');
  if (!shot || e.target.closest('.unpin')) return;
  e.preventDefault();
  openLightbox(shot.dataset.shot, shot.dataset.cap ?? '');
});

/* ── board panel (create/settings/members) ───────────────────── */

let panelMode = 'create';

const amOwner = b => b && (b.members?.[state.me?.id] === 'owner'
  || !Object.values(b.members ?? {}).includes('owner')); // unowned legacy desk: saving claims it

/* the pencil tray in board settings — buttons fill the model input */
function renderBoardPencils() {
  $('#board-pencils').innerHTML = MODELS.map(m => `
    <button type="button" class="pencil" data-model="${m.id ?? ''}" title="${esc(m.hint)}">
      <span class="grade">${esc(m.grade)}</span><span class="pname">${esc(m.name)}</span><span class="phint">${esc(m.hint)}</span>
    </button>`).join('');
}
function highlightPencils(value) {
  document.querySelectorAll('#board-pencils .pencil').forEach(p =>
    p.classList.toggle('picked', (p.dataset.model || '') === (value || '')));
}
$('#board-pencils').addEventListener('click', e => {
  const p = e.target.closest('[data-model]');
  if (!p || p.disabled) return;
  $('#board-form').model.value = p.dataset.model;
  highlightPencils(p.dataset.model);
});
function toggleAgentFields(paper) {
  document.querySelectorAll('#board-form .agent-only').forEach(el => { el.hidden = paper; });
}

function openBoardPanel(mode) {
  panelMode = mode;
  const form = $('#board-form');
  const b = board();
  const owner = mode === 'create' || amOwner(b);
  $('#board-modal-title').textContent = mode === 'create' ? 'new board' : `settings — ${b?.name ?? ''}`;
  $('#board-form-submit').textContent = mode === 'create' ? 'create board' : 'save settings';
  $('#board-form-submit').hidden = !owner;
  $('#board-form-note').textContent = mode === 'edit' && !owner
    ? 'you hold an editor seal — only the owner changes settings'
    : (mode === 'edit' && owner && !(b?.members?.[state.me?.id] === 'owner')
        ? 'this desk has no owner yet — saving settings claims it with your seal' : '');
  $('#follow-zone').hidden = mode === 'create' || !owner;
  $('#follow-output').hidden = true;
  $('#members-zone').hidden = mode === 'create';
  for (const el of form.elements) el.disabled = !owner && el.tagName !== 'BUTTON';
  $('#kind-set').hidden = mode !== 'create'; // a board's kind is set once, at creation
  if (mode === 'edit' && b) {
    form.name.value = b.name;
    form.dojoRoot.value = b.dojoRoot ?? '';
    form.model.value = b.model ?? '';
    form.maxAgents.value = b.maxAgents;
    form.autoStart.checked = b.autoStart;
    form.autonomy.value = b.autonomy;
    form.access.value = b.access ?? 'open';
    toggleAgentFields(b.kind === 'paper');
    renderMembers();
  } else {
    form.reset();
    toggleAgentFields(false);
  }
  highlightPencils(form.model.value.trim());
  $('#board-modal').hidden = false;
  if (owner) form.name.focus();
}

$('#board-form').addEventListener('change', e => {
  if (e.target.name === 'kind' && panelMode === 'create') toggleAgentFields(e.target.value === 'paper');
});
$('#board-form').addEventListener('input', e => {
  if (e.target.name === 'model') highlightPencils(e.target.value.trim());
});

function renderMembers() {
  const b = board();
  if (!b) return;
  const owner = amOwner(b);
  const entries = Object.entries(b.members ?? {});
  const roleNames = { owner: 'owner 主', editor: 'editor 筆', viewer: 'viewer 目' };
  $('#members-list').innerHTML = entries.length ? entries.map(([uid, role]) => {
    const u = userOf(uid);
    if (!u) return '';
    return `<div class="member-row" data-uid="${uid}">
      ${sealHtml(u)}
      <span class="member-name">${esc(u.name)} ${uid === state.me?.id ? '<span class="member-you">YOU</span>' : ''}</span>
      ${owner
        ? `<select class="role-select" data-role-for="${uid}">
            ${['owner', 'editor', 'viewer'].map(r => `<option value="${r}"${r === role ? ' selected' : ''}>${roleNames[r]}</option>`).join('')}
          </select>
          <button type="button" class="member-kick" data-kick="${uid}" title="take their seat back">✕</button>`
        : `<span class="chip">${roleNames[role] ?? role}</span>`}
    </div>`;
  }).join('') : `<div class="members-hint">no named seats yet${b.access === 'open' ? ' — the desk is open, any seal may edit' : ''}</div>`;

  const outsiders = state.users.filter(u => !(u.id in (b.members ?? {})));
  $('#member-add').innerHTML = owner && outsiders.length ? `
    <select id="member-add-user">${outsiders.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select>
    <select id="member-add-role">
      <option value="editor">editor 筆</option>
      <option value="viewer">viewer 目</option>
      <option value="owner">owner 主</option>
    </select>
    <button type="button" id="member-add-btn">seat them</button>` : '';
}

$('#members-list').addEventListener('change', async e => {
  const sel = e.target.closest('[data-role-for]');
  if (!sel) return;
  try {
    const b = await api('PUT', `/api/boards/${state.boardId}/members`, { userId: sel.dataset.roleFor, role: sel.value });
    dispatch({ type: 'board', data: b });
    renderMembers();
    toast('seal updated');
  } catch (err) { toast(err.message, true); renderMembers(); }
});

$('#members-list').addEventListener('click', async e => {
  const kick = e.target.closest('[data-kick]');
  if (!kick) return;
  try {
    const b = await api('DELETE', `/api/boards/${state.boardId}/members/${kick.dataset.kick}`);
    dispatch({ type: 'board', data: b });
    renderMembers();
    toast('seat cleared');
  } catch (err) { toast(err.message, true); }
});

$('#member-add').addEventListener('click', async e => {
  if (e.target.id !== 'member-add-btn') return;
  try {
    const b = await api('PUT', `/api/boards/${state.boardId}/members`, {
      userId: $('#member-add-user').value, role: $('#member-add-role').value,
    });
    dispatch({ type: 'board', data: b });
    renderMembers();
    toast('seated');
  } catch (err) { toast(err.message, true); }
});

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
    access: f.access.value,
    kind: f.kind?.value ?? 'desk',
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
    if (!$('#lightbox').hidden) closeLightbox();
    else if (!$('#me-menu').hidden) $('#me-menu').hidden = true;
    else if (!$('#thread-modal').hidden) closeThread();
    else if (!$('#board-modal').hidden) $('#board-modal').hidden = true;
    else if (!$('#pin-gate').hidden) { $('#pin-gate').hidden = true; state.pendingSeal = null; }
  }
  if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey
      && !$('#app').hidden && canEdit()
      && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    composerInput.focus();
  }
});

/* ── tick relative times ─────────────────────────────────────── */
setInterval(() => { if (document.visibilityState === 'visible' && !$('#app').hidden) scheduleRender(); }, 30000);

/* ── boot: seal check ────────────────────────────────────────── */
initTheme();
renderPalette();
renderBoardPencils();
(async () => {
  try {
    const { user } = await api('GET', '/api/me');
    if (user) enterDesk({ user });
    else showGenkan();
  } catch (err) {
    if (err.status === 401 || err.status === undefined) showGenkan();
    else toast(`could not reach the fusen server: ${err.message}`, true);
  }
})();
