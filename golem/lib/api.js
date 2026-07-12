// Every request lands here: JSON API under /api, the SSE feed at /api/events,
// static frontend for everything else. Authorization is decided by perms.js
// on every route; the SSE fan-out re-checks visibility per client.
import fs from 'node:fs';
import path from 'node:path';
import { newId } from './store.js';
import {
  hashPass, verifyPass, newToken, tokenKey,
  parseCookies, sessionCookie, SESSION_TTL_MS,
} from './auth.js';
import { can, roleIn, isKeeper } from './perms.js';
import { artifactPath } from '../runner/toolbox.js';

const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_LANES = ['slips', 'in the kiln', 'cooled'];
const ROLES = ['foreman', 'artisan', 'visitor'];
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_FAILS = 10;
const REFRESH_BELOW_MS = 15 * 24 * 3600 * 1000;

const STATIC_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};
const INLINE_ARTIFACTS = new Set(['.txt', '.md', '.csv', '.json', '.log']);

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(body);
}
const fail = (res, code, error) => json(res, code, { error });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooBig = false;
    const chunks = [];
    req.on('data', c => {
      if (tooBig) return; // keep draining so the 413 can actually be delivered
      size += c.length;
      if (size > MAX_BODY_BYTES) { tooBig = true; reject(Object.assign(new Error('note too long'), { code: 413 })); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); }
      catch { reject(Object.assign(new Error('bad json'), { code: 400 })); }
    });
    req.on('error', reject);
  });
}

