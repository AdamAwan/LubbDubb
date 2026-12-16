import { test } from 'node:test';
import assert from 'node:assert/strict';

import { prGates } from '../web/src/view/prGates.js';
import type { OpenPullRequest } from '../web/src/types.js';

const { buildFixtureState } = await import('./support/cockpitFixtures.js');

function pr(over: Partial<OpenPullRequest> = {}): OpenPullRequest {
  const base = buildFixtureState().world.pullRequests[0];
  assert.ok(base);
  return {
    ...base,
    ciStatus: 'passing',
    ciVerdict: { actionable: false, dispatch: [], escalate: [], ignored: [], urgent: false },
    unresolvedComments: [],
    review: {
      status: 'clear',
      mode: 'light',
      routeReason: null,
      summary: null,
      findings: [],
      addressed: false,
      reviewedAt: null,
      routedAt: null,
      agentId: null,
      routeAgentId: null,
      headSha: null,
    },
    ...over,
  };
}

const tones = (p: OpenPullRequest): string[] => prGates(p).gates.map((g) => g.tone);

test('all three gates passed read ready', () => {
  const gates = prGates(pr());
  assert.deepEqual(tones(pr()), ['pass', 'pass', 'pass']);
  assert.equal(gates.word, 'ready');
});

test('the word names the first gate not passed, in CI, review, comments order', () => {
  const comment = {
    id: 'c1',
    author: 'maya',
    body: 'nit',
    handled: false,
  } as OpenPullRequest['unresolvedComments'][number];
  const both = pr({ ciStatus: 'failing', unresolvedComments: [comment, { ...comment, id: 'c2' }] });
  assert.deepEqual(tones(both), ['fail', 'pass', 'yours']);
  assert.equal(prGates(both).word, 'CI failing');
  const comments = pr({ unresolvedComments: [comment, { ...comment, id: 'c2', handled: true }] });
  assert.equal(prGates(comments).word, '1 comment to resolve');
  assert.equal(prGates(comments).tone, 'yours');
});

test('a review the fleet has not run is the fleet’s turn', () => {
  const base = pr();
  assert.ok(base.review);
  const routed = pr({ review: { ...base.review, status: 'routed' } });
  assert.equal(prGates(routed).word, 'review not run');
  assert.equal(prGates(routed).tone, 'fleet');
});

test('an escalated CI failure is yours, a muted one passes', () => {
  const match = { name: 'e2e', pattern: 'e2e' } as unknown as OpenPullRequest['ciVerdict']['dispatch'][number];
  const escalated = pr({ ciStatus: 'failing', ciVerdict: { ...pr().ciVerdict, escalate: [match] } });
  assert.equal(prGates(escalated).gates[0].tone, 'yours');
  const muted = pr({ ciStatus: 'failing', ciVerdict: { ...pr().ciVerdict, ignored: [match] } });
  assert.equal(prGates(muted).gates[0].tone, 'pass');
});

test('with nothing read and nothing stuck there is no word', () => {
  const gates = prGates(pr({ ciStatus: 'unknown', review: undefined }));
  assert.deepEqual(
    gates.gates.map((g) => g.tone),
    ['none', 'none', 'pass'],
  );
  assert.equal(gates.word, null);
});
