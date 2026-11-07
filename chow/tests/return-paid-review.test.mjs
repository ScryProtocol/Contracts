import test from 'node:test';
import assert from 'node:assert/strict';
import { createGroup, changeGroup, ledger, coverage, cookCredit, returnMeals, settleProblem } from '../app/lib/domain.ts';

/* ---------- making up a named night: only by covering a cooking night, and older repayments as they were saved ---------- */

const W1 = '2030-01-07', W2 = '2030-01-14', W3 = '2030-01-21';
/** From 2030-01-06: Ada cooks W1, Mo & Eli owe a night that week and eat Ada's dinner, Mo cooks W2. */
function setup(t, contributionRule = 'household', moCover = { spots: 0, owed: 1 }) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2030-01-06T12:00:00Z') });
  const people = {
    ada: { name: 'Ada', color: 'yolk', diners: [{ id: 'ada', name: 'Ada', diet: '' }] },
    mo: { name: 'Mo & Eli', color: 'soda', diners: [{ id: 'mo', name: 'Mo', diet: '' }, { id: 'eli', name: 'Eli', diet: '' }] },
  };
  let g = createGroup('ada', people.ada, { name: 'Review', description: '', area: 'Camden', color: 'matcha', eligibility: 'mixed', contributionRule, listed: false, accepting: true, maxDiners: 6, weeklyPrice: 2500, currency: 'GBP', nights: [0,1,2,3,4], venue: { name: 'Kitchen', address: 'Test only', area: 'Camden', lat: 51.54, lng: -0.14 } });
  const run = (who, action, input, applicant) => { g = changeGroup(g, who, people[who], action, input, applicant); };
  const cook = (who, date) => run(who, 'meal.save', { date, menu: 'Dinner', ingredients: '', allergens: '', note: '', venueId: g.venues[0].id, time: '19:00', pickupTime: '18:30', allowTable: true, allowPickup: true, seats: 6 });
  const c = {
    get g() { return g; },
    get turn() { return g.owedTurns[0]; },
    run, cook,
    meal: date => g.dinners.find(d => d.date === date),
    jump: date => t.mock.timers.setTime(Date.parse(`${date}T12:00:00Z`)),
    // Ada books Mo's W2 dinner with a weekly paid spot.
    adaPays: () => { run('ada', 'week.cover', { week: W2, spots: 1, owed: 0 }); run('ada', 'rsvp.set', { mealId: c.meal(W2).id, mode: 'pickup', dinerIds: ['ada'] }); },
    settle: date => run('mo', 'turn.settle', { turnId: g.owedTurns[0].id, mealId: c.meal(date).id }),
    /** As an older version saved it: `patch` on Mo's night, with Ada booked free at `date`'s dinner when it's a return dinner. */
    saved: (patch, date) => {
      const s = JSON.parse(JSON.stringify(g));
      Object.assign(s.owedTurns[0], patch);
      if (date) s.dinners.find(d => d.date === date).rsvps.ada = { mode: 'pickup', dinerIds: ['ada'] };
      g = s;
    },
  };
  run('mo', 'group.request', { inviteCode: g.inviteCode });
  run('ada', 'request.approve', { userId: 'mo' }, people.mo);
  cook('ada', W1);
  run('mo', 'week.cover', { week: W1, ...moCover });
  run('mo', 'rsvp.set', { mealId: c.meal(W1).id, mode: 'table', dinerIds: ['mo', 'eli'] });
  cook('mo', W2);
  return c;
}
const lines = (g, week) => ledger(g, week).map(l => [l.from, l.to, l.cents, l.sent, l.received]);

test('a dinner the cook you owe ate is not a repayment: settling with it is refused, and they keep paying for it as booked', t => {
  const c = setup(t);
  c.adaPays();
  assert.equal(ledger(c.g, W2)[0].cents, 500);
  c.jump('2030-01-15');
  const reason = /Only covering one of their cooking nights makes this up/;
  assert.match(settleProblem(c.g, c.turn, c.meal(W2), '2030-01-15'), reason);
  assert.deepEqual(c.g.dinners.filter(d => !settleProblem(c.g, c.turn, d, '2030-01-15')), [], 'not offered as a settlement choice');
  assert.throws(() => c.settle(W2), reason);
  assert.deepEqual([c.turn.status, c.turn.returnMealId, lines(c.g, W2)], ['pending', undefined, [['ada', 'mo', 500, false, false]]]);
  // Nor can Ada simply call it even.
  assert.throws(() => c.run('ada', 'turn.confirm', { turnId: c.turn.id }), /Only covering one of your cooking nights makes this up/);
  assert.equal(c.turn.status, 'pending');
});

test('covering the cook’s night makes it up once it has happened, and changes nobody’s payment or cooking cover', t => {
  const c = setup(t);
  c.adaPays();
  c.cook('ada', W3);
  c.run('ada', 'payment.sent', { week: W2, toUserId: 'mo', cents: 500, value: true });
  c.jump('2030-01-08'); // Ada's W1 dinner has happened, so Mo's night is fixed as owed to her
  c.run('ada', 'call.ask', { turnId: c.turn.id, mealId: c.meal(W3).id });
  c.run('mo', 'call.accept', { callId: c.g.callIns[0].id, venueId: c.g.venues[0].id });
  assert.throws(() => c.settle(W3), /Wait until that dinner has happened/);
  assert.throws(() => c.settle(W2), /covering another of their cooking nights/);
  c.jump('2030-01-22');
  c.settle(W3);
  assert.deepEqual([c.turn.status, c.turn.mealId, c.turn.returnMealId], ['fulfilled', c.meal(W3).id, undefined]);
  assert.deepEqual(lines(c.g, W2), [['ada', 'mo', 500, true, false]], 'the recorded transfer is untouched');
  assert.deepEqual([coverage(c.g, 'ada', W3), cookCredit(c.g, 'mo', W3), coverage(c.g, 'mo', W1)], [1, 0, 2]);
});