export function createApi({ store, runner, artifactsRoot, publicDir }) {
  const { state } = store;
  const sseClients = new Set();     // {res, userId, heartbeat}
  const loginFails = new Map();     // `${name}|${ip}` → {count, resetAt}

  // ---------- serialization ----------
  const userName = id => state.users.get(id)?.name ?? null;
  const pubUser = u => ({ id: u.id, name: u.name, isKeeper: u.isKeeper });
  const slipOut = s => ({
    id: s.id, workshopId: s.workshopId, laneId: s.laneId, text: s.text, hue: s.hue,
    authorId: s.authorId, authorName: userName(s.authorId),
    runState: s.runState, runBy: s.runBy, runByName: userName(s.runBy),
    artifacts: [...s.artifacts],
    logCount: (state.logs.get(s.id) ?? []).length,
  });
  const entryOut = e => ({
    id: e.id, ts: e.ts, kind: e.kind, body: e.body,
    authorId: e.authorId, authorName: userName(e.authorId),
  });
  function membersOf(workshopId) {
    const out = [];
    for (const m of state.members.values()) {
      if (m.workshopId === workshopId) out.push({ userId: m.userId, name: userName(m.userId), role: m.role });
    }
    return out;
  }
  function boardOut(workshop, userId) {
    return {
      workshop: { id: workshop.id, name: workshop.name, open: workshop.open, createdBy: workshop.createdBy },
      lanes: workshop.lanes.map(laneId => {
        const lane = state.lanes.get(laneId);
        return { id: lane.id, title: lane.title, slips: lane.slips.map(id => slipOut(state.slips.get(id))) };
      }),
      members: membersOf(workshop.id),
      you: { id: userId, role: roleIn(state, userId, workshop.id), isKeeper: isKeeper(state, userId) },
    };
  }

  // ---------- sessions ----------
  function getUser(req) {
    const token = parseCookies(req.headers.cookie).golem_session;
    if (!token) return null;
    const sess = state.sessions.get(tokenKey(token));
    if (!sess || sess.expiresAt < Date.now()) return null;
    if (sess.expiresAt - Date.now() < REFRESH_BELOW_MS) {
      store.append('session.created', { tokenHash: sess.tokenHash, userId: sess.userId, expiresAt: Date.now() + SESSION_TTL_MS });
    }
    return state.users.get(sess.userId) ?? null;
  }
  function startSession(res, userId) {
    const token = newToken();
    store.append('session.created', { tokenHash: tokenKey(token), userId, expiresAt: Date.now() + SESSION_TTL_MS });
    res.setHeader('set-cookie', sessionCookie(token, SESSION_TTL_MS / 1000));
  }

  // ---------- SSE ----------
  function resolveWorkshopId(e) {
    if (e.workshopId) return e.workshopId;
    if (e.type.startsWith('workshop.')) return e.id;
    if (e.type.startsWith('lane.')) return state.lanes.get(e.id)?.workshopId;
    if (e.type.startsWith('slip.')) return state.slips.get(e.id)?.workshopId;
    if (e.slipId) return state.slips.get(e.slipId)?.workshopId;
    return null;
  }
  function fan(event, { ephemeral = false } = {}) {
    if (event.type.startsWith('user.') || event.type.startsWith('session.')) return;
    const wsId = resolveWorkshopId(event);
    const toEveryone = event.type === 'workshop.deleted';
    if (!wsId && !toEveryone) return;
    const workshop = wsId ? state.workshops.get(wsId) : null;
    const hallVisible = workshop?.open && (event.type === 'workshop.created' || event.type === 'workshop.updated');
    const frame = (ephemeral ? '' : `id: ${event.seq}\n`) +
      `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of sseClients) {
      const member = wsId && state.members.has(`${wsId}:${client.userId}`);
      if (toEveryone || member || isKeeper(state, client.userId) || hallVisible) {
        client.res.write(frame);
      }
    }
  }
  store.subscribe(ev => fan(ev));

  function openFeed(req, res, user) {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    res.write(`event: hello\ndata: ${JSON.stringify({ userId: user.id })}\n\n`);
    const client = { res, userId: user.id, heartbeat: setInterval(() => res.write(':hb\n\n'), 25_000) };
    sseClients.add(client);
    req.on('close', () => { clearInterval(client.heartbeat); sseClients.delete(client); });
  }

  // ---------- static ----------
  function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method not allowed');
    const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
    const abs = path.resolve(publicDir, rel);
    const exists = abs.startsWith(publicDir + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile();
    const ext = path.extname(rel);
    const target = exists ? abs : (!ext ? path.join(publicDir, 'index.html') : null);
    if (!target || !fs.existsSync(target)) return fail(res, 404, 'not found');
    res.writeHead(200, {
      'content-type': STATIC_TYPES[path.extname(target)] ?? 'application/octet-stream',
      'x-content-type-options': 'nosniff',
    });
    res.end(fs.readFileSync(target));
  }

  // ---------- rate limiting ----------
  function loginBlocked(name, ip) {
    const key = `${name.toLowerCase()}|${ip}`;
    const entry = loginFails.get(key);
    if (!entry || entry.resetAt < Date.now()) return false;
    return entry.count >= LOGIN_MAX_FAILS;
  }
  function noteLoginFail(name, ip) {
    const key = `${name.toLowerCase()}|${ip}`;
    const entry = loginFails.get(key);
    if (!entry || entry.resetAt < Date.now()) loginFails.set(key, { count: 1, resetAt: Date.now() + LOGIN_WINDOW_MS });
    else entry.count++;
  }

  // ---------- route handling ----------
  async function handle(req, res) {
    const url = new URL(req.url, 'http://golem.local');
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const [, r1, r2, r3, ...rest] = parts;
    const method = req.method;

    if (method !== 'GET' && req.headers['x-golem'] !== '1') {
      return fail(res, 403, 'missing x-golem header');
    }

    let body = {};
    if (method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE') {
      try { body = await readBody(req); }
      catch (err) { return fail(res, err.code ?? 400, err.message); }
    }

    // --- open door: signup / login ---
    if (method === 'POST' && r1 === 'signup' && !r2) {
      const name = String(body.name ?? '').trim();
      const pass = String(body.pass ?? '');
      if (name.length < 2 || name.length > 24) return fail(res, 400, 'a name is 2–24 characters');
      if (pass.length < 8) return fail(res, 400, 'a passphrase is at least 8 characters');
      if (state.usersByName.has(name.toLowerCase())) return fail(res, 409, 'that name is already chiselled on the wall');
      const { salt, hash } = hashPass(pass);
      const id = newId();
      store.append('user.created', { id, name, passHash: hash, salt, isKeeper: state.users.size === 0 });
      startSession(res, id);
      return json(res, 200, { user: pubUser(state.users.get(id)) });
    }
    if (method === 'POST' && r1 === 'login' && !r2) {
      const name = String(body.name ?? '').trim();
      const pass = String(body.pass ?? '');
      const ip = req.socket.remoteAddress ?? '?';
      if (loginBlocked(name, ip)) return fail(res, 429, 'too many tries — let the kiln cool');
      const id = state.usersByName.get(name.toLowerCase());
      const user = id ? state.users.get(id) : null;
      if (!user || !verifyPass(pass, user.salt, user.passHash)) {
        noteLoginFail(name, ip);
        return fail(res, 401, 'the door stays shut');
      }
      loginFails.delete(`${name.toLowerCase()}|${ip}`);
      startSession(res, user.id);
      return json(res, 200, { user: pubUser(user) });
    }

    // --- everything else needs a session ---
    const user = getUser(req);
    if (method === 'POST' && r1 === 'logout' && !r2) {
      const token = parseCookies(req.headers.cookie).golem_session;
      if (token && state.sessions.has(tokenKey(token))) store.append('session.deleted', { tokenHash: tokenKey(token) });
      res.setHeader('set-cookie', sessionCookie('', 0));
      return json(res, 200, { ok: true });
    }
    if (!user) return fail(res, 401, 'who goes there? (sign in first)');
    const denied = () => fail(res, 403, 'the foreman shakes his head');

    if (method === 'GET' && r1 === 'me' && !r2) return json(res, 200, { user: pubUser(user) });
    if (method === 'GET' && r1 === 'events' && !r2) return openFeed(req, res, user);

    // --- workshops ---
    if (r1 === 'workshops' && !r2) {
      if (method === 'GET') {
        const mine = [], open = [];
        for (const w of state.workshops.values()) {
          const role = roleIn(state, user.id, w.id);
          const card = {
            id: w.id, name: w.name, open: w.open, role,
            members: membersOf(w.id).length,
            slips: w.lanes.reduce((n, laneId) => n + (state.lanes.get(laneId)?.slips.length ?? 0), 0),
          };
          if (role) mine.push(card);
          else if (w.open) open.push(card);
        }
        return json(res, 200, { mine, open });
      }
      if (method === 'POST') {
        const name = String(body.name ?? '').trim();
        if (name.length < 1 || name.length > 40) return fail(res, 400, 'a workshop name is 1–40 characters');
        const id = newId();
        store.append('workshop.created', { id, name, open: false, createdBy: user.id });
        store.append('member.set', { workshopId: id, userId: user.id, role: 'foreman' });
        for (const title of DEFAULT_LANES) {
          store.append('lane.created', { id: newId(), workshopId: id, title });
        }
        return json(res, 200, boardOut(state.workshops.get(id), user.id));
      }
    }

    if (r1 === 'workshops' && r2) {
      const workshop = state.workshops.get(r2);
      if (!workshop) return fail(res, 404, 'no such workshop');
      const wCtx = { workshopId: workshop.id };

      if (!r3) {
        if (method === 'GET') {
          if (!can(state, user.id, 'view', wCtx)) return denied();
          return json(res, 200, boardOut(workshop, user.id));
        }
        if (method === 'PATCH') {
          if (!can(state, user.id, 'manageWorkshop', wCtx)) return denied();
          const patch = {};
          if (body.name !== undefined) {
            const name = String(body.name).trim();
            if (name.length < 1 || name.length > 40) return fail(res, 400, 'a workshop name is 1–40 characters');
            patch.name = name;
          }
          if (body.open !== undefined) patch.open = !!body.open;
          store.append('workshop.updated', { id: workshop.id, patch });
          return json(res, 200, { ok: true });
        }
        if (method === 'DELETE') {
          if (!can(state, user.id, 'deleteWorkshop', wCtx)) return denied();
          store.append('workshop.deleted', { id: workshop.id });
          return json(res, 200, { ok: true });
        }
      }

      if (method === 'POST' && r3 === 'join' && !rest.length) {
        if (roleIn(state, user.id, workshop.id)) return json(res, 200, { ok: true, role: roleIn(state, user.id, workshop.id) });
        if (!workshop.open) return denied();
        store.append('member.set', { workshopId: workshop.id, userId: user.id, role: 'artisan' });
        return json(res, 200, { ok: true, role: 'artisan' });
      }

      if (r3 === 'members' && rest.length === 1) {
        if (!can(state, user.id, 'manageMembers', wCtx)) return denied();
        const targetId = state.usersByName.get(rest[0].toLowerCase());
        if (!targetId) return fail(res, 404, 'nobody by that name');
        if (method === 'PUT') {
          if (!ROLES.includes(body.role)) return fail(res, 400, `role must be one of ${ROLES.join(', ')}`);
          store.append('member.set', { workshopId: workshop.id, userId: targetId, role: body.role });
          return json(res, 200, { ok: true });
        }
        if (method === 'DELETE') {
          store.append('member.removed', { workshopId: workshop.id, userId: targetId });
          return json(res, 200, { ok: true });
        }
      }

      if (method === 'POST' && r3 === 'lanes' && !rest.length) {
        if (!can(state, user.id, 'manageLanes', wCtx)) return denied();
        const title = String(body.title ?? '').trim();
        if (title.length < 1 || title.length > 30) return fail(res, 400, 'a lane title is 1–30 characters');
        const id = newId();
        store.append('lane.created', { id, workshopId: workshop.id, title });
        return json(res, 200, { lane: { id, title, slips: [] } });
      }

      if (method === 'POST' && r3 === 'slips' && !rest.length) {
        if (!can(state, user.id, 'createSlip', wCtx)) return denied();
        const lane = state.lanes.get(String(body.laneId ?? ''));
        if (!lane || lane.workshopId !== workshop.id) return fail(res, 400, 'that lane is not on this bench');
        const text = String(body.text ?? '').trim();
        if (text.length < 1 || text.length > 2000) return fail(res, 400, 'a slip holds 1–2000 characters');
        const hue = Number.isInteger(body.hue) && body.hue >= 0 && body.hue <= 4 ? body.hue : 0;
        const id = newId();
        store.append('slip.created', { id, workshopId: workshop.id, laneId: lane.id, text, hue, authorId: user.id });
        return json(res, 200, { slip: slipOut(state.slips.get(id)) });
      }
    }

    // --- lanes ---
    if (r1 === 'lanes' && r2 && !r3) {
      const lane = state.lanes.get(r2);
      if (!lane) return fail(res, 404, 'no such lane');
      if (!can(state, user.id, 'manageLanes', { workshopId: lane.workshopId })) return denied();
      if (method === 'PATCH') {
        const patch = {};
        if (body.title !== undefined) {
          const title = String(body.title).trim();
          if (title.length < 1 || title.length > 30) return fail(res, 400, 'a lane title is 1–30 characters');
          patch.title = title;
        }
        if (body.index !== undefined) {
          if (!Number.isInteger(body.index) || body.index < 0) return fail(res, 400, 'index must be a whole number');
          patch.index = body.index;
        }
        store.append('lane.updated', { id: lane.id, workshopId: lane.workshopId, patch });
        return json(res, 200, { ok: true });
      }
      if (method === 'DELETE') {
        store.append('lane.deleted', { id: lane.id, workshopId: lane.workshopId });
        return json(res, 200, { ok: true });
      }
    }

    // --- slips ---
    if (r1 === 'slips' && r2) {
      const slip = state.slips.get(r2);
      if (!slip) return fail(res, 404, 'no such slip');
      const wCtx = { workshopId: slip.workshopId };

      if (!r3) {
        if (method === 'PATCH') {
          if (body.laneId !== undefined) {
            if (!can(state, user.id, 'moveSlip', wCtx)) return denied();
            const lane = state.lanes.get(String(body.laneId));
            if (!lane || lane.workshopId !== slip.workshopId) return fail(res, 400, 'that lane is not on this bench');
            const index = Number.isInteger(body.index) && body.index >= 0 ? body.index : lane.slips.length;
            store.append('slip.moved', { id: slip.id, workshopId: slip.workshopId, laneId: lane.id, index });
            return json(res, 200, { slip: slipOut(slip) });
          }
          if (!can(state, user.id, 'editSlip', { slip })) return denied();
          const patch = {};
          if (body.text !== undefined) {
            const text = String(body.text).trim();
            if (text.length < 1 || text.length > 2000) return fail(res, 400, 'a slip holds 1–2000 characters');
            patch.text = text;
          }
          if (body.hue !== undefined) {
            if (!Number.isInteger(body.hue) || body.hue < 0 || body.hue > 4) return fail(res, 400, 'hue is 0–4');
            patch.hue = body.hue;
          }
          store.append('slip.updated', { id: slip.id, workshopId: slip.workshopId, patch });
          return json(res, 200, { slip: slipOut(slip) });
        }
        if (method === 'DELETE') {
          if (!can(state, user.id, 'deleteSlip', { slip })) return denied();
          store.append('slip.deleted', { id: slip.id, workshopId: slip.workshopId });
          return json(res, 200, { ok: true });
        }
      }

      if (method === 'POST' && r3 === 'fire' && !rest.length) {
        if (!can(state, user.id, 'fire', wCtx)) return denied();
        if (!runner.fire(slip.id, user.id)) return fail(res, 409, 'already in the kiln');
        return json(res, 200, { ok: true });
      }
      if (method === 'POST' && r3 === 'cancel' && !rest.length) {
        if (!can(state, user.id, 'cancelRun', { slip })) return denied();
        if (!runner.cancel(slip.id)) return fail(res, 409, 'nothing to pull from the kiln');
        return json(res, 200, { ok: true });
      }
      if (method === 'POST' && r3 === 'comments' && !rest.length) {
        if (!can(state, user.id, 'comment', wCtx)) return denied();
        const text = String(body.text ?? '').trim();
        if (text.length < 1 || text.length > 2000) return fail(res, 400, 'a comment holds 1–2000 characters');
        const running = slip.runState === 'firing' || slip.runState === 'queued';
        const kind = running && can(state, user.id, 'whisper', wCtx) ? 'whisper' : 'comment';
        if (kind === 'whisper') runner.whisper(slip.id, text, user.id);
        const entry = store.append('log.entry', {
          id: newId(), slipId: slip.id, workshopId: slip.workshopId, kind, authorId: user.id, body: text,
        });
        return json(res, 200, { entry: entryOut(entry) });
      }
      if (method === 'GET' && r3 === 'log' && !rest.length) {
        if (!can(state, user.id, 'view', wCtx)) return denied();
        return json(res, 200, { entries: (state.logs.get(slip.id) ?? []).map(entryOut) });
      }
      if (method === 'GET' && r3 === 'artifacts' && rest.length) {
        if (!can(state, user.id, 'view', wCtx)) return denied();
        const name = rest.join('/');
        const abs = artifactPath(artifactsRoot, slip.id, name);
        if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return fail(res, 404, 'no such artifact');
        const ext = path.extname(abs).toLowerCase();
        const headers = { 'x-content-type-options': 'nosniff' };
        if (INLINE_ARTIFACTS.has(ext)) {
          headers['content-type'] = 'text/plain; charset=utf-8';
        } else {
          headers['content-type'] = 'application/octet-stream';
          headers['content-disposition'] = `attachment; filename="${path.basename(abs).replace(/"/g, '')}"`;
        }
        res.writeHead(200, headers);
        return res.end(fs.readFileSync(abs));
      }
    }

    return fail(res, 404, 'nothing here');
  }

  return {
    handle,
    broadcastEphemeral: ev => fan(ev, { ephemeral: true }),
    shutdown() {
      for (const client of sseClients) { clearInterval(client.heartbeat); client.res.end(); }
      sseClients.clear();
    },
  };
}
