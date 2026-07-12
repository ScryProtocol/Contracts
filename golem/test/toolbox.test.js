import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createToolbox, artifactPath } from '../runner/toolbox.js';

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'golem-toolbox-'));
}

test('tool definitions are anthropic-shaped', () => {
  const tb = createToolbox(tmp(), 'slip1');
  const names = tb.defs.map(d => d.name);
  assert.deepEqual(names, ['write_file', 'read_file', 'list_files']);
  for (const d of tb.defs) {
    assert.ok(d.description.length > 10);
    assert.equal(d.input_schema.type, 'object');
  }
});

test('write → read → list round-trip', async () => {
  const root = tmp();
  const tb = createToolbox(root, 'slip1');
  const wrote = await tb.exec('write_file', { path: 'notes.txt', content: 'kiln day' });
  assert.match(wrote, /wrote notes\.txt \(8 bytes\)/);
  assert.equal(fs.readFileSync(path.join(root, 'slip1', 'notes.txt'), 'utf8'), 'kiln day');
  assert.equal(await tb.exec('read_file', { path: 'notes.txt' }), 'kiln day');
  assert.match(await tb.exec('list_files', {}), /notes\.txt/);
  // nested paths ok
  await tb.exec('write_file', { path: 'sub/dir/deep.md', content: 'x' });
  assert.equal(await tb.exec('read_file', { path: 'sub/dir/deep.md' }), 'x');
});

test('list is (empty) when nothing written; read of missing file throws', async () => {
  const tb = createToolbox(tmp(), 'slipX');
  assert.equal(await tb.exec('list_files', {}), '(empty)');
  await assert.rejects(() => tb.exec('read_file', { path: 'nope.txt' }), /no such file/);
});

test('jail: traversal and absolute paths are refused', async () => {
  const tb = createToolbox(tmp(), 'slip1');
  for (const bad of ['../escape.txt', '/etc/passwd', 'a/../../x', '..', 'a/b/../../../c', 'nul\0l']) {
    await assert.rejects(
      () => tb.exec('write_file', { path: bad, content: 'x' }),
      /outside the workshop/,
      `should refuse: ${bad}`,
    );
  }
  await assert.rejects(() => tb.exec('read_file', { path: '../../etc/hosts' }), /outside the workshop/);
});

test('limits: file size and file count', async () => {
  const root = tmp();
  const tb = createToolbox(root, 'slip1');
  await assert.rejects(
    () => tb.exec('write_file', { path: 'big.txt', content: 'x'.repeat(1024 * 1024 + 1) }),
    /too large/,
  );
  for (let i = 0; i < 20; i++) await tb.exec('write_file', { path: `f${i}.txt`, content: 'ok' });
  await assert.rejects(() => tb.exec('write_file', { path: 'f20.txt', content: 'no' }), /too many/);
  // overwriting an existing file is still allowed at the cap
  await tb.exec('write_file', { path: 'f0.txt', content: 'rewrite' });
});

test('unknown tool throws', async () => {
  const tb = createToolbox(tmp(), 'slip1');
  await assert.rejects(() => tb.exec('rm_rf', {}), /unknown tool/);
});

test('artifactPath guards downloads', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'slip1'), { recursive: true });
  fs.writeFileSync(path.join(root, 'slip1', 'ok.txt'), 'y');
  assert.equal(artifactPath(root, 'slip1', 'ok.txt'), path.join(root, 'slip1', 'ok.txt'));
  assert.equal(artifactPath(root, 'slip1', '../slip2/steal.txt'), null);
  assert.equal(artifactPath(root, 'slip1', '/abs.txt'), null);
  assert.equal(artifactPath(root, '../slip1', 'ok.txt'), null);
});
