import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFeatureProgress } from '../src/features/featureProgress.js';
import { Store } from '../src/store/store.js';
import { ingestPlanDocument } from '../src/plans/planIngest.js';
import { validatePlanDocument } from '../src/plans/planDocument.js';
import type { QueueItem } from '../src/dispatcher/dispatcher.js';
import type { MirroredTicket } from '../src/store/tickets.js';
import type { FeatureSequence, Plan, PlanPart } from '../src/types.js';

function item(over: Partial<MirroredTicket> & { number: number }): MirroredTicket {
  return {
    title: `Item ${over.number}`,
    labels: [],
    state: 'open',
    workItemState: 'Active',
    url: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    changedAt: '2026-01-01T00:00:00.000Z',
    firstSeenAt: '2026-01-01T00:00:00.000Z',
    tracking: 'live',
    issueType: 'User Story',
    parent: { number: 900, title: 'Checkout' },
    lastReadAt: null,
    ...over,
  };
}

function plan(goal: number, status: Plan['status'] = 'active'): Plan {
  return { id: `plan-${goal}`, originRef: `issue:${goal}`, status } as Plan;
}

function part(
  goal: number,
  slug: string,
  seq: number,
  status: PlanPart['status'],
  over: Partial<PlanPart> = {},
): PlanPart {
  return {
    planId: `plan-${goal}`,
    slug,
    seq,
    title: slug,
    status,
    prNumber: null,
    dependsOn: [],
    ...over,
  } as PlanPart;
}

function queued(origin: string, status: QueueItem['status'], reason: string): QueueItem {
  return { origin, rule: 'plan-part', title: origin, kind: 'code', branch: null, status, reason } as QueueItem;
}

const FEATURE = item({ number: 900, issueType: 'Feature', parent: { number: 1, title: 'Epic' } });

function build(over: Partial<Parameters<typeof buildFeatureProgress>[0]> = {}) {
  return buildFeatureProgress({
    number: 900,
    items: [FEATURE, item({ number: 10 }), item({ number: 11 })],
    containerTypes: ['Feature', 'Epic'],
    plans: [plan(10), plan(11)],
    parts: [],
    sequence: null,
    queue: [],
    control: { cap: 2, paused: false, running: 2 },
    limits: null,
    reach: [],
    storyGates: new Map(),
    activeOrigins: new Set(),
    hasSummary: true,
    summariesOn: true,
    ...over,
  });
}

test('stories follow the order’s waves and their parts follow seq, with each part’s state', () => {
  const sequence = {
    originRef: 'issue:900',
    status: 'accepted',
    edges: [{ issue: 10, dependsOn: 11 }],
  } as unknown as FeatureSequence;
  const progress = build({
    sequence,
    parts: [part(10, 'ui', 2, 'pending', { dependsOn: ['api'] }), part(10, 'api', 1, 'in_review', { prNumber: 7 })],
  });
  assert.deepEqual(
    progress.stories.map((s) => [s.number, s.wave, s.waitsOn]),
    [
      [11, 0, []],
      [10, 1, [11]],
    ],
  );
  assert.deepEqual(
    progress.stories[1]?.parts.map((p) => [p.slug, p.state, p.prNumber]),
    [
      ['api', 'working', 7],
      ['ui', 'pending', null],
    ],
  );
});

test('a queue hold is grouped by its cause, and a ready part with no queue row says no reason is recorded', () => {
  const progress = build({
    parts: [part(10, 'api', 1, 'ready'), part(11, 'db', 1, 'ready')],
    queue: [queued('issue:10:part:api', 'capped', 'fleet at cap'), queued('issue:77:part:x', 'capped', 'elsewhere')],
  });
  assert.deepEqual(
    progress.holds.map((h) => [h.cause, h.story, h.part]),
    [
      ['fleet', 10, 'api'],
      ['notQueued', 11, 'db'],
    ],
  );
  assert.match(progress.holds[1]?.says ?? '', /no reason is recorded/);
});

