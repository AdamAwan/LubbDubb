import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { findTask } from './support/tasks.js';

// → docs/spec/supervisor.md#events

const GOAL = 31;

function build(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-left-work-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      gitObserver: new FakeGitObserver(),
      projectConfigFile: join(dir, 'absent.json'),
      errorMirror: () => {},
    },
  );
}

async function reviewWorkerEnded(system: System, pushed: boolean): Promise<void> {
  system.connector.inject({ kind: 'new_issue', number: GOAL, title: 'Two-part goal' });
  system.connector.inject({
    kind: 'new_pr',
    number: 70,
    title: 'Part api',
    branch: `issue/${GOAL}/api`,
    headSha: 'a1',
  });
  system.connector.inject({ kind: 'pr_comment', prNumber: 70, author: 'reviewer', body: 'Rename this.' });
  await system.harness.runCycle('manual');
  const task = findTask(system.store, (t) => t.originRef?.startsWith('pr:70') === true);
  assert.ok(task, 'the review worker was dispatched');
  system.store.supervisor.ensure(GOAL);
  system.store.tasks.updateTask(task.id, { status: 'done' });
  if (pushed) system.connector.inject({ kind: 'pr_pushed', prNumber: 70, headSha: 'b2' });
  await system.harness.runCycle('manual');
}

const leftWork = (system: System) =>
  system.store.supervisor.undeliveredEvents(GOAL).filter((e) => e.payload.status === 'left_work');

test('a review worker that ends without pushing, its threads still open, is told to the supervisor', async () => {
  const system = build();
  try {
    await reviewWorkerEnded(system, false);
    const events = leftWork(system);
    assert.equal(events.length, 1);
    assert.match(events[0]!.summary, /ended without pushing anything to #70, and 1 review thread\(s\) there are still/);
    await system.harness.runCycle('manual');
    assert.equal(leftWork(system).length, 1, 'said once');
  } finally {
    await system.harness.idle();
    system.store.close();
  }
});

test('a review worker that pushed is not', async () => {
  const system = build();
  try {
    await reviewWorkerEnded(system, true);
    assert.equal(leftWork(system).length, 0);
  } finally {
    await system.harness.idle();
    system.store.close();
  }
});
