import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const COLORS = ['butter', 'blush', 'mint', 'sky', 'lilac'];
export const INKS = ['shu', 'ai', 'matsu', 'kaki', 'fuji', 'sumi'];
export const ROLES = ['owner', 'editor', 'viewer'];
export const BUILTIN_STATUSES = ['inbox', 'doing', 'review', 'done'];

/* Where a note may sit on this board: the four agent lanes (desk boards only)
   plus the board's own hand columns. */
export const statusesOf = board => [
  ...(board?.kind === 'paper' ? [] : BUILTIN_STATUSES),
  ...(board?.columns ?? []).map(c => c.id),
];

/* What userId may do on board: explicit membership wins; open boards make
   everyone an editor; invite boards are invisible to non-members (null). */
export const roleOf = (board, userId) =>
  board?.members?.[userId] ?? (board?.access === 'open' && userId ? 'editor' : null);

/* A user as everyone else may see them — never leaks pinHash. */
export const publicUser = u => u && ({
  id: u.id, name: u.name, mark: u.mark, ink: u.ink, hasPin: !!u.pinHash, createdAt: u.createdAt,
});

const id = () => crypto.randomBytes(5).toString('hex');

export function createStore(dataDir) {
  const boardsFile = path.join(dataDir, 'boards.json');
  const threadsDir = path.join(dataDir, 'threads');
  const attachmentsDir = path.join(dataDir, 'attachments');
  fs.mkdirSync(threadsDir, { recursive: true });
  fs.mkdirSync(attachmentsDir, { recursive: true });

  const state = { boards: [], notes: [], users: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(boardsFile, 'utf8'));
    state.boards = raw.boards ?? [];
    state.notes = raw.notes ?? [];
    state.users = raw.users ?? [];
  } catch {
    // fresh store
  }
  for (const b of state.boards) { // pre-v2 desks: open, unowned, agent lanes only
    b.access ??= 'open';
    b.members ??= {};
    b.columns ??= [];
    b.kind ??= 'desk';
  }
  for (const n of state.notes) {
    n.createdBy ??= null;
    n.stampedBy ??= null;
    n.model ??= null;
    n.modelUsed ??= null;
    n.attachments ??= [];
    n.checklist ??= [];
    n.rev ??= 0;
  }

  const listeners = new Set();
  const emit = (type, data) => {
    for (const fn of listeners) {
      try { fn({ type, data }); } catch { /* listener errors never break the store */ }
    }
  };

  function save() {
    const tmp = boardsFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(
      { boards: state.boards, notes: state.notes, users: state.users }, null, 2));
    fs.renameSync(tmp, boardsFile);
  }

  const threadFile = noteId => path.join(threadsDir, `${noteId}.jsonl`);
  const noteAttDir = noteId => path.join(attachmentsDir, noteId);

  return {
    state,
    save,
    on: fn => listeners.add(fn),
    off: fn => listeners.delete(fn),

    getBoard: bid => state.boards.find(b => b.id === bid),
    getNote: nid => state.notes.find(n => n.id === nid),
    getUser: uid => state.users.find(u => u.id === uid),

    createUser({ name, mark, ink, pinHash = null }) {
      const user = {
        id: id(),
        name,
        mark: mark || [...name][0].toUpperCase(),
        ink: INKS.includes(ink) ? ink : INKS[state.users.length % INKS.length],
        pinHash,
        createdAt: Date.now(),
      };
      state.users.push(user);
      save();
      emit('user', publicUser(user));
      return user;
    },

    createBoard({ name, dojoRoot = null, autonomy = 'chill', model = null, autoStart = true,
                  maxAgents = 2, access = 'open', ownerId = null, kind = 'desk' }) {
      const board = {
        id: id(), name, dojoRoot, autonomy, model, autoStart, maxAgents,
        kind: kind === 'paper' ? 'paper' : 'desk',
        columns: [],
        access: access === 'invite' ? 'invite' : 'open',
        members: ownerId ? { [ownerId]: 'owner' } : {},
        createdAt: Date.now(),
      };
      if (board.kind === 'paper') { // paper desks start usable: three plain lists
        board.columns = ['todo', 'doing', 'done'].map(name => ({ id: id(), name }));
      }
      state.boards.push(board);
      save();
      emit('board', board);
      return board;
    },

    updateBoard(bid, patch) {
      const board = state.boards.find(b => b.id === bid);
      if (!board) return null;
      Object.assign(board, patch, { id: board.id, kind: board.kind });
      save();
      emit('board', board);
      return board;
    },

    addColumn(bid, name) {
      const board = state.boards.find(b => b.id === bid);
      if (!board) return null;
      const column = { id: id(), name };
      board.columns.push(column);
      save();
      emit('board', board);
      return column;
    },

    renameColumn(bid, cid, name) {
      const board = state.boards.find(b => b.id === bid);
      const column = board?.columns.find(c => c.id === cid);
      if (!column) return null;
      column.name = name;
      save();
      emit('board', board);
      return column;
    },

    /* Deleting a column never silently moves notes (a move into inbox would
       start agents) — callers surface these refusals to the user. */
    deleteColumn(bid, cid) {
      const board = state.boards.find(b => b.id === bid);
      const i = board?.columns.findIndex(c => c.id === cid) ?? -1;
      if (!board || i === -1) return { error: 'not-found' };
      if (state.notes.some(n => n.boardId === bid && n.status === cid)) return { error: 'not-empty' };
      if (board.kind === 'paper' && board.columns.length === 1) return { error: 'last-column' };
      board.columns.splice(i, 1);
      save();
      emit('board', board);
      return { ok: true };
    },

    createNote(boardId, { text, color, createdBy = null, model = null }) {
      const board = state.boards.find(b => b.id === boardId);
      const siblings = state.notes.filter(n => n.boardId === boardId);
      const note = {
        id: id(),
        boardId,
        text,
        color: COLORS.includes(color) ? color : COLORS[siblings.length % COLORS.length],
        status: board?.kind === 'paper' ? board.columns[0]?.id ?? 'inbox' : 'inbox',
        stuck: false,
        rev: 0, // bumped on every change so clients can drop stale frames
        order: siblings.reduce((m, n) => Math.max(m, n.order), 0) + 1,
        createdAt: Date.now(),
        createdBy,
        stampedBy: null,
        startedAt: null,
        endedAt: null,
        sessionId: null,
        model,
        modelUsed: null,
        attachments: [],
        checklist: [],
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
      Object.assign(note, patch, { id: note.id, boardId: note.boardId, rev: (note.rev ?? 0) + 1 });
      save();
      emit('note', note);
      return note;
    },

    deleteNote(nid) {
      const i = state.notes.findIndex(n => n.id === nid);
      if (i === -1) return false;
      const [note] = state.notes.splice(i, 1);
      fs.rmSync(threadFile(nid), { force: true });
      fs.rmSync(noteAttDir(nid), { recursive: true, force: true });
      save();
      emit('note.deleted', { id: nid, boardId: note.boardId });
      return true;
    },

    addAttachment(noteId, { name, type, buffer }) {
      const note = state.notes.find(n => n.id === noteId);
      if (!note) return null;
      const att = { id: id(), name, type, size: buffer.length, createdAt: Date.now() };
      fs.mkdirSync(noteAttDir(noteId), { recursive: true });
      fs.writeFileSync(path.join(noteAttDir(noteId), att.id), buffer);
      note.attachments.push(att);
      note.rev = (note.rev ?? 0) + 1;
      save();
      emit('note', note);
      return att;
    },

    removeAttachment(noteId, attId) {
      const note = state.notes.find(n => n.id === noteId);
      const i = note?.attachments.findIndex(a => a.id === attId) ?? -1;
      if (!note || i === -1) return false;
      note.attachments.splice(i, 1);
      note.rev = (note.rev ?? 0) + 1;
      fs.rmSync(path.join(noteAttDir(noteId), attId), { force: true });
      save();
      emit('note', note);
      return true;
    },

    attachmentPath(noteId, attId) {
      const note = state.notes.find(n => n.id === noteId);
      if (!note?.attachments.some(a => a.id === attId)) return null;
      return path.join(noteAttDir(noteId), attId);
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
