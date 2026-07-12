/* fusen v2: model picker, pinned images, hand columns, paper boards, checklists, /files. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { startServer } from '../server.js';
import { briefing } from '../runner.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fusen-v2-'));
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='; // 1×1 px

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

  const carve = async (name, extra = {}) => {
    const api = client();
    const res = await api('POST', '/api/users', { name, ...extra });
    assert.equal(res.status, 200, `carving ${name}: ${JSON.stringify(res.json)}`);
    api.user = res.json.user;
    return api;
  };

  return { server, store, runner, base, client, carve, root };
}

/* ── hand columns over the API ───────────────────────────────── */

test('columns: lifecycle, note moves in and out, guarded delete', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const board = (await api('POST', '/api/boards', { name: 'desk', dojoRoot: null, autoStart: false })).json;
  const col = (await api('POST', `/api/boards/${board.id}/columns`, { name: 'ideas' })).json;
  assert.ok(col.id);

  assert.equal((await api('PATCH', `/api/boards/${board.id}/columns/${col.id}`, { name: 'someday' })).json.name, 'someday');
  assert.equal((await api('POST', `/api/boards/${board.id}/columns`, { name: '   ' })).status, 400);

  const note = (await api('POST', `/api/boards/${board.id}/notes`, { text: 'park me' })).json;
  assert.equal((await api('PATCH', `/api/notes/${note.id}`, { status: col.id })).json.status, col.id);

  assert.equal((await api('DELETE', `/api/boards/${board.id}/columns/${col.id}`)).status, 409);
  await api('PATCH', `/api/notes/${note.id}`, { status: 'inbox' });
  assert.equal((await api('DELETE', `/api/boards/${board.id}/columns/${col.id}`)).status, 200);
  assert.equal((await api('DELETE', `/api/boards/${board.id}/columns/nope`)).status, 404);
});

test('columns are for editors; viewers keep their hands off', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const owner = await carve('owner');
  const viewer = await carve('viewer');

  const board = (await owner('POST', '/api/boards', { name: 'crew', dojoRoot: null, access: 'invite', autoStart: false })).json;
  await owner('PUT', `/api/boards/${board.id}/members`, { userId: viewer.user.id, role: 'viewer' });

  assert.equal((await viewer('POST', `/api/boards/${board.id}/columns`, { name: 'sneaky' })).status, 403);
  assert.equal((await owner('POST', `/api/boards/${board.id}/columns`, { name: 'fine' })).status, 200);
});

test('paper board: seeded lists, notes never auto-start, agent lanes rejected', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const board = (await api('POST', '/api/boards', { name: 'groceries', kind: 'paper', dojoRoot: null })).json;
  assert.equal(board.kind, 'paper');
  assert.equal(board.columns.length, 3);

  const note = (await api('POST', `/api/boards/${board.id}/notes`, { text: 'milk' })).json;
  assert.equal(note.status, board.columns[0].id);
  await new Promise(r => setTimeout(r, 400)); // autoStart defaults on; paper notes must not move
  const after = (await api('GET', '/api/boards')).json.notes.find(n => n.id === note.id);
  assert.equal(after.status, board.columns[0].id);
  assert.equal(after.sessionId, null);

  assert.equal((await api('PATCH', `/api/notes/${note.id}`, { status: 'inbox' })).status, 400);
});

/* ── pinned images ───────────────────────────────────────────── */

test('attachments: inline on create, served with a seal, capped, gone with the note', async t => {
  const { server, carve, base } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const board = (await api('POST', '/api/boards', { name: 'pics', dojoRoot: null, autoStart: false })).json;
  const note = (await api('POST', `/api/boards/${board.id}/notes`, {
    text: 'look at this',
    attachments: [{ name: 'dot.png', type: 'image/png', dataB64: PNG_B64 }],
  })).json;
  assert.equal(note.attachments.length, 1);
  const att = note.attachments[0];
  assert.equal(att.type, 'image/png');

  const img = await fetch(`${base()}/files/att/${note.id}/${att.id}`, { headers: { cookie: api.cookie() } });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');

  assert.equal((await fetch(`${base()}/files/att/${note.id}/${att.id}`)).status, 401); // no seal, no pics

  const badType = await api('POST', `/api/notes/${note.id}/attachments`, { name: 'x.svg', type: 'image/svg+xml', dataB64: PNG_B64 });
  assert.equal(badType.status, 400);
  const empty = await api('POST', `/api/notes/${note.id}/attachments`, { name: 'x.png', type: 'image/png', dataB64: '' });
  assert.equal(empty.status, 400);

  const added = (await api('POST', `/api/notes/${note.id}/attachments`, { name: 'two.png', type: 'image/png', dataB64: PNG_B64 })).json;
  assert.equal((await api('DELETE', `/api/notes/${note.id}/attachments/${added.id}`)).status, 200);
  assert.equal((await api('DELETE', `/api/notes/${note.id}/attachments/${added.id}`)).status, 404);

  await api('DELETE', `/api/notes/${note.id}`);
  assert.equal((await fetch(`${base()}/files/att/${note.id}/${att.id}`, { headers: { cookie: api.cookie() } })).status, 404);
});

