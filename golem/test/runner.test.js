import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../lib/store.js';
import { createMockProvider } from '../runner/mock.js';
import { createRunner } from '../runner/runner.js';

function setup({ concurrency = 2, emit } = {}) {
  const store = createStore(null);
  const artifactsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'golem-runner-'));
  store.append('user.created', { id: 'u1', name: 'ada', passHash: 'h', salt: 's', isKeeper: false });
  store.append('workshop.created', { id: 'w1', name: 'forge', open: false, createdBy: 'u1' });
  store.append('lane.created', { id: 'l1', workshopId: 'w1', title: 'slips' });
  const runner = createRunner({
    store, provider: createMockProvider(), artifactsRoot, concurrency, emit,
  });
  const addSlip = (id, text) =>
    store.append('slip.created', { id, workshopId: 'w1', laneId: 'l1', text, hue: 0, authorId: 'u1' });
  return { store, runner, artifactsRoot, addSlip };
}

test('a fired slip cools: log order, artifact on disk and on slip', async () => {
  const { store, runner, artifactsRoot, addSlip } = setup();
  addSlip('s1', 'make tea');
  assert.equal(runner.fire('s1', 'u1'), true);
  await runner.idle();

  const slip = store.state.slips.get('s1');
  assert.equal(slip.runState, 'cooled');
  assert.deepEqual(slip.artifacts, ['notes.txt']);
  assert.equal(
    fs.readFileSync(path.join(artifactsRoot, 's1', 'notes.txt'), 'utf8'),
    'slip: make tea',
  );
  const kinds = store.state.logs.get('s1').map(e => e.kind);
  assert.deepEqual(kinds, ['status', 'text', 'tool', 'result']);
  const result = store.state.logs.get('s1').at(-1);
  assert.match(result.body, /Done\. make tea/);
});

test('whispers reach the golem mid-run', async () => {
  const { store, runner, addSlip } = setup();
  addSlip('s1', 'write a poem');
  runner.fire('s1', 'u1');
  runner.whisper('s1', 'make it rhyme', 'u1');
  await runner.idle();
  const result = store.state.logs.get('s1').at(-1);
  assert.match(result.body, /heeding the whisper: make it rhyme/);
});

test('a cracked slip reports its error', async () => {
  const { store, runner, addSlip } = setup();
  addSlip('s1', 'please crack! today');
  runner.fire('s1', 'u1');
  await runner.idle();
  assert.equal(store.state.slips.get('s1').runState, 'cracked');
  assert.match(store.state.logs.get('s1').at(-1).body, /the clay cracked/);
});

test('double fire refused; concurrency 1 drains in order', async () => {
  const { store, runner, addSlip } = setup({ concurrency: 1 });
  addSlip('s1', 'first');
  addSlip('s2', 'second');
  assert.equal(runner.fire('s1', 'u1'), true);
  assert.equal(runner.fire('s1', 'u1'), false);
  assert.equal(runner.fire('s2', 'u1'), true);
  await runner.idle();
  assert.equal(store.state.slips.get('s1').runState, 'cooled');
  assert.equal(store.state.slips.get('s2').runState, 'cooled');
});

test('cancel while queued cracks with "pulled from the kiln"', async () => {
  const { store, runner, addSlip } = setup({ concurrency: 1 });
  addSlip('s1', 'long job');
  addSlip('s2', 'never runs');
  runner.fire('s1', 'u1');
  runner.fire('s2', 'u1');
  assert.equal(runner.cancel('s2'), true);
  await runner.idle();
  assert.equal(store.state.slips.get('s1').runState, 'cooled');
  assert.equal(store.state.slips.get('s2').runState, 'cracked');
  assert.match(store.state.logs.get('s2').at(-1).body, /pulled from the kiln/);
});

test('cancel of an idle slip returns false', async () => {
  const { runner, addSlip } = setup();
  addSlip('s1', 'nothing yet');
  assert.equal(runner.cancel('s1'), false);
});

test('ephemeral deltas flow through emit', async () => {
  const seen = [];
  const { runner, addSlip } = setup({ emit: e => seen.push(e) });
  addSlip('s1', 'stream me');
  runner.fire('s1', 'u1');
  await runner.idle();
  const deltas = seen.filter(e => e.type === 'run.delta');
  assert.ok(deltas.length >= 1);
  assert.equal(deltas[0].slipId, 's1');
  assert.ok(typeof deltas[0].chunk === 'string' && deltas[0].chunk.length > 0);
});
