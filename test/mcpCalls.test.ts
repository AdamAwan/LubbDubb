import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store/store.js';
import { DEFAULT_MCP_ARGS_RETENTION_DAYS } from '../src/store/mcpCalls.js';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';

test('compaction clears the arguments and keeps the row', () => {
  const store = new Store(':memory:');
  const old = '2026-07-01T09:00:00.000Z';
  store.mcpCalls.recordMcpCall(
    {
      channel: 'fleet',
      tool: 'plan_submit',
      agentId: 'a1',
      taskId: 't1',
      originRef: 'issue:12',
      ok: true,
      error: null,
      durationMs: 9,
      args: { verdict: 'plan', parts: ['one'] },
    },
    DEFAULT_MCP_ARGS_RETENTION_DAYS,
  );
  const before = store.mcpCalls.listMcpCallsSince(old)[0]!;
  assert.ok(before.args, 'the arguments are recorded');
  assert.ok(before.argsBytes > 0);

  assert.equal(store.mcpCalls.compactMcpCallArgs(0), 1);
  const after = store.mcpCalls.listMcpCallsSince(old)[0]!;
  assert.equal(after.args, null);
  assert.equal(after.argsDropped, true, 'compacted is a different fact from "carried none"');
  assert.equal(after.argsBytes, before.argsBytes);
  assert.equal(store.mcpCalls.listMcpCallsSince(old).length, 1, 'the row itself is never dropped');
  store.close();
});

test('a call that carried no arguments is not mistaken for a compacted one', () => {
  const store = new Store(':memory:');
  store.mcpCalls.recordMcpCall(
    {
      channel: 'fleet',
      tool: 'scratch_read',
      agentId: 'a1',
      taskId: 't1',
      originRef: null,
      ok: true,
      error: null,
      durationMs: 2,
      args: {},
    },
    14,
  );
  const row = store.mcpCalls.listMcpCallsSince('2026-01-01T00:00:00.000Z')[0]!;
  assert.equal(row.args, null);
  assert.equal(row.argsDropped, false);
  assert.equal(row.argsBytes, 0);
  store.close();
});

test('a retention of zero records no arguments in the first place', () => {
  const store = new Store(':memory:');
  store.mcpCalls.recordMcpCall(
    {
      channel: 'fleet',
      tool: 'raise',
      agentId: 'a1',
      taskId: 't1',
      originRef: null,
      ok: true,
      error: null,
      durationMs: 3,
      args: { claim: 'secret' },
    },
    0,
  );
  const row = store.mcpCalls.listMcpCallsSince('2026-01-01T00:00:00.000Z')[0]!;
  assert.equal(row.args, null);
  assert.ok(row.argsBytes > 0);
  store.close();
});

test('a tool call an agent makes is recorded, and a refusal is recorded with its reason', async () => {
  const system = testSystem();
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: 'Work',
    prompt: 'do it',
    branch: null,
    originRef: 'issue:12',
  });
  const agentRow = system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-mcp-')));
  const session = system.mcp.session(agentRow.id);
  assert.ok(session);

  await session.call('note_progress', { note: 'reading the router' });
  await session.call('plan_submit', {});

  const calls = system.store.mcpCalls.listMcpCallsSince('2000-01-01T00:00:00.000Z');
  assert.deepEqual(
    calls.map((c) => c.tool),
    ['note_progress', 'plan_submit'],
  );
  const [noted, planned] = calls;
  assert.equal(noted!.ok, true);
  assert.equal(noted!.agentId, agentRow.id, 'attribution is the credential’s, never an argument');
  assert.equal(noted!.originRef, 'issue:12');
  assert.equal(planned!.ok, false);
  assert.ok(planned!.error, 'a refusal carries the tool’s own words');
  system.store.close();
});

test('a call to a retired name is answered and recorded rather than lost', async () => {
  const system = testSystem();
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: 'Work',
    prompt: 'do it',
    branch: null,
    originRef: 'issue:12',
  });
  const agentRow = system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-mcp-')));
  const session = system.mcp.session(agentRow.id);
  assert.ok(session);

  const res = (await session.call('report_finding', { summary: 'x' })) as { isError?: boolean };
  assert.equal(res.isError, true);

  const [recorded] = system.store.mcpCalls.listMcpCallsSince('2000-01-01T00:00:00.000Z');
  assert.equal(recorded?.tool, 'report_finding');
  assert.equal(recorded?.ok, false);
  assert.match(recorded?.error ?? '', /retired/);
  system.store.close();
});

function testSystem(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-mcpusage-'));
  return buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
}
