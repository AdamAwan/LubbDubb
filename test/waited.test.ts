import { test } from 'node:test';
import assert from 'node:assert/strict';

import { waitedFor } from '../web/src/components/util.js';

test('waitedFor reads seconds, minutes and hours under a day, then whole days', () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  const ago = (ms: number): string => new Date(now - ms).toISOString();
  assert.equal(waitedFor(ago(42_000), now), '42s');
  assert.equal(waitedFor(ago(7 * 60_000), now), '7m');
  assert.equal(waitedFor(ago(3 * 3_600_000), now), '3h');
  assert.equal(waitedFor(ago(23 * 3_600_000), now), '23h');
  assert.equal(waitedFor(ago(50 * 3_600_000), now), '2d');
});
