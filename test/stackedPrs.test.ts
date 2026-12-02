import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config/config.js';
import { buildSystem, type System } from '../src/system/system.js';
import { buildApp } from '../src/server/app.js';
import { buildStateSnapshot } from '../src/server/stateSnapshot.js';
import { FakePtyBackend } from '../src/pty/fakeBackend.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { FakeSlotProcesses } from '../src/worktree/fakeSlotProcesses.js';
import { WorktreeManager } from '../src/worktree/worktreeManager.js';
import { RuleDispatcher } from '../src/dispatcher/ruleDispatcher.js';
import { DEFAULT_COOLDOWN } from '../src/dispatcher/dispatchCooldown.js';
import { issuePickupStatus, type IssuePickupContext } from '../src/dispatcher/issuePickup.js';
import { basePrOf, inheritedCiFailure, prHealth } from '../src/pr/prHealth.js';
import { DEFAULT_PLANNING, resolvePlanRoute, plannerVerdict } from '../src/plans/planning.js';
import { currentPlanSummary, partsToRetire, planProgress } from '../src/plans/parts.js';
import type { DispatchContext } from '../src/dispatcher/dispatcher.js';
import type { Decision, Issue, Plan, PlanPart, PullRequest, WorldSnapshot } from '../src/types.js';
import { gitRepo } from './support/gitRepo.js';
import { findTask } from './support/tasks.js';

const enabled = { ...DEFAULT_PLANNING, enabled: true };

function pr(number: number, branch: string, over: Partial<PullRequest> = {}): PullRequest {
  return {
    id: `pr_${number}`,
    number,
    title: `PR ${number}`,
    branch,
    ciStatus: 'passing',
    baseBranch: 'main',
    unresolvedComments: [],
    ...over,
  };
}

function issue(number: number, over: Partial<Issue> = {}): Issue {
  return {
    id: `issue_${number}`,
    number,
    title: `Issue ${number}`,
    body: 'Do the thing.',
    state: 'open',
    labels: [],
    linkedPrNumber: null,
    ...over,
  };
}

function plan(over: Partial<Plan> = {}): Plan {
  return {
    id: 'plan_1',
    originRef: 'issue:12',
    title: 'Big thing',
    status: 'active',
    reason: 'Schema first.',
    diagnosis: null,
    approach: null,
    risks: null,
    outOfScope: null,
    alternatives: null,
    openQuestions: null,
    verification: null,
    evidence: [],
    document: null,
    watchHint: null,
    statusCommentRef: null,
    createdAt: '2026-07-25T00:00:00.000Z',
    updatedAt: '2026-07-25T00:00:00.000Z',
    ...over,
  };
}

function part(slug: string, seq: number, over: Partial<PlanPart> = {}): PlanPart {
  return {
    id: `plan_1:${slug}`,
    planId: 'plan_1',
    slug,
    seq,
    title: `The ${slug} part`,
    scope: `src/${slug}/`,
    rationale: null,
    acceptance: null,
    acceptanceMet: [],
    touches: [],
    size: null,
    expectedKind: null,
    outcomeKind: null,
    outcomeRef: null,
    outcomeSummary: null,
    dependsOn: [],
    branch: null,
    prNumber: null,
    status: 'ready',
    blockedReason: null,
    blockedBy: null,
    taskId: null,
    createdAt: '2026-07-25T00:00:00.000Z',
    updatedAt: '2026-07-25T00:00:00.000Z',
    ...over,
  };
}

function world(issues: Issue[], pullRequests: PullRequest[] = []): WorldSnapshot {
  return { takenAt: '2026-07-25T12:00:00.000Z', pullRequests, issues };
}

function context(issues: Issue[], extra: Partial<DispatchContext> = {}): DispatchContext {
  return {
    world: world(issues),
    tasks: [],
    agents: [],
    openEscalations: [],
    queuedJobs: [],
    agentHeadroom: 5,
    recentDecisions: [],
    ...extra,
  };
}

