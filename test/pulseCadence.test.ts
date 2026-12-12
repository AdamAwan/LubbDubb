import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PULSE_PIPELINE, runPulse, type PulseDeps } from '../src/system/pulseDesks.js';
import { PulseLedger } from '../src/system/pulseLedger.js';
import { DEFAULT_PR_REVIEW } from '../src/review/policy.js';
import type { Store } from '../src/store/store.js';
import type { WorldSnapshot } from '../src/types.js';
import { buildSystem } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { buildStateSnapshot } from '../src/server/stateSnapshot.js';

const WORLD: WorldSnapshot = { takenAt: '2026-09-12T00:00:00.000Z', pullRequests: [], issues: [] };
const AT = { world: WORLD, previousWorld: WORLD, readWorld: true };

function deps(over: Partial<PulseDeps> = {}): PulseDeps {
  const store = {
    reviewWaits: { foldReviewWaits: () => [] },
    runs: { recordIssueRun: () => [] },
  } as unknown as Store;
  return { store, errors: { record: () => [] } as unknown as PulseDeps['errors'], review: DEFAULT_PR_REVIEW, ...over };
}

function clock(start = 1_000_000): { now: () => number; advance: (ms: number) => void } {
  let at = start;
  return { now: () => at, advance: (ms) => void (at += ms) };
}

function outcome(ledger: PulseLedger, id: string): string | null {
  return ledger.reading(null).passes.find((p) => p.id === id)?.outcome ?? null;
}

test('a pass with a cadence runs once, is not due until the cadence comes round, then runs again', async () => {
  const pool = PULSE_PIPELINE.find((e) => e.id === 'pool');
  assert.ok(pool?.every !== undefined, 'the pool poll is paced by the pulse');
  const time = clock();
  const ledger = new PulseLedger(time.now);
  let polls = 0;
  const d = deps({ pulseLedger: ledger, pool: { run: async () => void (polls += 1) } as unknown as PulseDeps['pool'] });

  await runPulse('reconcile', d, AT, true);
  assert.equal(polls, 1, 'the first cycle after boot runs it');
  time.advance(pool.every - 1);
  await runPulse('reconcile', d, AT, true);
  assert.equal(polls, 1);
  assert.equal(outcome(ledger, 'pool'), 'notDue');
  time.advance(1);
  await runPulse('reconcile', d, AT, true);
  assert.equal(polls, 2);
  assert.equal(outcome(ledger, 'pool'), 'ran');
});

test('the ledger says why each pass did not run: off, waiting for a read, not due', async () => {
  const ledger = new PulseLedger(clock().now);
  const d = deps({ pulseLedger: ledger, graph: { record: () => {} } as unknown as PulseDeps['graph'] });
  await runPulse('reconcile', d, { ...AT, readWorld: false }, false);
  assert.equal(outcome(ledger, 'graph'), 'ran', 'a pass that reads the store runs on a local cycle');
  assert.equal(outcome(ledger, 'prWatch'), 'off', 'no desk is built for it');
  await runPulse(
    'reconcile',
    deps({ pulseLedger: ledger, prWatch: { run: () => {} } as unknown as PulseDeps['prWatch'] }),
    { ...AT, readWorld: false },
    false,
  );
  assert.equal(outcome(ledger, 'prWatch'), 'noRead');
});

test('a pass that names no dependency is never off', async () => {
  const ledger = new PulseLedger(clock().now);
  await runPulse('afterTasks', deps({ pulseLedger: ledger }), { world: WORLD, tasks: [] }, false);
  assert.equal(outcome(ledger, 'reviewWaits'), 'ran');
});

test('the cockpit is shipped what each pass did on the last cycle', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-'));
  const config = loadConfig({
    selfUpdate: { enabled: false } as never,
    auth: { enabled: false } as never,
    dbPath: ':memory:',
    deskRoot: join(dir, 'desk'),
    worktreeRoot: join(dir, 'wt'),
    heartbeatIntervalMs: 999_999,
    idleHeartbeatIntervalMs: 999_999,
  });
  const system = buildSystem(config, { worktrees: new FakeWorktreeManager(), errorMirror: () => {} });
  system.runtimeControl.apply({ paused: true });
  try {
    await system.harness.runCycle('manual');
    const { pulse } = buildStateSnapshot(system);
    assert.equal(pulse.passes.length, PULSE_PIPELINE.length, 'one row per pass');
    assert.ok(pulse.lastCycle !== null, 'the cycle the rows are from is shipped beside them');
    const supervisors = pulse.passes.find((p) => p.id === 'supervisors');
    assert.equal(supervisors?.outcome, 'ran');
    assert.ok(supervisors.lastRanAt !== null);
    const pool = pulse.passes.find((p) => p.id === 'pool');
    assert.equal(pool?.everyMs, 5 * 60_000);
    assert.ok(pool.outcome === 'off' || pool.nextDueAt !== null, 'a paced pass that ran says when it is next due');

    const handed = (system.harness as unknown as { deps: object }).deps;
    const unnamed = PULSE_PIPELINE.filter((e) => e.uses !== null && !((e.uses ?? e.id) in handed)).map((e) => e.id);
    assert.deepEqual(unnamed, [], 'a pass whose dependency the harness is never handed reads as off for ever');
  } finally {
    system.store.close();
  }
});
