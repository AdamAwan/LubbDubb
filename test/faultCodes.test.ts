import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faultCodeLabel, faultCodeOf, isFaultCode } from '../src/insights/faultCodes.js';

test('many messages telling the same thing come to one fault code', () => {
  const said = [
    { source: 'provider' as const, message: 'writing the answers onto PR 41 failed: read ECONNRESET', detail: null },
    {
      source: 'provider' as const,
      message: 'renaming PR 7 failed',
      detail: 'request to api.github.com failed, reason: socket hang up',
    },
  ];
  assert.deepEqual(
    said.map((s) => faultCodeOf(s)),
    ['provider.network', 'provider.network'],
  );
});

test('a rate limit answered with 403 is a rate limit, not a permission fault', () => {
  assert.equal(
    faultCodeOf({ source: 'provider', message: 'HTTP 403: You have exceeded a secondary rate limit', detail: null }),
    'provider.rate-limit',
  );
});

test('a fault nothing matches is the source’s other, and still a code', () => {
  const code = faultCodeOf({ source: 'cycle', message: 'something new happened', detail: null });
  assert.equal(code, 'cycle.other');
  assert.ok(isFaultCode(code));
  assert.equal(faultCodeLabel(code), 'Not yet given a code');
});

test('a key with an unknown source or cause is no fault code', () => {
  assert.equal(isFaultCode('provider'), false);
  assert.equal(isFaultCode('laptop.network'), false);
  assert.equal(isFaultCode('provider.gremlins'), false);
  assert.equal(isFaultCode('provider.network.extra'), false);
});