test('the base PR of a stack is resolved from the world, not from a plan', () => {
  const bottom = pr(40, 'issue/12/schema');
  const middle = pr(41, 'issue/12/api', { baseBranch: 'issue/12/schema' });
  const prs = [bottom, middle];
  assert.equal(basePrOf(middle, prs)?.number, 40);
  assert.equal(basePrOf(bottom, prs), null);
  assert.equal(basePrOf(pr(42, 'x', { baseBranch: undefined }), prs), null);
  assert.equal(basePrOf(middle, [{ ...bottom, merged: true }, middle]), null);
});

test('a red PR under a red base is inheriting; the bottom of the stack owns the failure', () => {
  const bottom = pr(40, 'issue/12/schema', { ciStatus: 'failing' });
  const middle = pr(41, 'issue/12/api', { baseBranch: 'issue/12/schema', ciStatus: 'failing' });
  const top = pr(42, 'issue/12/ui', { baseBranch: 'issue/12/api', ciStatus: 'failing' });
  const prs = [bottom, middle, top];
  assert.equal(inheritedCiFailure(bottom, prs), null, 'the bottom is where the failure actually is');
  assert.equal(inheritedCiFailure(middle, prs)?.number, 40);
  assert.equal(inheritedCiFailure(top, prs)?.number, 41);
  assert.equal(inheritedCiFailure(pr(43, 'z', { baseBranch: 'issue/12/schema' }), prs), null);
});

test('an Optional failure on the base is attributed, so no agent lands on the child', () => {
  const optional = [{ name: 'Typescript Code Formatter Validation', status: 'failing' as const, blocking: false }];
  const base = pr(40, 'part-one', { ciStatus: 'passing', ciChecks: optional });
  const child = pr(41, 'part-two', { baseBranch: 'part-one', ciStatus: 'passing', ciChecks: optional });
  assert.equal(inheritedCiFailure(child, [base, child])?.number, 40);
  assert.equal(inheritedCiFailure(base, [base, child]), null, 'the base owns its own failure');
});

test('attribution walks past a base whose own CI has not reported yet', () => {
  const prs = [
    pr(40, 'a', { ciStatus: 'failing' }),
    pr(41, 'b', { baseBranch: 'a', ciStatus: 'pending' }),
    pr(42, 'c', { baseBranch: 'b', ciStatus: 'failing' }),
  ];
  assert.equal(inheritedCiFailure(prs[2]!, prs)?.number, 40);
});

test('a base cycle the provider reports cannot spin the walk', () => {
  const prs = [pr(40, 'a', { baseBranch: 'b', ciStatus: 'failing' }), pr(41, 'b', { baseBranch: 'a' })];
  assert.equal(inheritedCiFailure(prs[0]!, prs), null);
});

test('health names the PR a failure was inherited from', () => {
  const bottom = pr(40, 'a', { ciStatus: 'failing' });
  const top = pr(41, 'b', { baseBranch: 'a', ciStatus: 'failing' });
  assert.deepEqual(prHealth(top, [bottom, top]).reasons, ['CI failing on base PR #40']);
  assert.deepEqual(prHealth(top).reasons, ['CI failing']);
  assert.deepEqual(prHealth(bottom, [bottom, top]).reasons, ['CI failing']);
});

test('rule `pr-ci-failing` fires on the bottom of a red stack and is suppressed above it', async () => {
  const prs = [
    pr(40, 'issue/12/schema', { ciStatus: 'failing' }),
    pr(41, 'issue/12/api', { baseBranch: 'issue/12/schema', ciStatus: 'failing' }),
    pr(42, 'issue/12/ui', { baseBranch: 'issue/12/api', ciStatus: 'failing' }),
  ];
  const result = await new RuleDispatcher().decide({ ...context([]), world: world([], prs) });
  const dispatched = result.actions
    .filter((a) => a.rule === 'pr-ci-failing')
    .map((a) => (a.type === 'dispatch_code_agent' ? a.branch : ''));
  assert.deepEqual(dispatched, ['issue/12/schema'], 'one agent, on the branch whose code is actually broken');
});

