import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createStore, roleOf, publicUser, ROLES, INKS, statusesOf } from './store.js';
import { createRunner } from './runner.js';
import { createSessions, hashPin, verifyPin, parseCookies, sessionCookie, COOKIE } from './auth.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.woff2': 'font/woff2',
};

/* Images users pin to notes. SVG stays out (script-bearing). */
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_ATTACHMENTS = 8;

/* Decode one inline attachment {name, type, dataB64}; throws a user-facing message. */
function decodeAttachment(raw) {
  const type = String(raw?.type ?? '');
  if (!IMAGE_TYPES.includes(type)) throw new Error('images only — png, jpeg, gif, or webp');
  const buffer = Buffer.from(String(raw?.dataB64 ?? ''), 'base64');
  if (!buffer.length) throw new Error('empty image');
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error('image over 6 MB — shrink it first');
  const name = String(raw?.name ?? 'image').replace(/[^\w. ()-]/g, '_').slice(0, 80) || 'image';
  return { name, type, buffer };
}

function defaultDojoRoot(fusenRoot) {
  if (process.env.FUSEN_DOJO_ROOT) return process.env.FUSEN_DOJO_ROOT;
  for (const candidate of [
    path.resolve(fusenRoot, '..', 'dojo', 'nodes'),
    path.resolve(HERE, '..', 'dojo', 'nodes'),
  ]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
      catch { reject(new Error('invalid json')); }
    });
    req.on('error', reject);
  });
}

function runCli(bin, args, env, timeoutMs) {
  return new Promise(resolve => {
    let child;
    try {
      child = spawn(bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      return resolve({ ok: false, out: '', err: err.message });
    }
    let out = '', errOut = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { errOut += d; });
    child.on('error', e => { clearTimeout(timer); resolve({ ok: false, out, err: e.message }); });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ ok: code === 0, out, err: errOut });
    });
  });
}

