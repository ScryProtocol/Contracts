import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server.js';
import { createMockProvider } from '../runner/mock.js';

function slowMock(ms) {
  const inner = createMockProvider();
  return {
    async step(args) {
      await new Promise(r => setTimeout(r, ms));
      return inner.step(args);
    },
  };
}

async function boot(provider = createMockProvider()) {
  const app = await createServer({ port: 0, dataDir: null, provider });
  const base = `http://127.0.0.1:${app.port}`;

  async function req(cookie, method, path, body, { csrf = true } = {}) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (csrf && method !== 'GET') headers['x-golem'] = '1';
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + path, {
      method, headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    const text = await res.text();
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
    const setCookie = res.headers.get('set-cookie');
    return { status: res.status, data, cookie: setCookie ? setCookie.split(';')[0] : null, headers: res.headers };
  }

  async function signup(name) {
    const r = await req(null, 'POST', '/api/signup', { name, pass: `${name}-passphrase` });
    assert.equal(r.status, 200, `signup ${name}: ${JSON.stringify(r.data)}`);
    return r.cookie;
  }

  return { app, base, req, signup };
}

function sseListen(base, cookie) {
  const ctrl = new AbortController();
  const events = [];
  const waiters = [];
  fetch(`${base}/api/events`, { headers: { cookie }, signal: ctrl.signal })
    .then(async res => {
      const dec = new TextDecoder();
      let buf = '';
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) !== -1) {
          const frame = buf.slice(0, i);
          buf = buf.slice(i + 2);
          let event = 'message', data = null;
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) data = line.slice(5).trim();
          }
          if (data === null) continue;
          events.push({ event, data: JSON.parse(data) });
          for (const w of waiters) w();
        }
      }
    }).catch(() => {});
  return {
    events,
    wait(pred, timeoutMs = 4000) {
      return new Promise((resolve, reject) => {
        const check = () => {
          const hit = events.find(pred);
          if (hit) { clearTimeout(timer); resolve(hit); }
        };
        const timer = setTimeout(() => reject(new Error('sse wait timed out')), timeoutMs);
        waiters.push(check);
        check();
      });
    },
    close() { ctrl.abort(); },
  };
}

describe('auth', () => {
  let x;
  before(async () => { x = await boot(); });
  after(() => x.app.close());

  test('signup, me, logout, login; first user is keeper', async () => {
    const ada = await x.signup('ada');
    let me = await x.req(ada, 'GET', '/api/me');
    assert.equal(me.data.user.name, 'ada');
    assert.equal(me.data.user.isKeeper, true);

    const ben = await x.signup('ben');
    me = await x.req(ben, 'GET', '/api/me');
    assert.equal(me.data.user.isKeeper, false);

    const dup = await x.req(null, 'POST', '/api/signup', { name: 'Ada', pass: 'whatever-9' });
    assert.equal(dup.status, 409);

    const out = await x.req(ada, 'POST', '/api/logout');
    assert.match(out.cookie, /golem_session=;?/);
    me = await x.req(out.cookie, 'GET', '/api/me');
    assert.equal(me.status, 401);

    const back = await x.req(null, 'POST', '/api/login', { name: 'ada', pass: 'ada-passphrase' });
    assert.equal(back.status, 200);
    me = await x.req(back.cookie, 'GET', '/api/me');
    assert.equal(me.data.user.name, 'ada');

    const bad = await x.req(null, 'POST', '/api/login', { name: 'ada', pass: 'wrong-wrong' });
    assert.equal(bad.status, 401);
  });

  test('mutations without the x-golem header are refused', async () => {
    const r = await x.req(null, 'POST', '/api/signup', { name: 'csrfless', pass: 'longenough' }, { csrf: false });
    assert.equal(r.status, 403);
  });

  test('short names and passphrases are rejected', async () => {
    assert.equal((await x.req(null, 'POST', '/api/signup', { name: 'q', pass: 'longenough' })).status, 400);
    assert.equal((await x.req(null, 'POST', '/api/signup', { name: 'quinn', pass: 'tiny' })).status, 400);
  });

  test('oversized bodies get a clean 413, not a dropped socket', async () => {
    const cookie = await x.signup('biggie');
    const r = await x.req(cookie, 'POST', '/api/workshops', { name: 'x'.repeat(70_000) });
    assert.equal(r.status, 413);
  });

  test('login attempts are rate limited', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await x.req(null, 'POST', '/api/login', { name: 'ratey', pass: 'nope-nope' });
      assert.equal(r.status, 401);
    }
    const blocked = await x.req(null, 'POST', '/api/login', { name: 'ratey', pass: 'nope-nope' });
    assert.equal(blocked.status, 429);
  });
});

