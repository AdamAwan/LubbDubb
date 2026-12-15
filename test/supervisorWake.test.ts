import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { buildSystem, type System } from './support/system.js';
import type { FeedKind, Issue, WorldSnapshot } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { STRANDED_NOTE } from '../src/supervisor/stranded.js';
import { buildApp } from '../src/server/app.js';
import { buildStateSnapshot } from '../src/server/stateSnapshot.js';

const GOAL = 7;

function supervised(brain: ScriptedBrain, supervisor: Partial<Config['supervisor']> = {}, dbPath = ':memory:'): System {
  const base = loadConfig({ dbPath });
  const auth = { ...base.auth, enabled: false };
  return buildSystem(loadConfig({ dbPath, auth, supervisor: { ...base.supervisor, ...supervisor } }), {
    worktrees: new FakeWorktreeManager(),
    supervisorBrain: brain,
  });
}

function enqueue(system: System, summary: string, goal = GOAL): void {
  assert.equal(
    system.supervisor.events.enqueue({ goal, kind: 'world', summary, dedupeKey: `${goal}:${summary}` }),
    true,
  );
}

async function wake(system: System): Promise<void> {
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
}

function feedKinds(system: System, goal = GOAL): FeedKind[] {
  return system.store.supervisor
    .listFeed({ limit: 100, goal })
    .reverse()
    .map((r) => r.kind);
}

function issue(number: number, overrides: Partial<Issue> = {}): Issue {
  return {
    id: `issue_${number}`,
    number,
    title: `Issue ${number}`,
    body: '',
    state: 'open',
    labels: [],
    linkedPrNumber: null,
    ...overrides,
  };
}

function world(issues: Issue[]): WorldSnapshot {
  return { takenAt: '2026-12-01T12:00:00.000Z', pullRequests: [], issues };
}

test('an enqueued event wakes its goal once, and the turn that read it acknowledges it', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('hold', { reason: 'CI is still running' });
  });
  const system = supervised(brain);
  enqueue(system, 'PR #3 merged');

  await wake(system);
  await wake(system);

  assert.equal(brain.turns.length, 1, 'one wake, and a second scan finds nothing to deliver');
  const turn = brain.turns[0]!;
  assert.equal(turn.goal, GOAL);
  assert.equal(turn.resume, false, 'a goal’s first turn starts its session');
  assert.match(turn.message, /\[goal_opened\]/);
  assert.match(turn.message, /\[world\] PR #3 merged/);
  const after = system.store.supervisor.get(GOAL)!;
  assert.equal(after.status, 'idle');
  assert.equal(after.sessionId, turn.sessionId);
  assert.equal(after.turns, 1);
  assert.deepEqual(system.store.supervisor.undeliveredEvents(GOAL), []);
  assert.deepEqual(feedKinds(system), ['woke', 'decided', 'slept']);
  assert.match(system.store.supervisor.listFeed({ limit: 1, goal: GOAL })[0]!.text, /no timer/);
});

test('a wake is no worker: it counts as no live agent and writes no task or agent row', async () => {
  let liveDuring = -1;
  const system = supervised(
    new ScriptedBrain(() => {
      liveDuring = system.store.agents.countLiveAgents();
    }),
  );
  enqueue(system, 'news');
  await wake(system);
  assert.equal(liveDuring, 0);
  assert.equal(system.store.tasks.listTasks().length, 0);
  assert.equal(system.store.agents.countLiveAgents(), 0);
});

