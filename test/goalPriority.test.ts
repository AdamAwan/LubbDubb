import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RuleDispatcher } from '../src/dispatcher/ruleDispatcher.js';
import type { DispatchContext } from '../src/dispatcher/dispatcher.js';
import { expeditedOrigins } from '../src/dispatcher/goalPriority.js';
import { pausedIssueNumbers } from '../src/goalPause.js';
import { buildFeatureBoard } from '../src/features/featureBoard.js';
import type { MirroredTicket } from '../src/store/tickets.js';
import { issueBranch } from '../src/dispatcher/issuePickup.js';
import type { Issue, Plan, PlanPart, PullRequest, WorldSnapshot } from '../src/types.js';
import { loadConfig } from '../src/config/config.js';
import { buildSystem, type System } from '../src/system/system.js';
import { buildApp } from '../src/server/app.js';
import { buildStateSnapshot } from '../src/server/stateSnapshot.js';
import { FakePtyBackend } from '../src/pty/fakeBackend.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { onePartPlanRows, spentAppraisalAttempts } from './support/plans.js';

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

const issue = (number: number, over: Partial<Issue> = {}): Issue => ({
  id: `i${number}`,
  number,
  title: `Issue ${number}`,
  body: 'b',
  labels: [],
  state: 'open',
  linkedPrNumber: null,
  ...over,
});

const pr = (number: number, branch: string, over: Partial<PullRequest> = {}): PullRequest => ({
  id: `p${number}`,
  number,
  title: `PR ${number}`,
  branch,
  ciStatus: 'failing',
  unresolvedComments: [],
  ...over,
});

const emptyWorld = { openPrs: [], issues: [], plans: [], parts: [] };

test('a flagged goal covers its whole origin subtree', () => {
  const covers = expeditedOrigins([{ originRef: 'issue:12', since: 'now' }], emptyWorld);
  for (const origin of [
    'issue:12',
    'issue:12:plan',
    'issue:12:appraisal',
    'issue:12:assess',
    'issue:12:retro',
    'issue:12:part:signer',
    'issue:12:validate:login',
  ])
    assert.equal(covers(origin), true, `${origin} is this goal's work`);
});

test('the subtree stops at the goal it names', () => {
  const covers = expeditedOrigins([{ originRef: 'issue:1', since: 'now' }], emptyWorld);
  assert.equal(covers('issue:19'), false);
  assert.equal(covers('issue:19:plan'), false);
  assert.equal(covers('issue:1:part:a'), true);
});

test('an unflagged goal, a job and a ticketless PR all answer false', () => {
  const covers = expeditedOrigins([{ originRef: 'issue:12', since: 'now' }], emptyWorld);
  assert.equal(covers('issue:13'), false);
  assert.equal(covers('job:abc'), false);
  assert.equal(covers('pr:99:ci'), false);
});

test('the pull requests a flagged goal opened are covered, by all three readings', () => {
  const covers = expeditedOrigins([{ originRef: 'issue:12', since: 'now' }], {
    openPrs: [
      pr(50, 'issue/12'),
      pr(51, 'issue/12/signer'),
      pr(52, 'issue/120'),
      pr(53, 'hand-cut'),
      pr(54, 'also-hand-cut'),
    ],
    issues: [issue(12, { linkedPrNumber: 53 })],
    plans: [{ id: 'pl1', originRef: 'issue:12' } as Plan],
    parts: [{ planId: 'pl1', slug: 'signer', prNumber: 54 } as PlanPart],
  });
  assert.equal(covers('pr:50:ci'), true);
  assert.equal(covers('pr:51:comments'), true);
  assert.equal(covers('pr:52:ci'), false, 'issue/120 is goal 120, not goal 12');
  assert.equal(covers('pr:53:ci'), true, 'the linked PR counts however its branch is named');
  assert.equal(covers('pr:54:ci-gate'), true, "a part's own PR counts off the part row");
});

test('a part of an unflagged plan is not covered by another goal being flagged', () => {
  const covers = expeditedOrigins([{ originRef: 'issue:12', since: 'now' }], {
    openPrs: [pr(60, 'hand-cut')],
    issues: [],
    plans: [{ id: 'pl2', originRef: 'issue:13' } as Plan],
    parts: [{ planId: 'pl2', slug: 'other', prNumber: 60 } as PlanPart],
  });
  assert.equal(covers('pr:60:ci'), false);
});

test("a flagged goal's plan part jumps the natural cross-rule order", async () => {
  const d = new RuleDispatcher();
  const world = { pullRequests: [pr(1, 'unrelated')], issues: [issue(101)] };
  const natural = await d.decide(ctx(world, { agentHeadroom: 1 }));
  assert.deepEqual(
    natural.upcoming?.map((q) => q.origin),
    ['pr:1:ci', 'issue:101:part:whole'],
  );

  const flagged = await d.decide(
    ctx(world, { agentHeadroom: 1, goalPriorities: [{ originRef: 'issue:101', since: 'now' }] }),
  );
  assert.deepEqual(
    flagged.upcoming?.map((q) => [q.origin, q.status]),
    [
      ['issue:101:part:whole', 'dispatching'],
      ['pr:1:ci', 'waiting'],
    ],
    'the flagged goal takes the slot the red build would have had',
  );
  assert.equal(flagged.upcoming?.[0]?.expedited, true, 'and the row says why it is first');
  assert.equal(flagged.upcoming?.[1]?.expedited, undefined, 'while an unflagged row keeps its old shape');
});

