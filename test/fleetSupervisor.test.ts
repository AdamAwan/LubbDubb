import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Config } from '../src/config/config.js';
import { fleetAppErrorEvents } from '../src/supervisor/appErrors.js';
import { FLEET_GOAL, FleetStallSource } from '../src/supervisor/fleet.js';
import { FLEET_TOOL_NAMES } from '../src/supervisor/fleetTools.js';
import { TimerDesk } from '../src/supervisor/timers.js';
import { toolNamesFor } from '../src/supervisor/tools.js';
import { validateSupervisorPolicy, DEFAULT_SUPERVISOR } from '../src/supervisor/policy.js';
import type { FleetStall } from '../src/types.js';
import type { AppErrorGroupView, AppErrorsPayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/19-fleet-supervisor.md

const GOAL = 7;

function supervised(brain: ScriptedBrain, supervisor: Partial<Config['supervisor']> = {}): System {
  const base = loadConfig({ dbPath: ':memory:' });
  return buildSystem(loadConfig({ dbPath: ':memory:', supervisor: { ...base.supervisor, ...supervisor } }), {
    worktrees: new FakeWorktreeManager(),
    supervisorBrain: brain,
  });
}

async function wake(system: System): Promise<void> {
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
}

function fleetNews(system: System, summary = 'something on no goal'): void {
  assert.ok(system.supervisor.events.enqueue({ goal: FLEET_GOAL, kind: 'fleet_stall', summary, dedupeKey: summary }));
}

function group(over: Partial<AppErrorGroupView> = {}): AppErrorGroupView {
  return {
    environment: 'live',
    fingerprint: 'fp-1',
    title: 'TimeoutException in Billing.Charge',
    operation: null,
    version: null,
    frames: [],
    hasDetail: false,
    url: null,
    firstSeen: '2026-11-01T08:00:00.000Z',
    lastSeen: '2026-11-01T11:00:00.000Z',
    returnedAt: null,
    daily: [],
    key: 'err:shop:bbbb2222',
    state: 'new',
    count: 40,
    ignored: false,
    spike: null,
    link: { goalRef: null, how: [], why: 'two goals arrived together', candidates: 2, tied: ['issue:7', 'issue:8'] },
    tracker: null,
    triage: null,
    dismissed: [],
    onGoal: null,
    ...over,
  } as AppErrorGroupView;
}

function payload(groups: AppErrorGroupView[]): AppErrorsPayload {
  return {
    environments: [{ environment: 'live', band: 'live', reading: null, head: null, groups }],
  } as unknown as AppErrorsPayload;
}

test('a moved error on no goal is fleet news; one on a goal, or one that has not moved, is not', () => {
  const events = fleetAppErrorEvents(payload([group()]));
  assert.equal(events.length, 1);
  assert.equal(events[0]!.goal, FLEET_GOAL);
  assert.match(events[0]!.summary, /^new error on live, on no goal: TimeoutException/);
  assert.deepEqual(events[0]!.payload.tied, ['issue:7', 'issue:8']);
  assert.equal(
    fleetAppErrorEvents(payload([group({ onGoal: { goalRef: 'issue:7', basis: 'linked' } })])).length,
    0,
    'an error on a goal is its supervisor’s',
  );
  assert.equal(fleetAppErrorEvents(payload([group({ state: 'steady' })])).length, 0);
  assert.equal(fleetAppErrorEvents(payload([group({ ignored: true })])).length, 0);
});

test('the fleet supervisor wakes with its own message and tools, and writes its feed rows as fleet rows', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('hold', { reason: 'one stall, already on the error log' });
  });
  const system = supervised(brain);
  fleetNews(system, 'the fleet has started nothing');
  await wake(system);

  assert.equal(brain.turns.length, 1);
  const turn = brain.turns[0]!;
  assert.equal(turn.goal, FLEET_GOAL);
  assert.match(turn.message, /^# Wake: the fleet/);
  assert.match(turn.message, /\[fleet_stall\] the fleet has started nothing/);
  assert.deepEqual(
    turn.tools.map((t) => t.name),
    [...FLEET_TOOL_NAMES],
  );
  assert.deepEqual(toolNamesFor(FLEET_GOAL), FLEET_TOOL_NAMES);
  assert.equal(system.store.supervisor.undeliveredEvents(FLEET_GOAL).length, 0, 'the turn acknowledged it');

  const rows = system.store.supervisor.listFeed({ limit: 50 });
  assert.ok(rows.some((r) => r.goal === null && r.text.startsWith('hold: one stall')));
  assert.ok(
    rows.every((r) => r.goal !== FLEET_GOAL),
    'no feed row names an issue 0',
  );
  assert.equal(system.store.supervisor.get(FLEET_GOAL)?.status, 'idle');
});

