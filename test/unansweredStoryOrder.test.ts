import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RuleDispatcher } from '../src/dispatcher/ruleDispatcher.js';
import { unansweredOrderReason } from '../src/sequence/readiness.js';
import { onePartPlanRows, spentAppraisalAttempts } from './support/plans.js';
import { planOrigin } from '../src/plans/planning.js';
import { partOrigin } from '../src/plans/parts.js';
import type { DispatchContext, QueueItem } from '../src/dispatcher/dispatcher.js';
import type { FeatureSequence, Issue, IssueRelative, Plan, PlanPart } from '../src/types.js';

const NOW = '2026-09-04T12:00:00.000Z';

const FEATURE: IssueRelative = {
  number: 500,
  title: 'Post-deploy watch windows',
  issueType: 'Feature',
  workItemState: 'Active',
  state: 'open',
};

function story(number: number, over: Partial<Issue> = {}): Issue {
  return {
    id: `i${number}`,
    number,
    title: `Story ${number}`,
    body: 'do the thing',
    labels: [],
    state: 'open',
    linkedPrNumber: null,
    issueType: 'User Story',
    parent: FEATURE,
    ...over,
  };
}

function order(over: Partial<FeatureSequence> = {}): FeatureSequence {
  return {
    originRef: 'issue:500',
    status: 'proposed',
    reason: 'the table has to exist before anything reads it',
    unsure: null,
    standingKey: 'k',
    edges: [{ issue: 12, dependsOn: 11, source: 'inferred', reason: 'reads the table #11 writes' }],
    members: [11, 12],
    answeredBy: null,
    answeredAt: null,
    agentId: 'a1',
    taskId: 't1',
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

function ctx(issues: Issue[], over: Partial<DispatchContext> = {}): DispatchContext {
  return {
    world: { takenAt: NOW, pullRequests: [], issues },
    tasks: [],
    agents: [],
    openEscalations: [],
    queuedJobs: [],
    recentDecisions: issues.flatMap((i) => spentAppraisalAttempts(i.number)),
    agentHeadroom: 5,
    featureSequences: [order()],
    ...over,
  };
}

function full(): RuleDispatcher {
  return new RuleDispatcher({ pickup: { sequencing: 'full' } });
}

function queued(upcoming: QueueItem[] | undefined, origin: string): QueueItem | undefined {
  return upcoming?.find((q) => q.origin === origin);
}

function planFor(issueNumber: number, status: Plan['status']): { plans: Plan[]; planParts: PlanPart[] } {
  const rows = onePartPlanRows(issueNumber);
  return { plans: rows.plans.map((p) => ({ ...p, status })), planParts: rows.planParts };
}

test('the reason names the Feature, what the story would wait on, and how it moves', () => {
  const reason = unansweredOrderReason({ feature: 500, wait: { on: [11], unworkable: [] } });
  assert.match(reason, /Feature #500/);
  assert.match(reason, /behind #11, which has not landed/);
  assert.match(reason, /accept, amend or decline/);
});

test('the planner of a story an unanswered order puts second waits, and says why', async () => {
  const issues = [story(11), story(12)];
  const { upcoming, actions } = await full().decide(ctx(issues));
  const held = queued(upcoming, planOrigin(12));
  assert.equal(held?.status, 'sequenced');
  assert.match(held?.reason ?? '', /proposed for Feature #500/);
  assert.ok(!actions.some((a) => a.type === 'dispatch_code_agent' && a.originRef === planOrigin(12)));
  assert.equal(queued(upcoming, planOrigin(11))?.status, 'dispatching', 'the first wave is not held');
});

test('the appraiser waits too', async () => {
  const issues = [story(11), story(12)];
  const { upcoming } = await full().decide(ctx(issues, { recentDecisions: [] }));
  assert.equal(queued(upcoming, 'issue:12:appraisal')?.status, 'sequenced');
});

test('a plan awaiting approval is not put to the operator while the order is unanswered', async () => {
  const issues = [story(11), story(12)];
  const { actions } = await full().decide(ctx(issues, planFor(12, 'awaiting_approval')));
  assert.ok(!actions.some((a) => a.type === 'propose_plan'));
});

test('the same plan is put to the operator once the order is answered', async () => {
  const issues = [story(11), story(12)];
  const { actions } = await full().decide(
    ctx(issues, { ...planFor(12, 'awaiting_approval'), featureSequences: [order({ status: 'declined' })] }),
  );
  assert.ok(actions.some((a) => a.type === 'propose_plan'));
});

test('an approved plan’s parts wait while the order is unanswered', async () => {
  const issues = [story(11), story(12)];
  const { upcoming } = await full().decide(ctx(issues, planFor(12, 'active')));
  assert.equal(queued(upcoming, partOrigin(12, 'whole'))?.status, 'sequenced');
});

test('the hold ends when the predecessor lands', async () => {
  const issues = [story(11, { state: 'closed' }), story(12)];
  const { upcoming, actions } = await full().decide(ctx(issues, planFor(12, 'awaiting_approval')));
  assert.notEqual(queued(upcoming, planOrigin(12))?.status, 'sequenced');
  assert.ok(actions.some((a) => a.type === 'propose_plan'));
});

test('a flagged goal is sent through the hold', async () => {
  const issues = [story(11), story(12)];
  const { upcoming } = await full().decide(ctx(issues, { goalPriorities: [{ originRef: 'issue:12', since: NOW }] }));
  assert.equal(queued(upcoming, planOrigin(12))?.status, 'dispatching');
});

test('below full sequencing an unanswered order holds nothing', async () => {
  const issues = [story(11), story(12)];
  const { upcoming } = await new RuleDispatcher({ pickup: { sequencing: 'links' } }).decide(ctx(issues));
  assert.equal(queued(upcoming, planOrigin(12))?.status, 'dispatching');
});