test("a flagged goal's pull request is lifted with it", async () => {
  const d = new RuleDispatcher();
  const result = await d.decide(
    ctx(
      { pullRequests: [pr(7, 'other'), pr(8, 'issue/55')], issues: [issue(55, { linkedPrNumber: 8 })] },
      { agentHeadroom: 1, goalPriorities: [{ originRef: 'issue:55', since: 'now' }], plans: [], planParts: [] },
    ),
  );
  assert.deepEqual(
    result.upcoming?.map((q) => [q.origin, q.status]),
    [
      ['pr:8:ci', 'dispatching'],
      ['pr:7:ci', 'waiting'],
    ],
  );
});

test('a manual job still takes the next free slot ahead of a flagged goal', async () => {
  const d = new RuleDispatcher();
  const result = await d.decide(
    ctx(
      { issues: [issue(101)] },
      {
        agentHeadroom: 1,
        goalPriorities: [{ originRef: 'issue:101', since: 'now' }],
        queuedJobs: [
          {
            id: 'j1',
            title: 'Manual',
            prompt: 'do it',
            kind: 'code',
            status: 'queued',
            originRef: null,
            branch: null,
            taskId: null,
            createdAt: 'now',
            updatedAt: 'now',
          } as never,
        ],
      },
    ),
  );
  assert.equal(result.upcoming?.[0]?.rule, 'manual-job', 'a manual request is distinct work, not a re-prioritisation');
});

test('a flagged goal is still held by its cooldown', async () => {
  const d = new RuleDispatcher();
  const result = await d.decide(
    ctx(
      { takenAt: '2026-07-21T00:00:30Z', issues: [issue(9)] },
      {
        goalPriorities: [{ originRef: 'issue:9', since: 'now' }],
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
    [['issue:9:part:whole', 'cooldown']],
    'flagged, first in the queue, and going nowhere until the cooldown lapses',
  );
  assert.ok(!result.actions.some((a) => a.type.startsWith('dispatch_')));
});

function build(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-prio-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      agentMode: 'raw',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), backend: new FakePtyBackend(), errorMirror: () => {} },
  );
}

test('the route flags a goal, clears it, and is idempotent both ways', async () => {
  const system = build();
  const { app } = await buildApp(system);
  try {
    const on = await app.inject({ method: 'POST', url: '/api/issues/4/priority', payload: { priority: true } });
    assert.equal(on.statusCode, 200);
    const [first] = system.store.priority.listGoalPriorities();
    assert.equal(first?.originRef, 'issue:4');

    await app.inject({ method: 'POST', url: '/api/issues/4/priority', payload: { priority: true } });
    const [again] = system.store.priority.listGoalPriorities();
    assert.equal(
      system.store.priority.listGoalPriorities().length,
      1,
      'one row, however many times the button is clicked',
    );
    assert.equal(again?.since, first?.since, 'and it still records when the operator decided');

    await app.inject({ method: 'POST', url: '/api/issues/4/priority', payload: { priority: false } });
    assert.deepEqual(system.store.priority.listGoalPriorities(), []);
    await app.inject({ method: 'POST', url: '/api/issues/4/priority', payload: { priority: false } });
    assert.deepEqual(system.store.priority.listGoalPriorities(), [], 'clearing what is already clear is not an error');

    const bad = await app.inject({ method: 'POST', url: '/api/issues/4/priority', payload: {} });
    assert.equal(bad.statusCode, 400, 'a body that names nothing asks for nothing');
  } finally {
    await app.close();
    await system.harness.idle();
    system.store.close();
  }
});

test('a flag survives the pulse that prunes stale queue arrangements', () => {
  const system = build();
  try {
    system.store.priority.setGoalPriority('issue:4', true);
    system.store.priority.reconcilePriorityOverrides([], 1);
    assert.equal(system.store.priority.listGoalPriorities().length, 1, 'the pruner has nothing to say about a flag');
  } finally {
    system.store.close();
  }
});

test('the snapshot ships the flag on the goal it was set against', () => {
  const system = build();
  try {
    system.store.priority.setGoalPriority('issue:4', true);
    system.store.world.setWorldBaseline({
      takenAt: '2026-08-17T00:00:00Z',
      pullRequests: [],
      issues: [issue(4), issue(5)],
    });
    const state = buildStateSnapshot(system);
    const flagged = state.world.issues.find((i) => i.number === 4);
    const plain = state.world.issues.find((i) => i.number === 5);
    assert.ok(flagged?.priority, 'the chip has something to draw');
    assert.equal(plain?.priority, null, 'and every other goal reads as not flagged');
  } finally {
    system.store.close();
  }
});

