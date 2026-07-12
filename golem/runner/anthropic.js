// The real golem: one streaming call to the Anthropic Messages API per step.
// No SDK — a raw fetch and a tolerant SSE parser (unknown events ignored).
const API_URL = 'https://api.anthropic.com/v1/messages';
const REQUEST_TIMEOUT_MS = 120_000;

export async function consumeStream(body, onDelta) {
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let stopReason = 'end_turn';
  const open = new Map();   // index → {type, id, name, json}
  const toolUses = [];

  function handle(data) {
    let ev;
    try { ev = JSON.parse(data); } catch { return; }
    switch (ev.type) {
      case 'content_block_start': {
        const block = ev.content_block ?? {};
        if (block.type === 'tool_use') {
          open.set(ev.index, { type: 'tool_use', id: block.id, name: block.name, json: '' });
        } else {
          open.set(ev.index, { type: block.type ?? 'text' });
        }
        break;
      }
      case 'content_block_delta': {
        const delta = ev.delta ?? {};
        if (delta.type === 'text_delta') {
          text += delta.text;
          onDelta?.(delta.text);
        } else if (delta.type === 'input_json_delta') {
          const block = open.get(ev.index);
          if (block?.type === 'tool_use') block.json += delta.partial_json;
        }
        break;
      }
      case 'content_block_stop': {
        const block = open.get(ev.index);
        if (block?.type === 'tool_use') {
          let input = {};
          try { input = JSON.parse(block.json || '{}'); } catch { /* leave {} */ }
          toolUses.push({ id: block.id, name: block.name, input });
        }
        open.delete(ev.index);
        break;
      }
      case 'message_delta':
        if (ev.delta?.stop_reason) stopReason = ev.delta.stop_reason;
        break;
      default:
        break; // message_start, message_stop, ping, unknown — ignore
    }
  }

  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let cut;
    while ((cut = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      for (const line of frame.split('\n')) {
        if (line.startsWith('data:')) handle(line.slice(5).trim());
      }
    }
  }

  return { text, toolUses, stopReason };
}

export function createAnthropicProvider({
  apiKey,
  model = 'claude-sonnet-5',
  fetchImpl = fetch,
  maxTokens = 8192,
} = {}) {
  return {
    async step({ system, messages, tools, signal, onDelta }) {
      const signals = [AbortSignal.timeout(REQUEST_TIMEOUT_MS)];
      if (signal) signals.push(signal);
      const res = await fetchImpl(API_URL, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          stream: true,
          system,
          messages,
          tools,
        }),
        signal: AbortSignal.any(signals),
      });
      if (!res.ok) {
        const detail = (await res.text().catch(() => '')).slice(0, 400);
        throw new Error(`anthropic ${res.status}: ${detail}`);
      }
      return consumeStream(res.body, onDelta);
    },
  };
}
