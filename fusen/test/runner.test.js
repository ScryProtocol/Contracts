import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createStore } from '../store.js';
import { createRunner, CHILL_TOOLS } from '../runner.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fusen-runner-'));

async function until(fn, timeout = 8000, step = 20) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (fn()) return true;
    await new Promise(r => setTimeout(r, step));
  }
  throw new Error('until: condition not met in time');
}

function setup(boardPatch = {}) {
  const root = tmp();
  const store = createStore(path.join(root, 'data'));
  const runner = createRunner(store, { fake: true, fusenRoot: root });
  const board = store.createBoard({ name: 'testco', dojoRoot: null, ...boardPatch });
  return { root, store, runner, board };
}

test('happy path: note runs to review with session, cost, thread, files', async () => {
  const { root, store, runner, board } = setup();
  const note = store.createNote(board.id, { text: 'make a demo file' });
  runner.maybeStart(board.id);
  await until(() => store.getNote(note.id).status === 'review');
  const done = store.getNote(note.id);
  assert.ok(done.sessionId?.startsWith('fake-'));
  assert.ok(done.costUsd > 0);
  assert.ok(done.startedAt && done.endedAt);
  const kinds = store.readThread(note.id).map(e => e.kind);
  for (const k of ['status', 'agent_text', 'tool', 'result', 'files']) {
    assert.ok(kinds.includes(k), `thread missing ${k}: ${kinds}`);
  }
  const files = store.readThread(note.id).find(e => e.kind === 'files');
  assert.ok(files.touched.includes('fusen-demo.txt'));
  assert.ok(fs.existsSync(path.join(root, 'workspaces', board.id, 'fusen-demo.txt')));
});

test('dojo preflight posts a dojo event when dojoRoot is set', async () => {
  const { store, runner, board } = setup({ dojoRoot: '/workspaces/Contracts/dojo/nodes' });
  const note = store.createNote(board.id, { text: 'write a git commit message for the release' });
  runner.maybeStart(board.id);
  await until(() => store.getNote(note.id).status === 'review', 15000);
  const dojoEvent = store.readThread(note.id).find(e => e.kind === 'dojo');
  assert.ok(dojoEvent, 'expected a dojo preflight event');
  assert.ok(dojoEvent.pick?.uri, `dojo event should carry a pick: ${JSON.stringify(dojoEvent)}`);
});

test('maxAgents=1 queues the second note until the first finishes', async () => {
  const { store, runner, board } = setup({ maxAgents: 1 });
  const n1 = store.createNote(board.id, { text: 'first' });
  const n2 = store.createNote(board.id, { text: 'second' });
  runner.maybeStart(board.id);
  await until(() => store.getNote(n1.id).status === 'doing');
  assert.equal(store.getNote(n2.id).status, 'inbox');
  await until(() => store.getNote(n2.id).status === 'review', 12000);
  assert.equal(store.getNote(n1.id).status, 'review');
});

test('reply while running queues, then drains through --resume', async () => {
  process.env.FAKE_DELAY = '250';
  try {
    const { store, runner, board } = setup();
    const note = store.createNote(board.id, { text: 'long task' });
    runner.maybeStart(board.id);
    await until(() => store.getNote(note.id).status === 'doing');
    runner.reply(note.id, 'also make it blue');
    const queuedEvent = store.readThread(note.id).find(e => e.kind === 'user_reply');
    assert.equal(queuedEvent.queued, true);
    assert.deepEqual(store.getNote(note.id).queuedReplies, ['also make it blue']);
    await until(() => {
      const t = store.readThread(note.id);
      return store.getNote(note.id).status === 'review'
        && t.some(e => e.kind === 'agent_text' && /Picking the thread back up/.test(e.text));
    }, 15000);
    assert.deepEqual(store.getNote(note.id).queuedReplies, []);
    assert.equal(store.readThread(note.id).filter(e => e.kind === 'result').length, 2);
  } finally {
    delete process.env.FAKE_DELAY;
  }
});

test('reply while idle resumes the same session and re-opens to review', async () => {
  const { store, runner, board } = setup();
  const note = store.createNote(board.id, { text: 'quick task' });
  runner.maybeStart(board.id);
  await until(() => store.getNote(note.id).status === 'review');
  const session = store.getNote(note.id).sessionId;
  store.updateNote(note.id, { status: 'done' });
  runner.reply(note.id, 'one more tweak');
  await until(() => store.getNote(note.id).status === 'doing');
  await until(() => store.getNote(note.id).status === 'review', 12000);
  assert.equal(store.getNote(note.id).sessionId, session);
});

test('failed run goes stuck with an error event; retry recovers', async () => {
  process.env.FAKE_STICK = 'fail';
  try {
    const { store, runner, board } = setup();
    const note = store.createNote(board.id, { text: 'doomed' });
    runner.maybeStart(board.id);
    await until(() => store.getNote(note.id).stuck === true);
    assert.equal(store.getNote(note.id).status, 'doing');
    assert.ok(store.readThread(note.id).some(e => e.kind === 'error'));
    delete process.env.FAKE_STICK;
    runner.retry(note.id);
    await until(() => store.getNote(note.id).status === 'review');
    assert.equal(store.getNote(note.id).stuck, false);
  } finally {
    delete process.env.FAKE_STICK;
  }
});

test('recoverAtBoot marks doing notes stuck', () => {
  const { store, runner, board } = setup();
  const note = store.createNote(board.id, { text: 'zombie' });
  store.updateNote(note.id, { status: 'doing' });
  runner.recoverAtBoot();
  const n = store.getNote(note.id);
  assert.equal(n.stuck, true);
  assert.ok(store.readThread(note.id).some(e => e.kind === 'error' && /restart/i.test(e.text)));
});

test('buildArgs: chill flags', () => {
  const { runner } = setup();
  const board = { autonomy: 'chill', model: null };
  const args = runner.buildArgs(board, 'do the thing', null);
  assert.equal(args[0], '-p');
  assert.equal(args[1], 'do the thing');
  assert.ok(args.includes('--output-format') && args.includes('stream-json') && args.includes('--verbose'));
  assert.ok(args.includes('--permission-mode') && args.includes('acceptEdits'));
  assert.equal(args[args.indexOf('--allowedTools') + 1], CHILL_TOOLS);
  assert.ok(CHILL_TOOLS.includes('Bash(dojo *)'));
  assert.ok(!args.includes('--dangerously-skip-permissions'));
  assert.ok(!args.includes('--model'));
});

test('buildArgs: beast + model + resume flags', () => {
  const { runner } = setup();
  const board = { autonomy: 'beast', model: 'claude-haiku-4-5-20251001' };
  const args = runner.buildArgs(board, 'go', 'sess-9');
  assert.ok(args.includes('--dangerously-skip-permissions'));
  assert.ok(!args.includes('--permission-mode'));
  assert.equal(args[args.indexOf('--model') + 1], 'claude-haiku-4-5-20251001');
  assert.equal(args[args.indexOf('--resume') + 1], 'sess-9');
});
