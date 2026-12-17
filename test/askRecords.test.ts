import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askRecords } from '../src/insights/askRecords.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HumanTask } from '../src/types.js';
import { readInsightsPage } from '../src/insights/readInsights.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { buildSystem } from './support/system.js';

const T = '2026-03-10T12:00:00.000Z';

function task(id: string, resolvedAt: string | null, status: HumanTask['status']): HumanTask {
  return {
    id,
    title: id,
    detail: null,
    whyYou: null,
    blocking: null,
    originRef: null,
    partId: null,
    kind: 'ask',
    agentId: null,
    taskId: null,
    status,
    resolution: null,
    createdAt: T,
    updatedAt: resolvedAt ?? T,
    resolvedAt,
    dismissedAt: null,
  };
}

test('a declined ask is settled, and an open one has no settled time', () => {
  const later = '2026-03-10T14:00:00.000Z';
  const asks = askRecords({
    escalations: [],
    proposals: [],
    humanTasks: [task('done', later, 'done'), task('declined', later, 'declined'), task('open', null, 'open')],
  });
  assert.deepEqual(
    asks.map((a) => [a.title, a.settledAt, a.open]),
    [
      ['done', later, false],
      ['declined', later, false],
      ['open', null, true],
    ],
  );
});

/* → docs/spec/insights.md#vitals */
test('a verdict the verdict switch signed off is no ask: nobody was asked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-asks-'));
  const system = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), gitObserver: new FakeGitObserver(), errorMirror: () => {} },
  );
  const { store } = system;
  try {
    const verdict = (title: string) =>
      store.humanTasks.recordHumanTask({
        kind: 'outcome',
        title,
        detail: 'd',
        originRef: 'issue:12',
        agentId: null,
        taskId: null,
      }).task;
    const clicked = verdict('Sign off the verdict on #12');
    const passed = verdict('Sign off the verdict on #13');
    store.humanTasks.settleHumanTask(clicked.id, 'done', null);
    const settled = store.humanTasks.settleHumanTask(passed.id, 'done', 'verdict let go for bug fixes by you')!;
    store.autonomy.recordPass({
      kind: 'bug',
      signOff: 'verdict',
      goal: 12,
      ref: `human_task:${passed.id}:${settled.resolvedAt ?? settled.updatedAt}`,
      note: 'verdict let go for bug fixes by you',
    });
    const page = readInsightsPage(store, system.config, Date.now() + 1_000);
    assert.equal(page.vitals.askWaitMs.answered, 1, 'only the clicked verdict waited on anyone');
    const asked = page.records.find((r) => r.key === 'asks')!.rows.map((r) => r[1]);
    assert.deepEqual(asked, ['Sign off the verdict on #12']);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
