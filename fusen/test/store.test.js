import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createStore, COLORS, INKS, roleOf, publicUser, statusesOf } from '../store.js';
import { hashPin, verifyPin, parseCookies, sessionCookie, createSessions } from '../auth.js';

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

/* ── users, seals, roles ─────────────────────────────────────── */

test('users round-trip; publicUser never leaks the pinHash', () => {
  const dir = tmp();
  const a = createStore(dir);
  const u = a.createUser({ name: 'mika', pinHash: 'scrypt$…' });
  assert.equal(u.mark, 'M'); // defaults to the first character
  assert.ok(INKS.includes(u.ink));

  const pub = publicUser(a.getUser(u.id));
  assert.equal(pub.hasPin, true);
  assert.equal('pinHash' in pub, false);

  const b = createStore(dir);
  assert.equal(b.getUser(u.id).name, 'mika');
  assert.equal(b.getUser(u.id).pinHash, 'scrypt$…');
});

test('createBoard seats the creator as owner; roleOf follows access mode', () => {
  const s = createStore(tmp());
  const u = s.createUser({ name: 'aya' });
  const other = s.createUser({ name: 'ren' });

  const open = s.createBoard({ name: 'open desk', ownerId: u.id });
  assert.equal(roleOf(open, u.id), 'owner');
  assert.equal(roleOf(open, other.id), 'editor'); // open board: everyone edits

  const invite = s.createBoard({ name: 'private desk', ownerId: u.id, access: 'invite' });
  assert.equal(roleOf(invite, other.id), null);   // invisible to non-members
  s.updateBoard(invite.id, { members: { ...invite.members, [other.id]: 'viewer' } });
  assert.equal(roleOf(s.getBoard(invite.id), other.id), 'viewer');
  assert.equal(roleOf(invite, undefined), null);  // signed-out is nobody
});

test('legacy boards.json (no users/members) migrates to open unowned desks', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'boards.json'), JSON.stringify({
    boards: [{ id: 'b1', name: 'old', autonomy: 'chill', maxAgents: 2, autoStart: true, createdAt: 1 }],
    notes: [{ id: 'n1', boardId: 'b1', text: 'legacy', color: 'butter', status: 'inbox', order: 1, createdAt: 1 }],
  }));
  const s = createStore(dir);
  const b = s.getBoard('b1');
  assert.equal(b.access, 'open');
  assert.deepEqual(b.members, {});
  assert.equal(s.getNote('n1').createdBy, null);
  assert.equal(s.getNote('n1').stampedBy, null);
  const u = s.createUser({ name: 'aya' });
  assert.equal(roleOf(b, u.id), 'editor');
});

test('notes carry their author', () => {
  const s = createStore(tmp());
  const u = s.createUser({ name: 'aya' });
  const b = s.createBoard({ name: 'x', ownerId: u.id });
  const n = s.createNote(b.id, { text: 'hi', createdBy: u.id });
  assert.equal(n.createdBy, u.id);
});

/* ── hand columns & paper boards ─────────────────────────────── */

test('hand columns: add/rename appear in statusesOf; delete guards hold', () => {
  const s = createStore(tmp());
  const b = s.createBoard({ name: 'desk' });
  assert.deepEqual(statusesOf(b), ['inbox', 'doing', 'review', 'done']);

  const col = s.addColumn(b.id, 'ideas');
  assert.ok(statusesOf(s.getBoard(b.id)).includes(col.id));
  s.renameColumn(b.id, col.id, 'someday');
  assert.equal(s.getBoard(b.id).columns[0].name, 'someday');

  const n = s.createNote(b.id, { text: 'parked' });
  s.updateNote(n.id, { status: col.id });
  assert.deepEqual(s.deleteColumn(b.id, col.id), { error: 'not-empty' });
  s.updateNote(n.id, { status: 'inbox' });
  assert.deepEqual(s.deleteColumn(b.id, col.id), { ok: true });
  assert.deepEqual(s.deleteColumn(b.id, 'nope'), { error: 'not-found' });
});

