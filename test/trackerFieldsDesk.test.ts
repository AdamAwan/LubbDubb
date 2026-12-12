import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store/store.js';
import { ErrorLog } from '../src/errorLog.js';
import { TrackerFieldsDesk } from '../src/tickets/trackerFieldsDesk.js';
import { FLEET_GOAL } from '../src/supervisor/fleet.js';
import { moduleKey } from '../src/supervisor/module/moduleKey.js';
import { ENVIRONMENT_GOAL } from '../src/supervisor/environment.js';
import type { IssueSlotInput, ValueSlot } from '../src/sink/actionSink.js';

function slotSink(fields: readonly ValueSlot[], fail = false) {
  const written: IssueSlotInput[] = [];
  return {
    written,
    canSetIssueSlot: (slot: ValueSlot) => fields.includes(slot),
    async setIssueSlot(input: IssueSlotInput) {
      if (fail) throw new Error('TF51535: Cannot find field.');
      written.push(input);
      return { ok: true };
    },
  };
}

const ALL: ValueSlot[] = [
  'planStatus',
  'proofPlan',
  'proofResults',
  'watchStatus',
  'nextReading',
  'reachedEnvironment',
  'reachedAt',
];

function seeded(): Store {
  const store = new Store(':memory:');
  store.plans.upsertPlan({ originRef: 'issue:12', title: 'Cache the rate', status: 'active' });
  store.supervisor.ensure(12);
  store.supervisor.writeProofPlan({
    goal: 12,
    items: [
      {
        id: 'p1',
        kind: 'test',
        looksFor: 'effect',
        what: 'the rate is cached',
        how: 'hit it twice',
        passWhen: 'one fetch',
      },
      {
        id: 'w1',
        kind: 'watch',
        what: 'no errors',
        how: 'read the log',
        passWhen: 'zero',
        seenWhen: 'a cache hit is logged',
      },
    ],
    doneWhen: 'both pass',
  });
  store.supervisor.recordEvidence({
    goal: 12,
    item: 'p1',
    environment: 'test',
    verdict: 'pass',
    seen: 1,
    summary: 'one fetch for two calls',
    detail: '',
    capture: null,
    byAgent: null,
  });
  store.supervisor.addTimer({ goal: 12, dueAt: '2026-12-10T09:00:00.000Z', note: 'read the log' });
  store.environments.recordGoalArrival({
    goalRef: 'issue:12',
    environment: 'test',
    arrivedAt: '2026-12-08T10:00:00.000Z',
  });
  store.environments.recordGoalArrival({
    goalRef: 'issue:12',
    environment: 'prod',
    arrivedAt: '2026-12-09T10:00:00.000Z',
  });
  return store;
}

test('each slot with a field gets the goal’s value, and nothing else is written', async () => {
  const store = seeded();
  const sink = slotSink(ALL);
  await new TrackerFieldsDesk({ store, slots: sink }).run();
  const by = new Map(sink.written.map((w) => [w.slot, w.value]));
  assert.equal(by.get('planStatus'), 'Building');
  assert.equal(by.get('reachedEnvironment'), 'prod');
  assert.equal(by.get('reachedAt'), '2026-12-09T10:00:00.000Z');
  assert.equal(by.get('watchStatus'), 'Not Started');
  assert.equal(by.get('nextReading'), '2026-12-10T09:00:00.000Z');
  assert.match(by.get('proofPlan') ?? '', /\*\*p1\*\* \(test, looks for effect\): the rate is cached/);
  assert.match(by.get('proofPlan') ?? '', /Done when:\*\* both pass/);
  assert.match(by.get('proofResults') ?? '', /\*\*p1\*\* \(test\): Pass — one fetch for two calls/);
  assert.match(by.get('proofResults') ?? '', /\*\*w1\*\*: not run yet/);
  assert.ok(sink.written.every((w) => w.number === 12));
  store.close();
});

test('a slot with no field is never written', async () => {
  const store = seeded();
  const sink = slotSink(['planStatus']);
  await new TrackerFieldsDesk({ store, slots: sink }).run();
  assert.deepEqual(
    sink.written.map((w) => w.slot),
    ['planStatus'],
  );
  store.close();
});

test('a value already written is not written again, even by a fresh desk; a change is', async () => {
  const store = seeded();
  const sink = slotSink(ALL);
  await new TrackerFieldsDesk({ store, slots: sink }).run();
  const first = sink.written.length;
  await new TrackerFieldsDesk({ store, slots: sink }).run();
  assert.equal(sink.written.length, first);
  store.supervisor.setWatch(12, '2026-12-09T11:00:00.000Z', '2026-12-16T11:00:00.000Z');
  await new TrackerFieldsDesk({ store, slots: sink }).run();
  assert.deepEqual(sink.written.slice(first), [{ number: 12, slot: 'watchStatus', value: 'Watching' }]);
  store.close();
});

test('a refused write is recorded and tried again next pass', async () => {
  const store = seeded();
  const messages: string[] = [];
  const errors = new ErrorLog(store, (e) => messages.push(e.message));
  await new TrackerFieldsDesk({ store, slots: slotSink(['planStatus'], true), errors }).run();
  assert.match(messages[0] ?? '', /planStatus on #12/);
  const sink = slotSink(['planStatus']);
  await new TrackerFieldsDesk({ store, slots: sink }).run();
  assert.equal(sink.written.length, 1);
  store.close();
});

test('the fleet’s, a module’s and the environment’s supervisors are never written, and log nothing', async () => {
  const store = new Store(':memory:');
  const messages: string[] = [];
  const errors = new ErrorLog(store, (e) => messages.push(e.message));
  for (const goal of [FLEET_GOAL, moduleKey(3), ENVIRONMENT_GOAL]) {
    store.supervisor.ensure(goal);
    store.supervisor.writeProofPlan({
      goal,
      items: [{ id: 'p1', kind: 'test', looksFor: 'effect', what: 'x', how: 'y', passWhen: 'z' }],
      doneWhen: 'it passes',
    });
    store.supervisor.addTimer({ goal, dueAt: '2026-12-10T09:00:00.000Z', note: 'read' });
  }
  const sink = slotSink(ALL);
  await new TrackerFieldsDesk({ store, slots: sink, errors }).run();
  assert.deepEqual(sink.written, []);
  assert.deepEqual(messages, []);
  store.close();
});
