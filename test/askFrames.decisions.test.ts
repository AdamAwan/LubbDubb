import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AskDraft, AskInputs } from '../src/asks/queue.js';
import { DECISION_CARDS } from '../src/asks/cards/decisions.js';
import { FAMILY_KINDS } from '../src/asks/cards/card.js';

function draft(over: Partial<AskDraft>): AskDraft {
  return {
    id: 'x',
    kind: 'plan',
    group: 'blocking',
    title: 't',
    summary: 't',
    subject: { type: 'escalation', escalationId: 'e1' },
    goalRef: 'issue:12',
    originRef: 'issue:12',
    agentId: null,
    agentLabel: null,
    holding: 0,
    opens: 'ask',
    raisedAt: '',
    ...over,
  } as AskDraft;
}

function inputs(over: Record<string, unknown> = {}): AskInputs {
  return {
    escalations: [{ id: 'e1', context: {} }],
    proposals: [{ id: 'p1', escalationId: 'e1', action: { planId: 'pl', prNumber: 7, checks: 3 } }],
    planParts: [
      { planId: 'pl', status: 'ready' },
      { planId: 'pl', status: 'ready' },
      { planId: 'pl', status: 'retired' },
    ],
    ...over,
  } as unknown as AskInputs;
}

const CASES: Record<keyof typeof DECISION_CARDS, Partial<AskDraft>> = {
  plan: {},
  amendment: { subject: { type: 'plan_amendment', amendmentId: 'amd_1' } },
  order: { subject: { type: 'feature_order', featureNumber: 500 }, note: '#12' },
  merge: {},
  shortfall: {},
  findings: { subject: { type: 'issue', issueNumber: 12 } },
  intake: { subject: { type: 'issue', issueNumber: 12 } },
  validation_plan: {},
  placement: { subject: { type: 'issue', issueNumber: 12 }, placementField: 'areaPath' },
  assign: { subject: { type: 'pull_request', prNumber: 9 }, prNumber: 9 },
  assigned: { subject: { type: 'pull_request', prNumber: 9 }, note: 'Required reviewer' },
  bot_pr: { subject: { type: 'pull_request', prNumber: 9 }, prNumber: 9, note: 'dependabot' },
};

test('every decision kind gives a single-line why, and waiting at most a line', () => {
  for (const kind of FAMILY_KINDS.decisions) {
    const f = DECISION_CARDS[kind].frame(draft({ kind, ...CASES[kind] }), inputs());
    assert.ok(f.why.length > 0 && f.why.length <= 200, kind);
    assert.ok(!f.why.includes('\n'), kind);
    if (f.waiting !== null) assert.ok(f.waiting.length <= 200 && !f.waiting.includes('\n'), kind);
  }
});

test('an authored whyYou and blocking win on escalation kinds', () => {
  const i = inputs({ escalations: [{ id: 'e1', context: { whyYou: 'Mine', blocking: 'Yours' } }] });
  for (const kind of ['plan', 'merge', 'shortfall', 'validation_plan'] as const) {
    assert.deepEqual(DECISION_CARDS[kind].frame(draft({ kind }), i), { why: 'Mine', waiting: 'Yours' });
  }
});

test('plan counts live parts and names the goal', () => {
  const f = DECISION_CARDS.plan.frame(draft({ kind: 'plan' }), inputs());
  assert.match(f.why, /2 parts/);
  assert.equal(f.waiting, '#12 can’t start building until the plan is approved');
});

test('merge names the PR from the proposal; a parked agent is said the standard way', () => {
  const f = DECISION_CARDS.merge.frame(draft({ kind: 'merge', agentId: 'a1', agentLabel: 'Ship it' }), inputs());
  assert.match(f.why, /PR #7/);
  assert.equal(f.waiting, 'The agent on “Ship it” is parked until you answer');
  assert.equal(
    DECISION_CARDS.merge.frame(draft({ kind: 'merge' }), inputs()).waiting,
    'PR #7 can’t merge until you say yes',
  );
});

test('validation_plan counts checks; placement waits on nothing', () => {
  assert.match(DECISION_CARDS.validation_plan.frame(draft({ kind: 'validation_plan' }), inputs()).why, /3 checks/);
  assert.equal(
    DECISION_CARDS.placement.frame(draft({ kind: 'placement', ...CASES.placement }), inputs()).waiting,
    null,
  );
});
