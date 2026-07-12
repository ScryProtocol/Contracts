import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { startServer } from '../server.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fusen-api-'));

async function until(fn, timeout = 8000, step = 25) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const v = await fn();
    if (v) return v;
    await new Promise(r => setTimeout(r, step));
  }
  throw new Error('until: condition not met in time');
}

async function boot() {
  const root = tmp();
  const { server, store, runner } = startServer({ port: 0, host: '127.0.0.1', fusenRoot: root, fake: true, quiet: true });
  await new Promise(resolve => server.once('listening', resolve));
  const base = () => `http://127.0.0.1:${server.address().port}`;

  // an api client with its own cookie jar — one per signed-in user
  const client = () => {
    let cookie = '';
    const api = async (method, p, body) => {
      const res = await fetch(base() + p, {
        method,
        headers: {
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(cookie ? { cookie } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      let json = null;
      try { json = await res.json(); } catch { /* empty */ }
      return { status: res.status, json };
    };
    api.cookie = () => cookie;
    return api;
  };

  // carve a seal and return an api client signed in as that user
  const carve = async (name, extra = {}) => {
    const api = client();
    const res = await api('POST', '/api/users', { name, ...extra });
    assert.equal(res.status, 200, `carving ${name}: ${JSON.stringify(res.json)}`);
    api.user = res.json.user;
    return api;
  };

  return { server, store, runner, base, client, carve };
}

/* ── auth ────────────────────────────────────────────────────── */

test('API is sealed: no session → 401 everywhere except the tray', async t => {
  const { server, client } = await boot();
  t.after(() => server.close());
  const anon = client();

  assert.equal((await anon('GET', '/api/boards')).status, 401);
  assert.equal((await anon('POST', '/api/boards', { name: 'x' })).status, 401);
  const me = await anon('GET', '/api/me');
  assert.equal(me.status, 200);       // "who am I" always answers…
  assert.equal(me.json.user, null);   // …and signed-out means the tray
  assert.equal((await anon('GET', '/api/users')).status, 200); // the tray is public
});

test('carving a seal validates input, signs you in, and blocks name squatting', async t => {
  const { server, client, carve } = await boot();
  t.after(() => server.close());

  const mika = await carve('mika', { mark: '実', ink: 'ai', pin: '4242' });
  assert.equal(mika.user.mark, '実');
  assert.equal(mika.user.ink, 'ai');
  assert.equal(mika.user.hasPin, true);
  assert.equal((await mika('GET', '/api/me')).json.user.name, 'mika');

  const anon = client();
  assert.equal((await anon('POST', '/api/users', { name: '' })).status, 400);
  assert.equal((await anon('POST', '/api/users', { name: 'MIKA' })).status, 400); // taken
  assert.equal((await anon('POST', '/api/users', { name: 'x', ink: 'neon' })).status, 400);
  assert.equal((await anon('POST', '/api/users', { name: 'x', pin: '12' })).status, 400);
});

test('login: PIN seals demand the PIN; logout kills the session', async t => {
  const { server, client, carve } = await boot();
  t.after(() => server.close());

  const mika = await carve('mika', { pin: '4242' });
  const ren = await carve('ren'); // no PIN

  const back = client();
  assert.equal((await back('POST', '/api/login', { userId: mika.user.id })).status, 401);
  assert.equal((await back('POST', '/api/login', { userId: mika.user.id, pin: '0000' })).status, 401);
  assert.equal((await back('POST', '/api/login', { userId: mika.user.id, pin: '4242' })).status, 200);
  assert.equal((await back('GET', '/api/me')).json.user.name, 'mika');

  const easy = client();
  assert.equal((await easy('POST', '/api/login', { userId: ren.user.id })).status, 200);
  assert.equal((await easy('POST', '/api/login', { userId: 'ghost' })).status, 401);

  assert.equal((await back('POST', '/api/logout')).status, 200);
  assert.equal((await back('GET', '/api/me')).json.user, null);
});

/* ── boards, notes, threads (the original loop, now with seals) ── */

test('board CRUD and validation', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const created = await api('POST', '/api/boards', { name: 'acme', dojoRoot: null });
  assert.equal(created.status, 200);
  assert.equal(created.json.name, 'acme');
  assert.equal(created.json.autonomy, 'chill');
  assert.equal(created.json.members[api.user.id], 'owner'); // creator owns the desk

  const patched = await api('PATCH', `/api/boards/${created.json.id}`, { autonomy: 'beast', maxAgents: 3 });
  assert.equal(patched.json.autonomy, 'beast');

  const bad = await api('POST', '/api/boards', {});
  assert.equal(bad.status, 400);

  const list = await api('GET', '/api/boards');
  assert.equal(list.json.boards.length, 1);
  assert.equal(list.json.me.name, 'aya');

  const nope = await api('GET', '/api/nope');
  assert.equal(nope.status, 404);
});

test('note auto-runs to review with a full thread; author is recorded', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const board = (await api('POST', '/api/boards', { name: 'acme', dojoRoot: null })).json;
  const note = (await api('POST', `/api/boards/${board.id}/notes`, { text: 'make the demo file' })).json;
  assert.equal(note.status === 'inbox' || note.status === 'doing', true);
  assert.equal(note.createdBy, api.user.id);

  await until(async () => (await api('GET', '/api/boards')).json.notes.find(n => n.id === note.id).status === 'review');

  const finished = (await api('GET', '/api/boards')).json.notes.find(n => n.id === note.id);
  assert.ok(finished.costUsd > 0);
  assert.ok(finished.sessionId);

  const thread = (await api('GET', `/api/notes/${note.id}/thread`)).json;
  const kinds = thread.map(e => e.kind);
  for (const k of ['note', 'status', 'agent_text', 'tool', 'result']) {
    assert.ok(kinds.includes(k), `missing ${k} in ${kinds}`);
  }
  assert.equal(thread.find(e => e.kind === 'note').by, api.user.id);

  const noText = await api('POST', `/api/boards/${board.id}/notes`, {});
  assert.equal(noText.status, 400);
});

test('SSE streams note and thread events to a signed-in member', async t => {
  const { server, carve, base } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const board = (await api('POST', '/api/boards', { name: 'sse', dojoRoot: null })).json;

  const controller = new AbortController();
  const res = await fetch(`${base()}/api/events?board=${board.id}`, {
    signal: controller.signal,
    headers: { cookie: api.cookie() },
  });
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  const reader = res.body.getReader();
  let seen = '';
  const pump = (async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        seen += Buffer.from(value).toString();
      }
    } catch { /* aborted */ }
  })();

  await api('POST', `/api/boards/${board.id}/notes`, { text: 'stream me' });
  await until(() => seen.includes('"type":"note"') && seen.includes('"type":"event"'));
  assert.ok(seen.includes('"type":"presence"'), 'presence frame announces who is at the desk');
  controller.abort();
  await pump;
});

