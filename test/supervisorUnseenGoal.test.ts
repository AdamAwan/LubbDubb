import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSystem, type System } from './support/system.js';
import type { Issue, WorldSnapshot } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';

const GOAL = 1321;

function issue(number: number): Issue {
  return {
    id: `issue_${number}`,
    number,
    title: `Issue ${number}`,
    body: 'Run the sources proof.',
    state: 'open',
    labels: [],
    linkedPrNumber: null,
  };
}

function world(issues: Issue[], takenAt: string): WorldSnapshot {
  return { takenAt, pullRequests: [], issues };
}

async function wake(system: System): Promise<void> {
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
}

test('a goal born before the world snapshot lists its issue waits, queued, until a snapshot does', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('hold', { reason: 'reading the ticket' });
  });
  const system = buildSystem(loadConfig({ dbPath: ':memory:' }), {
    worktrees: new FakeWorktreeManager(),
    supervisorBrain: brain,
  });
  system.store.world.setWorldBaseline(world([issue(5)], '2026-12-06T22:32:32.136Z'));

  assert.equal(
    system.supervisor.events.enqueue({
      goal: GOAL,
      kind: 'operator_answered',
      summary: 'note: Run sources proof on real Claude',
      dedupeKey: 'instruction:1',
    }),
    true,
  );
  await wake(system);
  await wake(system);

  assert.equal(brain.turns.length, 0, 'no wake on a world that does not list the goal');
  assert.deepEqual(system.store.supervisor.goalsWithUndeliveredEvents(), [GOAL], 'its events stay queued');
  const held = system.store.supervisor.listFeed({ limit: 10, goal: GOAL });
  assert.equal(held.length, 1, 'one held row, not one per desk run');
  assert.equal(held[0]!.kind, 'refused');
  assert.match(held[0]!.text, /not in the world snapshot/);

  system.store.world.setWorldBaseline(world([issue(5), issue(GOAL)], '2026-12-06T22:40:00.000Z'));
  await wake(system);

  assert.equal(brain.turns.length, 1, 'the snapshot that lists it wakes it');
  assert.match(brain.turns[0]!.message, /\[goal_opened\]/);
  assert.match(brain.turns[0]!.message, /Run sources proof on real Claude/);
  assert.deepEqual(system.store.supervisor.undeliveredEvents(GOAL), []);
});

test('a snapshot taken after the goal was born and still not listing it does not hold it', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('hold', { reason: 'reading the ticket' });
  });
  const system = buildSystem(loadConfig({ dbPath: ':memory:' }), {
    worktrees: new FakeWorktreeManager(),
    supervisorBrain: brain,
  });
  system.supervisor.events.enqueue({
    goal: GOAL,
    kind: 'operator_answered',
    summary: 'note: an item the world will never list',
    dedupeKey: 'instruction:2',
  });
  system.store.world.setWorldBaseline(world([issue(5)], new Date(Date.now() + 60_000).toISOString()));
  await wake(system);

  assert.equal(brain.turns.length, 1, 'a fresh world that leaves it out is no reason to wait for good');
});
