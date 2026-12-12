import { deliveredPlanRows } from './support/plans.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { Store } from '../src/store/store.js';
import { isGoalComplete, retainedRunIssues, runsToRecord } from '../src/runs/runs.js';
import { RuleDispatcher } from '../src/dispatcher/ruleDispatcher.js';
import type { DispatchContext } from '../src/dispatcher/dispatcher.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { buildApp } from '../src/server/app.js';
import type { Issue, IssueRun, Task } from '../src/types.js';

const NOW = '2026-07-28T12:00:00.000Z';

function build(overrides: Record<string, unknown> = {}): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-floor-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      maxConcurrentAgents: 3,
      ...overrides,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
}

function issue(over: Partial<Issue> = {}): Issue {
  return {
    id: 'i12',
    number: 12,
    title: 'Add the thing',
    body: 'please add the thing',
    labels: [],
    state: 'open',
    linkedPrNumber: null,
    ...over,
  };
}

function task(over: Partial<Task> = {}): Task {
  return {
    id: 't1',
    kind: 'code',
    title: 'Resolve issue #12',
    prompt: 'do it',
    branch: 'issue/12',
    originRef: 'issue:12',
    originTitle: null,
    originSummary: null,
    dispatchReason: null,
    status: 'done',
    agentId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

function run(over: Partial<IssueRun> = {}): IssueRun {
  return {
    originRef: 'issue:12',
    issueNumber: 12,
    title: 'Add the thing',
    body: 'please add the thing',
    labels: ['lubbdubb-watch'],
    linkedPrNumber: 31,
    workItemState: null,
    startedAt: NOW,
    completedAt: null,
    outcome: null,
    dismissedAt: null,
    dismissNote: null,
    updatedAt: NOW,
    ...over,
  };
}

const RECORD = {
  originRef: 'issue:12',
  issueNumber: 12,
  title: 'Add the thing',
  body: 'please add the thing',
  labels: ['lubbdubb-watch'],
  linkedPrNumber: null,
  workItemState: null,
  complete: false,
};

test('a run upserts, refreshes its snapshot, and freezes both instants', () => {
  const store = new Store(':memory:');
  assert.deepEqual(store.runs.listIssueRuns(), []);

  store.runs.recordIssueRun(RECORD);
  const first = store.runs.listIssueRuns();
  assert.equal(first.length, 1);
  assert.equal(first[0]!.completedAt, null, 'minted at pickup, with no completion');
  assert.equal(first[0]!.dismissedAt, null);
  assert.deepEqual(first[0]!.labels, ['lubbdubb-watch'], 'the labels ride the row, for the watch gates');
  const startedAt = first[0]!.startedAt;

  store.runs.recordIssueRun({ ...RECORD, title: 'Add the thing, renamed', body: 'reworded', complete: true });
  const again = store.runs.listIssueRuns();
  assert.equal(again.length, 1, 'one row, not two');
  assert.equal(again[0]!.title, 'Add the thing, renamed');
  assert.equal(again[0]!.body, 'reworded', 'the snapshot tracks the live issue');
  assert.equal(again[0]!.startedAt, startedAt, 'started_at is frozen across re-records');
  const completedAt = again[0]!.completedAt;
  assert.ok(completedAt, 'the completion instant is stamped once the signals say so');

  store.runs.recordIssueRun(RECORD);
  assert.equal(store.runs.listIssueRuns()[0]!.completedAt, completedAt, 'the completion instant is frozen too');
  store.close();
});

test('dismissing is one-way, idempotent, and stamps how the run ended', () => {
  const store = new Store(':memory:');
  store.runs.recordIssueRun(RECORD);

  assert.equal(store.runs.dismissIssueRun('issue:12'), true, 'the first dismissal changes the row');
  assert.equal(store.runs.dismissIssueRun('issue:12'), false, 'a second is a no-op');
  assert.equal(store.runs.dismissIssueRun('issue:99'), false, 'an unrecorded goal cannot be dismissed');
  const abandoned = store.runs.listIssueRuns()[0]!;
  assert.ok(abandoned.dismissedAt, 'the dismissal stands');
  assert.equal(abandoned.outcome, 'abandoned', 'a run nothing had judged was abandoned');

  store.runs.recordIssueRun({ ...RECORD, complete: true });
  assert.ok(store.runs.listIssueRuns()[0]!.dismissedAt, 'a re-record does not un-dismiss');

  store.runs.recordIssueRun({ ...RECORD, originRef: 'issue:13', issueNumber: 13, complete: true });
  store.runs.dismissIssueRun('issue:13');
  assert.equal(store.runs.listIssueRuns().find((r) => r.issueNumber === 13)!.outcome, 'judged');
  store.close();
});

test('floor_completions is carried into issue_runs, dismissals and all, then dropped', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'lubbdubb-migrate-')), 'db.sqlite');
  const raw = new Database(path);
  raw.exec(`CREATE TABLE floor_completions (
    origin_ref TEXT PRIMARY KEY, issue_number INTEGER NOT NULL, title TEXT NOT NULL,
    completed_at TEXT NOT NULL, dismissed_at TEXT, updated_at TEXT NOT NULL);
    INSERT INTO floor_completions VALUES ('issue:7', 7, 'Kept', '${NOW}', NULL, '${NOW}');
    INSERT INTO floor_completions VALUES ('issue:8', 8, 'Cleared', '${NOW}', '${NOW}', '${NOW}');`);
  raw.close();

  const store = new Store(path);
  const rows = store.runs.listIssueRuns();
  assert.equal(rows.length, 2, 'both rows carried');
  const kept = rows.find((r) => r.issueNumber === 7)!;
  assert.equal(kept.title, 'Kept');
  assert.equal(kept.startedAt, NOW, 'the only instant the old shape recorded dates both ends');
  assert.equal(kept.completedAt, NOW);
  assert.equal(kept.dismissedAt, null);
  const cleared = rows.find((r) => r.issueNumber === 8)!;
  assert.ok(cleared.dismissedAt, 'a dismissal the operator already made survives');
  assert.equal(cleared.outcome, 'judged', 'every old row was a completion');
  store.close();

  const check = new Database(path);
  const old = check.prepare(`SELECT name FROM sqlite_master WHERE name='floor_completions'`).get();
  assert.equal(old, undefined, 'the old table is gone, so the copy cannot run twice');
  check.close();

  const reopened = new Store(path);
  assert.equal(reopened.runs.listIssueRuns().length, 2);
  reopened.close();
});

