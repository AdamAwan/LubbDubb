import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { supervisorMark } from '../src/escalation/context.js';
import { validateSupervisorPolicy } from '../src/supervisor/policy.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { FakeStreamSpawner } from './support/fakeStream.js';
import { workedAsOnePart } from './support/plans.js';
import { buildSystem, type System } from './support/system.js';

function supervised(overrides: Partial<Config> = {}): { system: System; spawner: FakeStreamSpawner } {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-shelve-'));
  const spawner = new FakeStreamSpawner();
  const system = buildSystem(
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
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {}, streamSpawner: spawner.spawn },
  );
  return { system, spawner };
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

function textOf(result: ToolCallResult): string {
  return result.content.map((c) => ('text' in c ? c.text : '')).join('');
}

function events(system: System, goal: number, kind: string) {
  return system.store.supervisor.undeliveredEvents(goal).filter((e) => e.kind === kind);
}

async function pickPart(system: System, n: number): Promise<void> {
  system.connector.inject({ kind: 'new_issue', number: n, title: `Bug ${n}` });
  workedAsOnePart(system.store, n);
  await system.harness.runCycle('manual');
  const item = system.supervisor.deps.menu.menuFor(n).find((m) => m.rule === 'plan-part');
  assert.ok(item, `a plan-part move is offered for #${n}`);
  assert.equal((await call(system, n, 'menu_pick', { key: item.key, reason: 'go' })).isError, undefined);
}

const ORIGIN = 'issue:961:part:whole';

/** #961's worker asks a question and waits; #962's picked part waits for the one slot. */
async function waitingWithContention() {
  const built = supervised();
  const { system, spawner } = built;
  system.runtimeControl.apply({ cap: 1 });
  await pickPart(system, 961);
  await system.harness.runCycle('manual');
  const asker = spawner.last();
  asker.wait('Should the export include archived rows?');
  const task = system.store.tasks.listTasks().find((t) => t.originRef === ORIGIN);
  assert.ok(task, '#961 is dispatched');
  await pickPart(system, 962);
  await system.harness.runCycle('manual');
  assert.equal(
    system.harness.upcoming?.items.find((i) => i.origin.startsWith('issue:962'))?.status,
    'waiting',
    '#962 waits for a slot',
  );
  return { ...built, asker, taskId: task.id };
}

function later(system: System, minutes: number): void {
  const at = Date.now() + minutes * 60_000;
  system.supervisor.deps.now = () => new Date(at);
}

test('a worker that waits past shelveAfterMinutes while work queues is news for its supervisor, once', async () => {
  const { system } = await waitingWithContention();
  assert.equal(events(system, 961, 'worker_waiting').length, 0, 'not yet waited long enough');

  later(system, 31);
  await system.harness.runCycle('manual');
  await system.harness.runCycle('manual');
  const news = events(system, 961, 'worker_waiting');
  assert.equal(news.length, 1, 'one event per question');
  assert.match(news[0]!.summary, /has waited 3\dm on the operator, and 1 item\(s\) wait for a slot/);
  system.store.close();
});

test('nothing is raised when no work waits for a slot, or when shelveAfterMinutes is 0', async () => {
  const { system, spawner } = supervised();
  await pickPart(system, 963);
  await system.harness.runCycle('manual');
  spawner.last().wait('Which colour?');
  later(system, 120);
  await system.harness.runCycle('manual');
  assert.equal(events(system, 963, 'worker_waiting').length, 0, 'an idle fleet loses nothing by waiting');
  system.store.close();

  const off = await waitingWithContention();
  off.system.config.supervisor.shelveAfterMinutes = 0;
  later(off.system, 120);
  await off.system.harness.runCycle('manual');
  assert.equal(events(off.system, 961, 'worker_waiting').length, 0);
  off.system.store.close();
});

test('shelving frees the slot, holds the origin, and keeps the question on Needs you as the supervisor’s', async () => {
  const { system, asker, taskId } = await waitingWithContention();
  const shelved = await call(system, 961, 'shelve_worker', { reason: 'the operator is away and #962 is ready' });
  assert.equal(shelved.isError, undefined, textOf(shelved));

  assert.equal(asker.killed, true, 'the waiting worker is stopped');
  assert.equal(system.store.tasks.getTask(taskId)?.status, 'interrupted');
  const [shelf] = system.store.shelves.open(961);
  assert.equal(shelf?.status, 'shelved');
  assert.equal(shelf?.question, 'Should the export include archived rows?');

  const open = system.store.escalations.listOpenEscalations();
  const card = open.find((e) => e.id === shelf!.escalationId);
  assert.ok(card, 'the worker’s own question stays open');
  assert.deepEqual(supervisorMark(card.context), { goal: 961, kind: 'shelved' });
  assert.equal(card.agentId, null, 'it is the supervisor’s now, so the kill does not dismiss it');
  assert.equal(open.filter((e) => e.prompt === card.prompt).length, 1, 'and it is not asked twice');
  assert.equal(
    events(system, 961, 'operator_answered').length,
    0,
    'the shelving dismisses nothing, so the supervisor hears nothing from the operator',
  );

  await system.harness.runCycle('manual');
  const tasks = system.store.tasks.listTasks();
  assert.ok(
    tasks.some((t) => t.originRef?.startsWith('issue:962') && t.status === 'running'),
    '#962 takes the freed slot',
  );
  assert.equal(tasks.filter((t) => t.originRef === ORIGIN).length, 1, 'the shelved origin is not dispatched again');
  assert.ok(
    system.store.supervisor
      .listFeed({ limit: 50, goal: 961 })
      .some((r) => r.kind === 'action' && /^shelved /.test(r.text)),
  );
  system.store.close();
});

