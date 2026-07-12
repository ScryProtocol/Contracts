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
  const api = async (method, p, body) => {
    const res = await fetch(base() + p, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await res.json(); } catch { /* empty */ }
    return { status: res.status, json };
  };
  return { server, store, runner, base, api };
}

test('board CRUD and validation', async t => {
  const { server, api } = await boot();
  t.after(() => server.close());

  const created = await api('POST', '/api/boards', { name: 'acme', dojoRoot: null });
  assert.equal(created.status, 200);
  assert.equal(created.json.name, 'acme');
  assert.equal(created.json.autonomy, 'chill');

  const patched = await api('PATCH', `/api/boards/${created.json.id}`, { autonomy: 'beast', maxAgents: 3 });
  assert.equal(patched.json.autonomy, 'beast');

  const bad = await api('POST', '/api/boards', {});
  assert.equal(bad.status, 400);

  const list = await api('GET', '/api/boards');
  assert.equal(list.json.boards.length, 1);

  const nope = await api('GET', '/api/nope');
  assert.equal(nope.status, 404);
});

test('note auto-runs to review with a full thread', async t => {
  const { server, api } = await boot();
  t.after(() => server.close());

  const board = (await api('POST', '/api/boards', { name: 'acme', dojoRoot: null })).json;
  const note = (await api('POST', `/api/boards/${board.id}/notes`, { text: 'make the demo file' })).json;
  assert.equal(note.status === 'inbox' || note.status === 'doing', true);

  await until(async () => (await api('GET', '/api/boards')).json.notes.find(n => n.id === note.id).status === 'review');

  const finished = (await api('GET', '/api/boards')).json.notes.find(n => n.id === note.id);
  assert.ok(finished.costUsd > 0);
  assert.ok(finished.sessionId);

  const thread = (await api('GET', `/api/notes/${note.id}/thread`)).json;
  const kinds = thread.map(e => e.kind);
  for (const k of ['note', 'status', 'agent_text', 'tool', 'result']) {
    assert.ok(kinds.includes(k), `missing ${k} in ${kinds}`);
  }

  const noText = await api('POST', `/api/boards/${board.id}/notes`, {});
  assert.equal(noText.status, 400);
});

test('SSE streams note and thread events', async t => {
  const { server, api, base } = await boot();
  t.after(() => server.close());

  const board = (await api('POST', '/api/boards', { name: 'sse', dojoRoot: null })).json;

  const controller = new AbortController();
  const res = await fetch(`${base()}/api/events?board=${board.id}`, { signal: controller.signal });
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
  controller.abort();
  await pump;
});

test('manual board: drag inbox→doing starts the run; reply appends a second result', async t => {
  const { server, api } = await boot();
  t.after(() => server.close());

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

  const badStatus = await api('PATCH', `/api/notes/${note.id}`, { status: 'nonsense' });
  assert.equal(badStatus.status, 400);
});

test('delete note removes it; thread 404s; deleting unknown 404s', async t => {
  const { server, api } = await boot();
  t.after(() => server.close());

  const board = (await api('POST', '/api/boards', { name: 'del', dojoRoot: null, autoStart: false })).json;
  const note = (await api('POST', `/api/boards/${board.id}/notes`, { text: 'bye' })).json;
  assert.equal((await api('DELETE', `/api/notes/${note.id}`)).status, 200);
  assert.equal((await api('GET', `/api/notes/${note.id}/thread`)).status, 404);
  assert.equal((await api('DELETE', `/api/notes/${note.id}`)).status, 404);
  assert.equal((await api('GET', '/api/boards')).json.notes.length, 0);
});

test('dojo stats endpoint proxies the board graph', async t => {
  const { server, api } = await boot();
  t.after(() => server.close());

  const board = (await api('POST', '/api/boards', {
    name: 'dojo-backed', dojoRoot: '/workspaces/Contracts/dojo/nodes', autoStart: false,
  })).json;
  const stats = await api('GET', `/api/dojo/stats?board=${board.id}`);
  assert.equal(stats.status, 200);
  assert.ok(stats.json.nodes > 0, `expected node count, got ${JSON.stringify(stats.json)}`);
});