test('isGoalComplete reads any of the four completion signals, but not more_work', () => {
  const none = { retrospectiveOrigins: [], conclusions: [], deliveries: [], shortfalls: [], plans: [], planParts: [] };
  assert.equal(isGoalComplete(12, none), false);

  assert.equal(isGoalComplete(12, { ...none, retrospectiveOrigins: ['issue:12'] }), true, 'a write-up');
  assert.equal(
    isGoalComplete(12, {
      ...none,
      deliveries: [
        {
          originRef: 'issue:12',
          summary: '',
          detail: null,
          by: 'assessor',
          agentId: null,
          taskId: null,
          decidedAt: 'T',
          updatedAt: 'T',
        },
      ],
    }),
    true,
    'a delivery',
  );
  assert.equal(
    isGoalComplete(12, {
      ...none,
      conclusions: [
        {
          originRef: 'issue:12',
          verdict: 'done',
          note: '',
          by: 'agent',
          agentId: null,
          taskId: null,
          createdAt: 'T',
          updatedAt: 'T',
        },
      ],
    }),
    true,
    'a done conclusion',
  );
  assert.equal(
    isGoalComplete(12, {
      ...none,
      conclusions: [
        {
          originRef: 'issue:12',
          verdict: 'more_work',
          note: '',
          by: 'agent',
          agentId: null,
          taskId: null,
          createdAt: 'T',
          updatedAt: 'T',
        },
      ],
    }),
    false,
    'more_work is not a finished goal',
  );
  assert.equal(
    isGoalComplete(12, {
      ...none,
      plans: [
        {
          id: 'p1',
          originRef: 'issue:12',
          title: '',
          status: 'complete',
          createdAt: 'T',
          updatedAt: 'T',
          discussing: false,
        } as never,
      ],
    }),
    true,
    'a complete plan',
  );
  assert.equal(
    isGoalComplete(12, {
      ...none,
      plans: [
        {
          id: 'p1',
          originRef: 'issue:12',
          title: '',
          status: 'active',
          createdAt: 'T',
          updatedAt: 'T',
          discussing: false,
        } as never,
      ],
    }),
    false,
    'an active plan is not done',
  );
});

