import test from 'node:test';
import assert from 'node:assert/strict';
import { changeGroup, createGroup, ledger } from '../app/lib/domain.ts';
import { coverFacts, coverFields } from '../app/lib/cover-choice.ts';
import { changeDemoGroups, readDemoGroups, saveDemoGroups } from '../app/lib/demo-groups.ts';

const owner = { name: 'Ada', color: 'yolk', diners: [{ id: 'ada', name: 'Ada', diet: '' }] };
const couple = { name: 'Mo & Eli', color: 'soda', diners: [{ id: 'mo', name: 'Mo', diet: '' }, { id: 'eli', name: 'Eli', diet: '' }] };
const W = '2030-01-07', MON = W, TUE = '2030-01-08', WED = '2030-01-09';
const at = t => t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2030-01-01T12:00:00Z') });
const run = (g, who, profile, action, fields = {}, applicant) => changeGroup(g, who, profile, action, fields, applicant);
function setup() {
  let g = createGroup('owner', owner, { name: 'Quote check', description: '', area: 'Seattle', color: 'soda', eligibility: 'mixed', contributionRule: 'household',
    listed: false, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: 'GBP', nights: [0, 1, 2, 3, 4],
    venue: { name: 'Public place', address: 'Lumen Field, Seattle', area: 'Seattle', lat: 47.595, lng: -122.331 } });
  g = run(g, 'couple', couple, 'group.request', { inviteCode: g.inviteCode });
  return run(g, 'owner', owner, 'request.approve', { userId: 'couple' }, couple);
}
const meal = (g, date) => ({ date, menu: 'Soup', ingredients: '', allergens: '', note: '', venueId: g.venues[0].id,
  time: '19:00', pickupTime: '18:00', allowTable: true, allowPickup: true, seats: 8 });
const update = (g, patch) => run(g, 'owner', owner, 'group.update', patch);
function stale(g, action, fields) {
  const original = JSON.stringify(g);
  assert.throws(() => run(g, 'couple', couple, action, fields), e => e.status === 409 && /changed since you looked/.test(e.message));
  assert.equal(JSON.stringify(g), original, 'An outdated quote changes nothing');
}

test('new shared spots require the price revision shown in their cover form after settings change', t => {
  at(t);
  let g = setup();
  g = run(g, 'owner', owner, 'meal.save', meal(g, WED));
  g = update(g, { weeklyPrice: 3000 });
  stale(g, 'week.cover', { week: W, spots: 1, owed: 0 });
  stale(g, 'week.cover', { week: W, spots: 1, owed: 0, termsRevision: 0 });
  stale(g, 'week.spots', { week: W, count: 1, termsRevision: '1' });
  const fields = coverFields(coverFacts(g, 'couple', W, '2030-01-01'), { spots: 1, owed: 0, pay: 'keep' }, W, '');
  assert.equal(fields.termsRevision, g.termsRevision);
  const saved = run(g, 'couple', couple, 'week.cover', fields);
  assert.equal(ledger(saved, W)[0].cents, 600);
  // Keeping an existing agreement needs no new quote.
  const kept = run(saved, 'couple', couple, 'week.cover', { week: W, spots: 1, owed: 0 });
  assert.deepEqual(ledger(kept, W), ledger(saved, W));
  const changedAgain = update(saved, { weeklyPrice: 3500 });
  stale(changedAgain, 'week.cover', { ...fields, spots: 2 });
});

test('a changed dinner schedule invalidates an old shared-spot quote even when its price is unchanged', t => {
  at(t);
  const g = update(setup(), { nights: [0, 2, 4] });
  stale(g, 'week.spots', { week: W, count: 1, termsRevision: 0 });
  assert.equal(run(g, 'couple', couple, 'week.spots', { week: W, count: 1, termsRevision: g.termsRevision }).paidSpots[W].couple, 1);
});

test('food style, joining policy and a reordered schedule do not invalidate a price quote', t => {
  at(t);
  const g = update(setup(), { foodStyle: 'vegan', joiningRoles: ['cook'], nights: [4, 3, 2, 1, 0] });
  assert.equal(g.termsRevision, undefined);
  assert.equal(run(g, 'couple', couple, 'week.spots', { week: W, count: 1 }).paidSpots[W].couple, 1);
});

test('giving up a cooking night cannot add shared spots at an unseen new price', t => {
  at(t);
  let g = setup();
  g = run(g, 'couple', couple, 'meal.save', meal(g, MON));
  g = run(g, 'owner', owner, 'meal.save', meal(g, TUE));
  const dinner = g.dinners.find(d => d.date === TUE);
  g = run(g, 'couple', couple, 'rsvp.set', { mealId: dinner.id, mode: 'table', dinerIds: ['mo', 'eli'] });
  const own = g.dinners.find(d => d.date === MON);
  g = update(g, { weeklyPrice: 3000 });
  const replace = { week: W, spots: 2, owed: 0 };
  stale(g, 'meal.remove', { mealId: own.id, replace });
  const saved = run(g, 'couple', couple, 'meal.remove', { mealId: own.id, replace: { ...replace, termsRevision: g.termsRevision } });
  assert.equal(saved.paidSpots[W].couple, 2);
  assert.deepEqual(saved.dinners.find(d => d.id === dinner.id).rsvps.couple.dinerIds, ['mo', 'eli']);
  assert.equal(saved.dinners.find(d => d.id === own.id).cookId, '');
});

test('device snapshots keep retained spot terms, direct-payment prices and their quote revision', () => {
  const actor = 'user-a', sample = 'sample:peckham-potluck';
  let groups = changeDemoGroups([], actor, owner, 'group.request', { groupId: sample });
  groups = changeDemoGroups(groups, actor, owner, 'demo.approve', { groupId: sample });
  groups[0].termsRevision = 2;
  groups[0].paidSpots[W] = { [actor]: 1 };
  groups[0].keptSpots = { [W]: { [actor]: [{ spots: 1, cents: 2500, nights: [0, 1, 2, 3, 4] }] } };
  groups[0].dinnerPays = [{ mealId: 'legacy-payment', userId: actor, diners: 1, at: 1, price: 2500 }];
  const values = new Map(), storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  saveDemoGroups(storage, actor, groups);
  const restored = readDemoGroups(storage, actor)[0];
  assert.deepEqual(restored.keptSpots, groups[0].keptSpots);
  assert.equal(restored.termsRevision, 2);
  assert.equal(restored.dinnerPays[0].price, 2500);
});
