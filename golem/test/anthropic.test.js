import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAnthropicProvider, consumeStream } from '../runner/anthropic.js';

const enc = new TextEncoder();

function sse(events) {
  return events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('');
}

// yields the wire bytes chopped into arbitrary pieces, including mid-frame
async function* chopped(text, size = 7) {
  for (let i = 0; i < text.length; i += size) yield enc.encode(text.slice(i, i + size));
}

const TEXT_STREAM = sse([
  ['message_start', { type: 'message_start', message: { id: 'msg_1', role: 'assistant' } }],
  ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
  ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hello ' } }],
  ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'kiln' } }],
  ['content_block_stop', { type: 'content_block_stop', index: 0 }],
  ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }],
  ['message_stop', { type: 'message_stop' }],
]);

const TOOL_STREAM = sse([
  ['message_start', { type: 'message_start', message: { id: 'msg_2', role: 'assistant' } }],
  ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
  ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Writing…' } }],
  ['content_block_stop', { type: 'content_block_stop', index: 0 }],
  ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_9', name: 'write_file', input: {} } }],
  ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"path":"a.t' } }],
  ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: 'xt","content":"hi"}' } }],
  ['content_block_stop', { type: 'content_block_stop', index: 1 }],
  ['message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 9 } }],
  ['message_stop', { type: 'message_stop' }],
]);

test('consumeStream assembles text and stop reason across chopped frames', async () => {
  const deltas = [];
  const out = await consumeStream(chopped(TEXT_STREAM), c => deltas.push(c));
  assert.equal(out.text, 'Hello kiln');
  assert.deepEqual(out.toolUses, []);
  assert.equal(out.stopReason, 'end_turn');
  assert.deepEqual(deltas, ['Hello ', 'kiln']);
});

test('consumeStream parses tool_use with split input_json_delta', async () => {
  const out = await consumeStream(chopped(TOOL_STREAM, 5));
  assert.equal(out.text, 'Writing…');
  assert.equal(out.stopReason, 'tool_use');
  assert.deepEqual(out.toolUses, [
    { id: 'toolu_9', name: 'write_file', input: { path: 'a.txt', content: 'hi' } },
  ]);
});

test('consumeStream ignores unknown event types and blank lines', async () => {
  const noisy = 'event: ping\ndata: {"type":"ping"}\n\n' + TEXT_STREAM +
    'event: mystery\ndata: {"type":"mystery","x":1}\n\n';
  const out = await consumeStream(chopped(noisy, 11));
  assert.equal(out.text, 'Hello kiln');
  assert.equal(out.stopReason, 'end_turn');
});

test('step() posts the right request and returns parsed result', async () => {
  let captured;
  const fetchImpl = async (url, opts) => {
    captured = { url, opts };
    return {
      ok: true, status: 200,
      body: chopped(TOOL_STREAM),
    };
  };
  const provider = createAnthropicProvider({ apiKey: 'sk-test', model: 'claude-sonnet-5', fetchImpl });
  const tools = [{ name: 'write_file', description: 'd', input_schema: { type: 'object', properties: {} } }];
  const messages = [{ role: 'user', content: 'do it' }];
  const out = await provider.step({ system: 'sys', messages, tools });

  assert.equal(captured.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(captured.opts.method, 'POST');
  assert.equal(captured.opts.headers['x-api-key'], 'sk-test');
  assert.equal(captured.opts.headers['anthropic-version'], '2023-06-01');
  const body = JSON.parse(captured.opts.body);
  assert.equal(body.model, 'claude-sonnet-5');
  assert.equal(body.stream, true);
  assert.equal(body.system, 'sys');
  assert.deepEqual(body.messages, messages);
  assert.equal(body.tools.length, 1);
  assert.ok(body.max_tokens >= 1024);

  assert.equal(out.stopReason, 'tool_use');
  assert.equal(out.toolUses[0].name, 'write_file');
});

test('step() throws with status and body excerpt on non-2xx', async () => {
  const fetchImpl = async () => ({
    ok: false, status: 429,
    text: async () => '{"error":{"message":"rate limited"}}',
  });
  const provider = createAnthropicProvider({ apiKey: 'k', fetchImpl });
  await assert.rejects(
    () => provider.step({ system: '', messages: [{ role: 'user', content: 'x' }], tools: [] }),
    /anthropic 429.*rate limited/s,
  );
});
