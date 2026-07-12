import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../lib/store.js';
import { can, roleIn, isKeeper } from '../lib/perms.js';

// Cast: keeper (site admin, not a member), foreman, artisan, artisan2, visitor, outsider.
function build() {
  const store = createStore(null);
  const add = (id, name, isKeeper = false) =>
    store.append('user.created', { id, name, passHash: 'h', salt: 's', isKeeper });
  add('keeper', 'keeper', true);
  add('foreman', 'fore');
  add('artisan', 'arti');
  add('artisan2', 'arti2');
  add('visitor', 'visi');
  add('outsider', 'out');
  store.append('workshop.created', { id: 'w', name: 'forge', open: false, createdBy: 'foreman' });
  store.append('member.set', { workshopId: 'w', userId: 'foreman', role: 'foreman' });
  store.append('member.set', { workshopId: 'w', userId: 'artisan', role: 'artisan' });
  store.append('member.set', { workshopId: 'w', userId: 'artisan2', role: 'artisan' });
  store.append('member.set', { workshopId: 'w', userId: 'visitor', role: 'visitor' });
  store.append('lane.created', { id: 'l', workshopId: 'w', title: 'slips' });
  // a slip authored by artisan, currently being fired by artisan
  store.append('slip.created', { id: 's', workshopId: 'w', laneId: 'l', text: 'do it', hue: 0, authorId: 'artisan' });
  store.append('run.queued', { slipId: 's', by: 'artisan' });
  return store.state;
}

test('roleIn and isKeeper', () => {
  const s = build();
  assert.equal(roleIn(s, 'foreman', 'w'), 'foreman');
  assert.equal(roleIn(s, 'artisan', 'w'), 'artisan');
  assert.equal(roleIn(s, 'visitor', 'w'), 'visitor');
  assert.equal(roleIn(s, 'outsider', 'w'), null);
  assert.equal(roleIn(s, 'keeper', 'w'), 'foreman'); // keeper is foreman everywhere
  assert.equal(isKeeper(s, 'keeper'), true);
  assert.equal(isKeeper(s, 'foreman'), false);
});

test('full permission matrix', () => {
  const s = build();
  const slip = s.slips.get('s');
  const w = { workshopId: 'w' };
  // rows: [action, ctx, {user: expected}]
  const matrix = [
    ['view', w, { keeper: true, foreman: true, artisan: true, visitor: true, outsider: false }],
    ['comment', w, { keeper: true, foreman: true, artisan: true, visitor: true, outsider: false }],
    ['createSlip', w, { keeper: true, foreman: true, artisan: true, visitor: false, outsider: false }],
    ['moveSlip', w, { keeper: true, foreman: true, artisan: true, visitor: false, outsider: false }],
    ['fire', w, { keeper: true, foreman: true, artisan: true, visitor: false, outsider: false }],
    ['whisper', w, { keeper: true, foreman: true, artisan: true, visitor: false, outsider: false }],
    // slip authored by artisan: author-artisan or foreman may edit/delete
    ['editSlip', { slip }, { keeper: true, foreman: true, artisan: true, artisan2: false, visitor: false, outsider: false }],
    ['deleteSlip', { slip }, { keeper: true, foreman: true, artisan: true, artisan2: false, visitor: false, outsider: false }],
    // run started by artisan: starter or foreman may cancel
    ['cancelRun', { slip }, { keeper: true, foreman: true, artisan: true, artisan2: false, visitor: false, outsider: false }],
    ['manageLanes', w, { keeper: true, foreman: true, artisan: false, visitor: false, outsider: false }],
    ['manageMembers', w, { keeper: true, foreman: true, artisan: false, visitor: false, outsider: false }],
    ['manageWorkshop', w, { keeper: true, foreman: true, artisan: false, visitor: false, outsider: false }],
    ['deleteWorkshop', w, { keeper: true, foreman: true, artisan: false, visitor: false, outsider: false }],
  ];
  for (const [action, ctx, expectations] of matrix) {
    for (const [user, expected] of Object.entries(expectations)) {
      assert.equal(
        can(s, user, action, ctx), expected,
        `${user} ${action} should be ${expected}`,
      );
    }
  }
});

test('unknown users and unknown actions are denied', () => {
  const s = build();
  assert.equal(can(s, 'ghost', 'view', { workshopId: 'w' }), false);
  assert.equal(can(s, 'foreman', 'summonDemon', { workshopId: 'w' }), false);
  assert.equal(can(s, 'foreman', 'view', { workshopId: 'nope' }), false);
});