const MUTED = { checks: [{ match: 'Work item linking', onFailure: 'ignore' as const }] };
const ESCALATED = { checks: [{ match: 'Work item linking', onFailure: 'escalate' as const }] };

function mutedStack(rung: Partial<PullRequest> = {}): PullRequest[] {
  return [
    pr(1, 'feature/1', {
      ciStatus: 'failing',
      ciChecks: [{ name: 'Work item linking', status: 'failing', blocking: true }],
    }),
    pr(2, 'feature/2', {
      baseBranch: 'feature/1',
      ciStatus: 'failing',
      ciChecks: [{ name: 'CI build', status: 'failing', blocking: true }],
      ...rung,
    }),
  ];
}

test('a base red only on a muted check does not hold the rung above it', async () => {
  const result = await new RuleDispatcher({ ci: MUTED }).decide({ ...context([]), world: world([], mutedStack()) });
  const dispatched = result.actions
    .filter((a) => a.rule === 'pr-ci-failing')
    .map((a) => (a.type === 'dispatch_code_agent' ? a.originRef : ''));
  assert.deepEqual(dispatched, ['pr:2:ci'], 'nothing will ever fix the base, so the rung keeps its own build');
});

test('a base red only on an escalate-only check does not hold the rung above it', async () => {
  const result = await new RuleDispatcher({ ci: ESCALATED }).decide({
    ...context([]),
    world: world([], mutedStack()),
  });
  assert.deepEqual(result.actions.map((a) => a.rule).sort(), ['pr-ci-blocked', 'pr-ci-failing']);
});

test('a rung above a muted base keeps its own expired gate', async () => {
  const prs = mutedStack({
    ciChecks: [
      { name: 'CI build', status: 'failing', blocking: true },
      { name: 'Example-CI', status: 'pending', blocking: true, expired: true, requeueRef: 'eval-2-ci' },
    ],
  });
  const result = await new RuleDispatcher({
    ci: { checks: [...MUTED.checks, { match: 'CI build', onFailure: 'ignore' }] },
  }).decide({
    ...context([]),
    world: world([], prs),
  });
  assert.deepEqual(
    result.actions.map((a) => a.type),
    ['requeue_ci_check'],
  );
});

test('an ignored PR still counts as the base its children inherit from', async () => {
  const bottom = pr(40, 'issue/12/schema', { ciStatus: 'failing', labels: [] });
  const child = pr(41, 'issue/12/api', { baseBranch: 'issue/12/schema', ciStatus: 'failing' });
  const result = await new RuleDispatcher().decide({
    ...context([], { hiddenPrs: [bottom] }),
    world: world([], [child]),
  });
  assert.deepEqual(
    result.actions.map((a) => a.rule),
    ['idle'],
  );
});

test('suppressing CI does not suppress restacking — a stack keeps following its parent', async () => {
  const prs = [
    pr(40, 'issue/12/schema', { ciStatus: 'failing' }),
    pr(41, 'issue/12/api', {
      baseBranch: 'issue/12/schema',
      ciStatus: 'failing',
      mergeableState: 'behind',
    }),
  ];
  const result = await new RuleDispatcher().decide({ ...context([]), world: world([], prs) });
  assert.deepEqual(
    result.actions.map((a) => [a.rule, a.type]),
    [
      ['pr-base-update', 'update_pr_branch'],
      ['pr-ci-failing', 'dispatch_code_agent'],
    ],
  );
  const restack = result.actions.find((a) => a.type === 'update_pr_branch');
  assert.ok(restack && restack.type === 'update_pr_branch');
  assert.equal(restack.prNumber, 41);
  assert.equal(restack.base, 'issue/12/schema', 'the parent branch, not the integration branch');
});

