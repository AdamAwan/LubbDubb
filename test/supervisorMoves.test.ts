import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { resolveAgentProfile } from '../src/agents/modelPolicy.js';
import { moveKey } from '../src/dispatcher/moves.js';
import { toolsForRule } from '../src/mcp/names.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { withOffered } from '../src/supervisor/menus.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import { buildTrace } from '../src/server/trace.js';
import { buildSystem, type System } from './support/system.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { workedAsOnePart } from './support/plans.js';

function supervised(overrides: Partial<Config> = {}): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-moves-'));
  return buildSystem(
    loadConfig({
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

async function call(
  system: System,
  goal: number,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolCallResult> {
  const tools: McpTool[] = buildSupervisorTools(system.supervisor.deps, { goal, wakeId: 't' });
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    tools,
  );
  return answer?.result as ToolCallResult;
}

function offered(system: System) {
  return withOffered(system.harness.upcoming, system.store)?.offered ?? [];
}

function textOf(result: ToolCallResult): string {
  return result.content.map((c) => ('text' in c ? c.text : '')).join('');
}

function events(system: System, goal: number, kind: string) {
  return system.store.supervisor.undeliveredEvents(goal).filter((e) => e.kind === kind);
}

async function watchedPart(system: System, n: number): Promise<string> {
  system.connector.inject({ kind: 'new_issue', number: n, title: `Bug ${n}` });
  workedAsOnePart(system.store, n);
  await system.harness.runCycle('manual');
  const item = system.supervisor.deps.menu.menuFor(n).find((m) => m.rule === 'plan-part');
  assert.ok(item, `a plan-part move is offered for #${n}: ${JSON.stringify(system.supervisor.deps.menu.menuFor(n))}`);
  return item.key;
}

test('a watched issue produces a menu and no dispatch, announced once', async () => {
  const system = supervised();
  const key = await watchedPart(system, 951);
  assert.equal(system.store.tasks.listTasks().length, 0, 'nothing is dispatched for a goal nobody picked for');
  assert.equal(events(system, 951, 'menu_changed').length, 1);
  assert.deepEqual(
    (events(system, 951, 'menu_changed')[0]!.payload.menu as { key: string }[]).map((m) => m.key).includes(key),
    true,
  );
  const menu = offered(system);
  assert.ok(
    menu.some((o) => o.goal === 951 && o.key === key),
    'the unpicked menu ships beside Up next',
  );
  assert.ok(!(system.harness.upcoming?.items ?? []).some((i) => i.origin.startsWith('issue:951')));

  await system.harness.runCycle('manual');
  assert.equal(events(system, 951, 'menu_changed').length, 1, 'an identical menu enqueues nothing');
  system.store.close();
});

test('picking an offered move dispatches it next cycle with the note appended, and reports the outcome', async () => {
  const system = supervised();
  const key = await watchedPart(system, 952);

  const picked = await call(system, 952, 'menu_pick', { key, note: 'Mind the cache.', reason: 'the plan is approved' });
  assert.equal(picked.isError, undefined, textOf(picked));
  assert.ok(
    system.store.supervisor
      .listFeed({ limit: 50, goal: 952 })
      .some((r) => r.kind === 'action' && r.text.endsWith(' — the plan is approved')),
  );
  assert.equal(
    offered(system).some((o) => o.key === key),
    false,
    'a chosen move is no longer shown as offered',
  );

  await system.harness.runCycle('manual');
  const summary = system.store.tasks.listTasks().find((t) => t.originRef?.startsWith('issue:952:part:'));
  assert.ok(summary, 'the picked move was dispatched');
  assert.match(
    system.store.tasks.getTask(summary.id)!.prompt,
    /## Guidance from the goal's supervisor\n\nMind the cache\.\n$/,
  );
  assert.equal(system.store.supervisor.pendingPicks(952).length, 0);
  const outcome = events(system, 952, 'move_outcome');
  assert.equal(outcome.length, 1);
  assert.equal(outcome[0]!.payload.status, 'executed');
  system.store.close();
});

test('a key not on the menu is refused with the menu, and a key already chosen is refused', async () => {
  const system = supervised();
  const key = await watchedPart(system, 953);
  const unknown = await call(system, 953, 'menu_pick', { key: 'nope', reason: 'try' });
  assert.equal(unknown.isError, true);
  assert.match(textOf(unknown), new RegExp(`Offered now: .*${key.replace(/[|]/g, '\\|')}`));

  assert.equal((await call(system, 953, 'menu_pick', { key, reason: 'go' })).isError, undefined);
  const twice = await call(system, 953, 'menu_pick', { key, reason: 'go again' });
  assert.equal(twice.isError, true);
  assert.match(textOf(twice), /already chosen/);
  assert.ok(system.store.supervisor.listFeed({ limit: 50, goal: 953 }).some((r) => r.kind === 'refused'));
  system.store.close();
});

test('a pick deferred for headroom stays pending, then runs when a slot frees, with no new event', async () => {
  const system = supervised();
  const key = await watchedPart(system, 954);
  system.runtimeControl.apply({ cap: 0 });
  await call(system, 954, 'menu_pick', { key, reason: 'go' });
  const before = system.store.supervisor.undeliveredEvents(954).length;

  await system.harness.runCycle('manual');
  assert.equal(system.store.tasks.listTasks().length, 0);
  assert.equal(system.store.supervisor.pendingPicks(954).length, 1, 'still pending');
  assert.equal(system.harness.upcoming?.items.find((i) => i.origin.startsWith('issue:954'))?.status, 'waiting');
  assert.equal(system.store.supervisor.undeliveredEvents(954).length, before, 'nobody is woken');

  system.runtimeControl.apply({ cap: 3 });
  await system.harness.runCycle('manual');
  assert.equal(system.store.tasks.listTasks().length, 1);
  assert.equal(system.store.supervisor.pendingPicks(954).length, 0);
  system.store.close();
});

test('a picked move that leaves the menu is dropped and the supervisor told', async () => {
  const system = supervised();
  const key = await watchedPart(system, 955);
  system.store.supervisor.addPick({ goal: 955, key: `${key}|gone`, action: null, note: null, reason: 'stale' });
  await system.harness.runCycle('manual');
  const outcome = events(system, 955, 'move_outcome');
  assert.equal(outcome.length, 1);
  assert.equal(outcome[0]!.payload.status, 'dropped');
  assert.match(String(outcome[0]!.payload.detail), /no longer offered/);
  system.store.close();
});

test('an act with no goal, and a pass-through type, run without any pick', async () => {
  const system = supervised();
  system.store.jobs.createJob({ title: 'tidy the docs', prompt: 'tidy', kind: 'desk', originRef: 'issue:958' });
  await system.harness.runCycle('manual');
  assert.equal(system.store.tasks.listTasks().length, 1, 'a manual job is no goal’s and passes through');
  system.store.close();

  const passing = supervised({
    supervisor: { ...loadConfig().supervisor, passThrough: ['dispatch_code_agent'] },
  });
  passing.connector.inject({ kind: 'new_issue', number: 959, title: 'Bug 959' });
  workedAsOnePart(passing.store, 959);
  await passing.harness.runCycle('manual');
  assert.ok(
    passing.store.tasks.listTasks().some((t) => t.originRef === 'issue:959:part:whole'),
    'a type the configuration passes through is dispatched with no pick',
  );
  assert.equal(passing.supervisor.deps.menu.menuFor(959).length, 0);
  passing.store.close();
});

test('run_agent dispatches a worker under supervisor-run on a run origin, within the fleet cap', async () => {
  const system = supervised();
  await watchedPart(system, 956);
  system.runtimeControl.apply({ cap: 0 });
  const ran = await call(system, 956, 'run_agent', {
    kind: 'desk',
    title: 'Check the login page',
    brief: 'Run the login smoke skill.',
    reason: 'prove the fix',
  });
  assert.equal(ran.isError, undefined, textOf(ran));
  await system.harness.runCycle('manual');
  assert.equal(system.store.tasks.listTasks().length, 0, 'the cap holds a free move too');
  const waiting = system.harness.upcoming?.items.find((i) => i.rule === 'supervisor-run');
  assert.equal(waiting?.status, 'waiting');

  system.runtimeControl.apply({ cap: 3 });
  await system.harness.runCycle('manual');
  const summary = system.store.tasks.listTasks().find((t) => t.rule === 'supervisor-run');
  assert.ok(summary);
  assert.match(summary.originRef ?? '', /^issue:956:run:[A-Za-z0-9-]+$/);
  assert.match(
    system.store.tasks.getTask(summary.id)!.prompt,
    /evidence for goal #956[\s\S]*## Your brief\n\nRun the login smoke skill\.$/,
  );
  assert.equal(events(system, 956, 'move_outcome')[0]?.payload.status, 'executed');
  system.store.close();
});

async function plannedWithParts(system: System, n: number, prs: [number, string][]): Promise<void> {
  await watchedPart(system, n);
  for (const [number, branch] of prs)
    system.connector.inject({ kind: 'new_pr', number, title: branch, branch, baseBranch: 'main' });
  await system.harness.runCycle('manual');
  system.store.graph.recordWorkGraph([
    { ref: `issue:${n}`, kind: 'issue', parentRef: null, title: `Bug ${n}`, status: 'open', terminal: false },
    ...prs.map(([number, branch]) => ({
      ref: `pr:${number}`,
      kind: 'pr' as const,
      parentRef: `issue:${n}`,
      title: branch,
      status: 'open',
      terminal: false,
    })),
  ]);
}

const CODE = { kind: 'code', title: 'Fix the API part', brief: 'Address the review.', reason: 'asked to' };

test('run_agent with several open part pull requests refuses to guess, and checks out the one named', async () => {
  const system = supervised();
  await plannedWithParts(system, 962, [
    [71, 'issue/962/api'],
    [72, 'issue/962/ui'],
  ]);
  system.connector.inject({ kind: 'new_pr', number: 73, title: 'other', branch: 'issue/5', baseBranch: 'main' });
  await system.harness.runCycle('manual');

  const unnamed = await call(system, 962, 'run_agent', CODE);
  assert.equal(unnamed.isError, true);
  assert.match(textOf(unnamed), /2 open pull requests, #71 \(`issue\/962\/api`\), #72 \(`issue\/962\/ui`\)/);
  const foreign = await call(system, 962, 'run_agent', { ...CODE, pr: 73 });
  assert.equal(foreign.isError, true);
  assert.match(textOf(foreign), /#73 is not one of your goal's open pull requests/);

  const named = await call(system, 962, 'run_agent', { ...CODE, pr: 72 });
  assert.equal(named.isError, undefined, textOf(named));
  await system.harness.runCycle('manual');
  const task = system.store.tasks.listTasks().find((t) => t.rule === 'supervisor-run');
  assert.equal(task?.branch, 'issue/962/ui');
  assert.match(
    system.store.tasks.getTask(task.id)!.prompt,
    /checkout is of `issue\/962\/ui`, pull request #72's branch/,
  );
  system.store.close();
});

test('run_agent never makes up issue/<n> for a goal with a plan, and uses its only open pull request', async () => {
  const system = supervised();
  await watchedPart(system, 963);
  const none = await call(system, 963, 'run_agent', CODE);
  assert.equal(none.isError, true);
  assert.match(textOf(none), /your goal has a plan/);
  const part = system.store.plans.listPlanParts(system.store.plans.getPlanByOrigin('issue:963')!.id)[0]!;
  system.store.plans.updatePlanPart(part.id, { branch: 'issue/963' });
  assert.equal((await call(system, 963, 'run_agent', CODE)).isError, undefined, 'a part on issue/<n> is that branch');

  await plannedWithParts(system, 964, [[74, 'issue/964/whole']]);
  const only = await call(system, 964, 'run_agent', CODE);
  assert.equal(only.isError, undefined, textOf(only));
  await system.harness.runCycle('manual');
  assert.equal(system.store.tasks.listTasks().find((t) => t.rule === 'supervisor-run')?.branch, 'issue/964/whole');
  system.store.close();
});

test('a sixth pending pick for one goal is refused', async () => {
  const system = supervised();
  await watchedPart(system, 957);
  const brief = { kind: 'desk', title: 'a check', brief: 'check', reason: 'r' };
  for (let i = 0; i < 5; i += 1) assert.equal((await call(system, 957, 'run_agent', brief)).isError, undefined);
  const sixth = await call(system, 957, 'run_agent', brief);
  assert.equal(sixth.isError, true);
  assert.match(textOf(sixth), /5 moves chosen and waiting/);
  system.store.close();
});

test('a move key is the type, subject and rule, with the pull request or comment where there is one', () => {
  assert.equal(
    moveKey({ type: 'dispatch_code_agent', originRef: 'issue:4:part:api', rule: 'plan-part', partId: 'p1' }),
    'dispatch_code_agent|issue:4:part:api|plan-part|partId=p1',
  );
  assert.equal(
    moveKey({ type: 'reply_on_pr', prNumber: 9, commentId: 'c2', rule: 'pr-review-comment' }),
    'reply_on_pr|pr:9|pr-review-comment|prNumber=9|commentId=c2',
  );
  assert.equal(
    moveKey({
      type: 'escalate_to_human',
      context: { originRef: 'pr:9:ci' },
      rule: 'pr-ci-blocked',
      escalationType: 'answer_question',
    }),
    'escalate_to_human|pr:9:ci|pr-ci-blocked|escalationType=answer_question',
  );
});

test('a supervisor-run worker is priced like any rule, and offered the universal tools and evidence_record', () => {
  const profiles = {
    quick: { model: 'haiku', rank: 1, description: 'q' },
    deep: { model: 'opus', rank: 2, description: 'd' },
  };
  assert.equal(resolveAgentProfile({ profiles, default: 'quick' }, 'supervisor-run')?.name, 'quick');
  assert.equal(
    resolveAgentProfile({ profiles, default: 'quick', byRule: { 'supervisor-run': 'deep' } }, 'supervisor-run')?.name,
    'deep',
  );
  const tools = toolsForRule('supervisor-run');
  assert.equal(tools.has('evidence_record'), true);
  assert.equal(tools.has('conclude_part'), false);
});

test('a worker started by a pick traces back through the cycle, the pick and the wake to the rule', async () => {
  const system = supervised();
  const key = await watchedPart(system, 958);
  system.store.supervisor.startWake(958, 't');
  await call(system, 958, 'menu_pick', { key, note: 'Mind the cache.', reason: 'the plan is approved' });
  await system.harness.runCycle('manual');
  const task = system.store.tasks.listTasks().find((t) => t.originRef?.startsWith('issue:958:part:'));
  assert.ok(task, 'the picked move was dispatched');

  const decision = system.store.decisions.decisionForTask(task.id);
  assert.equal(decision?.outcome, 'executed', 'the executed decision records the task it started');
  const { pickId } = system.store.decisions.linksOf(decision!.id);
  const pick = pickId === null ? null : system.store.supervisor.getPick(pickId);
  assert.equal(pick?.key, key, 'the decision names the pick it ran');
  assert.equal(pick?.wakeId, 't', 'the pick names the wake that made it');

  const trace = buildTrace(system.store, `task:${task.id}`);
  assert.deepEqual(
    trace?.steps.map((s) => [s.actor, s.tone]),
    [
      ['rules', 'context'],
      ['supervisor', 'done'],
      ['supervisor', 'done'],
      ['executor', 'done'],
      ['worker', 'done'],
      ['supervisor', 'waiting'],
    ],
  );
  assert.equal(trace?.steps[2]?.said, 'the plan is approved');
  assert.equal(trace?.steps[2]?.detail, 'Note for the worker: Mind the cache.');
  assert.equal(trace?.goal, 958);
  assert.deepEqual(buildTrace(system.store, `pick:${pick!.id}`)?.steps, trace?.steps, 'the same story from the pick');
  assert.equal(buildTrace(system.store, 'task:nope'), null);
  assert.equal(buildTrace(system.store, 'nonsense'), null);

  system.store.decisions.pruneDecisions('9999', 100);
  assert.deepEqual(system.store.decisions.linksOf(decision!.id), { taskId: null, pickId: null }, 'pruning takes links');
  const aged = buildTrace(system.store, `pick:${pick!.id}`)?.steps.find((s) => s.actor === 'executor');
  assert.equal(aged?.title, 'A cycle ran it', 'a pick whose decision aged out still reads as run');
  system.store.close();
});