test('a standing verdict of more_work outranks every piece of evidence', () => {
  const base = {
    retrospectiveOrigins: ['issue:12'],
    conclusions: [],
    deliveries: [],
    shortfalls: [],
    plans: [],
    planParts: [],
  };
  assert.equal(isGoalComplete(12, base), true, 'the write-up alone is enough');

  assert.equal(
    isGoalComplete(12, {
      ...base,
      shortfalls: [
        {
          originRef: 'issue:12',
          cause: 'plan',
          partSlug: null,
          summary: 'nothing was delivered — the fix is absent from the delivered state',
          detail: null,
          by: 'assessor',
          agentId: null,
          taskId: null,
          decidedAt: 'T',
          updatedAt: 'T',
        },
      ],
    }),
    false,
    'a standing shortfall was not consulted at all before',
  );

  assert.equal(
    isGoalComplete(12, {
      ...base,
      retrospectiveOrigins: [],
      conclusions: [
        {
          originRef: 'issue:12',
          verdict: 'more_work',
          note: 'there is more here',
          by: 'operator',
          agentId: null,
          taskId: null,
          createdAt: 'T',
          updatedAt: 'T',
        },
      ],
      plans: [{ id: 'p1', originRef: 'issue:12', title: '', status: 'complete', discussing: false } as never],
    }),
    false,
    "a complete plan used to argue with the operator's own toggle",
  );
});

test('a goal whose plan is being re-drawn is not stamped complete', () => {
  const signals = {
    retrospectiveOrigins: ['issue:12'],
    deliveries: [],
    shortfalls: [],
    conclusions: [
      {
        originRef: 'issue:12',
        verdict: 'done' as const,
        note: 'delivered in PR #31226',
        by: 'agent' as const,
        agentId: null,
        taskId: null,
        createdAt: 'T',
        updatedAt: 'T',
      },
    ],
    plans: [{ id: 'p1', originRef: 'issue:12', title: '', status: 'planning', discussing: false } as never],
    planParts: [],
  };
  assert.equal(isGoalComplete(12, signals), false);
  assert.deepEqual(
    runsToRecord([issue()], [], signals),
    [],
    'and with no prior work either, nothing is recorded at all',
  );
  assert.equal(runsToRecord([issue()], [task()], signals)[0]!.complete, false, 'the run is minted, unfinished');

  const settled = {
    ...signals,
    plans: [{ id: 'p1', originRef: 'issue:12', title: '', status: 'complete', discussing: false } as never],
  };
  assert.equal(isGoalComplete(12, settled), true);
});

test('runsToRecord mints at pickup, with the snapshot a retained run is dispatched from', () => {
  const none = { retrospectiveOrigins: [], conclusions: [], deliveries: [], shortfalls: [], plans: [], planParts: [] };
  const worked = issue({ labels: ['lubbdubb-watch'], linkedPrNumber: 31 });

  assert.deepEqual(runsToRecord([worked], [], none), [], 'an untouched goal is not a run');
  const [record] = runsToRecord([worked], [task()], none);
  assert.equal(record!.complete, false, 'worked and unfinished is still a run');
  assert.equal(record!.body, 'please add the thing', 'the body rides it — the assessor and the retro read it');
  assert.deepEqual(record!.labels, ['lubbdubb-watch'], 'and the labels, for the watch gates');
  assert.equal(record!.linkedPrNumber, 31);

  const declared = { ...none, retrospectiveOrigins: ['issue:12'] };
  assert.equal(runsToRecord([worked], [], declared)[0]!.complete, true);
});