test('answering the shelved question resumes the worker in its own conversation when a slot frees', async () => {
  const { system, spawner, asker } = await waitingWithContention();
  await call(system, 961, 'shelve_worker', { reason: 'away' });
  await system.harness.runCycle('manual');
  const [shelf] = system.store.shelves.open(961);

  system.escalations.answer(shelf!.escalationId!, 'No, leave them out.');
  assert.equal(system.store.shelves.get(shelf!.id)?.status, 'answered');
  const told = events(system, 961, 'operator_answered');
  assert.equal(told.length, 1);
  assert.match(told[0]!.summary, /answered: No, leave them out\. — its resume is queued/);

  await system.harness.runCycle('manual');
  assert.equal(system.store.shelves.get(shelf!.id)?.status, 'answered', 'the slot is still #962’s');
  assert.ok(
    !system.supervisor.deps.menu.menuFor(961).some((m) => m.key.includes(ORIGIN)),
    'a fresh dispatch of the resuming origin is not offered',
  );
  assert.equal(
    system.harness.upcoming?.items.find((i) => i.origin === ORIGIN)?.status,
    'waiting',
    'the resume waits in Up next',
  );

  system.runtimeControl.apply({ cap: 2 });
  await system.harness.runCycle('manual');
  const resumed = system.store.shelves.get(shelf!.id);
  assert.equal(resumed?.status, 'resumed');
  const task = system.store.tasks.getTask(resumed!.resumedTaskId!);
  assert.equal(task?.rule, 'plan-part', 'the worker keeps its own rule, and so its own tools');
  const child = spawner.last();
  assert.notEqual(child, asker);
  const sessionAt = child.args.indexOf('--resume');
  assert.ok(sessionAt >= 0, `resumed with --resume: ${child.args.join(' ')}`);
  assert.equal(child.args[sessionAt + 1], shelf!.sessionId);
  assert.match(child.writes[0] ?? '', /You asked:\n\n> Should the export include archived rows\?/);
  assert.match(child.writes[0] ?? '', /The answer:\n\n> No, leave them out\./);
  assert.doesNotMatch(child.writes[0] ?? '', /as you were first given it/, 'a warm resume is not re-briefed');
  system.store.close();
});

test('dismissing the shelved question drops the shelf and lets the origin go', async () => {
  const { system } = await waitingWithContention();
  await call(system, 961, 'shelve_worker', { reason: 'away' });
  const [shelf] = system.store.shelves.open(961);
  system.escalations.dismiss(shelf!.escalationId!);
  assert.equal(system.store.shelves.get(shelf!.id)?.status, 'dropped');
  assert.equal(system.store.shelves.openForOrigin(ORIGIN), null);
  assert.match(events(system, 961, 'operator_answered')[0]?.summary ?? '', /released to the fleet/);
  system.store.close();
});

test('a shelf whose goal closes is let go, with its card', async () => {
  const { system } = await waitingWithContention();
  await call(system, 961, 'shelve_worker', { reason: 'away' });
  const [shelf] = system.store.shelves.open(961);
  system.connector.inject({ kind: 'issue_state', number: 961, state: 'closed' });
  await system.harness.runCycle('manual');
  assert.equal(system.store.shelves.get(shelf!.id)?.status, 'dropped');
  assert.equal(system.store.escalations.getEscalation(shelf!.escalationId!)?.status, 'dismissed');
  system.store.close();
});

test('shelve_worker is refused when no worker on the goal waits on a question', async () => {
  const { system } = supervised();
  await pickPart(system, 964);
  await system.harness.runCycle('manual');
  const refused = await call(system, 964, 'shelve_worker', { reason: 'tidy up' });
  assert.equal(refused.isError, true);
  assert.match(textOf(refused), /no worker on #964 is waiting/);
  system.store.close();
});

test('supervisor.shelveAfterMinutes must be a whole number of at least 0', () => {
  const base = loadConfig().supervisor;
  assert.throws(() => validateSupervisorPolicy({ ...base, shelveAfterMinutes: -1 }), /shelveAfterMinutes/);
  assert.throws(() => validateSupervisorPolicy({ ...base, shelveAfterMinutes: 1.5 }), /shelveAfterMinutes/);
  validateSupervisorPolicy({ ...base, shelveAfterMinutes: 0 });
});