test('SSE without a session is refused', async t => {
  const { server, base } = await boot();
  t.after(() => server.close());
  const res = await fetch(`${base()}/api/events`);
  assert.equal(res.status, 401);
});

test('manual board: drag inbox→doing starts the run; reply appends a second result', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const board = (await api('POST', '/api/boards', { name: 'manual', dojoRoot: null, autoStart: false })).json;
  const note = (await api('POST', `/api/boards/${board.id}/notes`, { text: 'wait for me' })).json;
  assert.equal(note.status, 'inbox');
  await new Promise(r => setTimeout(r, 300));
  assert.equal((await api('GET', '/api/boards')).json.notes.find(n => n.id === note.id).status, 'inbox');

  const drag = await api('PATCH', `/api/notes/${note.id}`, { status: 'doing' });
  assert.equal(drag.status, 200);
  await until(async () => (await api('GET', '/api/boards')).json.notes.find(n => n.id === note.id).status === 'review');

  const replied = await api('POST', `/api/notes/${note.id}/reply`, { text: 'louder please' });
  assert.equal(replied.status, 200);
  await until(async () => {
    const thread = (await api('GET', `/api/notes/${note.id}/thread`)).json;
    return thread.filter(e => e.kind === 'result').length === 2;
  });
  const thread = (await api('GET', `/api/notes/${note.id}/thread`)).json;
  assert.equal(thread.find(e => e.kind === 'user_reply').by, api.user.id);

  const badStatus = await api('PATCH', `/api/notes/${note.id}`, { status: 'nonsense' });
  assert.equal(badStatus.status, 400);
});