test('events that arrive during a wake are delivered together as the next one, on the same session', async () => {
  const brain = new ScriptedBrain();
  const system = supervised(brain);
  brain.set((input) => {
    if (brain.turns.length > 1) return;
    enqueue(system, 'CI went red');
    enqueue(system, 'a review comment landed');
    system.supervisor.desk.run();
    assert.equal(brain.turns.length, 1, 'no second wake while one runs for the goal');
    assert.equal(system.store.supervisor.get(input.goal)?.status, 'waking');
  });
  enqueue(system, 'PR #3 opened');

  await wake(system);

  assert.equal(brain.turns.length, 2);
  const second = brain.turns[1]!;
  assert.match(second.message, /CI went red/);
  assert.match(second.message, /a review comment landed/);
  assert.doesNotMatch(second.message, /PR #3 opened/);
  assert.equal(second.resume, true);
  assert.equal(second.sessionId, brain.turns[0]!.sessionId);
  assert.deepEqual(system.store.supervisor.undeliveredEvents(GOAL), []);
});

test('a failing wake releases its events, and three in a row raise exactly one card', async () => {
  const brain = new ScriptedBrain(() => ({ kind: 'failed', why: 'the process exited', usage: null }));
  const system = supervised(brain);
  let at = Date.parse('2026-12-10T10:00:00.000Z');
  system.supervisor.deps.now = () => new Date(at);
  enqueue(system, 'news');

  await wake(system);
  await wake(system);
  assert.equal(brain.turns.length, 1, 'a failed wake is not retried until its back-off has passed');
  assert.deepEqual(system.store.supervisor.goalsWithUndeliveredEvents(), [GOAL], 'its events are released');
  assert.equal(system.store.supervisor.get(GOAL)?.status, 'idle');

  for (let i = 0; i < 3; i += 1) {
    at += 5 * 60_000;
    await wake(system);
  }
  assert.equal(brain.turns.length, 4);
  const cards = system.store.escalations
    .listOpenEscalations()
    .filter((e) => (e.context as { supervisor?: { kind?: string } }).supervisor?.kind === 'not_waking');
  assert.equal(cards.length, 1);
  assert.equal(cards[0]!.prompt, `The supervisor for #${GOAL} is not waking`);
  assert.equal(feedKinds(system).filter((k) => k === 'error').length, 4);

  brain.set(() => {});
  at += 5 * 60_000;
  await wake(system);
  assert.equal(system.store.supervisor.get(GOAL)?.failedWakes, 0, 'a wake that succeeds resets the run');
});

test('a goal past its hourly budget keeps its events queued, with one refused row', async () => {
  const brain = new ScriptedBrain();
  const system = supervised(brain, { wakesPerHour: 1 });
  enqueue(system, 'first');
  await wake(system);
  enqueue(system, 'second');
  await wake(system);
  await wake(system);

  assert.equal(brain.turns.length, 1);
  assert.equal(system.store.supervisor.undeliveredEvents(GOAL).length, 1);
  assert.equal(feedKinds(system).filter((k) => k === 'refused').length, 1);
});

test('past the fleet’s hourly budget every goal’s events wait, with one refused row, until the hour rolls over', async () => {
  const brain = new ScriptedBrain();
  const system = supervised(brain, { fleetWakesPerHour: 2, maxWakes: 5 });
  let now = Date.now();
  system.supervisor.deps.now = () => new Date(now);
  for (const goal of [1, 2, 3]) enqueue(system, 'news', goal);

  await wake(system);
  await wake(system);
  assert.deepEqual(
    brain.turns.map((t) => t.goal),
    [1, 2],
  );
  assert.equal(system.store.supervisor.undeliveredEvents(3).length, 2, 'the third goal’s events stay queued');
  const held = system.store.supervisor.listFeed({ limit: 50 }).filter((r) => r.kind === 'refused');
  assert.equal(held.length, 1, 'one row says so, however often the desk runs');
  assert.equal(held[0]!.goal, null);
  assert.match(held[0]!.text, /the fleet has had its 2 supervisor wakes this hour/);

  now += 61 * 60_000;
  await wake(system);
  assert.deepEqual(
    brain.turns.map((t) => t.goal),
    [1, 2, 3],
  );
});

test('the operator’s reset gives every spent wake back at once, and says how many it freed', async () => {
  const brain = new ScriptedBrain();
  const system = supervised(brain, { fleetWakesPerHour: 2, maxWakes: 5 });
  const { app } = await buildApp(system);
  try {
    for (const goal of [1, 2, 3]) enqueue(system, 'news', goal);
    await wake(system);
    await wake(system);
    assert.equal(
      buildStateSnapshot(system).supervisor.budget.fleetWakesBack.length,
      2,
      'each spent wake has its return',
    );

    const res = await app.inject({ method: 'POST', url: '/api/supervisor/budget/reset' });
    assert.equal(res.statusCode, 200);
    assert.equal((res.json() as { freed: number }).freed, 2);
    await system.supervisor.desk.settled();
    assert.deepEqual(
      brain.turns.map((t) => t.goal),
      [1, 2, 3],
      'the queued goal wakes without waiting out the hour',
    );
    const { budget } = buildStateSnapshot(system).supervisor;
    assert.equal(budget.fleetWakesThisHour, 1, 'only the wake since the reset counts');
    assert.notEqual(budget.resetAt, null);
    assert.ok(
      system.store.supervisor
        .listFeed({ limit: 50 })
        .some((r) => /wake budget reset by the operator: 2 wakes freed/.test(r.text)),
    );
  } finally {
    await app.close();
  }
});

test('maxWakes bounds the turns that run at once across the fleet', async () => {
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => (open = resolve));
  const brain = new ScriptedBrain(() => gate);
  const system = supervised(brain, { maxWakes: 2 });
  for (const goal of [1, 2, 3]) enqueue(system, 'news', goal);

  system.supervisor.desk.run();
  assert.equal(brain.turns.length, 2);
  assert.equal(system.store.supervisor.list().filter((s) => s.status === 'waking').length, 2);
  system.supervisor.desk.run();
  assert.equal(brain.turns.length, 2, 'a third waits for a free turn');

  open();
  await system.supervisor.desk.settled();
  assert.deepEqual(
    brain.turns.map((t) => t.goal),
    [1, 2, 3],
  );
});

