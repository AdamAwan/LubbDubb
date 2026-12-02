import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig as loadProductConfig } from '../src/config/config.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { FakePtyBackend } from '../src/pty/fakeBackend.js';
import { buildSupervisorTools, SUPERVISOR_TOOL_NAMES } from '../src/supervisor/tools.js';
import { buildSystem, type System } from '../src/system/system.js';
import type { FeedRow } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';

function supervised(): System {
  return buildSystem(loadConfig({ decider: 'supervisor', dbPath: ':memory:' }), {
    worktrees: new FakeWorktreeManager(),
    backend: new FakePtyBackend(),
  });
}

function tools(system: System, goal = 12): McpTool[] {
  return buildSupervisorTools(system.supervisor.deps, { goal, wakeId: 'w1' });
}

async function call(list: McpTool[], name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    list,
  );
  return answer?.result as ToolCallResult;
}

test('the product decides with supervisors, and the suite with rules unless a test asks', () => {
  assert.equal(loadProductConfig().decider, 'supervisor');
  assert.equal(loadConfig().decider, 'rules');
  assert.equal(loadConfig({ decider: 'supervisor' }).decider, 'supervisor');
  assert.throws(() => loadProductConfig({ decider: 'committee' as 'rules' }), /decider is "committee"/);
  assert.throws(
    () => loadProductConfig({ supervisor: { ...loadProductConfig().supervisor, maxWakes: 0 } }),
    /maxWakes/,
  );
});

test('the first event for a goal opens its supervisor, and a repeated key is enqueued once', () => {
  const system = supervised();
  const enqueued: number[] = [];
  system.supervisor.events.on('enqueued', (goal) => enqueued.push(goal));

  assert.equal(
    system.supervisor.events.enqueue({ goal: 12, kind: 'arrived', summary: 'on prod', dedupeKey: 'a:12' }),
    true,
  );
  assert.equal(
    system.supervisor.events.enqueue({ goal: 12, kind: 'arrived', summary: 'again', dedupeKey: 'a:12' }),
    false,
  );

  assert.equal(system.store.supervisor.get(12)?.status, 'idle');
  assert.deepEqual(
    system.store.supervisor.undeliveredEvents(12).map((e) => [e.kind, e.dedupeKey]),
    [
      ['goal_opened', 'opened:12'],
      ['arrived', 'a:12'],
    ],
  );
  assert.deepEqual(enqueued, [12]);
});

test('a retired supervisor, or the rules deciding, enqueues nothing', () => {
  const system = supervised();
  system.store.supervisor.ensure(12);
  system.store.supervisor.retire(12);
  assert.equal(system.supervisor.events.enqueue({ goal: 12, kind: 'world', summary: 'x' }), false);
  assert.deepEqual(system.store.supervisor.undeliveredEvents(12), []);

  const rules = buildSystem(loadConfig({ dbPath: ':memory:' }), {
    worktrees: new FakeWorktreeManager(),
    backend: new FakePtyBackend(),
  });
  assert.equal(rules.supervisor.events.enqueue({ goal: 12, kind: 'world', summary: 'x' }), false);
  assert.equal(rules.store.supervisor.get(12), null, 'no supervisor is created in rules mode');
});

test('every supervisor tool but goal_read requires a reason', () => {
  const system = supervised();
  const list = tools(system);
  assert.deepEqual(
    list.map((t) => t.name),
    [...SUPERVISOR_TOOL_NAMES],
  );
  for (const tool of list) {
    const required = (tool.inputSchema as { required?: string[] }).required ?? [];
    assert.equal(required.includes('reason'), tool.name !== 'goal_read', `${tool.name} and reason`);
  }
});

test('hold and notes_write record a decision in the feed, and the feed streams it', async () => {
  const system = supervised();
  const streamed: FeedRow[] = [];
  system.supervisor.feed.on('appended', (row) => streamed.push(row));
  const list = tools(system);

  assert.equal((await call(list, 'hold', { reason: 'CI is still running' })).isError, undefined);
  system.store.supervisor.ensure(12);
  assert.equal((await call(list, 'notes_write', { notes: 'waiting on CI', reason: 'remember' })).isError, undefined);
  assert.equal(system.store.supervisor.get(12)?.notes, 'waiting on CI');

  assert.deepEqual(
    streamed.map((r) => [r.goal, r.wakeId, r.kind, r.text]),
    [
      [12, 'w1', 'decided', 'hold: CI is still running'],
      [12, 'w1', 'decided', 'notes rewritten: remember'],
    ],
  );
});

test('a refused call answers with why and writes a refused row', async () => {
  const system = supervised();
  system.store.supervisor.ensure(12);
  const list = tools(system);

  const long = await call(list, 'notes_write', { notes: 'x'.repeat(4001), reason: 'everything' });
  assert.equal(long.isError, true);
  assert.match(long.content[0]?.text ?? '', /4001 characters; the most is 4000/);
  assert.equal(system.store.supervisor.get(12)?.notes, '');

  const noReason = await call(list, 'hold', {});
  assert.equal(noReason.isError, true);

  const tooSoon = await call(list, 'timer_set', { inMinutes: 1, note: 'read again', reason: 'soon' });
  assert.equal(tooSoon.isError, true);
  assert.match(tooSoon.content[0]?.text ?? '', /timer_set refused: inMinutes/);

  assert.deepEqual(
    system.store.supervisor
      .listFeed({ limit: 10, goal: 12 })
      .reverse()
      .map((r) => r.kind),
    ['refused', 'refused', 'refused'],
  );
});

test('goal_read returns what the store holds for the goal, and records the read', async () => {
  const system = supervised();
  system.store.supervisor.ensure(12);
  system.store.supervisor.addTimer({ goal: 12, dueAt: '2026-12-03T00:00:00.000Z', note: 'look again' });
  const answer = await call(tools(system), 'goal_read', {});
  const read = JSON.parse(answer.content[0]?.text ?? '{}') as Record<string, unknown>;
  assert.equal((read.goal as { issue: { number: number } }).issue.number, 12);
  assert.deepEqual((read.goal as { pullRequests: unknown[] }).pullRequests, []);
  assert.deepEqual(read.menu, []);
  assert.equal((read.timers as unknown[]).length, 1);
  assert.equal(read.proofPlan, null);
  assert.deepEqual(
    system.store.supervisor.listFeed({ limit: 1 }).map((r) => r.kind),
    ['read'],
  );
});