test('stamping done records whose seal hit the paper', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const aya = await carve('aya');
  const ren = await carve('ren');

  const board = (await aya('POST', '/api/boards', { name: 'stamps', dojoRoot: null, autoStart: false })).json;
  const note = (await aya('POST', `/api/boards/${board.id}/notes`, { text: 'stamp me' })).json;

  const stamped = await ren('PATCH', `/api/notes/${note.id}`, { status: 'done' });
  assert.equal(stamped.json.stampedBy, ren.user.id);

  const back = await ren('PATCH', `/api/notes/${note.id}`, { status: 'review' });
  assert.equal(back.json.stampedBy, null); // un-stamping clears the seal
});

test('delete note: authors peel their own, owners peel any, others 403', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const owner = await carve('owner');
  const aya = await carve('aya');
  const ren = await carve('ren');

  const board = (await owner('POST', '/api/boards', { name: 'del', dojoRoot: null, autoStart: false })).json;
  const ayasNote = (await aya('POST', `/api/boards/${board.id}/notes`, { text: 'mine' })).json;

  assert.equal((await ren('DELETE', `/api/notes/${ayasNote.id}`)).status, 403);
  assert.equal((await aya('DELETE', `/api/notes/${ayasNote.id}`)).status, 200);

  const another = (await aya('POST', `/api/boards/${board.id}/notes`, { text: 'owner may peel' })).json;
  assert.equal((await owner('DELETE', `/api/notes/${another.id}`)).status, 200);
  assert.equal((await owner('GET', `/api/notes/${another.id}/thread`)).status, 404);
  assert.equal((await owner('DELETE', `/api/notes/${another.id}`)).status, 404);
});

test('dojo stats endpoint proxies the board graph', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const board = (await api('POST', '/api/boards', {
    name: 'dojo-backed', dojoRoot: '/workspaces/Contracts/dojo/nodes', autoStart: false,
  })).json;
  const stats = await api('GET', `/api/dojo/stats?board=${board.id}`);
  assert.equal(stats.status, 200);
  assert.ok(stats.json.nodes > 0, `expected node count, got ${JSON.stringify(stats.json)}`);
});

/* ── the permission matrix ───────────────────────────────────── */

test('invite boards are invisible to non-members — even their notes', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const owner = await carve('owner');
  const outsider = await carve('outsider');

  const board = (await owner('POST', '/api/boards', {
    name: 'secret', dojoRoot: null, access: 'invite', autoStart: false,
  })).json;
  const note = (await owner('POST', `/api/boards/${board.id}/notes`, { text: 'hush' })).json;

  const list = (await outsider('GET', '/api/boards')).json;
  assert.equal(list.boards.length, 0);
  assert.equal(list.notes.length, 0);

  assert.equal((await outsider('GET', `/api/notes/${note.id}/thread`)).status, 404);
  assert.equal((await outsider('PATCH', `/api/boards/${board.id}`, { name: 'mine now' })).status, 404);
  assert.equal((await outsider('POST', `/api/boards/${board.id}/notes`, { text: 'sneak' })).status, 404);
});

test('viewers watch, editors work, owners rule', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const owner = await carve('owner');
  const viewer = await carve('viewer');
  const editor = await carve('editor');

  const board = (await owner('POST', '/api/boards', {
    name: 'crew', dojoRoot: null, access: 'invite', autoStart: false,
  })).json;
  await owner('PUT', `/api/boards/${board.id}/members`, { userId: viewer.user.id, role: 'viewer' });
  await owner('PUT', `/api/boards/${board.id}/members`, { userId: editor.user.id, role: 'editor' });

  const note = (await editor('POST', `/api/boards/${board.id}/notes`, { text: 'work item' })).json;
  assert.ok(note.id);

  // viewer: sees everything, touches nothing
  assert.equal((await viewer('GET', '/api/boards')).json.boards.length, 1);
  assert.equal((await viewer('GET', `/api/notes/${note.id}/thread`)).status, 200);
  assert.equal((await viewer('POST', `/api/boards/${board.id}/notes`, { text: 'nope' })).status, 403);
  assert.equal((await viewer('PATCH', `/api/notes/${note.id}`, { status: 'done' })).status, 403);
  assert.equal((await viewer('POST', `/api/notes/${note.id}/reply`, { text: 'nope' })).status, 403);
  assert.equal((await viewer('DELETE', `/api/notes/${note.id}`)).status, 403);

  // editor: works notes, can't run the desk
  assert.equal((await editor('PATCH', `/api/notes/${note.id}`, { status: 'done' })).status, 200);
  assert.equal((await editor('PATCH', `/api/boards/${board.id}`, { name: 'coup' })).status, 403);
  assert.equal((await editor('PUT', `/api/boards/${board.id}/members`, { userId: editor.user.id, role: 'owner' })).status, 403);

  // owner: runs the desk
  assert.equal((await owner('PATCH', `/api/boards/${board.id}`, { name: 'crew desk' })).status, 200);
});

