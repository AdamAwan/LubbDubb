import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proposedCaveats } from '../src/plans/planCaveats.js';
import { awaitsSignoff, signedOff, unsignedCaveat } from '../src/plans/supervisorSignoff.js';
import type { Action, Proposal } from '../src/types.js';

function proposal(caveats: unknown[]): Proposal {
  return {
    id: 'prop_1',
    kind: 'plan',
    ref: 'issue:12:plan',
    status: 'pending',
    action: { type: 'propose_plan', caveats } as unknown as Action,
    note: null,
    decidedBy: null,
    decidedAt: null,
    escalationId: 'esc_1',
    createdAt: '2026-12-09T00:00:00.000Z',
  };
}

const risks = { id: 'risks', label: 'Risks the planner named', detail: 'slow' };

test('a plan raised without its supervisor carries the unsigned line until it signs off', () => {
  const raised = proposal([risks, unsignedCaveat(12, false)]);
  assert.equal(awaitsSignoff(raised), true);

  const endorsed = proposal((signedOff(raised, 12, null) as unknown as { caveats: unknown[] }).caveats);
  assert.deepEqual(
    proposedCaveats(endorsed).map((c) => c.id),
    ['risks'],
  );
  assert.equal(awaitsSignoff(endorsed), false);

  const worried = proposal(
    (signedOff(raised, 12, 'build it under FISCAL.Common') as unknown as { caveats: unknown[] }).caveats,
  );
  const concerns = proposedCaveats(worried).find((c) => c.id === 'supervisor-concerns');
  assert.equal(concerns?.detail, 'build it under FISCAL.Common');
  assert.equal(awaitsSignoff(worried), false);
});
