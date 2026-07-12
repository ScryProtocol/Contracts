// The offline golem: same step() contract as the anthropic provider, fully
// deterministic. Two steps — write notes.txt, then a summary. A slip whose
// text contains 'crack!' fails on purpose (for demos and tests).

export function createMockProvider() {
  return {
    async step({ messages, onDelta }) {
      const slipText = String(messages[0]?.content ?? '');
      if (slipText.includes('crack!')) throw new Error('the clay cracked');

      const hasToolResult = messages.some(m =>
        Array.isArray(m.content) && m.content.some(b => b.type === 'tool_result'));

      if (!hasToolResult) {
        for (const chunk of ['Kneading', ' the clay', '…']) onDelta?.(chunk);
        return {
          text: 'Kneading the clay…',
          toolUses: [{
            id: 'toolu_mock_1',
            name: 'write_file',
            input: { path: 'notes.txt', content: `slip: ${slipText}` },
          }],
          stopReason: 'tool_use',
        };
      }

      const whispers = [];
      for (const m of messages) {
        if (m.role !== 'user') continue;
        const blocks = Array.isArray(m.content)
          ? m.content
          : [{ type: 'text', text: String(m.content) }];
        for (const b of blocks) {
          if (b.type === 'text' && typeof b.text === 'string' && b.text.startsWith('whisper: ')) {
            whispers.push(b.text.slice('whisper: '.length));
          }
        }
      }

      let text = `Done. ${slipText.slice(0, 80)}`;
      if (whispers.length) text += ` — heeding the whisper: ${whispers.at(-1)}`;
      onDelta?.(text);
      return { text, toolUses: [], stopReason: 'end_turn' };
    },
  };
}
