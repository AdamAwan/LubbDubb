import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { buildSystem } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { buildOwnerLayer } from '../src/insights/ownerLayer.js';
import { rule } from '../src/supervisor/feature/featureReviews.js';
import type { InsightsPagePayload } from '../src/wire.js';

// → docs/spec/insights.md#what-the-feature-layer-adds

const FEATURE = 30;
const usage = { costUsd: 1, inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0 };

test('GET /api/insights counts what the feature supervisors settled for their goals', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-owners-'));
  const system = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), gitObserver: new FakeGitObserver(), errorMirror: () => {} },
  );
  const { store } = system;
  store.features.mark(FEATURE);
  store.features.setFeatureOf(12, FEATURE);
  for (const [goal, id] of [
    [12, 'g12'],
    [14, 'g14'],
  ] as const) {
    store.supervisor.ensure(goal);
    store.supervisor.startWake(goal, id);
    store.supervisor.endWake(id, 'ok', usage);
  }

  const ask = (prompt: string) =>
    store.features.ask({ feature: FEATURE, goal: 12, prompt, options: null, recommend: null, reason: 'why' });
  store.features.settle(ask('Which timezone?').id, 'answered', 'UTC', null);
  store.features.settle(ask('Whose is this?').id, 'forwarded', null, null);
  ask('Still thinking');

  const endorsed = store.plans.upsertPlan({ originRef: 'issue:12', title: 'One', status: 'awaiting_approval' });
  rule(system, endorsed.id, 'review', { status: 'endorsed', feature: FEATURE, note: null });
  rule(system, endorsed.id, 'check', { status: 'misaligned', feature: FEATURE, note: 'misses' });
  const doubted = store.plans.upsertPlan({ originRef: 'issue:16', title: 'Two', status: 'awaiting_approval' });
  rule(system, doubted.id, 'review', { status: 'concerns', feature: FEATURE, note: 'clash' });
  store.labels.use({
    question: 'send_back',
    label: 'misread',
    line: 'the ticket says weekly',
    goal: 16,
    subject: `plan:${doubted.id}`,
    by: 'feature #30',
  });
  store.plans.setFeatureReview(doubted.id, 'review', { status: 'due', feature: FEATURE, note: null });
  rule(system, doubted.id, 'review', { status: 'endorsed', feature: FEATURE, note: 'fixed' });
  for (const at of ['1', '2'])
    store.supervisor.enqueueEvent({
      goal: FEATURE,
      kind: 'review_departure',
      summary: 'PR #77 departs from the plan',
      dedupeKey: `review_departure:77:${at}`,
    });

  const { app } = await buildApp(system);
  const res = await app.inject({ method: 'GET', url: '/api/insights' });
  assert.equal(res.statusCode, 200, res.body);
  const { now, before } = (res.json() as InsightsPagePayload).page.owners;
  assert.equal(now.goals, 2);
  assert.equal(now.underFeature, 1, 'goal #14 is under no feature');
  assert.deepEqual([now.answered, now.forwarded, now.passedUp, now.open], [1, 1, 0, 1]);
  assert.deepEqual(
    [now.endorsed, now.concerns, now.unreviewed, now.undeclared],
    [2, 1, 0, 1],
    'a replanned plan keeps the concern its first review raised',
  );
  assert.deepEqual([now.aligned, now.misaligned, now.unchecked], [0, 1, 0]);
  assert.equal(now.departures, 2, 'each review that departed counts, though both were of one pull request');
  assert.equal(before.answered + before.endorsed + before.departures + before.goals, 0);

  await app.close();
  store.close();
});

test('buildOwnerLayer counts each fact in the week it happened, never both', () => {
  const window = { from: 100, to: 200 };
  const before = { from: 0, to: 100 };
  const wake = (owner: number, at: number) =>
    ({ level: 'goal', owner, at, costUsd: 1, failed: false, acted: true }) as const;
  const layer = buildOwnerLayer(
    {
      wakes: [wake(1, 150), wake(1, 160), wake(2, 50), { ...wake(30, 150), level: 'feature' }],
      labelUses: [],
      owners: {
        underFeature: new Set([1, 2]),
        questions: [
          { status: 'answered', at: 100 },
          { status: 'passed_up', at: 120 },
        ],
        rulings: [
          { which: 'review', status: 'passed', at: 190 },
          { which: 'check', status: 'passed', at: 20 },
        ],
        departures: [300],
      },
    },
    window,
    before,
  );
  assert.deepEqual(
    [layer.now.goals, layer.now.underFeature],
    [1, 1],
    'a goal woken twice is one goal; a feature is none',
  );
  assert.equal(layer.now.answered, 0, 'a fact on the edge belongs to the week it ends');
  assert.equal(layer.before.answered, 1);
  assert.equal(layer.now.passedUp, 1);
  assert.equal(layer.now.unreviewed, 1);
  assert.equal(layer.before.unchecked, 1);
  assert.equal(layer.now.departures + layer.before.departures, 0, 'a fact outside both weeks is not counted');
});
