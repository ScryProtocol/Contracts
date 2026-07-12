import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore, newId } from '../lib/store.js';

function seedBoard(store) {
  store.append('user.created', { id: 'u1', name: 'ada', passHash: 'h', salt: 's', isKeeper: true });
  store.append('workshop.created', { id: 'w1', name: 'forge', open: false, createdBy: 'u1' });
  store.append('member.set', { workshopId: 'w1', userId: 'u1', role: 'foreman' });
  store.append('lane.created', { id: 'l1', workshopId: 'w1', title: 'slips' });
  store.append('lane.created', { id: 'l2', workshopId: 'w1', title: 'cooled' });
  store.append('slip.created', { id: 's1', workshopId: 'w1', laneId: 'l1', text: 'make tea', hue: 0, authorId: 'u1' });
  store.append('slip.created', { id: 's2', workshopId: 'w1', laneId: 'l1', text: 'sweep up', hue: 1, authorId: 'u1' });
}

test('newId returns distinct short ids', () => {
  const a = newId(), b = newId();
  assert.notEqual(a, b);
  assert.ok(a.length >= 8 && !a.includes('/') && !a.includes('+'));
});

test('workshop → lane → slip shape', () => {
  const store = createStore(null);
  seedBoard(store);
  assert.equal(store.state.users.get('u1').name, 'ada');
  assert.equal(store.state.usersByName.get('ada'), 'u1');
  assert.deepEqual(store.state.workshops.get('w1').lanes, ['l1', 'l2']);
  assert.deepEqual(store.state.lanes.get('l1').slips, ['s1', 's2']);
  const slip = store.state.slips.get('s1');
  assert.equal(slip.runState, 'idle');
  assert.deepEqual(slip.artifacts, []);
  assert.equal(store.state.members.get('w1:u1').role, 'foreman');
});

test('slip.moved reorders within a lane and across lanes', () => {
  const store = createStore(null);
  seedBoard(store);
  store.append('slip.moved', { id: 's2', laneId: 'l1', index: 0 });
  assert.deepEqual(store.state.lanes.get('l1').slips, ['s2', 's1']);
  store.append('slip.moved', { id: 's1', laneId: 'l2', index: 0 });
  assert.deepEqual(store.state.lanes.get('l1').slips, ['s2']);
  assert.deepEqual(store.state.lanes.get('l2').slips, ['s1']);
  assert.equal(store.state.slips.get('s1').laneId, 'l2');
});

test('lane.updated reorders lanes; lane.deleted cascades slips', () => {
  const store = createStore(null);
  seedBoard(store);
  store.append('lane.updated', { id: 'l2', patch: { index: 0 } });
  assert.deepEqual(store.state.workshops.get('w1').lanes, ['l2', 'l1']);
  store.append('lane.updated', { id: 'l1', patch: { title: 'inbox' } });
  assert.equal(store.state.lanes.get('l1').title, 'inbox');
  store.append('log.entry', { id: 'g1', slipId: 's1', kind: 'comment', authorId: 'u1', body: 'hi' });
  store.append('lane.deleted', { id: 'l1' });
  assert.equal(store.state.lanes.has('l1'), false);
  assert.equal(store.state.slips.has('s1'), false);
  assert.equal(store.state.logs.has('s1'), false);
  assert.deepEqual(store.state.workshops.get('w1').lanes, ['l2']);
});

test('workshop.deleted cascades lanes, slips, members, logs', () => {
  const store = createStore(null);
  seedBoard(store);
  store.append('log.entry', { id: 'g1', slipId: 's1', kind: 'comment', authorId: 'u1', body: 'hi' });
  store.append('workshop.deleted', { id: 'w1' });
  assert.equal(store.state.workshops.size, 0);
  assert.equal(store.state.lanes.size, 0);
  assert.equal(store.state.slips.size, 0);
  assert.equal(store.state.logs.size, 0);
  assert.equal([...store.state.members.keys()].length, 0);
});

test('run events drive runState; artifacts accumulate uniquely', () => {
  const store = createStore(null);
  seedBoard(store);
  store.append('run.queued', { slipId: 's1', by: 'u1' });
  assert.equal(store.state.slips.get('s1').runState, 'queued');
  assert.equal(store.state.slips.get('s1').runBy, 'u1');
  store.append('run.started', { slipId: 's1' });
  assert.equal(store.state.slips.get('s1').runState, 'firing');
  store.append('artifact.added', { slipId: 's1', name: 'notes.txt' });
  store.append('artifact.added', { slipId: 's1', name: 'notes.txt' });
  assert.deepEqual(store.state.slips.get('s1').artifacts, ['notes.txt']);
  store.append('run.finished', { slipId: 's1', status: 'cooled' });
  assert.equal(store.state.slips.get('s1').runState, 'cooled');
});

test('log entries accumulate in order; sessions create and delete', () => {
  const store = createStore(null);
  seedBoard(store);
  store.append('log.entry', { id: 'g1', slipId: 's1', kind: 'comment', authorId: 'u1', body: 'one' });
  store.append('log.entry', { id: 'g2', slipId: 's1', kind: 'status', body: 'two' });
  assert.deepEqual(store.state.logs.get('s1').map(e => e.body), ['one', 'two']);
  store.append('session.created', { tokenHash: 't1', userId: 'u1', expiresAt: 99 });
  assert.equal(store.state.sessions.get('t1').userId, 'u1');
  store.append('session.deleted', { tokenHash: 't1' });
  assert.equal(store.state.sessions.has('t1'), false);
});

test('subscribe sees applied events; unknown types ignored', () => {
  const store = createStore(null);
  const seen = [];
  const unsub = store.subscribe(e => seen.push(e.type));
  store.append('user.created', { id: 'u9', name: 'zed', passHash: 'h', salt: 's', isKeeper: false });
  store.append('mystery.event', { anything: true });
  unsub();
  store.append('user.created', { id: 'u10', name: 'yin', passHash: 'h', salt: 's', isKeeper: false });
  assert.deepEqual(seen, ['user.created', 'mystery.event']);
  assert.equal(store.state.users.size, 2);
});

test('persists to JSONL and replays to identical state', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'golem-store-'));
  const a = createStore(dir);
  seedBoard(a);
  a.append('slip.moved', { id: 's1', laneId: 'l2', index: 0 });
  a.append('log.entry', { id: 'g1', slipId: 's1', kind: 'comment', authorId: 'u1', body: 'hello' });

  const b = createStore(dir);
  assert.deepEqual(b.state.lanes.get('l2').slips, ['s1']);
  assert.deepEqual(b.state.logs.get('s1').map(e => e.body), ['hello']);
  assert.equal(b.state.users.get('u1').name, 'ada');
  // seq continues, no collision
  const ev = b.append('lane.created', { id: 'l3', workshopId: 'w1', title: 'extra' });
  assert.ok(ev.seq > 8);
});

test('replay tolerates a corrupt trailing line', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'golem-store-'));
  const a = createStore(dir);
  seedBoard(a);
  fs.appendFileSync(path.join(dir, 'events.jsonl'), '{"type":"user.cre');
  const b = createStore(dir);
  assert.equal(b.state.users.get('u1').name, 'ada');
  assert.equal(b.state.slips.size, 2);
});
