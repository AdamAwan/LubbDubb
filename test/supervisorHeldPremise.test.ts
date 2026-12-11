import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSystem, type System } from './support/system.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import type { MenuItem } from '../src/types.js';

// → docs/spec/02-supervisor.md#the-wake, docs/spec/02-supervisor.md#budget

const GOAL = 7;

function supervised(brain: ScriptedBrain, worktrees = new FakeWorktreeManager()): System {
  return buildSystem(loadConfig({ dbPath: ':memory:' }), { worktrees, supervisorBrain: brain });
}

let seq = 0;
function enqueue(system: System, summary: string): void {
  seq += 1;
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary, dedupeKey: `${GOAL}:${summary}:${seq}` });
}

async function wake(system: System): Promise<void> {
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
}

function notWaking(system: System) {
  return system.store.escalations
    .listOpenEscalations()
    .filter((e) => (e.context as { supervisor?: { kind?: string } }).supervisor?.kind === 'not_waking');
}

test('the not-waking card closes on the first wake that succeeds, and wakes nobody', async () => {
  const brain = new ScriptedBrain(() => ({ kind: 'failed', why: 'the process exited', usage: null }));
  const system = supervised(brain);
  let at = Date.parse('2026-12-10T10:00:00.000Z');
  system.supervisor.deps.now = () => new Date(at);
  enqueue(system, 'news');
  for (let i = 0; i < 3; i += 1) {
    await wake(system);
    at += 5 * 60_000;
  }
  const [card] = notWaking(system);
  assert.ok(card, 'three failures raise the card');

  let message = '';
  brain.set((input) => {
    message = input.message;
  });
  await wake(system);

  assert.match(message, new RegExp(`Card ${card.id} raised by the harness \\(not_waking\\), not by you`));
  assert.equal(notWaking(system).length, 0, 'the card is settled');
  assert.equal(system.store.escalations.getEscalation(card.id)?.status, 'answered');
  assert.deepEqual(system.store.supervisor.undeliveredEvents(GOAL), [], 'settling it sends no event');
});

test('a refused ask_operator reads as not asked in the next wake; a card it raised reads as its own', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    const refused = await call('ask_operator', {
      prompt: 'Release the slot?',
      reason: 'only you can say',
      situation: 'A slot holds work.',
      expected: 'x'.repeat(300),
    });
    assert.equal(refused.isError, true);
    await call('hold', { reason: 'asked the operator' });
  });
  const system = supervised(brain);
  enqueue(system, 'news');
  await wake(system);

  const messages: string[] = [];
  brain.set(async (input, call) => {
    messages.push(input.message);
    if (messages.length === 1)
      await call('ask_operator', {
        prompt: 'Release the slot?',
        reason: 'only you can say',
        situation: 'A slot holds work.',
        expected: 'Pick one',
      });
  });
  enqueue(system, 'more news');
  await wake(system);
  enqueue(system, 'still more');
  await wake(system);

  assert.match(
    messages[0]!,
    /- Not asked: your last wake's ask was refused, so the operator has seen nothing of it — ask_operator:/,
  );
  assert.doesNotMatch(messages[1]!, /Not asked/, 'only the wake right after the refusal says so');
  assert.match(messages[1]!, /Card \S+ you raised to the operator, unanswered: Release the slot\?/);
});

test('a goal with moves on offer is told, every wake, what the worktree slots hold now', async () => {
  const worktrees = new FakeWorktreeManager(undefined, 1);
  const messages: string[] = [];
  const brain = new ScriptedBrain((input) => {
    messages.push(input.message);
  });
  const system = supervised(brain, worktrees);
  const item: MenuItem = { key: 'update-base', rule: 'conflict', type: 'update_branch', summary: 'update the base' };
  system.supervisor.deps.menu = { menuFor: () => [item], roundFor: () => null };

  await worktrees.ensure('issue/9/other');
  enqueue(system, 'news');
  await wake(system);
  await worktrees.remove('issue/9/other');
  enqueue(system, 'more news');
  await wake(system);

  assert.match(messages[0]!, /## Worktree slots, read as this wake started/);
  assert.match(messages[0]!, /No slot would be free now/);
  assert.match(messages[0]!, /slot-0 on issue\/9\/other: work in flight on issue\/9\/other/);
  assert.match(messages[1]!, /A move whose branch is in no slot would get one now/);

  system.supervisor.deps.menu = { menuFor: () => [], roundFor: () => null };
  enqueue(system, 'quiet');
  await wake(system);
  assert.doesNotMatch(messages[2]!, /Worktree slots/, 'nothing on offer needs a slot');
});