describe('workshops, membership, permissions', () => {
  let x, ada, ben, cara;
  before(async () => {
    x = await boot();
    ada = await x.signup('ada');   // keeper
    ben = await x.signup('ben');
    cara = await x.signup('cara');
  });
  after(() => x.app.close());

  let wId, laneIds;

  test('create workshop → creator is foreman, three default lanes', async () => {
    const r = await x.req(ben, 'POST', '/api/workshops', { name: 'the forge' });
    assert.equal(r.status, 200);
    wId = r.data.workshop.id;
    assert.equal(r.data.you.role, 'foreman');
    assert.deepEqual(r.data.lanes.map(l => l.title), ['slips', 'in the kiln', 'cooled']);
    laneIds = r.data.lanes.map(l => l.id);
  });

  test('outsiders cannot see a closed workshop', async () => {
    const r = await x.req(cara, 'GET', `/api/workshops/${wId}`);
    assert.equal(r.status, 403);
  });

  test('keeper sees every workshop', async () => {
    const r = await x.req(ada, 'GET', `/api/workshops/${wId}`);
    assert.equal(r.status, 200);
    const list = await x.req(ada, 'GET', '/api/workshops');
    assert.ok(list.data.mine.some(w => w.id === wId));
  });

  test('open workshop appears in the hall and is joinable as artisan', async () => {
    const patch = await x.req(ben, 'PATCH', `/api/workshops/${wId}`, { open: true });
    assert.equal(patch.status, 200);
    const hall = await x.req(cara, 'GET', '/api/workshops');
    assert.ok(hall.data.open.some(w => w.id === wId));
    const join = await x.req(cara, 'POST', `/api/workshops/${wId}/join`);
    assert.equal(join.status, 200);
    const board = await x.req(cara, 'GET', `/api/workshops/${wId}`);
    assert.equal(board.data.you.role, 'artisan');
  });

  test('artisan cannot manage members, lanes, or settings', async () => {
    assert.equal((await x.req(cara, 'PUT', `/api/workshops/${wId}/members/ada`, { role: 'artisan' })).status, 403);
    assert.equal((await x.req(cara, 'POST', `/api/workshops/${wId}/lanes`, { title: 'sneaky' })).status, 403);
    assert.equal((await x.req(cara, 'PATCH', `/api/workshops/${wId}`, { name: 'mine now' })).status, 403);
    assert.equal((await x.req(cara, 'DELETE', `/api/workshops/${wId}`)).status, 403);
  });

  test('foreman can set roles; a visitor may comment but not create slips', async () => {
    const demote = await x.req(ben, 'PUT', `/api/workshops/${wId}/members/cara`, { role: 'visitor' });
    assert.equal(demote.status, 200);

    const denied = await x.req(cara, 'POST', `/api/workshops/${wId}/slips`, { laneId: laneIds[0], text: 'sneak in', hue: 0 });
    assert.equal(denied.status, 403);

    const slip = await x.req(ben, 'POST', `/api/workshops/${wId}/slips`, { laneId: laneIds[0], text: 'polish the anvil', hue: 1 });
    assert.equal(slip.status, 200);

    const comment = await x.req(cara, 'POST', `/api/slips/${slip.data.slip.id}/comments`, { text: 'nice one' });
    assert.equal(comment.status, 200);
    assert.equal(comment.data.entry.kind, 'comment');

    const promote = await x.req(ben, 'PUT', `/api/workshops/${wId}/members/cara`, { role: 'artisan' });
    assert.equal(promote.status, 200);
  });

  test('foreman can rename lanes and workshop; member list is visible', async () => {
    const lane = await x.req(ben, 'PATCH', `/api/lanes/${laneIds[0]}`, { title: 'inbox' });
    assert.equal(lane.status, 200);
    const rename = await x.req(ben, 'PATCH', `/api/workshops/${wId}`, { name: 'the kiln room' });
    assert.equal(rename.status, 200);
    const board = await x.req(ben, 'GET', `/api/workshops/${wId}`);
    assert.equal(board.data.workshop.name, 'the kiln room');
    const names = board.data.members.map(m => m.name).sort();
    assert.deepEqual(names, ['ben', 'cara']);
  });
});