test('paper boards: seeded columns, no agent lanes, notes land in the first list', () => {
  const s = createStore(tmp());
  const b = s.createBoard({ name: 'groceries', kind: 'paper' });
  assert.equal(b.columns.length, 3);
  assert.ok(!statusesOf(b).includes('inbox'));

  for (const c of b.columns.slice(1)) assert.deepEqual(s.deleteColumn(b.id, c.id), { ok: true });
  assert.deepEqual(s.deleteColumn(b.id, b.columns[0].id), { error: 'last-column' });

  const n = s.createNote(b.id, { text: 'milk' });
  assert.equal(n.status, b.columns[0].id);

  // kind is fixed at creation — updateBoard cannot flip a paper board to desk
  s.updateBoard(b.id, { kind: 'desk', name: 'still paper' });
  assert.equal(s.getBoard(b.id).kind, 'paper');
});

/* ── attachments ─────────────────────────────────────────────── */

test('attachments write to disk, round-trip, and vanish with the note', () => {
  const dir = tmp();
  const s = createStore(dir);
  const b = s.createBoard({ name: 'x' });
  const n = s.createNote(b.id, { text: 'look at this' });

  const att = s.addAttachment(n.id, { name: 'shot.png', type: 'image/png', buffer: Buffer.from('fakepng') });
  assert.equal(s.getNote(n.id).attachments.length, 1);
  assert.equal(att.size, 7);
  const p = s.attachmentPath(n.id, att.id);
  assert.equal(fs.readFileSync(p, 'utf8'), 'fakepng');

  const att2 = s.addAttachment(n.id, { name: 'two.png', type: 'image/png', buffer: Buffer.from('x') });
  assert.equal(s.removeAttachment(n.id, att2.id), true);
  assert.equal(s.attachmentPath(n.id, att2.id), null);

  s.deleteNote(n.id);
  assert.ok(!fs.existsSync(path.join(dir, 'attachments', n.id)));
});

test('legacy notes/boards migrate v2 fields; per-note model persists', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'boards.json'), JSON.stringify({
    boards: [{ id: 'b1', name: 'old', autonomy: 'chill', maxAgents: 2, autoStart: true, createdAt: 1 }],
    notes: [{ id: 'n1', boardId: 'b1', text: 'legacy', color: 'butter', status: 'inbox', order: 1, createdAt: 1 }],
  }));
  const s = createStore(dir);
  assert.equal(s.getBoard('b1').kind, 'desk');
  assert.deepEqual(s.getBoard('b1').columns, []);
  const n = s.getNote('n1');
  assert.equal(n.model, null);
  assert.deepEqual(n.attachments, []);
  assert.deepEqual(n.checklist, []);

  const fresh = s.createNote('b1', { text: 'pick me a brain', model: 'claude-haiku-4-5' });
  assert.equal(createStore(dir).getNote(fresh.id).model, 'claude-haiku-4-5');
});

/* ── auth primitives ─────────────────────────────────────────── */

test('scrypt PIN hash verifies the right PIN and only the right PIN', () => {
  const stored = hashPin('4242');
  assert.ok(stored.startsWith('scrypt$'));
  assert.equal(verifyPin('4242', stored), true);
  assert.equal(verifyPin('4243', stored), false);
  assert.equal(verifyPin('4242', 'garbage'), false);
});

test('sessions persist, expire lookups cleanly, and destroy', () => {
  const dir = tmp();
  const a = createSessions(dir);
  const token = a.create('user-1');
  assert.equal(a.userIdFor(token), 'user-1');
  assert.equal(a.userIdFor('forged'), null);

  const b = createSessions(dir); // survives a restart
  assert.equal(b.userIdFor(token), 'user-1');
  b.destroy(token);
  assert.equal(b.userIdFor(token), null);
  assert.equal(createSessions(dir).userIdFor(token), null);
});

test('cookies parse and serialize round-trip', () => {
  const header = sessionCookie('abc123');
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Lax/);
  const jar = parseCookies('fusen_sid=abc123; other=x');
  assert.equal(jar.fusen_sid, 'abc123');
  assert.match(sessionCookie(null), /Max-Age=0/);
});
