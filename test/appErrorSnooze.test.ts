import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';
import { buildApp } from '../src/server/app.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeEnvironmentProber } from '../src/environments/fakeProber.js';
import { FakeAppErrorReader } from '../src/appErrors/fakeReader.js';
import { appErrorKey } from '../src/appErrors/key.js';
import { FakeUpstreamIssues } from '../src/tickets/fakeUpstream.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { activeSnoozes } from '../src/appErrors/view.js';
import type { EnvironmentConfig } from '../src/environments/policy.js';
import type { AppErrorGroupView, AppErrorsPayload } from '../src/wire.js';

// → docs/spec/app-errors.md#snooze-and-ignore

const ENVIRONMENTS: EnvironmentConfig[] = [{ name: 'test', at: 'unused', errors: { list: './errors.sh {since}' } }];
const KEY = appErrorKey('shop', 'Orders.Submit');
const DAY = 86_400_000;

function build(): System {
  const soon = new Date(Date.now() + 60_000).toISOString();
  const landed = 'c'.repeat(40);
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      heartbeatIntervalMs: 60_000,
      environments: ENVIRONMENTS,
      environmentProbeIntervalMs: 0,
      pool: { project: 'shop' },
      appErrorIntervalMs: 0,
      appErrorTriagePerDay: 0,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      environmentProber: new FakeEnvironmentProber({ test: ['aaa'] }),
      appErrorReader: new FakeAppErrorReader({
        test: JSON.stringify([
          {
            fingerprint: 'Orders.Submit',
            title: 'Orders.Submit threw',
            count: 5,
            firstSeen: soon,
            lastSeen: soon,
            operation: 'POST /orders',
            frames: ['src/Orders/OrderService.cs:118'],
          },
        ]),
      }),
      upstream: new FakeUpstreamIssues(),
      gitObserver: new FakeGitObserver().setChangedFiles(landed, ['src/Orders/OrderService.cs']),
      errorMirror: () => {},
    },
  );
  system.store.environments.recordGoalLanding({ prNumber: 1, goalRef: 'issue:412', sha: landed, mergedAt: null });
  system.store.environments.recordEnvironmentReach({
    sha: landed,
    environment: 'test',
    status: 'reached',
    detail: null,
  });
  return system;
}

async function call(system: System, method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) {
  const { app } = await buildApp(system);
  const res = await app.inject({ method, url, ...(payload === undefined ? {} : { payload }) });
  await app.close();
  return res;
}

async function group(system: System): Promise<AppErrorGroupView> {
  return (await call(system, 'GET', '/api/app-errors')).json<AppErrorsPayload>().environments[0]!.groups[0]!;
}

test('a snooze mutes the key on every goal, an un-snooze lets it back, and Ignore holds with no end', async () => {
  const system = build();
  await system.harness.runCycle();
  const before = await group(system);
  assert.equal(before.state, 'new');
  assert.equal(before.onGoal?.goalRef, 'issue:412');

  const snoozed = await call(system, 'POST', '/api/app-errors/snooze', { key: KEY, days: 7 });
  assert.equal(snoozed.statusCode, 200);
  const muted = await group(system);
  assert.equal(muted.state, 'steady', 'a snoozed group has not moved');
  assert.equal(muted.ignored, true);
  assert.equal(muted.onGoal, null, 'nothing puts a snoozed error on a goal');
  assert.equal(muted.link, null);
  assert.ok(muted.snooze?.until !== null && Date.parse(muted.snooze!.until!) > Date.now() + 6 * DAY);

  assert.equal((await call(system, 'POST', '/api/app-errors/unsnooze', { key: KEY })).statusCode, 200);
  assert.equal((await group(system)).onGoal?.goalRef, 'issue:412');
  assert.equal((await call(system, 'POST', '/api/app-errors/unsnooze', { key: KEY })).statusCode, 404);

  await call(system, 'POST', '/api/app-errors/snooze', { key: KEY, days: null });
  const ignored = await group(system);
  assert.equal(ignored.snooze?.until, null);
  assert.equal(ignored.onGoal, null);
});

test('a snooze is refused without a whole number of days, and one past its end no longer holds', async () => {
  const system = build();
  for (const days of [0, 1.5, 'week', 400])
    assert.equal((await call(system, 'POST', '/api/app-errors/snooze', { key: KEY, days })).statusCode, 400);

  const now = Date.now();
  const held = activeSnoozes(
    [
      { key: 'a', until: new Date(now - 1).toISOString(), at: '' },
      { key: 'b', until: new Date(now + DAY).toISOString(), at: '' },
      { key: 'c', until: null, at: '' },
    ],
    now,
  );
  assert.deepEqual([...held.keys()], ['b', 'c']);
});