test('a flag on a Feature reaches the stories under it, and the pause reaches the same ones', () => {
  const kid = (number: number) => ({
    number,
    title: `Issue ${number}`,
    state: 'open' as const,
    issueType: 'User Story',
    workItemState: 'New',
  });
  const feature = issue(900, {
    issueType: 'Feature',
    children: [kid(390), kid(361)],
  });
  const story = issue(390, { issueType: 'User Story', children: [kid(377)] });
  const grandchild = issue(377, { issueType: 'Task' });
  const elsewhere = issue(500, { issueType: 'User Story' });
  const issues = [feature, story, grandchild, issue(361, { issueType: 'User Story' }), elsewhere];

  const covers = expeditedOrigins([{ originRef: 'issue:900', since: 'now' }], { ...emptyWorld, issues }, [
    'Feature',
    'Epic',
  ]);

  for (const origin of ['issue:900', 'issue:390', 'issue:390:plan', 'issue:361', 'issue:377']) {
    assert.ok(covers(origin), `${origin} is work the flagged Feature is asking for`);
  }
  assert.ok(!covers('issue:500'), 'a story under no flagged container is untouched');
  assert.ok(!covers('issue:5'), 'and so is an unrelated goal');

  // The two marks are one cascade, so a Feature expedited and a Feature paused name
  // the same span of work. Drifting apart is how the flag came to do nothing.
  const paused = pausedIssueNumbers([{ originRef: 'issue:900', since: 'now' }], issues, ['Feature', 'Epic']);
  assert.deepEqual(
    [...paused].sort((a, b) => a - b),
    [361, 377, 390, 900],
  );
});

test('a flagged Feature expedites the pull requests its stories opened', () => {
  const kid = (number: number) => ({
    number,
    title: `Issue ${number}`,
    state: 'open' as const,
    issueType: 'User Story',
    workItemState: 'New',
  });
  const issues = [
    issue(900, { issueType: 'Feature', children: [kid(390)] }),
    issue(390, { issueType: 'User Story', linkedPrNumber: 413 }),
  ];
  const covers = expeditedOrigins(
    [{ originRef: 'issue:900', since: 'now' }],
    { ...emptyWorld, issues, openPrs: [pr(413, issueBranch(390)), pr(999, 'issue/500')] },
    ['Feature', 'Epic'],
  );
  assert.ok(covers('pr:413'), 'a PR concern is usually the last thing between a story and the line');
  assert.ok(covers('pr:413:ci'), 'including its red build');
  assert.ok(!covers('pr:999'), 'a pull request under no flagged goal is untouched');
});

test('a flag on a story is exactly what it was before — nothing cascades off a non-container', () => {
  const issues = [issue(390, { issueType: 'User Story' }), issue(391, { issueType: 'User Story' })];
  const covers = expeditedOrigins([{ originRef: 'issue:390', since: 'now' }], { ...emptyWorld, issues }, [
    'Feature',
    'Epic',
  ]);
  assert.ok(covers('issue:390:part:one'));
  assert.ok(!covers('issue:391'), 'a sibling is not swept in');
});

test('a flag on a goal the mirror does not hold still covers its own subtree', () => {
  const covers = expeditedOrigins([{ originRef: 'issue:12', since: 'now' }], emptyWorld, ['Feature']);
  assert.ok(covers('issue:12:plan'), 'a mark on work the harness cannot see is still the operator’s instruction');
});

test('the board carries each Feature’s flag, so the card can draw and set it', () => {
  const NOW = '2026-09-21T09:00:00.000Z';
  const ticket = (number: number, parent: number): MirroredTicket => ({
    number,
    title: `Item ${number}`,
    labels: ['lubbdubb-watch'],
    state: 'open',
    workItemState: 'Active',
    url: null,
    createdAt: NOW,
    changedAt: NOW,
    firstSeenAt: NOW,
    tracking: 'live',
    issueType: 'User Story',
    parent: { number: parent, title: `Feature ${parent}` },
    lastReadAt: null,
  });
  const board = buildFeatureBoard({
    items: [ticket(1, 900), ticket(2, 901)],
    outcomes: new Map(),
    costs: new Map(),
    featureSlots: new Map(),
    sequences: new Map(),
    running: new Map(),
    deliveries: [],
    shortfalls: [],
    escalations: [],
    reach: [],
    landings: [],
    environments: [],
    containerTypes: ['Feature', 'Epic'],
    watchLabel: 'lubbdubb-watch',
    summaries: new Map(),
    standingKeys: new Map(),
    priorities: new Map([['issue:900', { originRef: 'issue:900', since: NOW }]]),
  });

  const flagged = board.features.find((f) => f.number === 900);
  const plain = board.features.find((f) => f.number === 901);
  assert.equal(flagged?.priority?.since, NOW, 'the flag reaches the card, as the pause already does');
  assert.equal(plain?.priority, null, 'and an unflagged Feature says so rather than going undefined');
});
