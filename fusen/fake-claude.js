#!/usr/bin/env node
// Stands in for `claude` in tests and token-free demos: replays a canned
// stream-json conversation and writes one deliverable file into cwd.
// FAKE_DELAY=<ms> paces the stream; FAKE_STICK=fail dies mid-run.
import fs from 'node:fs';

const args = process.argv.slice(2);
const resumeIdx = args.indexOf('--resume');
const resumed = resumeIdx !== -1;
const pIdx = args.indexOf('-p');
const prompt = pIdx !== -1 ? String(args[pIdx + 1] ?? '') : '';
const delay = Number(process.env.FAKE_DELAY || 120);

const out = o => process.stdout.write(JSON.stringify(o) + '\n');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const text = t => out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: t }] } });
const tool = (name, input) => out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name, input }] } });

const sessionId = resumed ? args[resumeIdx + 1] : 'fake-' + Math.random().toString(36).slice(2, 10);

// a 240×160 "sketch" (paper, pencil lines, hanko) so demo threads show inline images
const DEMO_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAPAAAACgCAIAAAC9uXYyAAACwklEQVR42u3bWU6bMQCFUe+nO+hKuuUylKEMzUDCkAECgVBanrsBVAnJTc31sc4C/vvrk99cXp+XEKP4BQga2g16ATHK62YBMcrvzQJiCBpBQ8NBzyGGoAkL+mkOMQSNoEHQsI2gfz3NIIagETS0G/TjDGIImrSgbyCGoBE0CBq2EfTL4w3EKC/ra4ghaAQNggZBg6DpOuiHK4ghaLKC/vlwBTEEjaCh4aAvIYagCQv6/hJiCBpBQ7NBP99Pq/jiRJ9anfxr5aN8KAgaQcPHDno1hRiCJi3oCcQQNIKGZoPerCYQo2zuJhCjbO4uIIagETQIGgQN7w56DDHK5nYMMcrT7RhiCBpBv8Wru+zjhob/E/QIYgiasKCXI4ghaAQNzQb9uBxCDEEjaGg36MUQYgiatKAHEEPQCBoEDdsIer0YQIyyng8gRlnPf0AMQSPot3h19/cjNTc0CJrugz6HGGU9O4cY5WF2DjEEjaCh4aDPIIagCQv65gxiCBpBg6BhG0Hf35xCDEEjaGg36OtTiCFo0oI+gRiCRtAgaNhG0KvrE4hRVlff6dDg86em1NolaEELGkELGkELGkELmq6DvjymQ80FXWmXoAWdFfTd5TEdai3oWrsELWhBI+iGgz6iQ+0FXWeXoAUdFvT0iA41F3SlXYIWtKARdLNB304P6VBrQdfaJWhBCxpBCxpBbyXoySEdai7oSrsELei0oA/oUHtB19klaEELGkE3G/RyckCHWgu61q6yvDigQ80FXWlXWV58o0PtBV1nl6AFLWgELWgELWgE/e6g9+lQe0HX2VWW43061FzQlXaVxXifDrUWdK1dgha0oBG0oBH0doLeo0PtBV1nl6AFHRb0aA9iCBpBQ7NBz0e7EEPQCBraDXq4CzEETVrQOxBD0AgaBA3bCHo23IEYZTbYgRhlNvgKMQRNlD/muf0PNuIVMQAAAABJRU5ErkJggg==';

out({ type: 'system', subtype: 'init', session_id: sessionId, model: 'fake-claude-1', cwd: process.cwd(), tools: ['Bash', 'Write'] });
await sleep(delay);

if (process.env.FAKE_STICK === 'fail') {
  text('uh oh, something is off…');
  process.exit(1);
}

if (resumed) {
  text(`Picking the thread back up: ${prompt.slice(0, 80)}`);
  await sleep(delay);
  out({ type: 'result', subtype: 'success', is_error: false, duration_ms: delay * 2, result: 'Follow-up handled — adjusted per your reply.', session_id: sessionId, total_cost_usd: 0.001 });
} else {
  text(`Working the note: "${prompt.slice(0, 80)}"`);
  await sleep(delay);
  tool('Bash', { command: 'dojo search "how we do this here"' });
  await sleep(delay);
  fs.writeFileSync('fusen-demo.txt', `done by fake agent: ${prompt.slice(0, 120)}\n`);
  tool('Write', { file_path: 'fusen-demo.txt' });
  await sleep(delay);
  fs.writeFileSync('demo-sketch.png', Buffer.from(DEMO_PNG, 'base64'));
  tool('Write', { file_path: 'demo-sketch.png' });
  await sleep(delay);
  text('Wrapping up and double-checking the deliverables.');
  await sleep(delay);
  out({ type: 'result', subtype: 'success', is_error: false, duration_ms: delay * 5, result: 'Note complete. Deliverables: fusen-demo.txt and demo-sketch.png in the board workspace.', session_id: sessionId, total_cost_usd: 0.0042 });
}
