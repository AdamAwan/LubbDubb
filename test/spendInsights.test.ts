import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSpendGoals, phaseOf } from '../src/insights/spendInsights.js';
import type { Agent, Issue, IssueRun, LocalRun, Task, WorkNode } from '../src/types.js';

const T = '2026-08-04T09:00:00.000Z';

function agent(id: string, over: Partial<Agent> = {}): Agent {
  return {
    id,
    taskId: `task_${id}`,
    status: 'done',
    cwd: `/wt/${id}`,
    pid: 1,
    waitingReason: null,
    sessionId: null,
    startedAt: T,
    endedAt: T,
    costUsd: 1,
    inputTokens: 1000,
    outputTokens: 100,
    cacheReadTokens: null,
    cacheCreationTokens: null,
    numTurns: 3,
    steps: null,
    note: null,
    notedAt: null,
    resumedAt: null,
    resumeAttempts: 0,
    ...over,
  };
}

function task(id: string, originRef: string | null, title = `Task ${id}`): Task {
  return {
    id: `task_${id}`,
    kind: 'code',
    title,
    prompt: 'do it',
    branch: null,
    originRef,
    originTitle: null,
    originSummary: null,
    dispatchReason: null,
    status: 'done',
    agentId: id,
    createdAt: T,
    updatedAt: T,
  };
}

function node(ref: string, parentRef: string | null): WorkNode {
  return {
    ref,
    kind: 'pr',
    parentRef,
    baseRef: null,
    title: ref,
    status: 'open',
    terminal: false,
    provenance: null,
    firstSeenAt: T,
    lastSeenAt: T,
  };
}

function issue(number: number, title: string): Issue {
  return {
    id: `i${number}`,
    number,
    title,
    body: '',
    labels: [],
    state: 'open',
    linkedPrNumber: null,
  };
}

function run(number: number, title: string): IssueRun {
  return {
    originRef: `issue:${number}`,
    issueNumber: number,
    title,
    body: '',
    labels: [],
    linkedPrNumber: null,
    workItemState: null,
    startedAt: T,
    completedAt: null,
    outcome: null,
    dismissedAt: null,
    dismissNote: null,
    updatedAt: T,
  };
}

function localRun(id: string, originRef: string, over: Partial<LocalRun> = {}): LocalRun {
  return {
    id,
    originRef,
    ref: 'issue/9/one',
    dir: '/preview',
    commit: null,
    pid: 2,
    status: 'stopped',
    url: null,
    note: null,
    startedAt: T,
    endedAt: T,
    interruptedAt: null,
    lastSeenAt: null,
    costUsd: 1,
    inputTokens: 1000,
    outputTokens: 100,
    cacheReadTokens: null,
    cacheCreationTokens: null,
    numTurns: 4,
    ...over,
  };
}

function build(over: {
  agents?: Agent[];
  tasks?: Task[];
  nodes?: WorkNode[];
  issues?: Issue[];
  runs?: IssueRun[];
  localRuns?: LocalRun[];
}) {
  return buildSpendGoals({
    agents: over.agents ?? [],
    localRuns: over.localRuns ?? [],
    tasks: over.tasks ?? [],
    nodes: over.nodes ?? [],
    issues: over.issues ?? [],
    runs: over.runs ?? [],
  });
}

test('every origin shape lands in the phase it belongs to', () => {
  const phases: [string | null, string][] = [
    ['issue:12:plan', 'deliberation'],
    ['issue:12:appraisal', 'deliberation'],
    ['issue:12', 'build'],
    ['issue:12:part:auth', 'build'],
    ['issue:12:assess', 'evidence'],
    ['pr:41:ci', 'ci'],
    ['pr:41:ci-gate', 'ci'],
    ['pr:41:comments', 'landing'],
    ['job:sweep', 'job'],
    [null, 'other'],
  ];
  for (const [origin, phase] of phases) assert.equal(phaseOf(origin), phase, String(origin));
});

