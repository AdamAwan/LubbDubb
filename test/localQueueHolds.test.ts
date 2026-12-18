import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StageContext } from '../src/dispatcher/rules/context.js';
import { localQueueRun } from '../src/dispatcher/rules/localQueueRun.js';
import { FakePortLister } from '../src/localRun/fakePortLister.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { buildApp } from '../src/server/app.js';
import { ENVIRONMENT_GOAL } from '../src/supervisor/environment.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import type { Issue, ProofItem, PullRequest } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { FakeStreamSpawner } from './support/fakeStream.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/local-queue.md

const GOAL = 12;
const URL = 'http://localhost:4999';

interface Bench {
  sys: System;
  dir: string;
  ports: FakePortLister;
  answers: { value: boolean };
  spawner: FakeStreamSpawner;
}

function bench(
  over: {
    dir?: string;
    dbPath?: string;
    url?: string;
    startLimitMs?: number;
    stopInstruction?: string;
  } = {},
): Bench {
  const dir = over.dir ?? mkdtempSync(join(tmpdir(), 'lubbdubb-local-holds-'));
  const ports = new FakePortLister();
  const answers = { value: false };
  const spawner = new FakeStreamSpawner();
  const sys = buildSystem(
    loadConfig({
      dbPath: over.dbPath ?? ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      validationRoot: join(dir, 'validation'),
      localRunRoot: join(dir, 'local-run'),
      heartbeatIntervalMs: 999_999,
      auth: { enabled: false } as never,
      localRun: { instruction: 'Start it.', stopInstruction: over.stopInstruction ?? '' } as never,
      localQueue: {
        on: true,
        url: over.url ?? '',
        startLimitMs: over.startLimitMs ?? 300_000,
        runLimitMs: 1_200_000,
        stallLimitMs: 1_200_000,
        skill: 'test-local',
      },
    }),
    {
      worktrees: new FakeWorktreeManager(),
      projectConfigFile: join(dir, 'absent.json'),
      errorMirror: () => {},
      portLister: ports,
      streamSpawner: spawner.spawn,
      localQueueProbe: () => Promise.resolve(answers.value),
      localQueuePrepare: () => Promise.resolve({ ok: true, commit: 'c0ffee12', head: 'c0ffee12', integration: 'aaa' }),
    },
  );
  sys.store.supervisor.ensure(GOAL);
  return { sys, dir, ports, answers, spawner };
}

function close(b: Bench): void {
  b.sys.store.close();
  rmSync(b.dir, { recursive: true, force: true });
}

function ask(b: Bench, goal = GOAL): string {
  return b.sys.localQueue.request({ goal, kind: 'test', items: [], ref: 'feat/x', askedBy: 'operator', why: 't' }).entry
    .id;
}

const told = (b: Bench, goal: number): string[] => b.sys.store.supervisor.undeliveredEvents(goal).map((e) => e.summary);

test('a stack no run owns blocks the queue by name, the environment supervisor is told once, and Stop reaches it', async () => {
  const b = bench();
  try {
    const checkout = b.sys.config.localRunRoot;
    b.ports.set(checkout, [5173]);
    const id = ask(b);
    await b.sys.localQueue.run();
    const entry = b.sys.store.localQueue.get(id)!;
    assert.equal(entry.status, 'blocked', 'no worker is dispatched to discover the ports are taken');
    assert.match(entry.endReason ?? '', /local-run checkout/);
    assert.match(entry.endReason ?? '', /5173/);
    assert.equal(b.sys.store.localQueue.running(), null);

    ask(b, 13);
    await b.sys.localQueue.run();
    assert.equal(b.sys.store.localQueue.running(), null, 'nothing else starts while it is held');
    const heldTold = told(b, ENVIRONMENT_GOAL).filter((t) => /held by/.test(t));
    assert.equal(heldTold.length, 1, heldTold.join('\n'));

    const { app } = await buildApp(b.sys);
    const res = await app.inject({ method: 'POST', url: '/api/local-queue/stop', payload: {} });
    assert.equal(res.statusCode, 200, res.body);
    await b.sys.localRun.stop();
    const errors = b.sys.store.errors.listErrors(20);
    assert.ok(
      JSON.stringify(errors).includes('still holds the environment'),
      'with nothing configured to stop it, the operator is told it is still up',
    );
    await app.close();

    b.ports.set(checkout, []);
    await b.sys.localQueue.run();
    assert.equal(b.sys.localQueue.held(), null);
    assert.equal(b.sys.store.localQueue.running()?.id, id, 'the blocked entry went back, and runs first');
  } finally {
    close(b);
  }
});