describe('slips', () => {
  let x, ben, cara, wId, lanes, slipId;
  before(async () => {
    x = await boot();
    await x.signup('ada');
    ben = await x.signup('ben');
    cara = await x.signup('cara');
    const w = await x.req(ben, 'POST', '/api/workshops', { name: 'w' });
    wId = w.data.workshop.id;
    lanes = w.data.lanes.map(l => l.id);
    await x.req(ben, 'PATCH', `/api/workshops/${wId}`, { open: true });
    await x.req(cara, 'POST', `/api/workshops/${wId}/join`);
  });
  after(() => x.app.close());

  test('create, edit own, cannot edit another artisan’s, move, delete', async () => {
    const created = await x.req(cara, 'POST', `/api/workshops/${wId}/slips`, { laneId: lanes[0], text: 'first draft', hue: 2 });
    assert.equal(created.status, 200);
    slipId = created.data.slip.id;

    const edited = await x.req(cara, 'PATCH', `/api/slips/${slipId}`, { text: 'second draft' });
    assert.equal(edited.status, 200);

    const bensSlip = await x.req(ben, 'POST', `/api/workshops/${wId}/slips`, { laneId: lanes[0], text: 'foreman note', hue: 0 });
    const denied = await x.req(cara, 'PATCH', `/api/slips/${bensSlip.data.slip.id}`, { text: 'vandalism' });
    assert.equal(denied.status, 403);

    // cara may still MOVE ben's slip (artisan)
    const moved = await x.req(cara, 'PATCH', `/api/slips/${bensSlip.data.slip.id}`, { laneId: lanes[1], index: 0 });
    assert.equal(moved.status, 200);

    const board = await x.req(cara, 'GET', `/api/workshops/${wId}`);
    const lane1 = board.data.lanes.find(l => l.id === lanes[1]);
    assert.deepEqual(lane1.slips.map(s => s.id), [bensSlip.data.slip.id]);

    const gone = await x.req(cara, 'DELETE', `/api/slips/${slipId}`);
    assert.equal(gone.status, 200);
    const boardAfter = await x.req(cara, 'GET', `/api/workshops/${wId}`);
    const lane0 = boardAfter.data.lanes.find(l => l.id === lanes[0]);
    assert.equal(lane0.slips.length, 0);
  });

  test('slip cannot be created in a lane of another workshop', async () => {
    const other = await x.req(ben, 'POST', '/api/workshops', { name: 'other' });
    const foreign = other.data.lanes[0].id;
    const r = await x.req(ben, 'POST', `/api/workshops/${wId}/slips`, { laneId: foreign, text: 'confused', hue: 0 });
    assert.equal(r.status, 400);
  });
});

