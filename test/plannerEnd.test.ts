import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeStreamSpawner } from './support/fakeStream.js';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { ingestPlanDocument } from '../src/plans/planIngest.js';
import { PLAN_FILE, validatePlanDocument } from '../src/plans/planDocument.js';
import type { Agent } from '../src/types.js';

const tick = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function build(): { system: System; spawner: FakeStreamSpawner } {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-planner-end-'));
  const spawner = new FakeStreamSpawner();
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      maxConcurrentAgents: 3,
    }),
    { worktrees: new FakeWorktreeManager(), streamSpawner: spawner.spawn, errorMirror: () => {} },
  );
  return { system, spawner };
}

function spawnPlanner(system: System, number: number): Agent {
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: `Plan #${number}`,
    prompt: 'plan it',
    branch: `issue/${number}`,
    originRef: `issue:${number}:plan`,
    originTitle: 'Big thing',
  });
  return system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
}

function writePlanByShell(cwd: string, doc: Record<string, unknown>): void {
  mkdirSync(join(cwd, '.lubbdubb'), { recursive: true });
  writeFileSync(join(cwd, PLAN_FILE), JSON.stringify(doc));
}

const errorsAbout = (system: System, number: number): string[] =>
  system.store.errors
    .listErrors()
    .map((e) => e.message)
    .filter((m) => m.includes(`#${number}`));

test('a plan.json no hook reported is read when the planner ends', async () => {
  const { system, spawner } = build();
  const agent = spawnPlanner(system, 1455);

  writePlanByShell(agent.cwd, {
    version: 1,
    reason: 'one piece of work',
    parts: [{ slug: 'fix', title: 'Fix it', scope: 'src/mcp' }],
  });
  spawner.last().finish();
  await tick(50);

  const plan = system.store.plans.getPlanByOrigin('issue:1455');
  assert.ok(plan, 'the file was read off disk although no PostToolUse event named it');
  assert.deepEqual(
    system.store.plans.listPlanParts(plan.id).map((p) => p.slug),
    ['fix'],
  );
  assert.deepEqual(errorsAbout(system, 1455), []);
  system.store.close();
});

test('a planner that ends done with no plan records an error naming its last rejection', async () => {
  const { system, spawner } = build();
  const agent = spawnPlanner(system, 77);
  system.store.mcpCalls.recordMcpCall(
    {
      channel: 'fleet',
      tool: 'plan_submit',
      agentId: agent.id,
      taskId: agent.taskId,
      originRef: 'issue:77:plan',
      ok: false,
      error: 'Plan rejected: parts: part "fix" carries unknown atom "a"',
      durationMs: 1,
      args: {},
    },
    0,
  );

  spawner.last().finish();
  await tick(50);

  assert.equal(system.store.plans.getPlanByOrigin('issue:77'), null);
  const errors = errorsAbout(system, 77);
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /ended done without a plan/);
  assert.match(errors[0]!, /carries unknown atom "a"/);
  system.store.close();
});

test('an invalid plan.json left on disk records why, as well as the missing plan', async () => {
  const { system, spawner } = build();
  const agent = spawnPlanner(system, 78);
  writePlanByShell(agent.cwd, { version: 1, reason: 'no parts' });

  spawner.last().finish();
  await tick(50);

  const errors = errorsAbout(system, 78);
  assert.ok(errors.some((m) => m.includes(`invalid ${PLAN_FILE}`)));
  assert.ok(errors.some((m) => m.includes('ended done without a plan')));
  system.store.close();
});

test('a plan.json older than the planner is left alone', async () => {
  const { system, spawner } = build();
  const agent = spawnPlanner(system, 79);
  writePlanByShell(agent.cwd, {
    version: 1,
    reason: 'a previous planner wrote this',
    parts: [{ slug: 'old', title: 'Old', scope: 'src' }],
  });
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  utimesSync(join(agent.cwd, PLAN_FILE), hourAgo, hourAgo);

  spawner.last().finish();
  await tick(50);

  assert.equal(system.store.plans.getPlanByOrigin('issue:79'), null);
  assert.ok(errorsAbout(system, 79).some((m) => m.includes('ended done without a plan')));
  system.store.close();
});

function recordCall(system: System, agent: Agent, tool: string, ok: boolean, error: string | null = null): void {
  system.store.mcpCalls.recordMcpCall(
    {
      channel: 'fleet',
      tool,
      agentId: agent.id,
      taskId: agent.taskId,
      originRef: agent.taskId,
      ok,
      error,
      durationMs: 1,
      args: {},
    },
    0,
  );
}

test('a draft plan.json is not read once the planner has said plan_not_needed', async () => {
  const { system, spawner } = build();
  const agent = spawnPlanner(system, 80);
  writePlanByShell(agent.cwd, {
    version: 1,
    reason: 'a draft before it found the work was done',
    parts: [{ slug: 'draft', title: 'Draft', scope: 'src' }],
  });
  recordCall(system, agent, 'plan_not_needed', true);

  spawner.last().finish();
  await tick(50);

  assert.equal(system.store.plans.getPlanByOrigin('issue:80'), null);
  assert.deepEqual(errorsAbout(system, 80), []);
  system.store.close();
});

test('on a replan, a plan row touched by something else does not hide a shell-written plan.json', async () => {
  const { system, spawner } = build();
  const parsed = validatePlanDocument({
    version: 1,
    reason: 'the first plan',
    parts: [{ slug: 'first', title: 'First', scope: 'src' }],
  });
  assert.ok(parsed.ok);
  ingestPlanDocument(system.store, { doc: parsed.document, originRef: 'issue:81', title: 'Big thing' });
  const agent = spawnPlanner(system, 81);
  const plan = system.store.plans.getPlanByOrigin('issue:81')!;
  system.store.plans.setPlanStatus(plan.id, 'planning');

  writePlanByShell(agent.cwd, {
    version: 1,
    reason: 'the replan',
    parts: [{ slug: 'second', title: 'Second', scope: 'src' }],
  });
  spawner.last().finish();
  await tick(50);

  const slugs = system.store.plans
    .listPlanParts(plan.id)
    .filter((p) => p.status !== 'retired')
    .map((p) => p.slug);
  assert.deepEqual(slugs, ['second']);
  system.store.close();
});