test('a conflict on an inheriting PR is still notified to its running agent', async () => {
  const prs = [
    pr(40, 'issue/12/schema', { ciStatus: 'failing' }),
    pr(41, 'issue/12/api', { baseBranch: 'issue/12/schema', ciStatus: 'failing', mergeableState: 'dirty' }),
  ];
  const result = await new RuleDispatcher().decide({
    ...context([], {
      tasks: [task('t1', 'issue/12/api', 'issue:12:part:api')],
      agents: [{ id: 'a1', taskId: 't1', status: 'running' } as DispatchContext['agents'][number]],
    }),
    world: world([], prs),
  });
  const note = result.actions.find((a) => a.type === 'respond_to_agent');
  assert.ok(note && note.type === 'respond_to_agent');
  assert.match(note.response, /base branch issue\/12\/schema now conflicts/);
  assert.doesNotMatch(note.response, /CI is now failing/, "the child is not told to fix its parent's build");
});

test('a part held by the per-plan cap is queued as `capped`, not skipped', async () => {
  const dispatcher = new RuleDispatcher({
    pickup: { priorityLabels: {}, defaultPriority: 0, investigateLabel: 'investigate' },
    defaultBranch: 'main',
    planning: {
      ...enabled,
      maxConcurrentPartsPerIssue: 2,
    },
  });
  const parts = [part('a', 1), part('b', 2), part('c', 3)];
  const result = await dispatcher.decide(context([issue(12)], { plans: [plan()], planParts: parts }));

  const queue = (result.upcoming ?? []).filter((q) => q.rule === 'plan-part');
  assert.deepEqual(
    queue.map((q) => [q.origin, q.status]),
    [
      ['issue:12:part:a', 'dispatching'],
      ['issue:12:part:b', 'dispatching'],
      ['issue:12:part:c', 'capped'],
    ],
    'the third part is visible and explained, rather than vanishing',
  );
  assert.match(queue[2]!.reason, /2-part concurrency cap/);
  assert.deepEqual(
    result.actions.filter((a) => a.rule === 'plan-part').map((a) => (a.type === 'dispatch_code_agent' ? a.branch : '')),
    ['issue/12/a', 'issue/12/b'],
  );
});

test('an amended plan retires what it dropped, but never what has work in the world', () => {
  const existing = [
    part('a', 1, { status: 'merged', prNumber: 40, branch: 'issue/12/a' }),
    part('b', 2, { status: 'in_review', prNumber: 41, branch: 'issue/12/b' }),
    part('c', 3, { status: 'ready' }),
    part('d', 4, { status: 'pending' }),
  ];
  const retired = partsToRetire(existing, ['a', 'c']);
  assert.deepEqual(
    retired.map((p) => p.slug),
    ['d'],
    'b has an open PR — un-declaring it does not withdraw it',
  );
  assert.deepEqual(partsToRetire([part('e', 5, { status: 'retired' })], []), []);
});

test('retired parts drop out of the progress count but stay in the graph', () => {
  const parts = [
    part('a', 1, { status: 'merged' }),
    part('b', 2, { status: 'ready' }),
    part('c', 3, { status: 'retired' }),
  ];
  assert.deepEqual(planProgress(parts), { settled: 1, total: 2 });
});