describe('firing the golem', () => {
  let x, ben, cara, dana, wId, lanes;
  before(async () => {
    x = await boot(slowMock(80));
    await x.signup('ada');
    ben = await x.signup('ben');
    cara = await x.signup('cara');
    dana = await x.signup('dana');
    const w = await x.req(ben, 'POST', '/api/workshops', { name: 'kilnworks' });
    wId = w.data.workshop.id;
    lanes = w.data.lanes.map(l => l.id);
    await x.req(ben, 'PATCH', `/api/workshops/${wId}`, { open: true });
    await x.req(cara, 'POST', `/api/workshops/${wId}/join`);
    await x.req(dana, 'POST', `/api/workshops/${wId}/join`);
    await x.req(ben, 'PUT', `/api/workshops/${wId}/members/dana`, { role: 'visitor' });
  });
  after(() => x.app.close());

  test('fire → cooled, log, artifact download; visitor may not fire', async () => {
    const slip = await x.req(cara, 'POST', `/api/workshops/${wId}/slips`, { laneId: lanes[0], text: 'brew tea', hue: 3 });
    const id = slip.data.slip.id;

    assert.equal((await x.req(dana, 'POST', `/api/slips/${id}/fire`)).status, 403);

    const fired = await x.req(cara, 'POST', `/api/slips/${id}/fire`);
    assert.equal(fired.status, 200);
    const again = await x.req(cara, 'POST', `/api/slips/${id}/fire`);
    assert.equal(again.status, 409);

    await x.app.runner.idle();

    const board = await x.req(cara, 'GET', `/api/workshops/${wId}`);
    const s = board.data.lanes.flatMap(l => l.slips).find(v => v.id === id);
    assert.equal(s.runState, 'cooled');
    assert.deepEqual(s.artifacts, ['notes.txt']);

    const log = await x.req(cara, 'GET', `/api/slips/${id}/log`);
    const kinds = log.data.entries.map(e => e.kind);
    assert.deepEqual(kinds, ['status', 'text', 'tool', 'result']);

    const file = await fetch(`${x.base}/api/slips/${id}/artifacts/notes.txt`, { headers: { cookie: cara } });
    assert.equal(file.status, 200);
    assert.equal(await file.text(), 'slip: brew tea');

    const sneaky = await fetch(`${x.base}/api/slips/${id}/artifacts/${encodeURIComponent('../evil.txt')}`, { headers: { cookie: cara } });
    assert.equal(sneaky.status, 404);
  });

  test('a comment during firing becomes a whisper and steers the run', async () => {
    const slip = await x.req(cara, 'POST', `/api/workshops/${wId}/slips`, { laneId: lanes[0], text: 'write a couplet', hue: 0 });
    const id = slip.data.slip.id;
    await x.req(cara, 'POST', `/api/slips/${id}/fire`);
    const whisper = await x.req(ben, 'POST', `/api/slips/${id}/comments`, { text: 'about autumn' });
    assert.equal(whisper.data.entry.kind, 'whisper');

    await x.app.runner.idle();
    const log = await x.req(cara, 'GET', `/api/slips/${id}/log`);
    const result = log.data.entries.at(-1);
    assert.match(result.body, /heeding the whisper: about autumn/);
  });

  test('visitor comments during firing stay plain comments', async () => {
    const slip = await x.req(cara, 'POST', `/api/workshops/${wId}/slips`, { laneId: lanes[0], text: 'hum a tune', hue: 1 });
    const id = slip.data.slip.id;
    await x.req(cara, 'POST', `/api/slips/${id}/fire`);
    const c = await x.req(dana, 'POST', `/api/slips/${id}/comments`, { text: 'lovely' });
    assert.equal(c.data.entry.kind, 'comment');
    await x.app.runner.idle();
  });

  test('cancel a queued run', async () => {
    // saturate the kiln (concurrency 2) with slow runs, then queue a third
    const mk = async text => (await x.req(cara, 'POST', `/api/workshops/${wId}/slips`, { laneId: lanes[0], text, hue: 0 })).data.slip.id;
    const a = await mk('one'), b = await mk('two'), c = await mk('three');
    await x.req(cara, 'POST', `/api/slips/${a}/fire`);
    await x.req(cara, 'POST', `/api/slips/${b}/fire`);
    await x.req(cara, 'POST', `/api/slips/${c}/fire`);
    const cancelled = await x.req(cara, 'POST', `/api/slips/${c}/cancel`);
    assert.equal(cancelled.status, 200);
    await x.app.runner.idle();
    const board = await x.req(cara, 'GET', `/api/workshops/${wId}`);
    const sc = board.data.lanes.flatMap(l => l.slips).find(v => v.id === c);
    assert.equal(sc.runState, 'cracked');
  });
});

describe('the live feed', () => {
  let x, ben, cara, outsider, wId, lanes;
  before(async () => {
    x = await boot(slowMock(60));
    await x.signup('ada');
    ben = await x.signup('ben');
    cara = await x.signup('cara');
    outsider = await x.signup('oana');
    const w = await x.req(ben, 'POST', '/api/workshops', { name: 'live' });
    wId = w.data.workshop.id;
    lanes = w.data.lanes.map(l => l.id);
    await x.req(ben, 'PATCH', `/api/workshops/${wId}`, { open: true });
    await x.req(cara, 'POST', `/api/workshops/${wId}/join`);
  });
  after(() => x.app.close());

  test('members get board events; outsiders do not; deltas stream', async () => {
    const benFeed = sseListen(x.base, ben);
    const outFeed = sseListen(x.base, outsider);
    await benFeed.wait(e => e.event === 'hello');
    await outFeed.wait(e => e.event === 'hello');

    const slip = await x.req(cara, 'POST', `/api/workshops/${wId}/slips`, { laneId: lanes[0], text: 'wave to ben', hue: 0 });
    const created = await benFeed.wait(e => e.event === 'slip.created');
    assert.equal(created.data.text, 'wave to ben');

    await x.req(cara, 'POST', `/api/slips/${slip.data.slip.id}/fire`);
    await benFeed.wait(e => e.event === 'run.delta');
    await benFeed.wait(e => e.event === 'run.finished');
    await x.app.runner.idle();

    assert.equal(outFeed.events.filter(e => e.event.startsWith('slip.')).length, 0);
    assert.equal(outFeed.events.filter(e => e.event === 'run.delta').length, 0);

    benFeed.close();
    outFeed.close();
  });
});
