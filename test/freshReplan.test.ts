import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Config } from '../src/config/config.js';
import { RuleDispatcher } from '../src/dispatcher/ruleDispatcher.js';
import type { DispatchContext } from '../src/dispatcher/dispatcher.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import { buildApp } from '../src/server/app.js';
import { featureReplanLimit, freshReplanRefusal } from '../src/plans/freshReplan.js';
import { validatePlanDocument } from '../src/plans/planDocument.js';
import { ingestPlanDocument } from '../src/plans/planIngest.js';
import { DEFAULT_PLANNING } from '../src/plans/planning.js';
import { FEATURE_TOOL_NAMES } from '../src/supervisor/feature/featureTools.js';
import type { Issue, Plan, PlanPart, PullRequest } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/planning.md#replanning-from-scratch, docs/spec/feature-supervisor.md#a-plan-the-code-has-moved-past

const FEATURE = 50;
const GOAL = 12;
const AT = '2026-07-25T00:00:00.000Z';

function planRow(over: Partial<Plan> = {}): Plan {
  return {
    id: 'plan_1',
    originRef: `issue:${GOAL}`,
    title: 'Big thing',
    status: 'awaiting_approval',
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
    conflicts: null,
    featureReview: null,
    featureCheck: null,
    statusCommentRef: null,
    createdAt: AT,
    updatedAt: AT,
    ...over,
  };
}

function part(slug: string, over: Partial<PlanPart> = {}): PlanPart {
  return {
    id: `plan_1:${slug}`,
    planId: 'plan_1',
    slug,
    seq: 1,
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
    createdAt: AT,
    updatedAt: AT,
    ...over,
  };
}

function issue(number: number): Issue {
  return {
    id: `issue_${number}`,
    number,
    title: `Issue ${number}`,
    body: 'Do the thing.',
    state: 'open',
    labels: [],
    linkedPrNumber: null,
  };
}

function context(plan: Plan, parts: PlanPart[]): DispatchContext {
  return {
    world: { takenAt: AT, pullRequests: [], issues: [issue(GOAL)] },
    tasks: [],
    agents: [],
    openEscalations: [],
    queuedJobs: [],
    agentHeadroom: 5,
    recentDecisions: [],
    plans: [plan],
    planParts: parts,
  };
}

async function plannerPrompt(plan: Plan, parts: PlanPart[]): Promise<string> {
  const dispatcher = new RuleDispatcher({
    pickup: { priorityLabels: {}, defaultPriority: 0, investigateLabel: 'investigate' },
    defaultBranch: 'main',
    planning: DEFAULT_PLANNING,
  });
  const result = await dispatcher.decide(context(plan, parts));
  const planner = result.actions.find((a) => a.rule === 'issue-plan');
  assert.ok(planner && planner.type === 'dispatch_code_agent');
  return planner.prompt;
}

test('a replan from scratch is planned cold: the planner is not shown the plan it replaces', async () => {
  const parts = [part('old-slug')];
  const fresh = { at: AT, by: 'feature #50', why: 'The export module was rewritten.', pending: true };
  const cold = await plannerPrompt(planRow({ status: 'planning', freshReplan: fresh }), parts);
  assert.doesNotMatch(cold, /Amend the existing plan/);
  assert.doesNotMatch(cold, /old-slug/);
  assert.match(cold, /This is a replan from scratch/);
  assert.match(cold, /The export module was rewritten\./);

  const amend = await plannerPrompt(planRow({ status: 'planning', freshReplan: { ...fresh, pending: false } }), parts);
  assert.match(amend, /Amend the existing plan/, 'a settled request leaves Replan amending');
});

test('a replan from scratch is refused where any part has started', () => {
  assert.equal(freshReplanRefusal(planRow(), [part('a'), part('b', { status: 'retired' })]), null);
  assert.equal(freshReplanRefusal(planRow({ status: 'active' }), [part('a', { status: 'blocked' })]), null);
  assert.match(freshReplanRefusal(planRow(), [part('a', { status: 'in_review' })]) ?? '', /"a" \(in_review\)/);
  assert.match(freshReplanRefusal(planRow({ status: 'planning' }), []) ?? '', /already replanning/);
  assert.match(freshReplanRefusal(planRow({ status: 'complete' }), []) ?? '', /complete/);
});