test('every pull-request concern but CI falls to landing, named or not', () => {
  for (const ref of [
    'pr:41',
    'pr:41:merge',
    'pr:41:mergeable',
    'pr:41:comment:c_7',
    'pr:41:reply',
    'pr:41:whatever-next',
  ])
    assert.equal(phaseOf(ref), 'landing', ref);
});

test('local runs are a phase of the same money on the goal', () => {
  const goal = build({
    agents: [agent('a1', { costUsd: 2 })],
    tasks: [task('a1', 'issue:9:part:one')],
    localRuns: [localRun('r1', 'issue:9', { costUsd: 0.5 }), localRun('r2', 'issue:9', { costUsd: 0.25 })],
  }).goals[0];
  assert.equal(goal?.costUsd, 2.75);
  assert.equal(goal?.localRuns, 2);
  assert.equal(goal?.byPhase.local, 0.75);
});

test("a pull request's spend joins its goal without joining its build", () => {
  const insights = build({
    agents: [agent('a1', { costUsd: 2 }), agent('a2', { costUsd: 8 }), agent('a3', { costUsd: 1 })],
    tasks: [task('a1', 'issue:12:part:auth'), task('a2', 'pr:41:ci'), task('a3', 'pr:41:comments')],
    nodes: [node('pr:41', 'issue:12:part:auth')],
    issues: [issue(12, 'Rate limit the ingest API')],
  });

  const goal = insights.goals[0];
  assert.ok(goal);
  assert.equal(goal.issueNumber, 12);
  assert.equal(goal.costUsd, 11, "the goal carries the pull request's spend");
  assert.equal(goal.title, 'Rate limit the ingest API');
  assert.equal(goal.byPhase.build, 2);
  assert.equal(goal.byPhase.ci, 8, 'four times the build went on getting the checks green');
  assert.equal(goal.byPhase.landing, 1, 'and the review it also needed is not folded in with them');
  assert.equal(insights.unattributedCostUsd, 0);
});

test('a goal’s phases add back up to the total its card shows', () => {
  const insights = build({
    agents: [agent('a1', { costUsd: 1.1 }), agent('a2', { costUsd: 2.2 }), agent('a3', { costUsd: 3.3 })],
    tasks: [task('a1', 'issue:9:plan'), task('a2', 'issue:9:part:one'), task('a3', 'pr:5:comments')],
    nodes: [node('pr:5', 'issue:9')],
  });

  for (const goal of insights.goals) {
    const summed = Object.values(goal.byPhase).reduce((a, b) => a + b, 0);
    assert.equal(Math.round(summed * 1e6) / 1e6, goal.costUsd, `#${goal.issueNumber} splits into its own total`);
  }
  assert.equal(insights.goals[0]?.costUsd, 6.6, 'and float noise never reaches the wire');
});

test('goals rank by cost, titled where the world still knows them', () => {
  const insights = build({
    agents: [agent('a1', { costUsd: 1 }), agent('a2', { costUsd: 9 })],
    tasks: [task('a1', 'issue:1'), task('a2', 'issue:2')],
    issues: [issue(1, 'The cheap one')],
  });

  assert.deepEqual(
    insights.goals.map((g) => [g.issueNumber, g.title]),
    [
      [2, null],
      [1, 'The cheap one'],
    ],
    'costliest first, and a goal off the world baseline draws as its number alone',
  );
});

test('a goal the world has forgotten is named from its run record', () => {
  const insights = build({
    agents: [agent('a1', { costUsd: 3 }), agent('a2', { costUsd: 2 })],
    tasks: [task('a1', 'issue:12'), task('a2', 'issue:99')],
    issues: [issue(12, 'Still open')],
    runs: [run(12, 'What it was called then'), run(99, 'Closed months ago')],
  });
  const named = new Map(insights.goals.map((g) => [g.issueNumber, g.title]));
  assert.equal(named.get(12), 'Still open');
  assert.equal(named.get(99), 'Closed months ago');
});

test('a goal older than the run record keeps its row and no title', () => {
  const insights = build({
    agents: [agent('a1', { costUsd: 1 })],
    tasks: [task('a1', 'issue:404')],
  });
  assert.equal(insights.goals.length, 1);
  assert.equal(insights.goals[0]?.title, null);
});
