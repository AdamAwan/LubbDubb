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

test('a restart runs a pass with a cadence on its next cycle, however recently it ran before', async () => {
  const pool = PULSE_PIPELINE.find((e) => e.id === 'pool');
  assert.ok(pool?.every !== undefined, 'the pool poll is paced by the pulse');
  const now = (): number => 1_000_000;
  let polls = 0;
  const deps = (ledger: PulseLedger): PulseDeps => ({
    store: { reviewWaits: { foldReviewWaits: () => [] }, runs: { recordIssueRun: () => [] } } as unknown as Store,
    errors: { record: () => [] } as unknown as PulseDeps['errors'],
    review: DEFAULT_PR_REVIEW,
    pulseLedger: ledger,
    pool: { run: async () => void (polls += 1) } as unknown as PulseDeps['pool'],
  });

  const before = new PulseLedger(now);
  await runPulse('reconcile', deps(before), AT, true);
  await runPulse('reconcile', deps(before), AT, true);
  assert.equal(polls, 1, 'within its cadence the pass is not due');

  await runPulse('reconcile', deps(new PulseLedger(now)), AT, true);
  assert.equal(polls, 2, 'the ledger a restart builds has no record that it ran');
});

test('what each pass did is not kept in the database, so a restart starts with an empty ledger', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-'));
  const config = loadConfig({
    selfUpdate: { enabled: false } as never,
    auth: { enabled: false } as never,
    dbPath: join(dir, 'db.sqlite'),
    deskRoot: join(dir, 'desk'),
    worktreeRoot: join(dir, 'wt'),
    heartbeatIntervalMs: 999_999,
    idleHeartbeatIntervalMs: 999_999,
  });
  const build = (): ReturnType<typeof buildSystem> =>
    buildSystem(config, { worktrees: new FakeWorktreeManager(), errorMirror: () => {} });

  const first = build();
  first.runtimeControl.apply({ paused: true });
  try {
    await first.harness.runCycle('manual');
    const ran = buildStateSnapshot(first).pulse.passes.filter((p) => p.outcome === 'ran');
    assert.ok(ran.length > 0, 'the first boot recorded passes that ran');
  } finally {
    first.store.close();
  }

  const second = build();
  try {
    const recorded = buildStateSnapshot(second).pulse.passes.filter((p) => p.outcome !== null || p.lastRanAt !== null);
    assert.deepEqual(
      recorded.map((p) => p.id),
      [],
      'a pass read back from the same database would hold its cadence across a restart',
    );
  } finally {
    second.store.close();
  }
});
