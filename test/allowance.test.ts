import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store/store.js';
import { allowanceRunway } from '../src/insights/allowanceRunway.js';
import type { AccountRateLimits } from '../src/types.js';

const T0 = Date.parse('2026-08-27T12:00:00.000Z');
const iso = (minutes: number): string => new Date(T0 + minutes * 60_000).toISOString();

function reading(minutes: number, fiveHour: number | null, sevenDay: number | null = null): AccountRateLimits {
  return {
    fiveHour: fiveHour === null ? null : { usedPercentage: fiveHour, resetsAt: null },
    sevenDay: sevenDay === null ? null : { usedPercentage: sevenDay, resetsAt: null },
    capturedAt: iso(minutes),
  };
}

test('every reading is kept, not just the freshest', () => {
  const store = new Store(':memory:');
  store.rateLimits.recordRateLimits(reading(0, 10));
  store.rateLimits.recordRateLimits(reading(5, 20));
  store.rateLimits.recordRateLimits(reading(10, 30));
  const kept = store.rateLimits.listRateLimitReadingsSince(iso(-1));
  assert.deepEqual(
    kept.map((r) => r.fiveHour?.usedPercentage),
    [10, 20, 30],
  );
  assert.equal(store.rateLimits.readRateLimits()?.fiveHour?.usedPercentage, 30);
  store.close();
});

test('a reading that arrives late is kept, though it never becomes the chip', () => {
  const store = new Store(':memory:');
  store.rateLimits.recordRateLimits(reading(0, 10));
  store.rateLimits.recordRateLimits(reading(10, 30));
  store.rateLimits.recordRateLimits(reading(5, 20));
  assert.deepEqual(
    store.rateLimits.listRateLimitReadingsSince(iso(-1)).map((r) => r.fiveHour?.usedPercentage),
    [10, 20, 30],
    'oldest first, with the late reading in its own place rather than at the end',
  );
  assert.equal(store.rateLimits.readRateLimits()?.fiveHour?.usedPercentage, 30, 'the chip still holds the freshest');
  store.close();
});

test('two agents reporting one instant record one reading', () => {
  const store = new Store(':memory:');
  store.rateLimits.recordRateLimits(reading(0, 42));
  store.rateLimits.recordRateLimits(reading(0, 42));
  assert.equal(store.rateLimits.listRateLimitReadingsSince(iso(-1)).length, 1);
  store.close();
});

test('the readings survive a restart, as the chip does', () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'lubbdubb-allowance-')), 'db.sqlite');
  const store = new Store(dbPath);
  store.rateLimits.recordRateLimits(reading(0, 10));
  store.rateLimits.recordRateLimits(reading(5, 20));
  store.close();

  const reopened = new Store(dbPath);
  assert.deepEqual(
    reopened.rateLimits.listRateLimitReadingsSince(iso(-1)).map((r) => r.fiveHour?.usedPercentage),
    [10, 20],
  );
  assert.equal(reopened.rateLimits.readRateLimits()?.fiveHour?.usedPercentage, 20);
  reopened.close();
});

test('the weekly projection is fitted from the last reset, not across it', () => {
  const now = T0 + 300 * 60_000;
  const at = (minutesBeforeNow: number, sevenDay: number): AccountRateLimits => ({
    fiveHour: null,
    sevenDay: { usedPercentage: sevenDay, resetsAt: new Date(now + 10 * 3_600_000).toISOString() },
    capturedAt: new Date(now - minutesBeforeNow * 60_000).toISOString(),
  });
  const p = allowanceRunway([at(600, 80), at(500, 95), at(400, 5), at(300, 20), at(200, 35), at(100, 50)], now);
  assert.ok(p !== null);
  assert.equal(p.usedPercentage, 50);
  assert.equal(p.fittedFrom, 4, 'only the readings from the reset onwards');
  assert.ok(p.ratePerHour !== null && Math.abs(p.ratePerHour - 9) < 0.5);
  assert.equal(p.beforeReset, true);
});

test('a flat week projects no exhaustion at all', () => {
  const now = T0 + 300 * 60_000;
  const flat = (minutesBeforeNow: number): AccountRateLimits => ({
    fiveHour: null,
    sevenDay: { usedPercentage: 30, resetsAt: new Date(now + 10 * 3_600_000).toISOString() },
    capturedAt: new Date(now - minutesBeforeNow * 60_000).toISOString(),
  });
  const p = allowanceRunway([flat(300), flat(200), flat(100)], now);
  assert.equal(p?.ratePerHour, null);
  assert.equal(p?.exhaustsAt, null);
  assert.equal(p?.beforeReset, null);
});

test('an account that reports no weekly window gets no burn-down', () => {
  assert.equal(allowanceRunway([reading(0, 40), reading(10, 50)], T0 + 300 * 60_000), null);
});
