import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wakeRefill } from '../web/src/view/wakeRefill.js';

const NOW = Date.parse('2026-12-15T10:58:00.000Z');

function at(min: number): string {
  return new Date(NOW + min * 60_000).toISOString();
}

test('spent wakes come back in the groups they were spent in, soonest first', () => {
  const back = [...Array.from({ length: 40 }, (_, i) => at(3.5 + (5 * i) / 39)), at(22.5), at(24.5), at(51.5)];
  const refill = wakeRefill(
    {
      maxWakes: 3,
      wakesPerHour: 6,
      fleetWakesPerHour: 60,
      fleetWakesThisHour: 43,
      fleetWakesBack: back,
      resetAt: null,
      featureWakesPerHour: 6,
      moduleWakesPerHour: 4,
      turnsPerSession: 40,
    },
    NOW,
  );
  assert.equal(refill.left, 17);
  assert.equal(refill.nextInMin, 4);
  assert.deepEqual(
    refill.groups.map((g) => g.count),
    [40, 2, 1],
  );
  assert.equal(
    refill.columns.reduce((a, b) => a + b, 0),
    43,
    'one square per wake',
  );
  assert.equal(refill.allBackAt, at(51.5));
});

test('the soon returns never merge with later ones, however close', () => {
  const back = [at(8.5), at(9.5), at(10.5), at(12.5)];
  const refill = wakeRefill(
    {
      maxWakes: 3,
      wakesPerHour: 6,
      fleetWakesPerHour: 60,
      fleetWakesThisHour: 4,
      fleetWakesBack: back,
      resetAt: null,
      featureWakesPerHour: 6,
      moduleWakesPerHour: 4,
      turnsPerSession: 40,
    },
    NOW,
  );
  assert.deepEqual(
    refill.groups.map((g) => g.count),
    [2, 2],
  );
});

test('nothing spent: all left, nothing coming back', () => {
  const refill = wakeRefill(
    {
      maxWakes: 3,
      wakesPerHour: 6,
      fleetWakesPerHour: 60,
      fleetWakesThisHour: 0,
      fleetWakesBack: [],
      resetAt: null,
      featureWakesPerHour: 6,
      moduleWakesPerHour: 4,
      turnsPerSession: 40,
    },
    NOW,
  );
  assert.equal(refill.left, 60);
  assert.equal(refill.nextInMin, null);
  assert.deepEqual(refill.groups, []);
});
