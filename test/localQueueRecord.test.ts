import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StageContext } from '../src/dispatcher/rules/context.js';
import { localQueueRun } from '../src/dispatcher/rules/localQueueRun.js';
import { buildApp } from '../src/server/app.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/37-the-local-queue.md#the-entry, docs/spec/42-previews.md#an-operators-recording

function queued(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-local-record-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      validationRoot: join(dir, 'validation'),
      heartbeatIntervalMs: 999_999,
      auth: { enabled: false } as never,
      localQueue: {
        on: true,
        url: '',
        startLimitMs: 300_000,
        runLimitMs: 1_200_000,
        stallLimitMs: 300_000,
        skill: 'test-local',
      },
    }),
    { worktrees: new FakeWorktreeManager(), projectConfigFile: join(dir, 'absent.json'), errorMirror: () => {} },
  );
}

test("the operator queues a recording on a branch they name, and the run's brief drives that flow", async () => {
  const system = queued();
  const { app } = await buildApp(system);
  const res = await app.inject({
    method: 'POST',
    url: '/api/local-queue',
    payload: { issue: 284, kind: 'preview', ref: 'main', show: 'Apply a workflow to book checkouts' },
  });
  assert.equal(res.statusCode, 200, res.body);
  const entry = system.store.localQueue.queued()[0]!;
  assert.equal(entry.kind, 'preview');
  assert.equal(entry.ref, 'main');
  assert.equal(entry.askedBy, 'operator');
  assert.equal(entry.show, 'Apply a workflow to book checkouts');

  system.store.localQueue.start(entry.id, { commit: 'c1', head: 'c1', integration: 'c1' });
  const started = system.store.localQueue.get(entry.id)!;
  const candidates: { action: { prompt?: string } }[] = [];
  localQueueRun({
    localQueueRun: { entry: started, items: [], title: null, show: started.show, prs: [], landings: [] },
    activeOrigins: new Set(),
    candidates,
    validationRoot: system.config.validationRoot,
  } as unknown as StageContext);
  const prompt = candidates[0]?.action.prompt ?? '';
  assert.match(prompt, /`main`/);
  assert.match(prompt, /Apply a workflow to book checkouts/);
  assert.match(prompt, /Record one video of the flow/);
  await app.close();
  system.store.close();
});

test('a flow to show is refused on anything but a preview', async () => {
  const system = queued();
  const { app } = await buildApp(system);
  const res = await app.inject({
    method: 'POST',
    url: '/api/local-queue',
    payload: { issue: 284, kind: 'test', show: 'something' },
  });
  assert.equal(res.statusCode, 400);
  assert.equal(system.store.localQueue.queued().length, 0);
  await app.close();
  system.store.close();
});