test('a run settled at boot without being brought back is taken down with the stop instruction', async () => {
  const b = bench({ stopInstruction: 'Stop the stack.' });
  try {
    const dir = b.sys.config.localRunRoot;
    mkdirSync(dir, { recursive: true });
    b.sys.store.localRuns.beginLocalRun({ originRef: 'issue:12', ref: 'main', dir, commit: 'abc', url: null });
    const outcome = b.sys.localRun.resumeInterrupted();
    assert.equal(outcome.outcome, 'settled');
    await new Promise((r) => setImmediate(r));
    const session = b.spawner.spawned.at(-1);
    assert.ok(session, 'a session was spawned to take the stack down');
    assert.equal(session.opts.cwd, dir);
    assert.match(session.writes.join('\n'), /Stop the stack\./);
    session.finish('stopped the stack');
    await b.sys.localRun.stop();
    assert.match(b.sys.store.localRuns.currentLocalRun()?.note ?? '', /Taken down/);
  } finally {
    close(b);
  }
});

test('with the queue on nothing else starts the environment, and a v1 run already live holds the queue', async () => {
  const b = bench();
  try {
    const dir = b.sys.config.localRunRoot;
    const live = b.sys.store.localRuns.beginLocalRun({ originRef: 'issue:7', ref: 'old', dir, commit: 'a', url: null });
    const { app } = await buildApp(b.sys);
    const res = await app.inject({ method: 'POST', url: '/api/local-run', payload: { issue: GOAL } });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(b.sys.store.localRuns.liveLocalRun()?.id, live.id, 'the route queued a look; it started nothing');
    assert.equal(b.sys.store.localQueue.queued()[0]?.kind, 'look');
    await app.close();

    b.sys.localQueue.drop(b.sys.store.localQueue.queued()[0]!.id, 'not this one', 'the test');
    const id = ask(b);
    await b.sys.localQueue.run();
    assert.equal(b.sys.store.localQueue.get(id)?.status, 'blocked');
    assert.match(b.sys.store.localQueue.get(id)?.endReason ?? '', /local run of issue:7/);
  } finally {
    close(b);
  }
});

test('an answer before the run starts is not the run’s: the entry is held, not started', async () => {
  const b = bench({ url: URL });
  try {
    b.answers.value = true;
    const id = ask(b);
    await b.sys.localQueue.run();
    const entry = b.sys.store.localQueue.get(id)!;
    assert.equal(entry.status, 'blocked');
    assert.match(entry.endReason ?? '', /already answering/);
    assert.ok(!entry.steps.some((s) => s.name === 'App answering'));

    b.answers.value = false;
    await b.sys.localQueue.run();
    const running = b.sys.store.localQueue.running()!;
    assert.equal(running.id, id);
    assert.equal(running.steps[0]?.name, 'Environment free');
    b.answers.value = true;
    await b.sys.localQueue.checkLimits();
    const { app } = await buildApp(b.sys);
    const payload = (await app.inject({ method: 'GET', url: '/api/local-queue' })).json();
    assert.equal(payload.running.answering, true);
    assert.equal(payload.running.freeAtStart, true, 'the page can say the answer is this run’s');
    await app.close();
  } finally {
    close(b);
  }
});

test('a run that answered is not killed by the start limit after the desk is rebuilt', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-local-rebuilt-'));
  const dbPath = join(dir, 'db.sqlite');
  const first = bench({ dir, dbPath, url: URL, startLimitMs: 1 });
  ask(first);
  await first.sys.localQueue.run();
  first.answers.value = true;
  await first.sys.localQueue.checkLimits();
  const id = first.sys.store.localQueue.running()!.id;
  first.sys.store.close();

  const after = bench({ dir, dbPath, url: URL, startLimitMs: 1 });
  try {
    after.answers.value = false;
    await new Promise((r) => setTimeout(r, 5));
    await after.sys.localQueue.checkLimits();
    const entry = after.sys.store.localQueue.get(id)!;
    assert.equal(entry.status, 'running', entry.endReason ?? '');
    assert.equal(entry.steps.filter((s) => s.name === 'App answering').length, 1);
  } finally {
    close(after);
  }
});

function issue(): Issue {
  return { id: 'i12', number: GOAL, title: 'Two parts', body: '', labels: [], state: 'open' } as unknown as Issue;
}

function pr(number: number, branch: string, merged: boolean): PullRequest {
  return {
    id: `p${number}`,
    number,
    title: branch,
    branch,
    ciStatus: 'success',
    unresolvedComments: [],
    headSha: `${number}aaaaaa`,
    merged,
    ...(merged ? { state: 'merged' } : {}),
  } as unknown as PullRequest;
}

function item(id: string, branch?: string): ProofItem {
  return {
    id,
    kind: 'local',
    looksFor: 'effect',
    what: id,
    how: 'test-local',
    passWhen: 'it works',
    ...(branch === undefined ? {} : { branch }),
  };
}