test('member management: roles change hands but a desk always has an owner', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const owner = await carve('owner');
  const aya = await carve('aya');

  const board = (await owner('POST', '/api/boards', { name: 'handover', dojoRoot: null, access: 'invite' })).json;

  assert.equal((await owner('PUT', `/api/boards/${board.id}/members`, { userId: 'ghost', role: 'editor' })).status, 400);
  assert.equal((await owner('PUT', `/api/boards/${board.id}/members`, { userId: aya.user.id, role: 'king' })).status, 400);

  // the only owner cannot demote or remove themselves
  assert.equal((await owner('PUT', `/api/boards/${board.id}/members`, { userId: owner.user.id, role: 'editor' })).status, 400);
  assert.equal((await owner('DELETE', `/api/boards/${board.id}/members/${owner.user.id}`)).status, 400);

  // hand over, then the old owner can step down
  assert.equal((await owner('PUT', `/api/boards/${board.id}/members`, { userId: aya.user.id, role: 'owner' })).status, 200);
  assert.equal((await owner('DELETE', `/api/boards/${board.id}/members/${owner.user.id}`)).status, 200);
  assert.equal((await owner('GET', '/api/boards')).json.boards.length, 0); // invite board, no longer a member

  // and the new owner rules
  assert.equal((await aya('PATCH', `/api/boards/${board.id}`, { name: 'ayas desk' })).status, 200);
});

test('legacy unowned boards: first owner-action claims the desk', async t => {
  const { server, store, carve } = await boot();
  t.after(() => server.close());
  const aya = await carve('aya');
  const ren = await carve('ren');

  // simulate a pre-seal board: open access, nobody owns it
  const board = store.createBoard({ name: 'legacy', dojoRoot: null });
  assert.deepEqual(board.members, {});

  assert.equal((await aya('PATCH', `/api/boards/${board.id}`, { name: 'claimed' })).status, 200);
  assert.equal(store.getBoard(board.id).members[aya.user.id], 'owner');

  // once claimed, the next user is just an open-board editor
  assert.equal((await ren('PATCH', `/api/boards/${board.id}`, { name: 'counter-claim' })).status, 403);
});

test('SSE frames respect invite-board visibility', async t => {
  const { server, carve, base } = await boot();
  t.after(() => server.close());
  const owner = await carve('owner');
  const outsider = await carve('outsider');

  const board = (await owner('POST', '/api/boards', {
    name: 'sse-secret', dojoRoot: null, access: 'invite', autoStart: false,
  })).json;

  // outsider cannot even open the board stream
  const refused = await fetch(`${base()}/api/events?board=${board.id}`, { headers: { cookie: outsider.cookie() } });
  assert.equal(refused.status, 404);

  // outsider on the all-boards stream must not receive the secret note
  const controller = new AbortController();
  const res = await fetch(`${base()}/api/events`, { signal: controller.signal, headers: { cookie: outsider.cookie() } });
  const reader = res.body.getReader();
  let seen = '';
  const pump = (async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        seen += Buffer.from(value).toString();
      }
    } catch { /* aborted */ }
  })();

  await owner('POST', `/api/boards/${board.id}/notes`, { text: 'classified' });
  await new Promise(r => setTimeout(r, 400)); // give frames time to (not) arrive
  assert.ok(!seen.includes('classified'), `outsider saw: ${seen}`);
  controller.abort();
  await pump;
});