test('a feature supervisor is held to once a day per plan and its daily cap', () => {
  const now = Date.parse('2026-07-26T00:00:00.000Z');
  const recent = (by: string) => ({ freshReplan: { at: '2026-07-25T12:00:00.000Z', by, why: 'x', pending: false } });
  assert.match(featureReplanLimit(recent('operator'), 50, [], 2, now) ?? '', /one a day per plan/);
  assert.equal(featureReplanLimit({ freshReplan: null }, 50, [recent('feature #50')], 2, now), null);
  assert.match(
    featureReplanLimit({ freshReplan: null }, 50, [recent('feature #50'), recent('feature #50')], 2, now) ?? '',
    /featureReplansPerDay/,
  );
  assert.equal(
    featureReplanLimit({ freshReplan: null }, 50, [recent('feature #9'), recent('feature #9')], 2, now),
    null,
  );
  assert.match(featureReplanLimit({ freshReplan: null }, 50, [], 0, now) ?? '', /featureReplansPerDay/);
});

function build(supervisor: Partial<Config['supervisor']> = {}): { system: System; brain: ScriptedBrain } {
  const brain = new ScriptedBrain();
  const base = loadConfig({ dbPath: ':memory:' });
  const config = loadConfig({
    dbPath: ':memory:',
    auth: { enabled: false } as never,
    supervisor: { ...base.supervisor, ...supervisor },
  });
  const system = buildSystem(config, {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    supervisorBrain: brain,
    errorMirror: () => {},
  });
  return { system, brain };
}

function merged(number: number, closedAt: string): PullRequest {
  return {
    id: `pr_${number}`,
    number,
    title: `Merged ${number}`,
    branch: `b${number}`,
    ciStatus: 'passing',
    baseBranch: 'main',
    unresolvedComments: [],
    merged: true,
    state: 'closed',
    closedAt,
  };
}

async function placed(
  supervisor: Partial<Config['supervisor']> = {},
): Promise<{ system: System; brain: ScriptedBrain; plan: Plan }> {
  const bench = build(supervisor);
  const { system } = bench;
  system.connector.inject({ kind: 'new_issue', number: FEATURE, title: 'Account export', body: 'Export it all.' });
  system.connector.inject({ kind: 'new_issue', number: GOAL, title: 'Export as CSV', body: 'CSV' });
  const state = await system.connector.getState();
  for (const i of state.issues as Issue[]) {
    i.issueType = i.number === FEATURE ? 'Feature' : 'User Story';
    if (i.number === GOAL)
      i.parent = {
        number: FEATURE,
        title: 'Account export',
        issueType: 'Feature',
        workItemState: 'Active',
        state: 'open',
      };
  }
  system.store.world.setWorldBaseline(state);
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'news', dedupeKey: 'news' });
  system.supervisor.features.run();
  await system.supervisor.features.settled();
  const parsed = validatePlanDocument({
    version: 1,
    reason: 'One change.',
    parts: [{ slug: 'whole', title: 'The export', scope: 'src/export/' }],
  });
  assert.ok(parsed.ok);
  const plan = ingestPlanDocument(system.store, {
    doc: parsed.document,
    originRef: `issue:${GOAL}`,
    title: 'Export as CSV',
  }).plan;
  return { ...bench, plan };
}

function staleEvents(system: System) {
  return system.store.supervisor.undeliveredEvents(FEATURE).filter((e) => e.kind === 'plan_stale');
}

function setMerges(system: System, count: number): void {
  const baseline = system.store.world.getWorldBaseline()!;
  const later = new Date(Date.now() + 60_000).toISOString();
  const closed = Array.from({ length: count }, (_, i) => merged(100 + i, later));
  system.store.world.setWorldBaseline({ ...baseline, closedPullRequests: closed });
}

test('the default branch moving past an unstarted plan tells its feature supervisor, once per step', async () => {
  const { system } = await placed({ stalePlanMerges: 3 });
  setMerges(system, 2);
  system.supervisor.features.run();
  assert.equal(staleEvents(system).length, 0, 'below the threshold, nothing');

  setMerges(system, 4);
  system.supervisor.features.run();
  system.supervisor.features.run();
  assert.equal(staleEvents(system).length, 1, 'told once for the step, not every cycle');
  assert.match(staleEvents(system)[0]!.summary, /4 pull request\(s\) have merged/);

  setMerges(system, 6);
  system.supervisor.features.run();
  assert.equal(staleEvents(system).length, 2, 'told again at the next multiple');
  assert.equal(
    system.store.plans.getPlanByOrigin(`issue:${GOAL}`)!.status,
    'awaiting_approval',
    'never replanned alone',
  );
  system.store.close();
});