export function startServer({
  port = Number(process.env.FUSEN_PORT || process.env.PORT || 5757),
  host = process.env.FUSEN_HOST || '127.0.0.1',
  fusenRoot = process.env.FUSEN_ROOT || HERE,
  dataDir = null,
  fake = null,
  quiet = false,
} = {}) {
  if (fake === null) {
    fake = process.env.FUSEN_FAKE_AGENT === '1'
      || spawnSync('claude', ['--version'], { timeout: 15000, stdio: 'ignore' }).status !== 0;
  }
  const store = createStore(dataDir ?? path.join(fusenRoot, 'data'));
  const sessions = createSessions(dataDir ?? path.join(fusenRoot, 'data'));
  const runner = createRunner(store, { fake, fusenRoot });
  runner.recoverAtBoot();
  const dojoRootDefault = defaultDojoRoot(fusenRoot);
  const statsCache = new Map(); // dojoRoot -> {ts, data}
  const sseClients = new Set(); // {res, boardId, userId}

  const canSee = (boardId, userId) => roleOf(store.getBoard(boardId), userId) !== null;

  function broadcast(frame, boardId) {
    const line = `data: ${JSON.stringify(frame)}\n\n`;
    for (const client of sseClients) {
      if (boardId) {
        if (client.boardId && client.boardId !== boardId) continue;
        if (!canSee(boardId, client.userId)) continue;
      }
      client.res.write(line);
    }
  }

  store.on(({ type, data }) => {
    const boardId =
      type === 'board' ? data.id
      : type === 'event' ? (store.getNote(data.noteId)?.boardId ?? null)
      : type === 'user' ? null // seals are public
      : data.boardId;
    broadcast({ type, data }, boardId);
  });

  function presence(boardId) {
    const online = [...new Set([...sseClients]
      .filter(c => c.boardId === boardId && c.userId)
      .map(c => c.userId))];
    broadcast({ type: 'presence', data: { boardId, online } }, boardId);
  }

  const heartbeat = setInterval(() => {
    for (const client of sseClients) client.res.write(': hb\n\n');
  }, 25000);
  heartbeat.unref();

  const json = (res, code, data, headers = {}) => {
    res.writeHead(code, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify(data));
  };
  const bad = (res, msg) => json(res, 400, { error: msg });
  const missing = res => json(res, 404, { error: 'not found' });
  const forbid = (res, msg = 'your seal does not allow that here') => json(res, 403, { error: msg });

  const cleanMark = raw => {
    const chars = [...String(raw ?? '').trim()].slice(0, 2);
    return chars.join('');
  };

  function signIn(res, user, code = 200) {
    const token = sessions.create(user.id);
    return json(res, code, { user: publicUser(user) }, { 'set-cookie': sessionCookie(token) });
  }

  /* Owner check with the legacy-claim rule: boards from before seals existed
     have no owner — the first user to act as owner claims the desk. */
  function asOwner(board, user) {
    const role = roleOf(board, user.id);
    if (role === 'owner') return true;
    if (!Object.values(board.members).includes('owner')) {
      store.updateBoard(board.id, { members: { ...board.members, [user.id]: 'owner' } });
      return true;
    }
    return false;
  }

  async function handleApi(req, res, url) {
    const p = url.pathname;
    const seg = p.split('/').filter(Boolean); // ['api', ...]

    /* ── the three routes that exist before you're signed in ── */

    if (req.method === 'GET' && p === '/api/users') {
      return json(res, 200, { users: store.state.users.map(publicUser) });
    }

    if (req.method === 'POST' && p === '/api/users') {
      const body = await readBody(req);
      const name = String(body.name ?? '').trim();
      if (!name || name.length > 40) return bad(res, 'name required (up to 40 chars)');
      if (store.state.users.some(u => u.name.toLowerCase() === name.toLowerCase())) {
        return bad(res, 'that name already has a seal — pick it from the tray');
      }
      const mark = cleanMark(body.mark);
      if (body.ink !== undefined && !INKS.includes(body.ink)) return bad(res, `ink must be one of ${INKS.join('|')}`);
      let pinHash = null;
      if (body.pin != null && String(body.pin) !== '') {
        const pin = String(body.pin);
        if (pin.length < 4 || pin.length > 12) return bad(res, 'PIN must be 4–12 characters');
        pinHash = hashPin(pin);
      }
      const user = store.createUser({ name, mark, ink: body.ink, pinHash });
      return signIn(res, user);
    }

    if (req.method === 'POST' && p === '/api/login') {
      const body = await readBody(req);
      const user = store.getUser(String(body.userId ?? ''));
      if (!user) return json(res, 401, { error: 'no such seal on the tray' });
      if (user.pinHash && !verifyPin(String(body.pin ?? ''), user.pinHash)) {
        return json(res, 401, { error: 'that PIN does not match this seal' });
      }
      return signIn(res, user);
    }

    const token = parseCookies(req.headers.cookie)[COOKIE];
    const user = store.getUser(sessions.userIdFor(token) ?? '');

    /* "who am I" always answers — {user: null} means the tray */
    if (req.method === 'GET' && p === '/api/me') {
      return json(res, 200, { user: publicUser(user) ?? null });
    }

    /* ── everything else needs a seal ── */

    if (!user) return json(res, 401, { error: 'sign in first — press your seal at the tray' });

    if (req.method === 'POST' && p === '/api/logout') {
      sessions.destroy(token);
      return json(res, 200, { ok: true }, { 'set-cookie': sessionCookie(null) });
    }

    if (req.method === 'GET' && p === '/api/boards') {
      const boards = store.state.boards.filter(b => roleOf(b, user.id) !== null);
      const visible = new Set(boards.map(b => b.id));
      return json(res, 200, {
        boards,
        notes: store.state.notes.filter(n => visible.has(n.boardId)),
        users: store.state.users.map(publicUser),
        me: publicUser(user),
        fake,
      });
    }

    if (req.method === 'POST' && p === '/api/boards') {
      const body = await readBody(req);
      if (!body.name?.trim()) return bad(res, 'name required');
      const board = store.createBoard({
        name: body.name.trim(),
        dojoRoot: body.dojoRoot === undefined ? dojoRootDefault : body.dojoRoot,
        autonomy: body.autonomy === 'beast' ? 'beast' : 'chill',
        model: body.model || null,
        autoStart: body.autoStart !== false,
        maxAgents: Math.min(Math.max(Number(body.maxAgents) || 2, 1), 4),
        access: body.access,
        ownerId: user.id,
        kind: body.kind === 'paper' ? 'paper' : 'desk',
      });
      return json(res, 200, board);
    }

    if (seg[1] === 'boards' && seg[2]) {
      const board = store.getBoard(seg[2]);
      const role = board ? roleOf(board, user.id) : null;
      if (!board || role === null) return missing(res); // invisible ≠ forbidden

      if (req.method === 'PATCH' && seg.length === 3) {
        if (!asOwner(board, user)) return forbid(res, 'only the board owner can change settings');
        const body = await readBody(req);
        const patch = {};
        if (body.name?.trim()) patch.name = body.name.trim();
        if (body.dojoRoot !== undefined) patch.dojoRoot = body.dojoRoot || null;
        if (body.autonomy) {
          if (!['chill', 'beast'].includes(body.autonomy)) return bad(res, 'autonomy must be chill|beast');
          patch.autonomy = body.autonomy;
        }
        if (body.access) {
          if (!['open', 'invite'].includes(body.access)) return bad(res, 'access must be open|invite');
          patch.access = body.access;
        }
        if (body.model !== undefined) patch.model = body.model || null;
        if (body.autoStart !== undefined) patch.autoStart = Boolean(body.autoStart);
        if (body.maxAgents !== undefined) patch.maxAgents = Math.min(Math.max(Number(body.maxAgents) || 2, 1), 4);
        const updated = store.updateBoard(board.id, patch);
        if (patch.autoStart) runner.maybeStart(board.id);
        return json(res, 200, updated);
      }

      if (req.method === 'PUT' && seg[3] === 'members' && seg.length === 4) {
        if (!asOwner(board, user)) return forbid(res, 'only the board owner can manage members');
        const body = await readBody(req);
        const target = store.getUser(String(body.userId ?? ''));
        if (!target) return bad(res, 'no such user');
        if (!ROLES.includes(body.role)) return bad(res, `role must be one of ${ROLES.join('|')}`);
        const owners = Object.entries(board.members).filter(([, r]) => r === 'owner').map(([uid]) => uid);
        if (owners.length === 1 && owners[0] === target.id && body.role !== 'owner') {
          return bad(res, 'a board needs an owner — hand ownership to someone first');
        }
        const updated = store.updateBoard(board.id, {
          members: { ...board.members, [target.id]: body.role },
        });
        return json(res, 200, updated);
      }

      if (req.method === 'DELETE' && seg[3] === 'members' && seg[4]) {
        if (!asOwner(board, user)) return forbid(res, 'only the board owner can manage members');
        if (!(seg[4] in board.members)) return missing(res);
        const owners = Object.entries(board.members).filter(([, r]) => r === 'owner').map(([uid]) => uid);
        if (owners.length === 1 && owners[0] === seg[4]) {
          return bad(res, 'a board needs an owner — hand ownership to someone first');
        }
        const members = { ...board.members };
        delete members[seg[4]];
        return json(res, 200, store.updateBoard(board.id, { members }));
      }

      /* hand columns — the paper side; editors shape it, agents never enter */
      if (seg[3] === 'columns') {
        if (role === 'viewer') return forbid(res, 'viewers watch — ask the owner for an editor seal');
        if (req.method === 'POST' && seg.length === 4) {
          const body = await readBody(req);
          const name = String(body.name ?? '').trim().slice(0, 40);
          if (!name) return bad(res, 'a column needs a name');
          return json(res, 200, store.addColumn(board.id, name));
        }
        if (req.method === 'PATCH' && seg[4]) {
          const body = await readBody(req);
          const name = String(body.name ?? '').trim().slice(0, 40);
          if (!name) return bad(res, 'a column needs a name');
          const column = store.renameColumn(board.id, seg[4], name);
          return column ? json(res, 200, column) : missing(res);
        }
        if (req.method === 'DELETE' && seg[4]) {
          const result = store.deleteColumn(board.id, seg[4]);
          if (result.ok) return json(res, 200, result);
          if (result.error === 'not-found') return missing(res);
          return json(res, 409, {
            error: result.error === 'not-empty'
              ? 'move its notes somewhere first — deleting a column never moves paper for you'
              : 'a paper board keeps at least one column',
          });
        }
        return missing(res);
      }

      if (req.method === 'POST' && seg[3] === 'notes') {
        if (role === 'viewer') return forbid(res, 'viewers watch — ask the owner for an editor seal');
        const body = await readBody(req, 12 * 1024 * 1024);
        if (!body.text?.trim()) return bad(res, 'text required');
        let pinned;
        try {
          pinned = (Array.isArray(body.attachments) ? body.attachments : [])
            .slice(0, MAX_ATTACHMENTS).map(decodeAttachment);
        } catch (err) { return bad(res, err.message); }
        const note = store.createNote(board.id, {
          text: body.text.trim(), color: body.color, createdBy: user.id,
          model: typeof body.model === 'string' && body.model.trim() ? body.model.trim() : null,
        });
        for (const att of pinned) store.addAttachment(note.id, att);
        store.appendEvent(note.id, { kind: 'note', text: note.text, by: user.id });
        runner.maybeStart(board.id);
        return json(res, 200, store.getNote(note.id));
      }

      if (req.method === 'POST' && seg[3] === 'dojo' && seg[4] === 'follow') {
        if (!asOwner(board, user)) return forbid(res, 'only the board owner can rewire the dojo');
        const body = await readBody(req);
        const handle = String(body.handle ?? '').trim();
        if (!/^@[\w./-]+$/.test(handle)) return bad(res, 'handle must look like @owner or @owner/repo');
        if (!board.dojoRoot) return bad(res, 'set a dojo root on this board first');
        fs.mkdirSync(board.dojoRoot, { recursive: true });
        const result = await runCli('dojo', ['follow', handle],
          { ...process.env, DOJO_HOME: board.dojoRoot }, 120000);
        return json(res, result.ok ? 200 : 502, {
          ok: result.ok,
          output: (result.out + (result.err ? `\n${result.err}` : '')).trim().slice(-4000),
        });
      }
      return missing(res);
    }

    if (seg[1] === 'notes' && seg[2]) {
      const note = store.getNote(seg[2]);
      const board = note && store.getBoard(note.boardId);
      const role = board ? roleOf(board, user.id) : null;
      if (!note || role === null) return missing(res);
      const isRunning = runner.running.has(note.id);

      if (req.method === 'GET' && seg[3] === 'thread') {
        return json(res, 200, store.readThread(note.id));
      }

      if (role === 'viewer') return forbid(res, 'viewers watch — ask the owner for an editor seal');

      if (req.method === 'PATCH' && seg.length === 3) {
        const body = await readBody(req);
        if (body.status !== undefined) {
          const statuses = statusesOf(board);
          if (!statuses.includes(body.status)) return bad(res, `status must be one of ${statuses.join('|')}`);
          if (isRunning && body.status !== 'doing') return json(res, 409, { error: 'agent is running this note' });
          if (body.status === 'doing' && !isRunning) {
            if (!runner.start(note.id)) return json(res, 409, { error: 'no free agent slots — note stays queued' });
          } else if (body.status !== note.status) {
            store.updateNote(note.id, {
              status: body.status,
              stuck: false,
              stampedBy: body.status === 'done' ? user.id : null,
            });
            store.appendEvent(note.id, { kind: 'status', status: body.status, by: user.id });
          }
        }
        const patch = {};
        if (body.order !== undefined) patch.order = Number(body.order) || note.order;
        if (body.color) patch.color = body.color;
        if (body.text?.trim() && !isRunning) patch.text = body.text.trim();
        if (body.model !== undefined && !isRunning) {
          patch.model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : null;
        }
        if (Array.isArray(body.checklist)) {
          patch.checklist = body.checklist.slice(0, 50).map(item => ({
            id: /^[\w-]{1,20}$/.test(String(item?.id ?? '')) ? String(item.id) : crypto.randomBytes(4).toString('hex'),
            text: String(item?.text ?? '').trim().slice(0, 300),
            done: Boolean(item?.done),
          })).filter(item => item.text);
        }
        if (Object.keys(patch).length) store.updateNote(note.id, patch);
        return json(res, 200, store.getNote(note.id));
      }

      if (req.method === 'POST' && seg[3] === 'attachments' && seg.length === 4) {
        if (note.attachments.length >= MAX_ATTACHMENTS) {
          return bad(res, `a note carries at most ${MAX_ATTACHMENTS} images`);
        }
        const body = await readBody(req, 12 * 1024 * 1024);
        let decoded;
        try { decoded = decodeAttachment(body); } catch (err) { return bad(res, err.message); }
        return json(res, 200, store.addAttachment(note.id, decoded));
      }

      if (req.method === 'DELETE' && seg[3] === 'attachments' && seg[4]) {
        return store.removeAttachment(note.id, seg[4])
          ? json(res, 200, { ok: true })
          : missing(res);
      }

      if (req.method === 'POST' && seg[3] === 'start') {
        if (isRunning) return json(res, 409, { error: 'already running' });
        return runner.start(note.id)
          ? json(res, 200, store.getNote(note.id))
          : json(res, 409, { error: 'no free agent slots' });
      }

      if (req.method === 'POST' && seg[3] === 'reply') {
        const body = await readBody(req);
        if (!body.text?.trim()) return bad(res, 'text required');
        runner.reply(note.id, body.text.trim(), user.id);
        return json(res, 200, store.getNote(note.id));
      }

      if (req.method === 'POST' && seg[3] === 'retry') {
        return runner.retry(note.id)
          ? json(res, 200, store.getNote(note.id))
          : json(res, 409, { error: 'note is not stuck (or no free slots)' });
      }

      if (req.method === 'DELETE' && seg.length === 3) {
        if (isRunning) return json(res, 409, { error: 'agent is running this note' });
        if (role !== 'owner' && note.createdBy !== user.id) {
          return forbid(res, 'you can peel off your own notes — the owner can peel any');
        }
        store.deleteNote(note.id);
        return json(res, 200, { ok: true });
      }
      return missing(res);
    }

    if (req.method === 'GET' && p === '/api/dojo/stats') {
      const board = store.getBoard(url.searchParams.get('board') ?? '');
      if (board && roleOf(board, user.id) === null) return missing(res);
      const root = board?.dojoRoot;
      if (!root) return json(res, 200, { nodes: 0, available: false });
      const cached = statsCache.get(root);
      if (cached && Date.now() - cached.ts < 30000) return json(res, 200, cached.data);
      const result = await runCli('dojo', ['stats', '--json'], { ...process.env, DOJO_HOME: root }, 10000);
      let data = { nodes: 0, available: false };
      if (result.ok) {
        try { data = { ...JSON.parse(result.out), available: true }; } catch { /* keep default */ }
      }
      statsCache.set(root, { ts: Date.now(), data });
      return json(res, 200, data);
    }

    if (req.method === 'GET' && p === '/api/events') {
      const boardId = url.searchParams.get('board');
      if (boardId && !canSee(boardId, user.id)) return missing(res);
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      res.write('retry: 2000\n\n');
      const client = { res, boardId, userId: user.id };
      sseClients.add(client);
      if (boardId) presence(boardId);
      req.on('close', () => {
        sseClients.delete(client);
        if (boardId) presence(boardId);
      });
      return;
    }

    return missing(res);
  }

  /* /files/att/:noteId/:attId — pinned images · /files/ws/:boardId/* — what
     the agent left in the board workspace. Both demand a seal with a view. */
  function handleFiles(req, res, url) {
    const user = store.getUser(sessions.userIdFor(parseCookies(req.headers.cookie)[COOKIE]) ?? '');
    if (!user) return json(res, 401, { error: 'sign in first — press your seal at the tray' });
    const seg = url.pathname.split('/').filter(Boolean).map(decodeURIComponent); // ['files', ...]

    const sendFile = (filePath, type) => fs.readFile(filePath, (err, data) => {
      if (err) return missing(res);
      res.writeHead(200, { 'content-type': type, 'cache-control': 'private, max-age=3600' });
      res.end(data);
    });

    if (seg[1] === 'att' && seg[2] && seg[3]) {
      const note = store.getNote(seg[2]);
      const board = note && store.getBoard(note.boardId);
      if (!note || roleOf(board, user.id) === null) return missing(res);
      const att = note.attachments.find(a => a.id === seg[3]);
      const filePath = att && store.attachmentPath(note.id, att.id);
      if (!filePath) return missing(res);
      return sendFile(filePath, att.type);
    }

    if (seg[1] === 'ws' && seg[2] && seg.length > 3) {
      const board = store.getBoard(seg[2]);
      if (roleOf(board, user.id) === null) return missing(res);
      const workspace = path.join(fusenRoot, 'workspaces', board.id);
      const target = path.normalize(path.join(workspace, ...seg.slice(3)));
      if (!target.startsWith(workspace + path.sep)) return missing(res);
      let real; // agents can plant symlinks; never follow one out of the workspace
      try { real = fs.realpathSync(target); } catch { return missing(res); }
      if (real !== workspace && !real.startsWith(fs.realpathSync(workspace) + path.sep)) return missing(res);
      return sendFile(real, MIME[path.extname(real).toLowerCase()] ?? 'application/octet-stream');
    }

    return missing(res);
  }

  function serveStatic(req, res, url) {
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC)) return missing(res);
    fs.readFile(file, (err, data) => {
      if (err) return missing(res);
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
      res.end(data);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
    try {
      if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
      else if (url.pathname.startsWith('/files/')) handleFiles(req, res, url);
      else if (req.method === 'GET') serveStatic(req, res, url);
      else missing(res);
    } catch (err) {
      if (!res.headersSent) bad(res, err.message);
    }
  });

  server.listen(port, host, () => {
    if (quiet) return;
    const addr = server.address();
    console.log([
      '',
      '  付箋  f u s e n — sticky notes that do themselves',
      `        http://${host}:${addr.port}`,
      `        agents: ${fake ? 'FAKE (demo mode — set FUSEN_FAKE_AGENT=0 with claude on PATH for real runs)' : 'claude (real)'}`,
      `        default dojo: ${dojoRootDefault ?? 'none found'}`,
      '',
    ].join('\n'));
  });

  return { server, store, runner, sessions };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
