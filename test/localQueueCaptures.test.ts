import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listRunCaptures, runCaptureDir } from '../src/localQueue/captures.js';
import { buildApp } from '../src/server/app.js';
import type { LocalQueuePayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/37-the-local-queue.md#what-a-run-records

function queued(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-local-queue-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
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
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
}

function ranWithFiles(system: System, files: Record<string, string>): string {
  const { entry } = system.store.localQueue.request({
    goal: 970,
    kind: 'test',
    items: [],
    ref: 'feat/970',
    askedBy: 'operator',
    why: 'see it',
  });
  system.store.localQueue.start(entry.id, { commit: 'c', head: 'c', integration: 'c' });
  const dir = runCaptureDir(system.config.validationRoot, system.store.localQueue.get(entry.id)!)!;
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return entry.id;
}

test("a run's videos and screenshots are listed by item, and nothing else in its folder is", () => {
  const system = queued();
  const id = ranWithFiles(system, {
    'sign-in/recording.webm': 'video',
    'sign-in/after.png': 'png',
    'top.jpg': 'jpg',
    'sign-in/notes.json': '{}',
  });
  const entry = system.store.localQueue.get(id)!;
  assert.deepEqual(listRunCaptures(system.config.validationRoot, entry), [
    { name: 'sign-in/after.png', kind: 'image', item: 'sign-in' },
    { name: 'sign-in/recording.webm', kind: 'video', item: 'sign-in' },
    { name: 'top.jpg', kind: 'image', item: null },
  ]);
  assert.deepEqual(listRunCaptures(system.config.validationRoot, { goal: 970, runId: null }), []);
  system.store.close();
});

test('the Local tab carries each capture with a URL that serves it, and serves nothing it did not list', async () => {
  const system = queued();
  const id = ranWithFiles(system, { 'sign-in/recording.webm': 'video', 'sign-in/notes.json': '{}' });
  writeFileSync(
    join(runCaptureDir(system.config.validationRoot, system.store.localQueue.get(id)!)!, '..', 'res.png'),
    'x',
  );
  const { app } = await buildApp(system);

  const payload = (await app.inject({ method: 'GET', url: '/api/local-queue' })).json() as LocalQueuePayload;
  const captures = payload.running?.captures ?? [];
  assert.equal(captures.length, 1);
  const served = await app.inject({ method: 'GET', url: captures[0]!.url });
  assert.equal(served.statusCode, 200);
  assert.equal(served.body, 'video');

  const base = `/validation-captures/local/${encodeURIComponent(id)}/`;
  for (const name of ['sign-in/notes.json', '../res.png', 'nothing.webm']) {
    const refused = await app.inject({ method: 'GET', url: base + encodeURIComponent(name) });
    assert.equal(refused.statusCode, 404, `${name} is not served`);
  }
  await app.close();
  system.store.close();
});
