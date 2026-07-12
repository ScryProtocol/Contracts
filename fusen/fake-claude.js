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
  text('Wrapping up and double-checking the deliverable.');
  await sleep(delay);
  out({ type: 'result', subtype: 'success', is_error: false, duration_ms: delay * 5, result: 'Note complete. Deliverable: fusen-demo.txt in the board workspace.', session_id: sessionId, total_cost_usd: 0.0042 });
}
