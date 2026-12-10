// Disposable accounts against the local Worker only; never run against production.
import assert from 'node:assert/strict';
import { call } from './local-http.mjs';
import { endPlus, givePlus } from './plus-http.mjs';
import { addDays, ledger, monday } from '../app/lib/calculations.ts';

const users = {};
for (const who of ['host', 'diner', 'newdiner']) {
  const id = crypto.randomUUID();
  const signed = await call('/api/auth', { action: 'signup', email: `settings-${who}-${id}@example.test`, password: id });
  assert.equal(signed.status, 200);
  users[who] = { cookie: signed.cookie };
  const saved = await call('/api/chow', { action: 'profile.save', name: who, color: 'soda', diners: [{ name: who, diet: '' }] }, signed.cookie);
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const state = await call('/api/chow', undefined, signed.cookie);
  Object.assign(users[who], { id: state.data.user.id, profile: state.data.profile });
}
const api = (who, action, fields = {}) => call('/api/chow', { action, ...fields }, users[who].cookie);
const ok = async (who, action, fields) => {
  const r = await api(who, action, fields);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
};
// A group with a price on its spots runs on its owner's chow host on the test server (tests/plus-http.mjs): to make it, and
// to re-price it below. The households taking the spots need nothing.
await givePlus(users.host.cookie);
const created = await ok('host', 'group.create', {
  name: 'Settings integration', description: '', area: 'Seattle', color: 'soda', eligibility: 'mixed', contributionRule: 'household',
  listed: false, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: 'GBP', foodStyle: 'meat', joiningRoles: ['cook', 'paid'], nights: [0, 1, 2, 3, 4],
  venue: { name: 'Public place', address: 'Lumen Field, Seattle', area: 'Seattle', lat: 47.595, lng: -122.331 },
});
const groupId = created.groupId;
const group = async () => (await call('/api/chow', undefined, users.host.cookie)).data.groups.find(g => g.id === groupId);
const initial = await group();
for (const who of ['diner', 'newdiner']) {
  await ok(who, 'group.request', { groupId, inviteCode: initial.inviteCode });
  await ok('host', 'request.approve', { groupId, userId: users[who].id });
}
const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
const part = type => parts.find(p => p.type === type).value;
const today = `${part('year')}-${part('month')}-${part('day')}`;
const week = addDays(monday(today), 7), thursday = addDays(week, 3), saturday = addDays(week, 5);
const meal = date => ({ groupId, date, menu: 'Tomato supper', ingredients: '', allergens: '', note: '', venueId: initial.venues[0].id,
  time: '19:00', pickupTime: '18:00', allowTable: true, allowPickup: true, seats: 8 });
await ok('host', 'meal.save', meal(thursday));
await ok('diner', 'week.spots', { groupId, week, count: 1 });
const booked = await group(), dinner = booked.dinners.find(d => d.date === thursday);
await ok('diner', 'rsvp.set', { groupId, mealId: dinner.id, mode: 'table', dinerIds: users.diner.profile.diners.map(d => d.id) });
await ok('diner', 'payment.sent', { groupId, week, toUserId: users.host.id, cents: 500, value: true });
await ok('host', 'payment.received', { groupId, week, fromUserId: users.diner.id, cents: 500, value: true });
const before = await group();
assert.equal((await api('diner', 'group.update', { groupId, weeklyPrice: 3000 })).status, 403);
await ok('host', 'group.update', { groupId, weeklyPrice: 3000, nights: [0, 1, 2, 4, 5], foodStyle: 'vegetarian', joiningRoles: ['cook'] });
const after = await group();
assert.deepEqual([after.weeklyPrice, after.nights, after.foodStyle, after.joiningRoles], [3000, [0, 1, 2, 4, 5], 'vegetarian', ['cook']]);
assert.deepEqual(after.payments, before.payments, 'Recorded transfer and its confirmations survive storage');
assert.deepEqual(after.dinners.find(d => d.id === dinner.id).rsvps, before.dinners.find(d => d.id === dinner.id).rsvps, 'Removed Thursday keeps its booking');
assert.deepEqual(ledger(after, week).map(p => [p.cents, p.sent, p.received]), [[500, true, true]]);
const stale = await api('newdiner', 'week.cover', { groupId, week, spots: 1, owed: 0, termsRevision: 0 });
assert.equal(stale.status, 409, 'An old quoted price must require review');
assert.equal((await group()).paidSpots[week][users.newdiner.id], undefined, 'Stale choice saves no paid spot');
await ok('newdiner', 'week.cover', { groupId, week, spots: 1, owed: 0, termsRevision: after.termsRevision });
await ok('host', 'meal.save', meal(saturday));
await ok('host', 'meal.save', { ...meal(thursday), id: dinner.id, menu: 'Edited Thursday supper' });
const final = await group();
assert.deepEqual(ledger(final, week).map(p => [p.from, p.cents, p.sent, p.received]), [
  [users.diner.id, 500, true, true], [users.newdiner.id, 600, false, false],
], 'Existing spot pays the old Thursday share; a new spot pays the new Saturday share');
assert.equal(final.dinners.find(d => d.id === dinner.id).menu, 'Edited Thursday supper');
assert.deepEqual(final.dinners.find(d => d.id === dinner.id).rsvps, before.dinners.find(d => d.id === dinner.id).rsvps);
assert.equal((await api('host', 'group.update', { groupId, contributionRule: 'individual' })).status, 422);
assert.equal((await api('host', 'group.update', { groupId, currency: 'USD' })).status, 422);
await endPlus();
console.log('Settings integration passed: host permissions, editable terms, storage round-trip, kept bookings and transfer marks, stale-price rejection, new-price spots and retained-dinner editing.');