function twoParts(b: Bench, landed: boolean): void {
  b.sys.store.graph.recordWorkGraph([
    { ref: 'issue:12', kind: 'issue', parentRef: null, title: 'Two parts', status: 'open', terminal: false },
    { ref: 'pr:40', kind: 'pr', parentRef: 'issue:12', title: 'a', status: 'x', terminal: landed },
    { ref: 'pr:41', kind: 'pr', parentRef: 'issue:12', title: 'b', status: 'open', terminal: false },
  ]);
  b.sys.store.world.setWorldBaseline({
    takenAt: new Date().toISOString(),
    issues: [issue()],
    pullRequests: landed ? [pr(41, 'part/b', false)] : [pr(40, 'part/a', false), pr(41, 'part/b', false)],
    closedPullRequests: landed ? [pr(40, 'part/a', true)] : [],
  });
  b.sys.store.supervisor.writeProofPlan({
    goal: GOAL,
    items: [item('a-works', 'part/a'), item('b-works', 'part/b'), item('whole')],
    doneWhen: 'both parts work',
    cannotCheck: null,
  });
}

test('one landed part of two queues only the items its pull request proves, and the brief says the work has landed', async () => {
  const b = bench();
  try {
    await b.sys.localQueue.run();
    twoParts(b, true);
    b.sys.store.environments.carryLanding({
      prNumber: 40,
      goalRef: 'issue:12',
      sha: 'abc',
      onIntegration: true,
      mergedAt: new Date(Date.now() + 1000).toISOString(),
    });
    await b.sys.localQueue.run();
    const entry = b.sys.store.localQueue.running() ?? b.sys.store.localQueue.queued()[0];
    assert.ok(entry, 'the landed part is queued');
    assert.deepEqual(entry.items, ['a-works'], 'not the open part’s, nor the item that names no part');
    assert.equal(entry.ref, b.sys.config.defaultBranch);

    const started = b.sys.store.localQueue.get(entry.id)!;
    const candidates: { action: { prompt?: string } }[] = [];
    localQueueRun({
      localQueueRun: { entry: started, items: [], title: null, show: null, prs: [], landings: [] },
      activeOrigins: new Set(),
      candidates,
      validationRoot: b.sys.config.validationRoot,
      defaultBranch: b.sys.config.defaultBranch,
    } as unknown as StageContext);
    const landings = b.sys.store.environments.listGoalLandings();
    localQueueRun({
      localQueueRun: { entry: started, items: [], title: null, show: null, prs: [], landings },
      activeOrigins: new Set(),
      candidates,
      validationRoot: b.sys.config.validationRoot,
      defaultBranch: b.sys.config.defaultBranch,
    } as unknown as StageContext);
    assert.match(candidates[1]?.action.prompt ?? '', /has landed on `main`[^]*right thing to test/);
    assert.doesNotMatch(
      candidates[0]?.action.prompt ?? '',
      /has landed on `main`/,
      'without a landing it does not say so',
    );
  } finally {
    close(b);
  }
});

async function add(tools: McpTool[], args: Record<string, unknown>): Promise<ToolCallResult> {
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'local_queue_add', arguments: args } },
    tools,
  );
  return answer?.result as ToolCallResult;
}

test('local_queue_add on a goal with two open pull requests refuses to guess, and takes the one named', async () => {
  const b = bench();
  try {
    twoParts(b, false);
    b.sys.store.supervisor.writeProofPlan({
      goal: GOAL,
      items: [item('whole')],
      doneWhen: 'it works',
      cannotCheck: null,
    });
    const tools = buildSupervisorTools(b.sys.supervisor.deps, { goal: GOAL, wakeId: 'w1' });
    const refused = await add(tools, { reason: 'test my parts' });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0]?.text ?? '', /2 open pull requests[^]*#40[^]*#41[^]*`pr`/);
    assert.equal(b.sys.store.localQueue.queued().length, 0, 'nothing falls back to the integration branch');

    const taken = await add(tools, { pr: 41, reason: 'test part b' });
    assert.equal(taken.isError, undefined, taken.content[0]?.text);
    assert.equal(b.sys.store.localQueue.queued()[0]?.ref, 'part/b');
    assert.match(taken.content[0]?.text ?? '', /pull request #41/);

    const notMine = await add(tools, { pr: 99, reason: 'test something else' });
    assert.equal(notMine.isError, true);
  } finally {
    close(b);
  }
});

test('local_queue_add on a goal whose proof plan has no local item queues nothing', async () => {
  const b = bench();
  try {
    twoParts(b, false);
    b.sys.store.supervisor.writeProofPlan({
      goal: GOAL,
      items: [{ ...item('after-release'), kind: 'test' }],
      doneWhen: "branch-level correctness is covered by the PR build's test run",
      cannotCheck: null,
    });
    const tools = buildSupervisorTools(b.sys.supervisor.deps, { goal: GOAL, wakeId: 'w1' });
    const refused = await add(tools, { pr: 41, reason: 'test my branch' });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0]?.text ?? '', /no `local` item/);
    assert.equal(b.sys.store.localQueue.queued().length, 0);
  } finally {
    close(b);
  }
});