test('a return dinner booked free before stays bound and uncharged when it is the dinner marked made up', t => {
  const c = setup(t);
  c.run('ada', 'week.cover', { week: W2, spots: 1, owed: 0 }); // Ada is already covered that week
  c.jump('2030-01-08');
  c.saved({ returnMealId: c.meal(W2).id }, W2);
  assert.deepEqual(lines(c.g, W2), []);
  c.jump('2030-01-15');
  c.settle(W2);
  assert.deepEqual([c.turn.status, c.turn.mealId, c.turn.returnMealId], ['fulfilled', c.meal(W2).id, c.meal(W2).id]);
  assert.deepEqual([...returnMeals(c.g)].map(([id, turn]) => [id, turn.id]), [[c.meal(W2).id, c.turn.id]]);
  assert.deepEqual(lines(c.g, W2), []);
  assert.equal(cookCredit(c.g, 'mo', W2), 0, 'the dinner counts once, for the owed week');
});

test('a repayment settled before stays the debt’s only free dinner, earns no cooking credit, and no further one is booked', t => {
  const c = setup(t);
  c.adaPays();
  c.jump('2030-01-15');
  c.saved({ status: 'fulfilled', mealId: c.meal(W2).id, mealDate: W2, fulfilledAt: 1, returnMealId: c.meal(W2).id });
  assert.deepEqual(lines(c.g, W2), [], 'Ada’s share for the dinner that repaid her stays waived');
  assert.equal(coverage(c.g, 'mo', W1), 2, 'the owed week stays covered');
  assert.equal(cookCredit(c.g, 'mo', W2), 0);
  c.cook('mo', W3);
  assert.throws(() => c.run('ada', 'rsvp.set', { mealId: c.meal(W3).id, mode: 'pickup', dinerIds: ['ada'], owedBack: true }), /no longer makes a dinner free/);
  assert.throws(() => c.settle(W2), /already made up/);
});

test('a return dinner reserved before still decides which dinner repays the debt', t => {
  const c = setup(t);
  c.cook('mo', W3);
  c.adaPays();
  c.jump('2030-01-08');
  c.saved({ returnMealId: c.meal(W3).id }, W3);
  c.jump('2030-01-15');
  assert.throws(() => c.settle(W2), /An earlier booking already repays this night/);
  assert.throws(() => c.run('ada', 'turn.confirm', { turnId: c.turn.id }), /booking with Mo & Eli repays this night/);
  assert.deepEqual(lines(c.g, W2), [['ada', 'mo', 500, false, false]], 'the paid W2 dinner did not repay Ada');
  c.jump('2030-01-22');
  c.run('ada', 'turn.confirm', { turnId: c.turn.id });
  assert.deepEqual([c.turn.status, c.turn.confirmedBy, c.turn.mealId, c.turn.returnMealId], ['fulfilled', 'ada', c.meal(W3).id, c.meal(W3).id]);
  assert.deepEqual(lines(c.g, W2), [['ada', 'mo', 500, false, false]]);
});

test('a legacy night owed to the group is made up with a later night, without making anyone’s dinner free', t => {
  const c = setup(t);
  c.adaPays();
  delete c.g.owedTurns[0].toUserId; // saved before nights had a cook
  delete c.g.owedTurns[0].fromMealId;
  c.jump('2030-01-15');
  c.settle(W2);
  assert.equal(c.turn.status, 'fulfilled');
  assert.equal(c.turn.returnMealId, undefined);
  assert.deepEqual(lines(c.g, W2), [['ada', 'mo', 500, false, false]]);
});

test('a night settled before repayments were free keeps its charge, so transfers recorded on it stay valid', t => {
  const c = setup(t);
  c.adaPays();
  c.jump('2030-01-15');
  c.saved({ status: 'fulfilled', mealId: c.meal(W2).id, mealDate: W2, fulfilledAt: 1 }); // how turn.settle stored it then
  c.run('ada', 'payment.sent', { week: W2, toUserId: 'mo', cents: 500, value: true });
  c.run('ada', 'chat.send', { text: 'Sent!' });
  assert.deepEqual(lines(c.g, W2), [['ada', 'mo', 500, true, false]]);
});

test('under the per-diner rule a repayment saved before waives only its own dinner’s charge, and unrelated recorded transfers stay', t => {
  const c = setup(t, 'individual', { spots: 1, owed: 1 }); // Mo pays for one diner and owes a night for the other
  c.run('mo', 'payment.sent', { week: W1, toUserId: 'ada', cents: 500, value: true });
  c.adaPays();
  c.jump('2030-01-15');
  c.saved({ status: 'fulfilled', mealId: c.meal(W2).id, mealDate: W2, fulfilledAt: 1, returnMealId: c.meal(W2).id });
  c.run('ada', 'chat.send', { text: 'Thanks!' });
  assert.equal(coverage(c.g, 'mo', W1), 2);
  assert.deepEqual(lines(c.g, W1), [['mo', 'ada', 500, true, false]]);
  assert.deepEqual(lines(c.g, W2), []);
});