test('a replan carries the current plan into the prompt, slugs included', async () => {
  const parts = [
    part('a', 1, { status: 'merged', prNumber: 40, branch: 'issue/12/a' }),
    part('b', 2, { status: 'ready', dependsOn: ['a'] }),
  ];
  const dispatcher = new RuleDispatcher({
    pickup: { priorityLabels: {}, defaultPriority: 0, investigateLabel: 'investigate' },
    defaultBranch: 'main',
    planning: enabled,
  });
  const result = await dispatcher.decide(
    context([issue(12)], { plans: [plan({ status: 'planning' })], planParts: parts }),
  );
  const planner = result.actions.find((a) => a.rule === 'issue-plan');
  assert.ok(planner && planner.type === 'dispatch_code_agent');
  assert.equal(planner.branch, 'plan/issue/12', 'the planner keeps its own branch namespace');
  assert.match(planner.prompt, /Amend the existing plan/);
  assert.match(planner.prompt, /"a": The a part \[merged, PR #40\]/);
  assert.match(planner.prompt, /"b": The b part \[ready, no branch yet, stacks on "a"\]/);
  assert.match(currentPlanSummary(plan({ status: 'planning' }), parts, '#'), /It was split because: Schema first\./);
});

test('a replan is not throttled by the planner that produced the plan it is amending', () => {
  const attempt: Decision = {
    id: 'd1',
    cycleId: 'c1',
    action: {
      type: 'dispatch_code_agent',
      originRef: 'issue:12:plan',
      reason: 'plan it',
    } as unknown as Decision['action'],
    outcome: 'executed',
    detail: '',
    rule: 'issue-plan',
    admission: null,
    createdAt: '2026-07-25T11:58:00.000Z',
  };
  const now = '2026-07-25T12:00:00.000Z';
  const requested = plan({ status: 'planning', updatedAt: '2026-07-25T11:59:00.000Z' });
  assert.equal(plannerVerdict(12, requested, now, [attempt], DEFAULT_COOLDOWN).kind, 'dispatch');
  assert.equal(plannerVerdict(12, null, now, [attempt], DEFAULT_COOLDOWN).kind, 'cooldown');
});

test('an attempt stamped in the same millisecond as the replan request is the *previous* planner’s', () => {
  const at = '2026-07-25T11:59:00.000Z';
  const attempt: Decision = {
    id: 'd1',
    cycleId: 'c1',
    action: {
      type: 'dispatch_code_agent',
      originRef: 'issue:12:plan',
      reason: 'plan it',
    } as unknown as Decision['action'],
    outcome: 'executed',
    detail: '',
    rule: 'issue-plan',
    admission: null,
    createdAt: at,
  };
  const requested = plan({ status: 'planning', updatedAt: at });
  assert.equal(plannerVerdict(12, requested, at, [attempt], DEFAULT_COOLDOWN).kind, 'dispatch');
});

test('a replan that spends its attempts falls back to the existing parts; with none it escalates', () => {
  const spent = { kind: 'hold' } as const;
  assert.deepEqual(resolvePlanRoute({ plan: plan({ status: 'planning' }), verdict: spent, existingParts: 2 }), {
    route: 'parts',
  });
  assert.deepEqual(resolvePlanRoute({ plan: null, verdict: spent }), { route: 'escalated', raise: null });
  assert.deepEqual(resolvePlanRoute({ plan: null, verdict: { kind: 'escalate', attempts: 3 } }), {
    route: 'escalated',
    raise: { attempts: 3 },
  });
});

test('a complete plan says how to get out of it, rather than reading as still in flight', () => {
  const parts = [part('a', 1, { status: 'merged' }), part('b', 2, { status: 'merged' })];
  const ctx: IssuePickupContext = {
    policy: { priorityLabels: {}, defaultPriority: 0, investigateLabel: 'investigate' },
    cooldown: DEFAULT_COOLDOWN,
    now: '2026-07-25T12:00:00.000Z',
    tasks: [],
    recentDecisions: [],
    openPrs: [],
    plans: [plan({ status: 'complete' })],
    planParts: parts,
    headroom: 5,
    paused: false,
  };
  const verdict = issuePickupStatus(issue(12), ctx);
  assert.equal(verdict.status, 'planning');
  assert.match(verdict.reasons[0]!, /plan complete — all 2 parts finished; close the issue or replan/);
  assert.equal(
    resolvePlanRoute({
      plan: plan({ status: 'planning' }),
      verdict: { kind: 'dispatch' },
      existingParts: 2,
    }).route,
    'planning',
  );
});

function task(id: string, branch: string, originRef: string): DispatchContext['tasks'][number] {
  return {
    id,
    kind: 'code',
    title: 't',
    branch,
    originRef,
    originTitle: null,
    originSummary: null,
    dispatchReason: null,
    status: 'running',
    agentId: 'a1',
    createdAt: '2026-07-25T00:00:00.000Z',
    updatedAt: '2026-07-25T00:00:00.000Z',
  };
}

function systemWithPlans(): { system: System; repoRoot: string } {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-'));
  const repoRoot = gitRepo();
  const config = loadConfig({
    selfUpdate: { enabled: false } as never,
    auth: { enabled: false } as never,
    labelPrefix: '',
    dbPath: ':memory:',
    agentMode: 'raw',
    deskRoot: join(dir, 'desk'),
    worktreeRoot: join(dir, 'wt'),
    repoRoot,
    heartbeatIntervalMs: 999_999,
    maxConcurrentAgents: 3,
  });
  const system = buildSystem(config, {
    backend: new FakePtyBackend(),
    gitObserver: new FakeGitObserver(),
    errorMirror: () => {},
  });
  return { system, repoRoot };
}

test('the plan graph reaches the cockpit, and replan sends it back to a planner', async () => {
  const { system } = systemWithPlans();
  const { app } = await buildApp(system);
  system.connector.inject({ kind: 'new_issue', number: 12, title: 'Big thing', body: 'Several PRs.' });
  const stored = system.store.plans.upsertPlan({
    originRef: 'issue:12',
    title: 'Big thing',
    status: 'active',
    reason: 'Schema first.',
  });
  system.store.plans.upsertPlanParts(stored.id, [
    {
      slug: 'schema',
      seq: 1,
      title: 'Schema',
      scope: 'src/store/',
      dependsOn: [],
      rationale: null,
      acceptance: null,
      touches: [],
      size: null,
      expectedKind: null,
    },
    {
      slug: 'api',
      seq: 2,
      title: 'API',
      scope: 'src/server/',
      dependsOn: ['schema'],
      rationale: null,
      acceptance: null,
      touches: [],
      size: null,
      expectedKind: null,
    },
  ]);

  const snapshot = await buildStateSnapshot(system);
  assert.deepEqual(
    snapshot.planParts.map((p) => [p.slug, p.status]),
    [
      ['schema', 'pending'],
      ['api', 'pending'],
    ],
  );
  assert.equal(snapshot.plans[0]?.originRef, 'issue:12');

  const replanned = await app.inject({ method: 'POST', url: `/api/plans/${stored.id}/replan` });
  assert.equal(replanned.statusCode, 200);
  await system.harness.idle();
  assert.equal(system.store.plans.getPlanByOrigin('issue:12')?.status, 'planning');
  assert.deepEqual(
    system.store.plans.listPlanParts(stored.id).map((p) => p.slug),
    ['schema', 'api'],
  );
  const planner = findTask(system.store, (t) => t.originRef === 'issue:12:plan');
  assert.equal(planner?.branch, 'plan/issue/12');
  assert.match(planner!.prompt, /Amend the existing plan/);
  assert.match(planner!.prompt, /"schema": Schema/);

  assert.equal((await app.inject({ method: 'POST', url: '/api/plans/nope/replan' })).statusCode, 404);
  await app.close();
  system.store.close();
});

test("a part's stale stored base is harmless, because `ensure` is reuse-first", async () => {
  const repoRoot = gitRepo();
  const worktrees = mkdtempSync(join(tmpdir(), 'lubbdubb-wt-'));
  const manager = new WorktreeManager(
    repoRoot,
    worktrees,
    { size: 4, held: () => false },
    join(repoRoot, '.preview'),
    undefined,
    new FakeSlotProcesses(),
  );

  execFileSync('git', ['branch', 'issue/12/schema'], { cwd: repoRoot });
  const first = await manager.ensure('issue/12/api', 'issue/12/schema');
  const parentSha = execFileSync('git', ['rev-parse', 'issue/12/api'], { cwd: repoRoot, encoding: 'utf8' }).trim();

  const second = await manager.ensure('issue/12/api', 'main');
  assert.equal(second, first);
  assert.equal(
    execFileSync('git', ['rev-parse', 'issue/12/api'], { cwd: repoRoot, encoding: 'utf8' }).trim(),
    parentSha,
  );

  await assert.rejects(() => manager.ensure('issue/12/ui', 'no/such/branch'), /resolves to no commit/);
});