test('notify_supervisor wakes a live goal’s supervisor with a note, and is refused for a goal with none', async () => {
  const results: string[] = [];
  const brain = new ScriptedBrain(async (input, call) => {
    if (input.goal !== FLEET_GOAL) return;
    const told = await call('notify_supervisor', {
      goal: GOAL,
      note: 'TimeoutException on live is tied between #7 and #8',
      reason: 'it may be yours',
    });
    results.push(told.isError === true ? 'refused' : 'told');
    const none = await call('notify_supervisor', { goal: 99, note: 'x', reason: 'y' });
    results.push(none.isError === true ? 'refused' : 'told');
  });
  const system = supervised(brain);
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'goal_opened', summary: 'open' });
  fleetNews(system);
  await wake(system);

  assert.deepEqual(results, ['told', 'refused']);
  const goalTurns = brain.turns.filter((t) => t.goal === GOAL);
  assert.ok(
    goalTurns.some((t) => /\[fleet_note\] TimeoutException on live is tied/.test(t.message)),
    'the goal’s supervisor heard it on its next wake',
  );
});

test('a goal supervisor is never served the fleet tools', async () => {
  const brain = new ScriptedBrain();
  const system = supervised(brain);
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'goal_opened', summary: 'open' });
  await wake(system);
  const names = brain.turns[0]!.tools.map((t) => t.name);
  assert.ok(!names.includes('notify_supervisor') && !names.includes('fleet_read'));
});

test('a stall is told to the fleet supervisor once, and not at all with supervisor.fleet off', () => {
  let stall: FleetStall | null = {
    since: '2026-12-01T10:00:00.000Z',
    cycles: 10,
    candidates: ['issue:7'],
    refusal: null,
  };
  const on = supervised(new ScriptedBrain());
  const source = new FleetStallSource({ deps: on.supervisor.deps, stall: { reading: () => stall }, errors: on.errors });
  source.run();
  source.run();
  assert.equal(on.store.supervisor.undeliveredEvents(FLEET_GOAL).filter((e) => e.kind === 'fleet_stall').length, 1);
  stall = null;
  source.run();

  const off = supervised(new ScriptedBrain(), { fleet: false });
  stall = { since: '2026-12-01T10:00:00.000Z', cycles: 10, candidates: [], refusal: null };
  new FleetStallSource({ deps: off.supervisor.deps, stall: { reading: () => stall }, errors: off.errors }).run();
  assert.equal(off.store.supervisor.get(FLEET_GOAL), null, 'no fleet supervisor is born');
});

test('with supervisor.fleet turned off, a fleet supervisor already born hears nothing more, its timers included', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('hold', { reason: 'noted' });
  });
  const system = supervised(brain);
  fleetNews(system, 'born');
  await wake(system);
  assert.equal(brain.turns.length, 1);
  const { deps } = system.supervisor;
  const due = new Date(deps.now().getTime() - 60_000).toISOString();
  system.store.supervisor.addTimer({ goal: FLEET_GOAL, dueAt: due, note: 'look again' });
  fleetNews(system, 'before');

  system.config.supervisor.fleet = false;
  new TimerDesk(deps, system.errors).run();
  assert.equal(
    system.supervisor.events.enqueue({ goal: FLEET_GOAL, kind: 'operator_answered', summary: 'after' }),
    false,
  );
  assert.deepEqual(
    system.store.supervisor.undeliveredEvents(FLEET_GOAL).map((e) => e.dedupeKey),
    ['before'],
  );
  await wake(system);
  assert.equal(brain.turns.length, 1);
  assert.notEqual(system.store.supervisor.get(FLEET_GOAL), null);
});

test('supervisor.fleet must be true or false', () => {
  validateSupervisorPolicy({ ...DEFAULT_SUPERVISOR, fleet: false });
  assert.throws(() => validateSupervisorPolicy({ ...DEFAULT_SUPERVISOR, fleet: 'yes' as never }), /supervisor\.fleet/);
});