test('retainedRunIssues is the forgotten, undismissed runs — and only those', () => {
  const runs = [
    run(),
    run({ originRef: 'issue:13', issueNumber: 13, title: 'Live', dismissedAt: null }),
    run({ originRef: 'issue:14', issueNumber: 14, title: 'Ended', dismissedAt: NOW, outcome: 'abandoned' }),
  ];
  const retained = retainedRunIssues(runs, [issue({ number: 13, id: 'i13' })]);
  assert.deepEqual(
    retained.map((i) => i.number),
    [12],
    'the live issue speaks for itself and a dismissed run is over',
  );
  assert.equal(retained[0]!.state, 'closed');
  assert.equal(retained[0]!.body, 'please add the thing', "the stub carries the run's snapshot, not an empty body");
  assert.deepEqual(retained[0]!.labels, ['lubbdubb-watch']);
});

function dispatchCtx(over: Partial<DispatchContext> = {}): DispatchContext {
  return {
    world: { takenAt: NOW, pullRequests: [], issues: [] },
    tasks: [],
    agents: [],
    openEscalations: [],
    queuedJobs: [],
    recentDecisions: [],
    agentHeadroom: 3,
    ...over,
  };
}

const closedIssue = issue({ state: 'closed' });

test('a retained run is still assessed after its ticket closed', async () => {
  const assessor = new RuleDispatcher();

  const closed = await assessor.decide(
    dispatchCtx({ world: { takenAt: NOW, pullRequests: [], issues: [closedIssue] }, tasks: [task()] }),
  );
  assert.deepEqual(
    closed.actions.filter((a) => a.type.startsWith('dispatch_')),
    [],
    "a closed issue nothing retains is not the harness's business",
  );

  const retained = await assessor.decide(
    dispatchCtx({
      world: { takenAt: NOW, pullRequests: [], issues: [closedIssue] },
      retainedIssues: [12],
      tasks: [task()],
      ...deliveredPlanRows(12),
    }),
  );
  const dispatched = retained.actions.filter((a) => a.type === 'dispatch_code_agent');
  assert.equal(dispatched.length, 1, 'the assessor runs on the run, not on the ticket');
  assert.equal(dispatched[0]!.originRef, 'issue:12:assess');
});

test('a retained run is written up after its ticket closed', async () => {
  const retro = new RuleDispatcher();
  const plan = await retro.decide(
    dispatchCtx({
      world: { takenAt: NOW, pullRequests: [], issues: [closedIssue] },
      retainedIssues: [12],
      tasks: [task()],
      deliveries: [
        {
          originRef: 'issue:12',
          summary: 'shipped',
          detail: null,
          by: 'assessor',
          agentId: null,
          taskId: null,
          decidedAt: NOW,
          updatedAt: NOW,
        },
      ],
    }),
  );
  const dispatched = plan.actions.filter((a) => a.type === 'dispatch_desk_agent');
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0]!.originRef, 'issue:12:retro');
});

test('a retained run is never picked up again, whatever the tracker says about it', async () => {
  const dispatcher = new RuleDispatcher();
  const live = await dispatcher.decide(dispatchCtx({ world: { takenAt: NOW, pullRequests: [], issues: [issue()] } }));
  assert.equal(
    live.actions.filter((a) => a.type === 'dispatch_code_agent').length,
    1,
    'the same issue, not retained, is picked up',
  );

  const held = await dispatcher.decide(
    dispatchCtx({ world: { takenAt: NOW, pullRequests: [], issues: [issue()] }, retainedIssues: [12] }),
  );
  assert.deepEqual(
    held.actions.filter((a) => a.type.startsWith('dispatch_')),
    [],
    'a goal the harness has already run at does not get a fresh agent',
  );
});

