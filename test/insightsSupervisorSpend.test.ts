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
import type { InsightsPagePayload } from '../src/wire.js';

// → docs/spec/25-insights.md#what-the-supervisors-cost

const usage = (costUsd: number) => ({
  costUsd,
  inputTokens: 1,
  outputTokens: 1,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
});

test('GET /api/insights splits supervisor cost by level, and what each wake did for it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-supspend-'));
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
  store.features.mark(30);

  const wake = (key: number, id: string, cost: number, acted: boolean): void => {
    store.supervisor.ensure(key);
    store.supervisor.startWake(key, id);
    if (acted) store.supervisor.appendFeed({ goal: key, wakeId: id, kind: 'action', text: 'did a thing' });
    store.supervisor.endWake(id, 'ok', usage(cost));
  };
  wake(12, 'g1', 1, true);
  wake(12, 'g2', 1, false);
  wake(14, 'g3', 2, true);
  wake(30, 'f1', 3, false);
  wake(-1, 'm1', 4, true);

  const { app } = await buildApp(system);
  const res = await app.inject({ method: 'GET', url: '/api/insights' });
  assert.equal(res.statusCode, 200, res.body);
  const { page } = res.json() as InsightsPagePayload;
  const by = Object.fromEntries(page.supervisors.map((s) => [s.level, s]));

  assert.deepEqual(
    page.supervisors.map((s) => s.level),
    ['goal', 'feature', 'module'],
    'a level that never woke is not drawn',
  );
  assert.equal(by['goal']?.supervisors, 2);
  assert.equal(by['goal']?.wakes, 3);
  assert.equal(by['goal']?.acted, 2);
  assert.equal(by['goal']?.costUsd, 4);
  assert.equal(by['goal']?.idleCostUsd, 1);
  assert.equal(by['goal']?.costPerActUsd, 2);
  assert.equal(by['feature']?.acted, 0);
  assert.equal(by['feature']?.costPerActUsd, null);
  assert.equal(by['feature']?.idleCostUsd, 3);
  assert.equal(by['module']?.costUsd, 4);
  assert.equal(by['module']?.costBeforeUsd, 0);

  const turns = page.records.find((r) => r.key === 'supervisor_turns');
  assert.deepEqual([...new Set(turns?.rows.map((r) => r[0]))].sort(), ['feature', 'goal', 'module']);

  await app.close();
  store.close();
});
