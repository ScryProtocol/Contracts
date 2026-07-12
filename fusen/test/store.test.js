import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createStore, COLORS } from '../store.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fusen-store-'));

test('boards and notes round-trip across store instances', () => {
  const dir = tmp();
  const a = createStore(dir);
  const board = a.createBoard({ name: 'acme', dojoRoot: '/g/nodes' });
  const note = a.createNote(board.id, { text: 'ship the memo' });
  assert.equal(note.status, 'inbox');
  assert.equal(note.stuck, false);
  assert.deepEqual(note.queuedReplies, []);

  const b = createStore(dir);
  assert.equal(b.state.boards.length, 1);
  assert.equal(b.state.notes.length, 1);
  assert.equal(b.getNote(note.id).text, 'ship the memo');
  assert.equal(b.getBoard(board.id).autonomy, 'chill');
  assert.equal(b.getBoard(board.id).maxAgents, 2);
  assert.equal(b.getBoard(board.id).autoStart, true);
});

test('save is atomic: no tmp file left behind', () => {
  const dir = tmp();
  const s = createStore(dir);
  s.createBoard({ name: 'x' });
  assert.ok(fs.existsSync(path.join(dir, 'boards.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'boards.json.tmp')));
});

test('thread events append and read back in order with ids and ts', () => {
  const dir = tmp();
  const s = createStore(dir);
  const b = s.createBoard({ name: 'x' });
  const n = s.createNote(b.id, { text: 'hi' });
  s.appendEvent(n.id, { kind: 'note', text: 'hi' });
  s.appendEvent(n.id, { kind: 'agent_text', text: 'on it' });
  s.appendEvent(n.id, { kind: 'result', text: 'done', costUsd: 0.01, durationMs: 5 });
  const events = s.readThread(n.id);
  assert.equal(events.length, 3);
  assert.deepEqual(events.map(e => e.kind), ['note', 'agent_text', 'result']);
  for (const e of events) {
    assert.ok(e.id);
    assert.ok(e.ts > 0);
    assert.equal(e.noteId, n.id);
  }
});

test('bus emits note, event, board, and note.deleted', () => {
  const dir = tmp();
  const s = createStore(dir);
  const seen = [];
  s.on(m => seen.push(m.type));
  const b = s.createBoard({ name: 'x' });
  const n = s.createNote(b.id, { text: 'hi' });
  s.appendEvent(n.id, { kind: 'note', text: 'hi' });
  s.updateNote(n.id, { status: 'doing' });
  s.updateBoard(b.id, { name: 'y' });
  s.deleteNote(n.id);
  assert.deepEqual(seen, ['board', 'note', 'event', 'note', 'board', 'note.deleted']);
});

test('deleteNote removes the thread file', () => {
  const dir = tmp();
  const s = createStore(dir);
  const b = s.createBoard({ name: 'x' });
  const n = s.createNote(b.id, { text: 'hi' });
  s.appendEvent(n.id, { kind: 'note', text: 'hi' });
  const threadFile = path.join(dir, 'threads', `${n.id}.jsonl`);
  assert.ok(fs.existsSync(threadFile));
  assert.equal(s.deleteNote(n.id), true);
  assert.ok(!fs.existsSync(threadFile));
  assert.equal(s.getNote(n.id), undefined);
});

test('notes get incrementing order and a color from the palette', () => {
  const dir = tmp();
  const s = createStore(dir);
  const b = s.createBoard({ name: 'x' });
  const n1 = s.createNote(b.id, { text: 'a' });
  const n2 = s.createNote(b.id, { text: 'b' });
  assert.ok(n2.order > n1.order);
  assert.ok(COLORS.includes(n1.color));
  const n3 = s.createNote(b.id, { text: 'c', color: 'mint' });
  assert.equal(n3.color, 'mint');
});

test('updateNote on unknown id returns null, readThread on empty is []', () => {
  const dir = tmp();
  const s = createStore(dir);
  assert.equal(s.updateNote('nope', { status: 'done' }), null);
  const b = s.createBoard({ name: 'x' });
  const n = s.createNote(b.id, { text: 'a' });
  assert.deepEqual(s.readThread(n.id), []);
});