test('invite boards hide pinned images and workspaces from outsiders', async t => {
  const { server, carve, base } = await boot();
  t.after(() => server.close());
  const owner = await carve('owner');
  const outsider = await carve('outsider');

  const board = (await owner('POST', '/api/boards', { name: 'secret', access: 'invite', dojoRoot: null, autoStart: false })).json;
  const note = (await owner('POST', `/api/boards/${board.id}/notes`, {
    text: 'private pic',
    attachments: [{ name: 'dot.png', type: 'image/png', dataB64: PNG_B64 }],
  })).json;

  const att = note.attachments[0];
  assert.equal((await fetch(`${base()}/files/att/${note.id}/${att.id}`, { headers: { cookie: outsider.cookie() } })).status, 404);
  assert.equal((await fetch(`${base()}/files/ws/${board.id}/anything.txt`, { headers: { cookie: outsider.cookie() } })).status, 404);
});

test('workspace files serve jailed; traversal and symlink escapes 404', async t => {
  const { server, carve, base, root } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const board = (await api('POST', '/api/boards', { name: 'ws', dojoRoot: null, autoStart: false })).json;
  const ws = path.join(root, 'workspaces', board.id);
  fs.mkdirSync(ws, { recursive: true });
  fs.writeFileSync(path.join(ws, 'chart.png'), Buffer.from(PNG_B64, 'base64'));
  fs.writeFileSync(path.join(root, 'outside.txt'), 'nope');
  fs.symlinkSync(path.join(root, 'outside.txt'), path.join(ws, 'sneaky-link.txt'));

  const ok = await fetch(`${base()}/files/ws/${board.id}/chart.png`, { headers: { cookie: api.cookie() } });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');

  for (const evil of [
    `/files/ws/${board.id}/../../outside.txt`,
    `/files/ws/${board.id}/%2e%2e/%2e%2e/outside.txt`,
    `/files/ws/${board.id}/sneaky-link.txt`,
  ]) {
    assert.equal((await fetch(base() + evil, { headers: { cookie: api.cookie() } })).status, 404, evil);
  }
});

/* ── per-note model + checklist ──────────────────────────────── */

test('note model: set at create, editable via PATCH, drives the worker', async t => {
  const { server, carve, runner } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const board = (await api('POST', '/api/boards', { name: 'm', dojoRoot: null, autoStart: false, model: 'claude-sonnet-5' })).json;
  const note = (await api('POST', `/api/boards/${board.id}/notes`, { text: 'think hard', model: 'claude-opus-4-8' })).json;
  assert.equal(note.model, 'claude-opus-4-8');

  const patched = (await api('PATCH', `/api/notes/${note.id}`, { model: 'claude-haiku-4-5' })).json;
  assert.equal(patched.model, 'claude-haiku-4-5');
  assert.equal((await api('PATCH', `/api/notes/${note.id}`, { model: '' })).json.model, null);

  // note override wins; board default is the fallback
  const withNote = runner.buildArgs(board, 'x', null, 'claude-haiku-4-5');
  assert.equal(withNote[withNote.indexOf('--model') + 1], 'claude-haiku-4-5');
  const withBoard = runner.buildArgs(board, 'x', null);
  assert.equal(withBoard[withBoard.indexOf('--model') + 1], 'claude-sonnet-5');
});

test('checklist: normalized via PATCH, junk filtered, ids stable', async t => {
  const { server, carve } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const board = (await api('POST', '/api/boards', { name: 'c', dojoRoot: null, autoStart: false })).json;
  const note = (await api('POST', `/api/boards/${board.id}/notes`, { text: 'plan the launch' })).json;

  const set = (await api('PATCH', `/api/notes/${note.id}`, {
    checklist: [{ text: 'draft' }, { text: 'review', done: true }, { text: '   ' }, 'garbage'],
  })).json;
  assert.equal(set.checklist.length, 2);
  assert.ok(set.checklist.every(i => i.id && typeof i.done === 'boolean'));
  assert.equal(set.checklist[1].done, true);

  const toggled = (await api('PATCH', `/api/notes/${note.id}`, {
    checklist: set.checklist.map(i => ({ ...i, done: true })),
  })).json;
  assert.deepEqual(toggled.checklist.map(i => i.id), set.checklist.map(i => i.id));
  assert.ok(toggled.checklist.every(i => i.done));
});

/* ── the worker sees the pics; demo agent draws back ─────────── */

test('briefing lists pinned image paths; fake agent ships a png; modelUsed lands', async t => {
  const { server, carve, store } = await boot();
  t.after(() => server.close());
  const api = await carve('aya');

  const board = (await api('POST', '/api/boards', { name: 'draw', dojoRoot: null })).json;
  const note = (await api('POST', `/api/boards/${board.id}/notes`, {
    text: 'make something pretty',
    attachments: [{ name: 'ref.png', type: 'image/png', dataB64: PNG_B64 }],
  })).json;

  const attPath = store.attachmentPath(note.id, note.attachments[0].id);
  const brief = briefing(store.getBoard(board.id), store.getNote(note.id), null, [attPath]);
  assert.match(brief, /Read tool/);
  assert.ok(brief.includes(attPath));

  await until(async () => (await api('GET', '/api/boards')).json.notes.find(n => n.id === note.id).status === 'review');
  const files = (await api('GET', `/api/notes/${note.id}/thread`)).json.find(e => e.kind === 'files');
  assert.ok(files.touched.some(f => f.endsWith('.png')), `expected a png in ${files.touched}`);
  assert.equal((await api('GET', '/api/boards')).json.notes.find(n => n.id === note.id).modelUsed, 'fake-claude-1');
});
