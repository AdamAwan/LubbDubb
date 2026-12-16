import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { RuleDispatcher } from '../src/dispatcher/ruleDispatcher.js';
import type { DispatchContext } from '../src/dispatcher/dispatcher.js';
import { pushCovers, pushStarts } from '../src/dispatcher/push.js';
import { withPush } from '../web/src/view/partStall.js';
import type { Issue, PullRequest, WorldSnapshot } from '../src/types.js';
import { buildApp } from '../src/server/app.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';
import { onePartPlanRows, spentAppraisalAttempts, workedAsOnePart } from './support/plans.js';

function ctx(world: Partial<WorldSnapshot>, over: Partial<DispatchContext> = {}): DispatchContext {
  const rows = (world.issues ?? []).map((i) => onePartPlanRows(i.number));
  return {
    world: { takenAt: 'now', pullRequests: [], issues: [], ...world },
    plans: rows.flatMap((r) => r.plans),
    planParts: rows.flatMap((r) => r.planParts),
    tasks: [],
    agents: [],
    openEscalations: [],
    queuedJobs: [],
    recentDecisions: (world.issues ?? []).flatMap((i) => spentAppraisalAttempts(i.number)),
    agentHeadroom: 3,
    ...over,
  };
}

const issue = (number: number): Issue => ({
  id: `i${number}`,
  number,
  title: `Issue ${number}`,
  body: 'b',
  labels: [],
  state: 'open',
  linkedPrNumber: null,
});

const pr = (number: number, branch: string): PullRequest => ({
  id: `p${number}`,
  number,
  title: `PR ${number}`,
  branch,
  ciStatus: 'failing',
  unresolvedComments: [],
});

test('a pr push covers every piece of that pull request’s work and nothing else', () => {
  assert.equal(pushCovers('pr:8', 'pr:8:comments'), true);
  assert.equal(pushCovers('pr:8', 'pr:8:ci'), true);
  assert.equal(pushCovers('pr:8', 'pr:80:ci'), false);
  assert.equal(pushCovers('issue:4:part:a', 'issue:4:part:a'), true);
  assert.equal(pushCovers('issue:4:part:a', 'issue:4:part:ab'), false);
  assert.equal(pushCovers('issue:4', 'issue:4:plan'), false, 'only a pull request push widens');
});

test('a pushed item starts with no headroom left, and goes first', async () => {
  const d = new RuleDispatcher();
  const world = { pullRequests: [pr(1, 'unrelated'), pr(2, 'other')], issues: [] };
  const result = await d.decide(ctx(world, { agentHeadroom: 0, pushes: ['pr:2'], plans: [], planParts: [] }));
  assert.deepEqual(
    result.upcoming?.map((q) => [q.origin, q.status, q.pushed]),
    [
      ['pr:2:ci', 'dispatching', true],
      ['pr:1:ci', 'waiting', undefined],
    ],
  );
  const started = result.actions.find((a) => a.type === 'dispatch_code_agent');
  assert.equal(started?.type === 'dispatch_code_agent' && started.pushed, true, 'the executor is told to skip the cap');
});

test('one push buys one start over the cap, however many origins it covers', () => {
  const starts = pushStarts(['pr:2']);
  assert.equal(starts('pr:2:comments'), true);
  assert.equal(starts('pr:2:ci'), false, 'the second concern waits for headroom like anything else');
  assert.equal(starts('pr:3:ci'), false);
});

test('a push lifts a cooldown that a goal flag does not', async () => {
  const d = new RuleDispatcher();
  const result = await d.decide(
    ctx(
      { takenAt: '2026-07-21T00:00:30Z', issues: [issue(9)] },
      {
        pushes: ['issue:9:part:whole'],
        recentDecisions: [
          ...spentAppraisalAttempts(9),
          {
            id: 'd1',
            cycleId: 'c',
            outcome: 'executed',
            detail: '',
            rule: null,
            admission: null,
            createdAt: '2026-07-21T00:00:00Z',
            action: { type: 'dispatch_code_agent', reason: 'r', originRef: 'issue:9:part:whole' },
          },
        ],
      },
    ),
  );
  assert.deepEqual(
    result.upcoming?.map((q) => [q.origin, q.status]),
    [['issue:9:part:whole', 'dispatching']],
  );
});

function supervised(overrides: Partial<Config> = {}): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-push-'));
  return buildSystem(
    loadSupervisedConfig({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      auth: { enabled: false } as never,
      ...overrides,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
}

test('a pushed part starts with no supervisor pick and over the agent cap, then the push clears', async () => {
  const system = supervised();
  const { app } = await buildApp(system);
  try {
    system.connector.inject({ kind: 'new_issue', number: 961, title: 'Bug 961' });
    workedAsOnePart(system.store, 961);
    system.runtimeControl.apply({ cap: 0 });
    await system.harness.runCycle('manual');
    assert.equal(system.store.tasks.listTasks().length, 0, 'unpicked, and no room anyway');

    const res = await app.inject({
      method: 'POST',
      url: '/api/upnext/push',
      payload: { origin: 'issue:961:part:whole', pushed: true },
    });
    assert.equal(res.statusCode, 200);
    await system.harness.idle();
    await system.harness.runCycle('manual');
    const tasks = system.store.tasks.listTasks();
    assert.deepEqual(
      tasks.map((t) => t.originRef),
      ['issue:961:part:whole'],
      'started without a pick, over a cap of zero',
    );
    await system.harness.runCycle('manual');
    assert.deepEqual(system.store.priority.listPushes(), [], 'one push, one start');
  } finally {
    await app.close();
    await system.harness.idle();
    system.store.close();
  }
});

test('the push route sets and clears, and refuses a body without a flag', async () => {
  const system = supervised();
  const { app } = await buildApp(system);
  try {
    await app.inject({ method: 'POST', url: '/api/upnext/push', payload: { origin: 'pr:5', pushed: true } });
    assert.deepEqual(
      system.store.priority.listPushes().map((p) => p.origin),
      ['pr:5'],
    );
    await app.inject({ method: 'POST', url: '/api/upnext/push', payload: { origin: 'pr:5', pushed: false } });
    assert.deepEqual(system.store.priority.listPushes(), []);
    const bad = await app.inject({ method: 'POST', url: '/api/upnext/push', payload: { origin: 'pr:5' } });
    assert.equal(bad.statusCode, 400);
  } finally {
    await app.close();
    await system.harness.idle();
    system.store.close();
  }
});

test('a pushed part says what is still in the way, and says so when nothing proposes it', () => {
  const part = { slug: 'a', status: 'ready', prNumber: 12 } as never;
  const state = (items: unknown[]) =>
    ({ jobs: [], upcoming: { cycleId: 'c', at: 'now', items, pushed: [{ origin: 'pr:12', since: 't' }] } }) as never;

  const none = withPush(state([]), 'issue:4', part, null, false);
  assert.deepEqual(none.push, { key: 'pr:12', on: true }, 'a part with a pull request pushes the pull request');
  assert.match(none.stall?.says ?? '', /nothing proposes work/);

  const held = withPush(
    state([{ origin: 'pr:12:comments', status: 'superseded', reason: 'another move asks first' }]),
    'issue:4',
    part,
    null,
    false,
  );
  assert.match(held.stall?.says ?? '', /^Pushed, still held/);
  assert.equal(held.stall?.detail, 'another move asks first');

  const moving = withPush(state([]), 'issue:4', part, null, true);
  assert.equal(moving.stall, null, 'a part with a live agent keeps its own line');
  assert.equal(moving.push, null, 'and offers no push');
});