test('the pulse mints a run for a goal it has work under, before anything finishes it', async () => {
  const system = build();
  system.connector.inject({ kind: 'new_issue', number: 12, title: 'Add the thing' });
  await system.harness.runCycle('manual');
  assert.deepEqual(system.store.runs.listIssueRuns(), [], 'a goal nothing has started is not a run');

  const seeded = system.store.tasks.createTask({
    kind: 'code',
    title: 'Resolve issue #12',
    prompt: 'do it',
    branch: 'issue/12',
    originRef: 'issue:12',
  });
  system.store.tasks.updateTask(seeded.id, { status: 'done' });
  await system.harness.runCycle('manual');
  const rows = system.store.runs.listIssueRuns();
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.title, 'Add the thing', 'the title is captured while the issue is live');
  assert.equal(rows[0]!.completedAt, null, 'nothing has judged it yet');
  assert.equal(rows[0]!.dismissedAt, null);

  system.store.verdicts.recordDelivery({
    originRef: 'issue:12',
    summary: 'shipped',
    by: 'assessor',
    agentId: null,
    taskId: null,
  });
  await system.harness.runCycle('manual');
  assert.ok(system.store.runs.listIssueRuns()[0]!.completedAt, 'the completion is stamped once a verdict stands');
  system.store.close();
});

test("the snapshot marks a live goal's run and rebuilds a forgotten one", async () => {
  const system = build();
  const { store } = system;
  system.connector.inject({ kind: 'new_issue', number: 12, title: 'Present goal' });
  const seeded = store.tasks.createTask({
    kind: 'code',
    title: 'Resolve issue #12',
    prompt: 'do it',
    branch: 'issue/12',
    originRef: 'issue:12',
  });
  store.tasks.updateTask(seeded.id, { status: 'done' });
  await system.harness.runCycle('manual');

  store.runs.recordIssueRun({
    originRef: 'issue:99',
    issueNumber: 99,
    title: 'Forgotten goal',
    body: 'the goal, as it last stood',
    labels: [],
    linkedPrNumber: null,
    workItemState: null,
    complete: true,
  });
  store.scratch.recordRetrospective({
    originRef: 'issue:99',
    summary: 'It shipped in two parts.',
    document: '# done',
    agentId: 'a1',
    taskId: 't1',
  });

  const built = await buildApp(system);
  const app = built.app;
  const res = await app.inject({ method: 'GET', url: '/api/state' });
  const body = res.json();

  const present = (body.world.issues as { number: number; run?: { dismissed: boolean } }[]).find(
    (i) => i.number === 12,
  );
  assert.ok(present?.run, 'a goal the harness has worked carries its run');
  assert.equal(present!.run!.dismissed, false);

  const forgotten = body.retainedRuns as {
    number: number;
    title: string;
    body: string;
    state: string;
    pickup: { status: string; reasons: string[] };
    run?: { dismissed: boolean };
    retrospective?: { summary: string };
    stale?: { lastSeenAt: string; tracker: unknown };
  }[];
  const one = forgotten.find((i) => i.number === 99);
  assert.ok(one, 'a forgotten run is rebuilt so its report stays reachable');
  assert.equal(one!.title, 'Forgotten goal');
  assert.equal(one!.body, 'the goal, as it last stood', 'and so is the goal itself');
  assert.equal(one!.state, 'closed');
  assert.equal(one!.run?.dismissed, false);
  assert.equal(one!.pickup.status, 'retained');
  assert.deepEqual(one!.pickup.reasons, ['closed; run kept until you dismiss it']);
  assert.equal(one!.retrospective?.summary, 'It shipped in two parts.', 'its report rides the rebuilt issue');
  assert.equal(one!.stale?.lastSeenAt, store.runs.listIssueRuns().find((r) => r.issueNumber === 99)!.updatedAt);
  assert.equal(one!.stale?.tracker, null, 'no mirror, so no reading of what the tracker says now');
  assert.equal((present as { stale?: unknown }).stale, undefined, 'a live issue is never marked stale');

  await app.close();
  store.close();
});

