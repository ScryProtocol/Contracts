// The safety hatch in the demo model. Run with: node --test shard/test/hatch.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseUnits} from '../vendor/ethers.min.js';
import {hatch, seededPools, simulate, status} from '../model.js';

const eth = value => parseUnits(value, 18);
const pool = name => seededPools().find(p => p.name === name);

test('is open with the contributor\'s shares while a pool is unfunded', () => {
  const p = pool('Chromatic Forms');
  assert.deepEqual(hatch(p), {open: true, shares: eth('0.4'), total: eth('0.4')});
});

test('returns the whole contribution and leaves nothing behind', () => {
  const p = pool('Chromatic Forms'), before = BigInt(p.totalDeposited);
  simulate(p, 'exit');
  assert.equal(p.userShares, '0');
  assert.equal(p.userCredits, '0');
  assert.equal(BigInt(p.totalDeposited), before - eth('0.4'));
  assert.equal(hatch(p).total, 0n);
  assert.throws(() => simulate(p, 'exit'), /safety hatch/);
});

test('also collects a credit that was already waiting', () => {
  const p = pool('Quiet Architecture');
  simulate(p, 'fund', eth('1'));
  p.userCredits = eth('0.1').toString();
  assert.equal(hatch(p).total, eth('1.1'));
  simulate(p, 'exit');
  assert.equal(hatch(p).total, 0n);
});

test('closes the moment the pool fills', () => {
  const p = pool('Quiet Architecture');
  simulate(p, 'fund', BigInt(p.price) - BigInt(p.totalDeposited));
  assert.equal(status(p), 'ready');
  assert.deepEqual(hatch(p), {open: false, shares: 0n, total: 0n});
  assert.throws(() => simulate(p, 'exit'), /safety hatch/);
});

test('stays open after the seller cancels', () => {
  const p = pool('Chromatic Forms');
  p.cancelled = true; p.listed = false;
  assert.equal(status(p), 'cancelled');
  assert.equal(hatch(p).shares, eth('0.4'));
  simulate(p, 'exit');
  assert.equal(p.userShares, '0');
});