test('a usage limit pauses every goal’s wakes until its reset, with one error row', async () => {
  const resetsAt = new Date(Date.now() + 60 * 60_000).toISOString();
  const brain = new ScriptedBrain(() => ({ kind: 'limited', resetsAt, usage: null }));
  const system = supervised(brain, { maxWakes: 1 });
  enqueue(system, 'news', 1);
  enqueue(system, 'news', 2);

  await wake(system);
  await wake(system);

  assert.equal(brain.turns.length, 1);
  assert.deepEqual(system.store.supervisor.goalsWithUndeliveredEvents(), [1, 2]);
  const errors = system.store.supervisor.listFeed({ limit: 10 }).filter((r) => r.kind === 'error');
  assert.equal(errors.length, 1);
  assert.match(errors[0]!.text, new RegExp(resetsAt.slice(0, 16)));
  assert.equal(system.store.supervisor.get(1)?.failedWakes, 0, 'a limit is not a failed wake');
});

test('after turnsPerSession turns the next wake starts a fresh session seeded from the notes', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    if (brain.turns.length === 1) await call('notes_write', { notes: 'Waiting on CI for PR #3.', reason: 'record' });
  });
  const system = supervised(brain, { turnsPerSession: 1 });
  enqueue(system, 'first');
  await wake(system);
  enqueue(system, 'second');
  await wake(system);

  const [first, second] = brain.turns;
  assert.equal(second!.resume, false);
  assert.notEqual(second!.sessionId, first!.sessionId);
  assert.match(second!.message, /resuming from notes/);
  assert.match(second!.message, /Waiting on CI for PR #3\./);
  assert.doesNotMatch(first!.message, /resuming from notes/);
  assert.equal(system.store.supervisor.get(GOAL)?.sessionId, second!.sessionId);
});

test('a wake that made a pick triggers a local cycle', async () => {
  const brain = new ScriptedBrain((input) => {
    system.store.supervisor.addPick({ goal: input.goal, key: 'k', action: null, note: null, reason: 'r' });
  });
  const system = supervised(brain);
  let triggered = 0;
  system.supervisor.deps.triggerCycle = () => (triggered += 1);
  enqueue(system, 'news');
  await wake(system);
  assert.equal(triggered, 1);
});

test('a supervisor left waking by a crash is idle on boot, its claimed events released', () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'lubbdubb-wake-')), 'db.sqlite');
  const before = supervised(new ScriptedBrain(), {}, dbPath);
  enqueue(before, 'news');
  before.store.supervisor.setStatus(GOAL, 'waking');
  before.store.supervisor.claimEvents(GOAL, 'w-crashed');
  assert.deepEqual(before.store.supervisor.goalsWithUndeliveredEvents(), []);
  before.store.close();

  const after = supervised(new ScriptedBrain(), {}, dbPath);
  assert.equal(after.store.supervisor.get(GOAL)?.status, 'idle');
  assert.deepEqual(after.store.supervisor.goalsWithUndeliveredEvents(), [GOAL]);
  after.store.close();
});

test('a closed goal with nothing owed is retired with a final row; one with a pick waiting is not', async () => {
  const system = supervised(new ScriptedBrain());
  enqueue(system, 'news', 1);
  enqueue(system, 'news', 2);
  await wake(system);
  system.store.supervisor.addPick({ goal: 2, key: 'k', action: null, note: null, reason: 'r' });
  system.store.world.setWorldBaseline(world([issue(1, { state: 'closed' }), issue(2, { state: 'closed' })]));

  system.supervisor.desk.run();

  assert.equal(system.store.supervisor.get(1)?.status, 'retired');
  assert.match(system.store.supervisor.listFeed({ limit: 1, goal: 1 })[0]!.text, /retired/);
  assert.equal(system.store.supervisor.get(2)?.status, 'idle');
});

