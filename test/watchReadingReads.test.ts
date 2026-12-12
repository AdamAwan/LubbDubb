import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store/store.js';

function clock(): () => string {
  let n = 0;
  return () => new Date(Date.UTC(2026, 0, 1, 0, n++)).toISOString();
}

function read(store: Store, goalRef: string, checkId: string, environment = 'prod'): void {
  store.watches.recordWatchReading({
    goalRef,
    environment,
    checkId,
    verdict: 'clean',
    rows: 1,
    value: null,
    detail: null,
  });
}

test("the watch reads each check's newest reading, not the whole history", () => {
  const store = new Store(':memory:', clock());
  read(store, 'issue:1', 'errors');
  read(store, 'issue:1', 'latency');
  read(store, 'issue:1', 'errors');
  read(store, 'issue:1', 'errors', 'staging');
  read(store, 'issue:2', 'errors');

  const all = store.watches.listWatchReadings();
  const newest = new Map(all.map((r) => [`${r.goalRef} ${r.environment} ${r.checkId}`, r]));
  assert.equal(all.length, 5);
  assert.deepEqual(
    store.watches.listLatestWatchReadings(),
    [...newest.values()].sort((a, b) => a.readAt.localeCompare(b.readAt)),
  );
  assert.deepEqual(
    store.watches
      .listLatestWatchReadings('issue:1')
      .map((r) => `${r.environment} ${r.checkId}`)
      .sort(),
    ['prod errors', 'prod latency', 'staging errors'],
  );
});
