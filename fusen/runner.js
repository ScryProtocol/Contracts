import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStreamParser } from './stream.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const CHILL_TOOLS = 'Read Edit Write Glob Grep WebFetch WebSearch TodoWrite Bash(dojo *)';
const PREFLIGHT_MS = 8000;
const STDERR_TAIL = 2000;

/* The agent's standing orders, appended as a system prompt. Module-scope and
   pure so tests can read exactly what a note's worker was told. */
export function briefing(board, note, dojoInfo, attachmentPaths = []) {
  const lines = [
    `You are a fusen agent working a sticky note on the board "${board.name}".`,
    'The note is your task. Your working directory is the board workspace — put deliverable files there unless the note names another location.',
    'When the note is truly done, finish with a short plain-language summary of what you did and where it landed.',
  ];
  if (attachmentPaths.length) {
    lines.push(
      `The note has ${attachmentPaths.length} pinned image${attachmentPaths.length > 1 ? 's' : ''} — open each with the Read tool so you actually see it before working:`,
      ...attachmentPaths.map(p => `- ${p}`),
    );
  }
  if (board.dojoRoot) {
    lines.push(
      'This company keeps its knowledge in a dojo. The `dojo` CLI is available and DOJO_HOME already points at the company graph.',
      'Before guessing at how this company does anything, run: dojo search "<what you are about to do>", then dojo learn <uri> for the winner.',
      'If you find knowledge wrong or thin, leave the graph better: dojo capture <uri> "<fix>" --correction.',
    );
    if (dojoInfo?.pick?.uri) {
      const alts = (dojoInfo.alternatives ?? [])
        .map(a => a.uri).filter(u => u !== dojoInfo.pick.uri).slice(0, 3);
      lines.push(`A preflight consult for this note picked ${dojoInfo.pick.uri}${alts.length ? ` (alternatives: ${alts.join(', ')})` : ''} — start with dojo learn ${dojoInfo.pick.uri}.`);
    }
  }
  return lines.join('\n');
}

