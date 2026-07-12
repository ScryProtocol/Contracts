const MAX_DETAIL = 120;

const squash = s => String(s).replace(/\s+/g, ' ').trim();
const clip = s => (s.length > MAX_DETAIL ? s.slice(0, MAX_DETAIL) + '…' : s);

export function toolDetail(name, input = {}) {
  const preferred = {
    Bash: 'command',
    Read: 'file_path', Edit: 'file_path', Write: 'file_path', NotebookEdit: 'notebook_path',
    Glob: 'pattern', Grep: 'pattern',
    WebFetch: 'url', WebSearch: 'query',
    Task: 'description', Agent: 'description', Skill: 'skill',
  }[name];
  let value = preferred ? input[preferred] : undefined;
  if (value === undefined) value = Object.values(input).find(v => typeof v === 'string');
  return value === undefined ? '' : clip(squash(value));
}

// Parses claude --output-format stream-json (NDJSON) into normalized events:
//   {type:'init', sessionId, model}
//   {type:'text', text}
//   {type:'tool', name, detail}
//   {type:'result', text, costUsd, durationMs, isError}
export function createStreamParser(onEvent) {
  let buffer = '';

  function handleLine(line) {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'system' && msg.subtype === 'init') {
      onEvent({ type: 'init', sessionId: msg.session_id ?? null, model: msg.model ?? null });
      return;
    }
    if (msg.type === 'assistant') {
      for (const block of msg.message?.content ?? []) {
        if (block.type === 'text' && block.text?.trim()) {
          onEvent({ type: 'text', text: block.text });
        } else if (block.type === 'tool_use') {
          onEvent({ type: 'tool', name: block.name ?? 'tool', detail: toolDetail(block.name, block.input) });
        }
      }
      return;
    }
    if (msg.type === 'result') {
      onEvent({
        type: 'result',
        text: typeof msg.result === 'string' ? msg.result : '',
        costUsd: msg.total_cost_usd ?? null,
        durationMs: msg.duration_ms ?? null,
        isError: Boolean(msg.is_error) || (msg.subtype != null && msg.subtype !== 'success'),
      });
    }
  }

  return {
    feed(chunk) {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        handleLine(line);
      }
    },
    end() {
      handleLine(buffer);
      buffer = '';
    },
  };
}