test('a retained run says what the tracker now calls the item, off the mirror', async () => {
  const system = build();
  const { store } = system;
  store.runs.recordIssueRun({
    originRef: 'issue:99',
    issueNumber: 99,
    title: 'Forgotten goal',
    body: '',
    labels: ['lubbdubb-watch'],
    linkedPrNumber: 41,
    workItemState: 'Doing',
    complete: false,
  });
  store.tickets.recordSweep('2026-01-01T00:00:00.000Z', [
    {
      number: 99,
      title: 'Forgotten goal',
      labels: ['lubbdubb-watch'],
      state: 'closed',
      workItemState: 'Resolved',
      url: null,
      createdAt: '2026-01-02T00:00:00.000Z',
      changedAt: '2026-01-09T00:00:00.000Z',
    },
  ]);

  const built = await buildApp(system);
  const app = built.app;
  const body = (await app.inject({ method: 'GET', url: '/api/state' })).json();
  const one = (
    body.retainedRuns as {
      number: number;
      workItemState?: string;
      stale?: { tracker: { state: string; workItemState: string | null; changedAt: string } | null };
    }[]
  ).find((i) => i.number === 99);
  assert.ok(one);
  assert.equal(one!.workItemState, 'Doing');
  assert.deepEqual(one!.stale?.tracker, {
    state: 'closed',
    workItemState: 'Resolved',
    changedAt: '2026-01-09T00:00:00.000Z',
  });

  await app.close();
  store.close();
});

test('a retained run keeps its parent Feature, off the mirror, though it is gone from the world', async () => {
  const system = build();
  const { store } = system;
  store.runs.recordIssueRun({
    originRef: 'issue:99',
    issueNumber: 99,
    title: 'Closed story',
    body: '',
    labels: ['lubbdubb-watch'],
    linkedPrNumber: null,
    workItemState: 'Closed',
    complete: false,
  });
  const at = '2026-01-02T00:00:00.000Z';
  const closed = { title: 'Closed story', labels: [], state: 'closed' as const, workItemState: 'Closed', url: null };
  store.tickets.recordSweep(
    '2026-01-01T00:00:00.000Z',
    [{ number: 99, ...closed, createdAt: at, changedAt: at }],
    [{ number: 99, labels: [], workItemState: 'Closed', issueType: 'Story', parent: { number: 70, title: 'Ledger' } }],
  );

  const built = await buildApp(system);
  const body = (await built.app.inject({ method: 'GET', url: '/api/state' })).json();
  const one = (body.retainedRuns as { number: number; parent?: { number: number; title: string } | null }[]).find(
    (i) => i.number === 99,
  );
  assert.equal(one?.parent?.number, 70);
  assert.equal(one?.parent?.title, 'Ledger');

  await built.app.close();
  store.close();
});

test('dismissing ends the run — the card goes and it persists', async () => {
  const system = build();
  const { store } = system;
  store.runs.recordIssueRun({
    originRef: 'issue:99',
    issueNumber: 99,
    title: 'Forgotten goal',
    body: '',
    labels: [],
    linkedPrNumber: null,
    workItemState: null,
    complete: false,
  });

  const built = await buildApp(system);
  const app = built.app;

  const before = (await app.inject({ method: 'GET', url: '/api/state' })).json();
  assert.equal(
    (before.retainedRuns as { number: number }[]).some((i) => i.number === 99),
    true,
    'retained before dismissal — including an unfinished run, which #203 never recorded',
  );

  const dismiss = await app.inject({ method: 'POST', url: '/api/issues/99/dismiss-run' });
  assert.equal(dismiss.statusCode, 200);
  assert.equal(dismiss.json().ok, true);

  const after = (await app.inject({ method: 'GET', url: '/api/state' })).json();
  assert.equal(
    (after.retainedRuns as { number: number }[]).some((i) => i.number === 99),
    false,
    'gone after dismissal',
  );
  const row = store.runs.listIssueRuns()[0]!;
  assert.ok(row.dismissedAt, 'the dismissal persisted to the store');
  assert.equal(row.outcome, 'abandoned', 'nothing had judged it, so that is how it ended');

  const again = await app.inject({ method: 'POST', url: '/api/issues/99/dismiss-run' });
  assert.equal(again.statusCode, 409);

  await app.close();
  store.close();
});
