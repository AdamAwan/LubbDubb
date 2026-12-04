import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store/store.js';
import { createAgent, updateAgent } from '../src/agents/agentStatus.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { buildSystem } from './support/system.js';
import { loadConfig } from './support/config.js';

// → docs/spec/25-insights.md#agent-time

test('a span opens when an agent starts, closes when it parks, and reopens when it runs again', () => {
  const store = new Store(':memory:');
  const task = store.tasks.createTask({ kind: 'code', title: 't', prompt: 'p', branch: 'b', originRef: 'issue:12' });
  const agent = createAgent(store, { taskId: task.id, cwd: '/wt', pid: null });
  updateAgent(store, agent.id, { status: 'running' });
  updateAgent(store, agent.id, { status: 'waiting', waitingReason: 'which colour?' });
  assert.deepEqual(store.agentSpans.openAgentIds(), [], 'parked on a person is not agent time');
  updateAgent(store, agent.id, { status: 'running', waitingReason: null });
  assert.deepEqual(store.agentSpans.openAgentIds(), [agent.id]);
  updateAgent(store, agent.id, { status: 'done', endedAt: '2099-01-01T00:00:00.000Z' });

  const spans = store.agentSpans.listForAgent(agent.id);
  assert.equal(spans.length, 2);
  assert.equal(spans[0]?.startedAt, agent.startedAt);
  assert.equal(spans[1]?.endedAt, '2099-01-01T00:00:00.000Z');
  store.close();
});

test('boot closes a span the last run left open at the agent’s last known time', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-spans-'));
  const dbPath = join(dir, 'db.sqlite');
  const first = new Store(dbPath, () => '2026-12-01T10:00:00.000Z');
  const task = first.tasks.createTask({ kind: 'code', title: 't', prompt: 'p', branch: 'b', originRef: 'issue:12' });
  const agent = first.agents.createAgent({ taskId: task.id, cwd: '/wt', pid: null, status: 'running' });
  first.agentSpans.open(agent.id, '2026-12-01T10:00:00.000Z');
  first.close();
  const noted = new Store(dbPath, () => '2026-12-01T10:45:00.000Z');
  noted.agents.recordAgentNote(agent.id, 'still going');
  noted.close();

  const system = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath,
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
  assert.deepEqual(system.store.agentSpans.listForAgent(agent.id), [
    { agentId: agent.id, startedAt: '2026-12-01T10:00:00.000Z', endedAt: '2026-12-01T10:45:00.000Z' },
  ]);
  system.store.close();
});