export function createRunner(store, { globalMax = 4, fake = false, claudeBin = 'claude', dojoBin = 'dojo', fusenRoot = HERE } = {}) {
  const running = new Map(); // noteId -> child process

  const byBoard = boardId =>
    [...running.keys()].filter(id => store.getNote(id)?.boardId === boardId).length;

  const setStatus = (noteId, status, extra = {}) => {
    store.updateNote(noteId, { status, ...extra });
    store.appendEvent(noteId, { kind: 'status', status });
  };

  function buildArgs(board, prompt, sessionId, model = board.model) {
    const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose'];
    if (sessionId) args.push('--resume', sessionId);
    if (model) args.push('--model', model);
    if (board.autonomy === 'beast') {
      args.push('--dangerously-skip-permissions');
    } else {
      args.push('--permission-mode', 'acceptEdits', '--allowedTools', CHILL_TOOLS);
    }
    return args;
  }

  function dojoPlan(dojoRoot, text) {
    return new Promise(resolve => {
      let child;
      try {
        child = spawn(dojoBin, ['plan', text, '--json'], {
          env: { ...process.env, DOJO_HOME: dojoRoot },
          stdio: ['ignore', 'pipe', 'ignore'],
        });
      } catch {
        return resolve(null);
      }
      let out = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(null); }, PREFLIGHT_MS);
      child.stdout.on('data', d => { out += d; });
      child.on('error', () => { clearTimeout(timer); resolve(null); });
      child.on('close', () => {
        clearTimeout(timer);
        try { resolve(JSON.parse(out)); } catch { resolve(null); }
      });
    });
  }

  function touchedFiles(dir, since) {
    const out = [];
    const walk = (d, depth) => {
      if (depth > 3 || out.length >= 20) return;
      let entries;
      try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const ent of entries) {
        if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
        const p = path.join(d, ent.name);
        try {
          if (ent.isDirectory()) walk(p, depth + 1);
          else if (fs.statSync(p).mtimeMs >= since) out.push(path.relative(dir, p));
        } catch { /* raced */ }
      }
    };
    walk(dir, 0);
    return out.slice(0, 20);
  }

  function priorUserNotes(noteId) {
    return store.readThread(noteId)
      .filter(e => e.kind === 'user_reply')
      .map(e => e.text);
  }

  function spawnAgent(note, board, prompt, sessionId, dojoInfo) {
    const workspace = path.join(fusenRoot, 'workspaces', board.id);
    fs.mkdirSync(workspace, { recursive: true });

    const attachmentPaths = (note.attachments ?? [])
      .map(a => store.attachmentPath(note.id, a.id)).filter(Boolean);
    const args = buildArgs(board, prompt, sessionId, note.model ?? board.model);
    args.push('--append-system-prompt', briefing(board, note, dojoInfo, attachmentPaths));

    const env = { ...process.env, FORCE_COLOR: '0' };
    if (board.dojoRoot) env.DOJO_HOME = board.dojoRoot;

    const [bin, argv] = fake
      ? [process.execPath, [path.join(HERE, 'fake-claude.js'), ...args]]
      : [claudeBin, args];

    let child;
    try {
      child = spawn(bin, argv, { cwd: workspace, env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      store.appendEvent(note.id, { kind: 'error', text: `could not launch agent: ${err.message}` });
      store.updateNote(note.id, { stuck: true });
      return;
    }
    running.set(note.id, child);

    let stderrTail = '';
    let result = null;
    const startedAt = Date.now();

    const parser = createStreamParser(ev => {
      if (ev.type === 'init') {
        store.updateNote(note.id, {
          sessionId: ev.sessionId ?? note.sessionId,
          modelUsed: ev.model ?? note.modelUsed,
        });
      } else if (ev.type === 'text') {
        store.appendEvent(note.id, { kind: 'agent_text', text: ev.text });
      } else if (ev.type === 'tool') {
        store.appendEvent(note.id, { kind: 'tool', name: ev.name, detail: ev.detail });
      } else if (ev.type === 'result') {
        result = ev;
        store.appendEvent(note.id, {
          kind: 'result', text: ev.text, costUsd: ev.costUsd, durationMs: ev.durationMs, isError: ev.isError,
        });
      }
    });

    child.stdout.on('data', d => parser.feed(d.toString()));
    child.stderr.on('data', d => { stderrTail = (stderrTail + d.toString()).slice(-STDERR_TAIL); });
    child.on('error', err => { stderrTail = (stderrTail + `\nspawn error: ${err.message}`).slice(-STDERR_TAIL); });

    child.on('close', code => {
      parser.end();
      running.delete(note.id);
      const current = store.getNote(note.id);
      if (!current) return; // note deleted mid-run

      const touched = touchedFiles(workspace, startedAt - 1000);
      if (touched.length) store.appendEvent(note.id, { kind: 'files', touched });

      if (code === 0 && result && !result.isError) {
        setStatus(note.id, 'review', {
          stuck: false,
          endedAt: Date.now(),
          costUsd: (current.costUsd ?? 0) + (result.costUsd ?? 0),
          durationMs: (current.durationMs ?? 0) + (result.durationMs ?? 0),
        });
      } else {
        store.appendEvent(note.id, {
          kind: 'error',
          text: `agent exited (code ${code}${result?.isError ? ', result error' : ''})${stderrTail ? `\n${stderrTail.trim()}` : ''}`,
        });
        store.updateNote(note.id, { stuck: true, endedAt: Date.now() });
      }

      drainReplies(note.id);
      maybeStart(board.id);
    });
  }

  async function launch(note, board, prompt, sessionId) {
    let dojoInfo = null;
    if (board.dojoRoot && !sessionId) {
      dojoInfo = await dojoPlan(board.dojoRoot, note.text);
      if (store.getNote(note.id) == null) return; // deleted during preflight
      if (dojoInfo?.pick) {
        store.appendEvent(note.id, {
          kind: 'dojo', pick: dojoInfo.pick, action: dojoInfo.action ?? null,
          alternatives: (dojoInfo.alternatives ?? []).slice(0, 4),
        });
      } else {
        store.appendEvent(note.id, { kind: 'system', text: 'dojo consult skipped (dojo unavailable or no plan)' });
      }
    }
    spawnAgent(note, board, prompt, sessionId, dojoInfo);
  }

  function drainReplies(noteId) {
    const note = store.getNote(noteId);
    if (!note || running.has(noteId) || !note.queuedReplies?.length) return;
    const joined = note.queuedReplies.join('\n\n');
    store.updateNote(noteId, { queuedReplies: [] });
    resume(noteId, joined);
  }

  function resume(noteId, text) {
    const note = store.getNote(noteId);
    const board = note && store.getBoard(note.boardId);
    if (!note || !board || !note.sessionId) return;
    setStatus(noteId, 'doing', { stuck: false });
    launch(note, board, text, note.sessionId);
  }

  function start(noteId) {
    const note = store.getNote(noteId);
    const board = note && store.getBoard(note.boardId);
    if (!note || !board || running.has(noteId)) return false;
    if (byBoard(board.id) >= board.maxAgents || running.size >= globalMax) return false;

    const extras = priorUserNotes(noteId);
    const prompt = extras.length
      ? `${note.text}\n\nAdditional notes from the user:\n${extras.map(t => `- ${t}`).join('\n')}`
      : note.text;

    setStatus(noteId, 'doing', { stuck: false, startedAt: Date.now(), endedAt: null });
    launch(note, board, prompt, null);
    return true;
  }

  function maybeStart(boardId) {
    const board = store.getBoard(boardId);
    if (!board || !board.autoStart) return;
    const queue = store.state.notes
      .filter(n => n.boardId === boardId && n.status === 'inbox')
      .sort((a, b) => a.order - b.order);
    for (const note of queue) {
      if (!start(note.id)) break;
    }
  }

  return {
    running,
    buildArgs,
    start,
    maybeStart,

    reply(noteId, text, by = null) {
      const note = store.getNote(noteId);
      if (!note) return false;
      const queued = running.has(noteId);
      store.appendEvent(noteId, { kind: 'user_reply', text, queued, by });
      if (queued) {
        store.updateNote(noteId, { queuedReplies: [...(note.queuedReplies ?? []), text] });
      } else if (note.sessionId) {
        resume(noteId, text);
      }
      // never ran: the reply is recorded and folded into the first run's prompt
      return true;
    },

    retry(noteId) {
      const note = store.getNote(noteId);
      if (!note || running.has(noteId) || !note.stuck) return false;
      store.appendEvent(noteId, { kind: 'system', text: 'retrying with a fresh session' });
      store.updateNote(noteId, { status: 'inbox', stuck: false, sessionId: null });
      return start(noteId);
    },

    recoverAtBoot() {
      for (const note of store.state.notes) {
        if (note.status === 'doing' && !running.has(note.id)) {
          store.appendEvent(note.id, { kind: 'error', text: 'server restarted mid-run — hit retry to relaunch' });
          store.updateNote(note.id, { stuck: true });
        }
      }
    },
  };
}
