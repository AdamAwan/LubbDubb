import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { buildSystem, type System } from './support/system.js';
import { loadSupervisedConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { HeadlessTurns } from '../src/agents/headlessTurn.js';
import type { StreamChild } from '../src/agents/streamJsonSession.js';
import { supervisorMark } from '../src/escalation/context.js';
import type { TurnOutcome } from '../src/supervisor/brain.js';
import { LoginGate } from '../src/supervisor/loginGate.js';

// → docs/spec/supervisor.md#a-login-that-has-expired

const REFUSAL =
  'Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again';
const GOALS = Array.from({ length: 11 }, (_, i) => i + 1);
const refused = (): TurnOutcome => ({ kind: 'unauthenticated', why: REFUSAL, usage: null });

class Child extends EventEmitter implements StreamChild {
  pid = 1;
  private out = new EventEmitter();
  stdout = { on: (ev: string, cb: (d: string) => void) => this.out.on(ev, cb) } as unknown as NodeJS.ReadableStream;
  private err = new EventEmitter();
  stderr = { on: (ev: string, cb: (d: string) => void) => this.err.on(ev, cb) } as unknown as NodeJS.ReadableStream;
  stdin = { write: () => true, end: () => {} } as unknown as NodeJS.WritableStream;
  say(text: string): void {
    this.err.emit('data', text);
  }
  line(obj: unknown): void {
    this.out.emit('data', JSON.stringify(obj) + '\n');
  }
  override on(event: 'exit', cb: (code: number | null) => void): this {
    return super.on(event, cb);
  }
  kill(): void {}
}

function fleet(brain: ScriptedBrain): { system: System; clock: { at: number } } {
  const system = buildSystem(loadSupervisedConfig({ dbPath: ':memory:' }), {
    worktrees: new FakeWorktreeManager(),
    supervisorBrain: brain,
  });
  const clock = { at: Date.parse('2026-12-10T10:00:00.000Z') };
  system.supervisor.deps.now = () => new Date(clock.at);
  for (const goal of GOALS)
    system.supervisor.events.enqueue({ goal, kind: 'world', summary: 'news', dedupeKey: `n${goal}` });
  return { system, clock };
}

async function wake(system: System): Promise<void> {
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
}

function loginCards(system: System) {
  return system.store.escalations
    .listOpenEscalations()
    .filter((e) => supervisorMark(e.context)?.kind === 'login_expired');
}

function loginRows(system: System) {
  return system.store.supervisor.listFeed({ limit: 500 }).filter((r) => r.text.startsWith('login '));
}

test('a result refused at sign-in is its own outcome, and its reason carries no "success:" prefix', async () => {
  const child = new Child();
  const turns = new HeadlessTurns({ command: 'claude', cwd: '/', spawn: () => child, reap: () => {}, exitGraceMs: 1 });
  const running = turns.run([], 'hi');
  child.line({ type: 'result', subtype: 'success', is_error: true, result: REFUSAL });
  const outcome = await running;
  assert.equal(outcome.kind, 'unauthenticated');
  assert.equal(outcome.kind === 'unauthenticated' ? outcome.why : '', REFUSAL);
});

test('an expired login holds the whole fleet behind one card, spends no budget, and wakes resume once it works', async () => {
  const brain = new ScriptedBrain(refused);
  const { system, clock } = fleet(brain);
  const { maxWakes } = system.config.supervisor;

  await wake(system);
  assert.ok(brain.turns.length <= maxWakes, 'no more than one round of concurrent wakes meets the fault');
  const first = brain.turns.length;

  for (let i = 0; i < 6; i += 1) {
    clock.at += 5 * 60_000;
    await wake(system);
  }
  assert.equal(brain.turns.length, first + 6, 'one probe per slow step, not one wake per goal per back-off');
  assert.equal(loginCards(system).length, 1);
  assert.equal(loginRows(system).filter((r) => r.kind === 'error' && r.text.startsWith('login refused')).length, 1);
  const notWaking = system.store.escalations
    .listOpenEscalations()
    .filter((e) => supervisorMark(e.context)?.kind === 'not_waking');
  assert.equal(notWaking.length, 0);
  assert.equal(system.store.supervisor.countWakesSince(null, new Date(0).toISOString()), 0);
  for (const goal of GOALS) {
    assert.equal(system.store.supervisor.countWakesSince(goal, new Date(0).toISOString()), 0);
    assert.equal(system.store.supervisor.get(goal)?.failedWakes, 0);
  }

  brain.set(() => {});
  const before = brain.turns.length;
  clock.at += 5 * 60_000;
  await wake(system);
  await system.supervisor.desk.settled();
  await wake(system);
  assert.equal(new Set(brain.turns.slice(before).map((t) => t.goal)).size, GOALS.length, 'every goal wakes again');
  assert.equal(loginCards(system).length, 0, 'the card settles');
  assert.equal(
    system.store.supervisor.listFeed({ limit: 500 }).filter((r) => r.kind === 'refused').length,
    0,
    'no hourly budget held a wake',
  );
  system.store.close();
});

test('answering the login card tries again at once', async () => {
  const brain = new ScriptedBrain(refused);
  const { system } = fleet(brain);
  await wake(system);
  const first = brain.turns.length;
  await wake(system);
  assert.equal(brain.turns.length, first, 'held until the next probe');

  brain.set(() => {});
  const card = loginCards(system)[0]!;
  system.escalations.answer(card.id, 'signed in again');
  await wake(system);
  await wake(system);
  assert.ok(brain.turns.length > first, 'the answer let a turn through');
  assert.equal(loginCards(system).length, 0);
  assert.equal(loginRows(system).filter((r) => r.text.startsWith('login accepted')).length, 1);
  system.store.close();
});

test('a login card left open across a restart holds the new gate, which probes at once and settles it', async () => {
  const brain = new ScriptedBrain(refused);
  const { system } = fleet(brain);
  await wake(system);
  assert.equal(loginCards(system).length, 1);

  const gate = new LoginGate({ deps: system.supervisor.deps, errors: system.errors });
  assert.equal(gate.mayLaunch(), true, 'the first probe goes at once');
  assert.equal(gate.mayLaunch(), false, 'then the gate holds');
  gate.settle({ kind: 'failed', why: 'no config', usage: null, unlaunched: true });
  assert.equal(loginCards(system).length, 1, 'a turn that never launched does not open the gate');
  assert.equal(gate.mayLaunch(), true, 'and gives its probe back');
  gate.settle({ kind: 'ok', usage: null });
  assert.equal(loginCards(system).length, 0);
  gate.stop();
  system.supervisor.desk.stop();
  system.store.close();
});

test("an MCP server's own sign-in failure on stderr is not taken for the Claude login", async () => {
  const child = new Child();
  const turns = new HeadlessTurns({ command: 'claude', cwd: '/', spawn: () => child, reap: () => {} });
  const running = turns.run([], 'hi');
  child.say('mcp: Failed to authenticate with https://x');
  child.emit('exit', 1);
  assert.equal((await running).kind, 'failed');
});
