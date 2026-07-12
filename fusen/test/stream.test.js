import test from 'node:test';
import assert from 'node:assert/strict';
import { createStreamParser, toolDetail } from '../stream.js';

const FIXTURE = [
  JSON.stringify({ type: 'system', subtype: 'init', session_id: 'sess-123', model: 'claude-test-1', cwd: '/w', tools: ['Bash'] }),
  JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Let me look around.' }] }, session_id: 'sess-123' }),
  JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [
    { type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'dojo search "write a memo"' } },
    { type: 'text', text: 'Found it.' },
  ] }, session_id: 'sess-123' }),
  JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' }] } }),
  JSON.stringify({ type: 'result', subtype: 'success', is_error: false, duration_ms: 4200, result: 'Memo shipped.', session_id: 'sess-123', total_cost_usd: 0.0421 }),
].join('\n') + '\n';

function collect() {
  const events = [];
  const parser = createStreamParser(e => events.push(e));
  return { events, parser };
}

test('parses a full stream fed as one chunk', () => {
  const { events, parser } = collect();
  parser.feed(FIXTURE);
  parser.end();
  assert.deepEqual(events.map(e => e.type), ['init', 'text', 'tool', 'text', 'result']);
  assert.equal(events[0].sessionId, 'sess-123');
  assert.equal(events[0].model, 'claude-test-1');
  assert.equal(events[1].text, 'Let me look around.');
  assert.equal(events[2].name, 'Bash');
  assert.match(events[2].detail, /dojo search/);
  const result = events.at(-1);
  assert.equal(result.text, 'Memo shipped.');
  assert.equal(result.costUsd, 0.0421);
  assert.equal(result.durationMs, 4200);
  assert.equal(result.isError, false);
});

test('parses across arbitrary chunk boundaries', () => {
  const { events, parser } = collect();
  for (let i = 0; i < FIXTURE.length; i += 7) parser.feed(FIXTURE.slice(i, i + 7));
  parser.end();
  assert.deepEqual(events.map(e => e.type), ['init', 'text', 'tool', 'text', 'result']);
});

test('garbage lines are skipped, stream without result emits no result', () => {
  const { events, parser } = collect();
  parser.feed('not json at all\n{"type":"assistant","message":{"content":[{"type":"text","text":"hi"}]}}\n{"broken\n');
  parser.end();
  assert.deepEqual(events.map(e => e.type), ['text']);
});

test('final unterminated line is parsed on end()', () => {
  const { events, parser } = collect();
  parser.feed('{"type":"result","subtype":"success","is_error":true,"duration_ms":1,"result":"boom","total_cost_usd":0}');
  parser.end();
  assert.equal(events.length, 1);
  assert.equal(events[0].isError, true);
});

test('error_during_execution result counts as error even with is_error false', () => {
  const { events, parser } = collect();
  parser.feed(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: false, duration_ms: 9 }) + '\n');
  parser.end();
  assert.equal(events[0].type, 'result');
  assert.equal(events[0].isError, true);
  assert.equal(events[0].text, '');
});

test('toolDetail compacts common tool inputs', () => {
  assert.equal(toolDetail('Bash', { command: 'ls -la' }), 'ls -la');
  assert.equal(toolDetail('Read', { file_path: '/a/b.js' }), '/a/b.js');
  assert.equal(toolDetail('Grep', { pattern: 'foo.*bar' }), 'foo.*bar');
  assert.equal(toolDetail('WebSearch', { query: 'how to x' }), 'how to x');
  assert.ok(toolDetail('Bash', { command: 'x'.repeat(500) }).length <= 121);
  assert.equal(toolDetail('Mystery', { alpha: 42, beta: 'hello' }), 'hello');
  assert.equal(toolDetail('Mystery', {}), '');
});
