import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store/store.js';
import { UnassessedGoalDesk } from '../src/delivery/unassessedDesk.js';
import { DESK_SETTLED } from '../src/benchSettlement.js';
import type { Issue, PlanStatus, WorldSnapshot } from '../src/types.js';

const NOW = '2026-12-06T09:00:00.000Z';

const WATCH = 'lubbdubb:watch';

function issue(number: number, over: Partial<Issue> = {}): Issue {
  return {
    id: `i${number}`,
    number,
    title: `Goal ${number}`,
    body: 'do the thing',
    labels: [],
    state: 'open',
    linkedPrNumber: null,
    issueType: 'Task',
    parent: null,
    ...over,
  };
}

const watched = (i: Issue): boolean => i.labels.includes(WATCH);

function world(issues: Issue[]): WorldSnapshot {
  return { takenAt: NOW, pullRequests: [], issues };
}

function planFor(store: Store, number: number, status: PlanStatus = 'complete'): void {
  store.plans.upsertPlan({ originRef: `issue:${number}`, title: `Goal ${number}`, status });
}

function rows(store: Store) {
  return store.humanTasks.listHumanTasksOfKind('unassessed');
}

function desk(store: Store): UnassessedGoalDesk {
  return new UnassessedGoalDesk({ store, watched });
}

test('a finished goal whose ticket lost the watch tag is put to the operator once', () => {
  const store = new Store(':memory:');
  planFor(store, 40);
  const pass = desk(store);
  pass.run(world([issue(40)]));
  pass.run(world([issue(40)]));
  const filed = rows(store);
  assert.equal(filed.length, 1);
  assert.equal(filed[0]!.status, 'open');
  assert.equal(filed[0]!.originRef, 'issue:40');
  store.close();
});

test('a goal the assessor can still reach, or one not finished, raises nothing', () => {
  const store = new Store(':memory:');
  planFor(store, 41);
  planFor(store, 42, 'active');
  planFor(store, 43);
  desk(store).run(world([issue(41, { labels: [WATCH] }), issue(42), issue(43, { state: 'closed' })]));
  assert.equal(rows(store).length, 0);
  store.close();
});

test('a verdict settles the row', () => {
  const store = new Store(':memory:');
  planFor(store, 44);
  const pass = desk(store);
  pass.run(world([issue(44)]));
  store.verdicts.recordDelivery({ originRef: 'issue:44', summary: 'Checked by hand', by: 'operator' });
  pass.run(world([issue(44)]));
  const [row] = rows(store);
  assert.equal(row!.status, 'done');
  assert.ok(row!.resolution?.startsWith(DESK_SETTLED));
  store.close();
});

test('watching the ticket again settles the row, and losing the tag again reopens it', () => {
  const store = new Store(':memory:');
  planFor(store, 45);
  const pass = desk(store);
  pass.run(world([issue(45)]));
  pass.run(world([issue(45, { labels: [WATCH] })]));
  assert.equal(rows(store)[0]!.status, 'done');
  pass.run(world([issue(45)]));
  const again = rows(store);
  assert.equal(again.length, 1);
  assert.equal(again[0]!.status, 'open');
  store.close();
});

test('an operator’s dismissal stands', () => {
  const store = new Store(':memory:');
  planFor(store, 46);
  const pass = desk(store);
  pass.run(world([issue(46)]));
  store.humanTasks.settleHumanTask(rows(store)[0]!.id, 'done', 'Checked it myself.');
  pass.run(world([issue(46)]));
  const after = rows(store);
  assert.equal(after.length, 1);
  assert.equal(after[0]!.status, 'done');
  store.close();
});

test('an empty world settles nothing', () => {
  const store = new Store(':memory:');
  planFor(store, 47);
  const pass = desk(store);
  pass.run(world([issue(47)]));
  pass.run(world([]));
  assert.equal(rows(store)[0]!.status, 'open');
  store.close();
});
