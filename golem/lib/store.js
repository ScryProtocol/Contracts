// Event-sourced state: every mutation is an event appended to events.jsonl
// and folded into in-memory maps. Boot = replay. subscribe() is the bus that
// feeds SSE. High-volume run deltas never come through here (SSE-only).
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export function newId() {
  return randomBytes(7).toString('base64url');
}

function blankState() {
  return {
    users: new Map(),
    usersByName: new Map(),
    sessions: new Map(),
    workshops: new Map(),
    lanes: new Map(),
    slips: new Map(),
    members: new Map(),
    logs: new Map(),
  };
}

function insertAt(arr, item, index) {
  const i = index === undefined || index === null || index < 0 || index > arr.length
    ? arr.length : index;
  arr.splice(i, 0, item);
}

function remove(arr, item) {
  const i = arr.indexOf(item);
  if (i !== -1) arr.splice(i, 1);
}

function deleteSlip(s, id) {
  const slip = s.slips.get(id);
  if (!slip) return;
  const lane = s.lanes.get(slip.laneId);
  if (lane) remove(lane.slips, id);
  s.slips.delete(id);
  s.logs.delete(id);
}

function deleteLane(s, id) {
  const lane = s.lanes.get(id);
  if (!lane) return;
  for (const slipId of [...lane.slips]) deleteSlip(s, slipId);
  const ws = s.workshops.get(lane.workshopId);
  if (ws) remove(ws.lanes, id);
  s.lanes.delete(id);
}

const reducers = {
  'user.created'(s, e) {
    s.users.set(e.id, { id: e.id, name: e.name, passHash: e.passHash, salt: e.salt, isKeeper: !!e.isKeeper, createdAt: e.ts });
    s.usersByName.set(e.name.toLowerCase(), e.id);
  },
  'session.created'(s, e) {
    s.sessions.set(e.tokenHash, { tokenHash: e.tokenHash, userId: e.userId, expiresAt: e.expiresAt });
  },
  'session.deleted'(s, e) {
    s.sessions.delete(e.tokenHash);
  },
  'workshop.created'(s, e) {
    s.workshops.set(e.id, { id: e.id, name: e.name, open: !!e.open, createdBy: e.createdBy, lanes: [] });
  },
  'workshop.updated'(s, e) {
    const ws = s.workshops.get(e.id);
    if (!ws) return;
    if (e.patch.name !== undefined) ws.name = e.patch.name;
    if (e.patch.open !== undefined) ws.open = !!e.patch.open;
  },
  'workshop.deleted'(s, e) {
    const ws = s.workshops.get(e.id);
    if (!ws) return;
    for (const laneId of [...ws.lanes]) deleteLane(s, laneId);
    for (const key of [...s.members.keys()]) {
      if (key.startsWith(`${e.id}:`)) s.members.delete(key);
    }
    s.workshops.delete(e.id);
  },
  'member.set'(s, e) {
    s.members.set(`${e.workshopId}:${e.userId}`, { workshopId: e.workshopId, userId: e.userId, role: e.role });
  },
  'member.removed'(s, e) {
    s.members.delete(`${e.workshopId}:${e.userId}`);
  },
  'lane.created'(s, e) {
    const ws = s.workshops.get(e.workshopId);
    if (!ws) return;
    s.lanes.set(e.id, { id: e.id, workshopId: e.workshopId, title: e.title, slips: [] });
    insertAt(ws.lanes, e.id, e.index);
  },
  'lane.updated'(s, e) {
    const lane = s.lanes.get(e.id);
    if (!lane) return;
    if (e.patch.title !== undefined) lane.title = e.patch.title;
    if (e.patch.index !== undefined) {
      const ws = s.workshops.get(lane.workshopId);
      if (ws) { remove(ws.lanes, e.id); insertAt(ws.lanes, e.id, e.patch.index); }
    }
  },
  'lane.deleted'(s, e) {
    deleteLane(s, e.id);
  },
  'slip.created'(s, e) {
    const lane = s.lanes.get(e.laneId);
    if (!lane) return;
    s.slips.set(e.id, {
      id: e.id, workshopId: e.workshopId, laneId: e.laneId, text: e.text,
      hue: e.hue ?? 0, authorId: e.authorId, runState: 'idle', runBy: null, artifacts: [],
    });
    lane.slips.push(e.id);
  },
  'slip.updated'(s, e) {
    const slip = s.slips.get(e.id);
    if (!slip) return;
    if (e.patch.text !== undefined) slip.text = e.patch.text;
    if (e.patch.hue !== undefined) slip.hue = e.patch.hue;
  },
  'slip.moved'(s, e) {
    const slip = s.slips.get(e.id);
    const to = s.lanes.get(e.laneId);
    if (!slip || !to) return;
    const from = s.lanes.get(slip.laneId);
    if (from) remove(from.slips, e.id);
    insertAt(to.slips, e.id, e.index);
    slip.laneId = e.laneId;
  },
  'slip.deleted'(s, e) {
    deleteSlip(s, e.id);
  },
  'run.queued'(s, e) {
    const slip = s.slips.get(e.slipId);
    if (!slip) return;
    slip.runState = 'queued';
    slip.runBy = e.by;
  },
  'run.started'(s, e) {
    const slip = s.slips.get(e.slipId);
    if (slip) slip.runState = 'firing';
  },
  'run.finished'(s, e) {
    const slip = s.slips.get(e.slipId);
    if (slip) slip.runState = e.status;
  },
  'artifact.added'(s, e) {
    const slip = s.slips.get(e.slipId);
    if (slip && !slip.artifacts.includes(e.name)) slip.artifacts.push(e.name);
  },
  'log.entry'(s, e) {
    if (!s.logs.has(e.slipId)) s.logs.set(e.slipId, []);
    s.logs.get(e.slipId).push({
      id: e.id, slipId: e.slipId, ts: e.ts, kind: e.kind,
      authorId: e.authorId ?? null, body: e.body,
    });
  },
};

export function createStore(dir) {
  const state = blankState();
  const subscribers = new Set();
  let seq = 0;
  let logPath = null;

  function apply(event) {
    const reducer = reducers[event.type];
    if (reducer) reducer(state, event);
    if (event.seq > seq) seq = event.seq;
  }

  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    logPath = path.join(dir, 'events.jsonl');
    if (fs.existsSync(logPath)) {
      for (const line of fs.readFileSync(logPath, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        let event;
        try { event = JSON.parse(line); } catch { continue; }
        apply(event);
      }
    }
  }

  return {
    state,
    append(type, data) {
      const event = { seq: ++seq, ts: Date.now(), type, ...data };
      apply(event);
      if (logPath) fs.appendFileSync(logPath, JSON.stringify(event) + '\n');
      for (const fn of subscribers) fn(event);
      return event;
    },
    subscribe(fn) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
  };
}
