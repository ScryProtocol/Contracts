import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const COLORS = ['butter', 'blush', 'mint', 'sky', 'lilac'];

const id = () => crypto.randomBytes(5).toString('hex');

export function createStore(dataDir) {
  const boardsFile = path.join(dataDir, 'boards.json');
  const threadsDir = path.join(dataDir, 'threads');
  fs.mkdirSync(threadsDir, { recursive: true });

  const state = { boards: [], notes: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(boardsFile, 'utf8'));
    state.boards = raw.boards ?? [];
    state.notes = raw.notes ?? [];
  } catch {
    // fresh store
  }

  const listeners = new Set();
  const emit = (type, data) => {
    for (const fn of listeners) {
      try { fn({ type, data }); } catch { /* listener errors never break the store */ }
    }
  };

  function save() {
    const tmp = boardsFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ boards: state.boards, notes: state.notes }, null, 2));
    fs.renameSync(tmp, boardsFile);
  }

  const threadFile = noteId => path.join(threadsDir, `${noteId}.jsonl`);

  return {
    state,
    save,
    on: fn => listeners.add(fn),
    off: fn => listeners.delete(fn),

    getBoard: bid => state.boards.find(b => b.id === bid),
    getNote: nid => state.notes.find(n => n.id === nid),

    createBoard({ name, dojoRoot = null, autonomy = 'chill', model = null, autoStart = true, maxAgents = 2 }) {
      const board = { id: id(), name, dojoRoot, autonomy, model, autoStart, maxAgents, createdAt: Date.now() };
      state.boards.push(board);
      save();
      emit('board', board);
      return board;
    },

    updateBoard(bid, patch) {
      const board = state.boards.find(b => b.id === bid);
      if (!board) return null;
      Object.assign(board, patch, { id: board.id });
      save();
      emit('board', board);
      return board;
    },

    createNote(boardId, { text, color }) {
      const siblings = state.notes.filter(n => n.boardId === boardId);
      const note = {
        id: id(),
        boardId,
        text,
        color: COLORS.includes(color) ? color : COLORS[siblings.length % COLORS.length],
        status: 'inbox',
        stuck: false,
        order: siblings.reduce((m, n) => Math.max(m, n.order), 0) + 1,
        createdAt: Date.now(),
        startedAt: null,
        endedAt: null,
        sessionId: null,
        costUsd: null,
        durationMs: null,
        queuedReplies: [],
      };
      state.notes.push(note);
      save();
      emit('note', note);
      return note;
    },

    updateNote(nid, patch) {
      const note = state.notes.find(n => n.id === nid);
      if (!note) return null;
      Object.assign(note, patch, { id: note.id, boardId: note.boardId });
      save();
      emit('note', note);
      return note;
    },

    deleteNote(nid) {
      const i = state.notes.findIndex(n => n.id === nid);
      if (i === -1) return false;
      const [note] = state.notes.splice(i, 1);
      fs.rmSync(threadFile(nid), { force: true });
      save();
      emit('note.deleted', { id: nid, boardId: note.boardId });
      return true;
    },

    appendEvent(noteId, payload) {
      const event = { id: id(), noteId, ts: Date.now(), ...payload };
      fs.appendFileSync(threadFile(noteId), JSON.stringify(event) + '\n');
      emit('event', event);
      return event;
    },

    readThread(noteId) {
      let raw;
      try {
        raw = fs.readFileSync(threadFile(noteId), 'utf8');
      } catch {
        return [];
      }
      const events = [];
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        try { events.push(JSON.parse(line)); } catch { /* skip torn line */ }
      }
      return events;
    },
  };
}
