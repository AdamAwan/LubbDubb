import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { buildLayerSpend } from '../src/insights/layerSpend.js';
import type { WakeFact } from '../src/insights/supervisorSpend.js';
import { buildSystem } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { InsightsPagePayload } from '../src/wire.js';

// → docs/spec/25-insights.md#spend-by-layer

const DAY = 24 * 3_600_000;
const NOW = 100 * DAY;
const window = { from: NOW - 7 * DAY, to: NOW };
const before = { from: NOW - 14 * DAY, to: NOW - 7 * DAY };

const wake = (level: WakeFact['level'], owner: number, costUsd: number, at = NOW - DAY): WakeFact => ({
  level,
  owner,
  at,
  costUsd,
  failed: false,
  acted: true,
});

test('spend by layer splits the window by who spent, and overhead is everything but the workers over the workers', () => {
  const spend = buildLayerSpend(
    {
      usageEvents: [
        { agentId: 'a', costUsd: 8, at: new Date(NOW - DAY).toISOString() },
        { agentId: 'b', costUsd: 2, at: new Date(NOW - DAY).toISOString() },
        { agentId: 'a', costUsd: 5, at: new Date(NOW - 10 * DAY).toISOString() },
      ],
      wakes: [
        wake('goal', 12, 3),
        wake('goal', 14, 1),
        wake('goal', 15, 2),
        wake('feature', 30, 4),
        wake('fleet', 0, 1, NOW - 10 * DAY),
      ],
      otherTurns: [{ at: NOW - DAY, costUsd: 1 }],
      workerUsdByGoal: new Map([
        [12, 2],
        [14, 8],
      ]),
    },
    window,
    before,
  );

  assert.deepEqual(
    spend.layers.map((l) => [l.layer, l.costUsd, l.costBeforeUsd]),
    [
      ['workers', 10, 5],
      ['goal', 6, 0],
      ['feature', 4, 0],
      ['fleet', 0, 1],
      ['other', 1, 0],
    ],
    'a layer that spent in neither week is left out',
  );
  assert.equal(spend.overhead, 11 / 10);
  assert.equal(spend.overheadBefore, 1 / 5);
  assert.deepEqual(
    spend.goals.map((g) => [g.goal, g.supervisorUsd, g.workerUsd, g.ratio]),
    [
      [15, 2, 0, null],
      [12, 3, 2, 1.5],
      [14, 1, 8, 0.125],
    ],
    'a goal whose workers spent nothing comes first, then the highest ratio',
  );
});

test('with no worker spend, overhead is null rather than infinite', () => {
  const spend = buildLayerSpend(
    { usageEvents: [], wakes: [wake('goal', 12, 3)], otherTurns: [], workerUsdByGoal: new Map() },
    window,
    before,
  );
  assert.equal(spend.overhead, null);
  assert.equal(spend.overheadBefore, null);
});

test('GET /api/insights carries spend by layer, with a goal supervisor set against its own workers', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-layers-'));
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

  const task = store.tasks.createTask({
    kind: 'code',
    title: 'build',
    prompt: 'p',
    branch: 'b',
    originRef: 'issue:12',
  });
  const agent = store.agents.createAgent({ taskId: task.id, cwd: '/wt', pid: null });
  store.agents.recordAgentUsage(agent.id, {
    costUsd: 4,
    inputTokens: 1,
    outputTokens: 1,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    numTurns: 1,
  });
  store.supervisor.ensure(12);
  store.supervisor.startWake(12, 'w1');
  store.supervisor.endWake('w1', 'ok', {
    costUsd: 6,
    inputTokens: 1,
    outputTokens: 1,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
  });

  const { app } = await buildApp(system);
  const res = await app.inject({ method: 'GET', url: '/api/insights' });
  assert.equal(res.statusCode, 200, res.body);
  const { page } = res.json() as InsightsPagePayload;
  assert.deepEqual(
    page.layers.layers.map((l) => [l.layer, l.costUsd]),
    [
      ['workers', 4],
      ['goal', 6],
    ],
  );
  assert.equal(page.layers.overhead, 1.5);
  assert.deepEqual(page.layers.goals, [{ goal: 12, workerUsd: 4, supervisorUsd: 6, ratio: 1.5 }]);

  await app.close();
  store.close();
});