test('a world event on a goal’s issue or its pull request, and a worker ending on it, are enqueued once', () => {
  const system = supervised(new ScriptedBrain());
  system.store.world.setWorldBaseline(world([issue(GOAL, { linkedPrNumber: 41 }), issue(55)]));
  system.store.supervisor.ensure(GOAL);
  const events = [
    { id: 'we1', kind: 'pr_merged' as const, ref: 'pr:41', summary: 'PR #41 merged', createdAt: '' },
    { id: 'we2', kind: 'pr_ci' as const, ref: 'pr:99', summary: 'PR #99 CI failed', createdAt: '' },
    { id: 'we3', kind: 'issue_opened' as const, ref: 'issue:55', summary: 'Issue #55 opened', createdAt: '' },
  ];
  system.harness.emit('world:events', { events });
  system.harness.emit('world:events', { events });
  system.harness.emit('cycle:end', { cycleId: 'c1' } as never);

  const task = system.store.tasks.createTask({
    kind: 'code',
    title: 'Fix CI on PR #41',
    prompt: 'do it',
    branch: 'issue/7',
    originRef: `issue:${GOAL}:part:a`,
  });
  system.agents.emit('done', { agentId: 'a1', taskId: task.id, status: 'done', by: 'agent' });
  system.agents.emit('done', { agentId: 'a1', taskId: task.id, status: 'done', by: 'agent' });

  const queued = system.store.supervisor.undeliveredEvents(GOAL);
  assert.deepEqual(
    queued.map((e) => [e.kind, e.summary]),
    [
      ['world', 'PR #41 merged'],
      ['agent_finished', 'Fix CI on PR #41 finished'],
    ],
  );
  assert.equal(system.store.supervisor.get(99), null, 'a pull request that delivers no goal reaches no supervisor');
  assert.equal(system.store.supervisor.get(55), null, 'news of an issue nobody supervises opens no supervisor');
});

test('the channel serves a token’s own goal, whatever the arguments name, and refuses a released one', async () => {
  const system = supervised(new ScriptedBrain());
  system.store.supervisor.ensure(GOAL);
  system.store.supervisor.ensure(99);
  const channel = system.supervisor.channel;
  const { token } = channel.open({ goal: GOAL, wakeId: 'w1' });

  const wrote = await channel.call(token, 'notes_write', { goal: 99, notes: 'mine', reason: 'record' });
  assert.notEqual(wrote.isError, true);
  assert.equal(system.store.supervisor.get(GOAL)?.notes, 'mine');
  assert.equal(system.store.supervisor.get(99)?.notes, '');

  channel.release(token);
  const after = await channel.call(token, 'hold', { reason: 'too late' });
  assert.equal(after.isError, true);
  assert.match(after.content[0]!.text, /released/);
});

test('a goal left with nothing to wake it gets a safety-net timer, and a card if it strands again', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('hold', { reason: 'the operator already has the card' });
  });
  const system = supervised(brain);
  system.store.world.setWorldBaseline(world([issue(GOAL)]));
  enqueue(system, 'plan reviewed');

  await wake(system);

  const timers = system.store.supervisor.pendingTimers(GOAL);
  assert.equal(timers.length, 1);
  assert.equal(timers[0]!.note, STRANDED_NOTE);
  assert.equal(system.store.escalations.listOpenEscalations().length, 0);

  system.store.supervisor.markTimerFired(timers[0]!.id);
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'timer', summary: STRANDED_NOTE, dedupeKey: 'stranded:1' });
  await wake(system);

  assert.match(brain.turns[1]!.message, /Safety net/);
  assert.equal(system.store.supervisor.pendingTimers(GOAL).length, 0);
  const cards = system.store.escalations.listOpenEscalations();
  assert.equal(cards.length, 1);
  assert.match(cards[0]!.prompt, /waiting on nothing/);
});

test('a goal with a timer of its own, or a closed issue, gets no safety net', async () => {
  const brain = new ScriptedBrain(async (input, call) => {
    if (input.goal === 8) await call('hold', { reason: 'closed' });
    else await call('timer_set', { inMinutes: 30, note: 'check CI', reason: 'CI is running' });
  });
  const system = supervised(brain);
  system.store.world.setWorldBaseline(world([issue(GOAL), issue(8, { state: 'closed' })]));
  enqueue(system, 'news');
  enqueue(system, 'news', 8);

  await wake(system);

  assert.deepEqual(
    system.store.supervisor.pendingTimers(GOAL).map((t) => t.note),
    ['check CI'],
  );
  assert.equal(system.store.supervisor.pendingTimers(8).length, 0);
  assert.equal(system.store.escalations.listOpenEscalations().length, 0);
});
