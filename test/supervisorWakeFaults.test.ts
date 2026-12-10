import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSystem, type System } from './support/system.js';
import { loadSupervisedConfig, loadConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { SupervisorChannel } from '../src/mcp/supervisorChannel.js';
import { McpBridgeServer } from '../src/mcp/server.js';
import { ClaudeSupervisorBrain } from '../src/supervisor/runner.js';

// → docs/spec/02-supervisor.md#budget (#1361)

const GOAL = 7;

function supervised(brain: ScriptedBrain, wakesPerHour = 12): { system: System; clock: { at: number } } {
  const base = loadSupervisedConfig({ dbPath: ':memory:' });
  const system = buildSystem(
    loadSupervisedConfig({ dbPath: ':memory:', supervisor: { ...base.supervisor, wakesPerHour } }),
    { worktrees: new FakeWorktreeManager(), supervisorBrain: brain },
  );
  const clock = { at: Date.parse('2026-12-10T10:00:00.000Z') };
  system.supervisor.deps.now = () => new Date(clock.at);
  return { system, clock };
}

async function wake(system: System): Promise<void> {
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
}

test('a removed config folder is made again before the next supervisor launch config', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-sup-'));
  const system = buildSystem(loadConfig({ dbPath: ':memory:' }), { worktrees: new FakeWorktreeManager() });
  const channel = new SupervisorChannel({
    socketPath: join(dir, 's.sock'),
    configDir: join(dir, 'config'),
    deps: () => system.supervisor.deps,
  });
  assert.equal(await channel.listen(), true);
  rmSync(join(dir, 'config'), { recursive: true, force: true });
  const credential = channel.open({ goal: GOAL, wakeId: 'w1' });
  assert.ok(credential.configPath !== null && existsSync(credential.configPath));
  channel.release(credential.token);
  await channel.close();
  system.store.close();
});

test('a removed config folder is made again before the next worker launch config', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-mcp-'));
  const system = buildSystem(loadConfig({ dbPath: ':memory:' }), { worktrees: new FakeWorktreeManager() });
  const server = new McpBridgeServer({
    store: system.store,
    agents: () => system.agents,
    configDir: join(dir, 'config'),
    socketPath: join(dir, 'm.sock'),
  });
  assert.equal(await server.listen(), true);
  rmSync(join(dir, 'config'), { recursive: true, force: true });
  const credential = server.open();
  assert.ok(credential.configPath !== null && existsSync(credential.configPath));
  await server.close();
  system.store.close();
});

test('a launch config that cannot be written is the reason the wake gives', async () => {
  const spawned: string[] = [];
  const brain = new ClaudeSupervisorBrain({
    command: 'claude',
    cwd: '/repo',
    model: 'sonnet',
    effort: 'medium',
    systemPrompt: () => '',
    channel: {
      open: () => ({ token: 't', configPath: null, why: "could not write the supervisor's MCP launch config: ENOENT" }),
      release: () => {},
    },
    spawn: (command) => {
      spawned.push(command);
      throw new Error('no launch expected');
    },
    reap: () => {},
  });
  const outcome = await brain.runTurn({
    goal: GOAL,
    wakeId: 'w',
    message: '',
    sessionId: 's',
    resume: false,
    tools: [],
  });
  assert.deepEqual(spawned, []);
  assert.equal(outcome.kind, 'failed');
  assert.equal(outcome.kind === 'failed' && outcome.unlaunched, true);
  assert.match(
    outcome.kind === 'failed' ? outcome.why : '',
    /could not write the supervisor's MCP launch config: ENOENT/,
  );
});

test('twelve launch failures spend no wake budget, back off, and the goal wakes once the fault clears', async () => {
  const brain = new ScriptedBrain(() => ({ kind: 'failed', why: 'no config', usage: null, unlaunched: true }));
  const { system, clock } = supervised(brain, 12);
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'news', dedupeKey: 'n' });

  await wake(system);
  await wake(system);
  assert.equal(brain.turns.length, 1, 'a failed wake backs off rather than retrying at once');

  for (let i = 1; i < 12; i += 1) {
    clock.at += 5 * 60_000;
    await wake(system);
  }
  assert.equal(brain.turns.length, 12);
  assert.equal(system.store.supervisor.countWakesSince(GOAL, new Date(0).toISOString()), 0);
  assert.equal(system.store.supervisor.listWakes(GOAL, 1)[0]?.outcome, 'unlaunched');

  brain.set(() => {});
  clock.at += 5 * 60_000;
  await wake(system);
  assert.equal(brain.turns.length, 13, 'not held by the hourly budget');
  assert.equal(system.store.supervisor.get(GOAL)?.failedWakes, 0);
  assert.equal(
    system.store.supervisor.listFeed({ limit: 100, goal: GOAL }).filter((r) => r.kind === 'refused').length,
    0,
  );
});