test('stalePlanMerges 0 never tells it', async () => {
  const { system } = await placed({ stalePlanMerges: 0 });
  setMerges(system, 20);
  system.supervisor.features.run();
  assert.equal(staleEvents(system).length, 0);
  system.store.close();
});

function json(result: ToolCallResult): Record<string, unknown> {
  assert.equal(result.isError === true, false, result.content[0]?.text);
  return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
}

test('replan_goal sends an unstarted plan back from scratch, and refuses a second the same day', async () => {
  assert.ok(FEATURE_TOOL_NAMES.includes('replan_goal'));
  const { system, brain } = await placed({ stalePlanMerges: 1 });
  setMerges(system, 1);
  system.supervisor.features.run();
  const results: ToolCallResult[] = [];
  brain.set(async (input, call) => {
    if (input.goal !== FEATURE) return void (await call('hold', { reason: 'nothing' }));
    results.push(await call('replan_goal', { goal: GOAL, why: 'The export module moved.', reason: 'stale plan' }));
    results.push(await call('replan_goal', { goal: GOAL, why: 'Again.', reason: 'again' }));
    results.push(await call('replan_goal', { goal: 99, why: 'Not mine.', reason: 'wrong goal' }));
  });
  for (let i = 0; i < 4 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
    system.supervisor.desk.run();
    await system.supervisor.desk.settled();
  }
  assert.equal(json(results[0]!).replanned, GOAL);
  assert.equal(results[1]!.isError, true, 'the plan is replanning now');
  assert.match(results[2]!.content[0]?.text ?? '', /not a goal under feature/);
  const plan = system.store.plans.getPlanByOrigin(`issue:${GOAL}`)!;
  assert.equal(plan.status, 'planning');
  assert.equal(plan.freshReplan?.pending, true);
  assert.equal(plan.freshReplan?.by, `feature #${FEATURE}`);

  const parsed = validatePlanDocument({
    version: 1,
    reason: 'A new shape.',
    parts: [{ slug: 'fresh', title: 'Fresh', scope: 'src/export2/' }],
  });
  assert.ok(parsed.ok);
  ingestPlanDocument(system.store, { doc: parsed.document, originRef: `issue:${GOAL}`, title: 'Export as CSV' });
  const after = system.store.plans.getPlanByOrigin(`issue:${GOAL}`)!;
  assert.equal(after.freshReplan?.pending, false, 'ingestion settles the request');
  const statuses = Object.fromEntries(system.store.plans.listPlanParts(after.id).map((p) => [p.slug, p.status]));
  assert.deepEqual(statuses, { whole: 'retired', fresh: 'pending' }, 'the old parts are retired');
  system.store.close();
});

test('the route replans from scratch on request and refuses where work has started', async () => {
  const { system, plan } = await placed();
  const { app } = await buildApp(system);
  const res = await app.inject({ method: 'POST', url: `/api/plans/${plan.id}/replan`, payload: { fresh: true } });
  assert.equal(res.statusCode, 200);
  const replanned = system.store.plans.getPlan(plan.id)!;
  assert.equal(replanned.status, 'planning');
  assert.equal(replanned.freshReplan?.by, 'operator');
  assert.equal(replanned.freshReplan?.pending, true);

  const again = await app.inject({ method: 'POST', url: `/api/plans/${plan.id}/replan`, payload: { fresh: true } });
  assert.equal(again.statusCode, 409);

  const plain = await app.inject({ method: 'POST', url: `/api/plans/${plan.id}/replan` });
  assert.equal(plain.statusCode, 200);
  assert.equal(system.store.plans.getPlan(plan.id)!.freshReplan?.pending, false, 'a plain replan amends');

  const [only] = system.store.plans.listPlanParts(plan.id);
  system.store.plans.updatePlanPart(only!.id, { status: 'in_review' });
  system.store.plans.setPlanStatus(plan.id, 'active');
  const started = await app.inject({ method: 'POST', url: `/api/plans/${plan.id}/replan`, payload: { fresh: true } });
  assert.equal(started.statusCode, 409);
  assert.match(started.json<{ error: string }>().error, /"whole" \(in_review\)/);
  await app.close();
  await system.harness.idle();
  system.store.close();
});