test('with no cycle run yet, a ready part says there is no queue rather than going quiet', () => {
  const progress = build({ parts: [part(10, 'api', 1, 'ready')], queue: null });
  assert.match(progress.holds[0]?.says ?? '', /no cycle has run/);
});

test('a Feature with no account says why', () => {
  assert.equal(build().noAccount, null);
  assert.match(build({ hasSummary: false, summariesOn: false }).noAccount ?? '', /summaries are off/);
  assert.match(build({ hasSummary: false, items: [FEATURE] }).noAccount ?? '', /No story is mirrored/);
  assert.match(build({ hasSummary: false }).noAccount ?? '', /has been written yet/);
});

test('a ready part the plan-part rule passes over names the known cause', () => {
  const progress = build({
    parts: [part(10, 'api', 1, 'ready'), part(11, 'sign', 1, 'ready', { expectedKind: 'human' })],
    storyGates: new Map([[10, 'no watch label "lubbdubb"']]),
  });
  assert.deepEqual(
    progress.holds.map((h) => [h.cause, h.story, h.part]),
    [
      ['operator', 10, 'api'],
      ['operator', 11, 'sign'],
    ],
  );
  assert.match(progress.holds[0]?.says ?? '', /no watch label/);
  assert.match(progress.holds[1]?.says ?? '', /person to do/);
});

test('an unanswered order is the operator’s hold, and a part with a live agent is not called unqueued', () => {
  const sequence = { originRef: 'issue:900', status: 'proposed', edges: [] } as unknown as FeatureSequence;
  const progress = build({
    sequence,
    parts: [part(10, 'api', 1, 'ready'), part(11, 'db', 1, 'ready')],
    queue: [queued('issue:10:part:api', 'sequenced', 'nobody has answered the order')],
    activeOrigins: new Set(['issue:11:part:db']),
  });
  assert.deepEqual(
    progress.holds.map((h) => [h.cause, h.story]),
    [['operator', 10]],
  );
});

test('the first part users see is found across the order, with the unfinished parts in front of it', () => {
  const sequence = {
    originRef: 'issue:900',
    status: 'accepted',
    edges: [{ issue: 10, dependsOn: 11 }],
  } as unknown as FeatureSequence;
  const progress = build({
    sequence,
    parts: [
      part(11, 'schema', 1, 'merged'),
      part(11, 'api', 2, 'in_review'),
      part(10, 'components', 1, 'pending'),
      part(10, 'screen', 2, 'pending', {
        dependsOn: ['components'],
        visible: 'The checkout shows saved cards',
        flag: 'saved-cards',
      }),
    ],
  });
  assert.deepEqual(progress.firstVisible, {
    story: 10,
    part: 'screen',
    title: 'screen',
    visible: 'The checkout shows saved cards',
    flag: 'saved-cards',
    state: 'pending',
    ahead: 2,
  });
  assert.equal(build().firstVisible, null);
});

test('a plan document’s visible change and flag reach the stored part', () => {
  const parsed = validatePlanDocument({
    version: 1,
    reason: 'Saved cards.',
    parts: [
      { slug: 'api', title: 'API', scope: 'src/' },
      { slug: 'screen', title: 'Screen', scope: 'web/', visible: 'Checkout shows saved cards', flag: 'saved-cards' },
    ],
    validation: { hint: 'the checkout with a saved card' },
  });
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.error);
  const store = new Store(':memory:');
  ingestPlanDocument(store, { doc: parsed.document, originRef: 'issue:10', title: 'Saved cards' });
  const plan = store.plans.getPlanByOrigin('issue:10');
  const parts = plan === null ? [] : store.plans.listPlanParts(plan.id);
  assert.deepEqual(
    parts.map((p) => [p.slug, p.visible, p.flag]),
    [
      ['api', null, null],
      ['screen', 'Checkout shows saved cards', 'saved-cards'],
    ],
  );
});
