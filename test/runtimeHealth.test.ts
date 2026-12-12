import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { loadConfig } from './support/config.js';
import { buildSystem } from './support/system.js';
import { buildApp } from '../src/server/app.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { createPrepare } from '../src/store/context.js';
import {
  CycleStopwatch,
  RUNTIME_THRESHOLDS,
  RuntimeHealthWatch,
  SlowReadTally,
  TimingLedger,
  type LoopDelaySampler,
} from '../src/runtimeHealth.js';
import type { ErrorRecorder } from '../src/errorLog.js';
import type { ErrorLogInput } from '../src/types.js';
import type { HealthPayload } from '../src/wire.js';

const MS = 1e6;

class FakeSampler implements LoopDelaySampler {
  samplesNs: number[] = [];
  enabled = false;
  enable(): boolean {
    this.enabled = true;
    return true;
  }
  disable(): boolean {
    this.enabled = false;
    return true;
  }
  reset(): void {
    this.samplesNs = [];
  }
  percentile(p: number): number {
    const sorted = [...this.samplesNs].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
  }
  get mean(): number {
    return this.samplesNs.reduce((a, b) => a + b, 0) / Math.max(1, this.samplesNs.length);
  }
  get max(): number {
    return Math.max(0, ...this.samplesNs);
  }
  delays(...ms: number[]): void {
    this.samplesNs.push(...ms.map((m) => m * MS));
  }
}

function capture(): ErrorRecorder & { entries: ErrorLogInput[] } {
  const entries: ErrorLogInput[] = [];
  return {
    entries,
    record(input) {
      entries.push(input);
      return { id: String(entries.length), createdAt: '', ...input, detail: input.detail ?? null };
    },
  };
}

function watch(clock: { at: number }) {
  const sampler = new FakeSampler();
  const errors = capture();
  const reads = new SlowReadTally(() => 0);
  const health = new RuntimeHealthWatch({
    errors,
    reads,
    timings: new TimingLedger(() => 0),
    sampler,
    clock: () => clock.at,
  });
  return { sampler, errors, reads, health };
}

test('a quiet window is read and recorded nowhere', () => {
  const clock = { at: Date.parse('2026-11-12T10:00:00Z') };
  const { sampler, errors, health } = watch(clock);
  assert.equal(health.reading().eventLoop, null, 'nothing to say before the first window closes');
  sampler.delays(20, 21, 22, 40);
  health.tick();
  assert.deepEqual(errors.entries, []);
  assert.equal(health.reading().eventLoop?.maxMs, 40);
  assert.deepEqual(sampler.samplesNs, [], 'each window starts empty');
});

test('one long stall is red even when the p99 is fine', () => {
  const clock = { at: Date.parse('2026-11-12T10:00:00Z') };
  const { sampler, errors, health } = watch(clock);
  sampler.delays(...Array.from({ length: 999 }, () => 20), 22_000);
  health.tick();
  assert.equal(errors.entries.length, 1);
  assert.equal(errors.entries[0]?.source, 'runtime');
  assert.match(errors.entries[0]?.message ?? '', /longest stall 22,000 ms/);
  assert.equal(health.reading().eventLoop?.maxMs, 22_000);
});

test('a blocked window names the longest timed work that ran in it, or says none ran long', () => {
  let t = 0;
  const timings = new TimingLedger(() => t);
  const sampler = new FakeSampler();
  const errors = capture();
  const clock = { at: Date.parse('2026-11-12T10:00:00Z') };
  const health = new RuntimeHealthWatch({
    errors,
    reads: new SlowReadTally(() => 0),
    timings,
    sampler,
    clock: () => clock.at,
  });
  timings.timeWork('process tree reap', () => (t += 6_000));
  timings.timeStateBuild('whole', () => (t += 300));
  sampler.delays(6_000);
  health.tick();
  assert.match(errors.entries[0]?.message ?? '', /; longest timed work process tree reap 6,000 ms$/);
  clock.at += RUNTIME_THRESHOLDS.quietMs;
  timings.timeStateBuild('sections', () => (t += 5));
  sampler.delays(6_000);
  health.tick();
  assert.match(
    errors.entries[1]?.message ?? '',
    /; no timed work ran long$/,
    'the last window’s work is not carried over',
  );
});

test('a blocked window that names a state build names its slowest part too', () => {
  let t = 0;
  const timings = new TimingLedger(() => t);
  const sampler = new FakeSampler();
  const errors = capture();
  const health = new RuntimeHealthWatch({
    errors,
    reads: new SlowReadTally(() => 0),
    timings,
    sampler,
    clock: () => Date.parse('2026-11-12T10:00:00Z'),
  });
  timings.timeStateBuild('whole', (part) => {
    part('reads', () => (t += 10));
    part('goals', () => (t += 700));
    part('asks', () => (t += 200));
    t += 5;
  });
  sampler.delays(6_000);
  health.tick();
  assert.match(
    errors.entries[0]?.message ?? '',
    /; longest timed work state build \(whole\) 915 ms, slowest part goals 700 ms$/,
  );
});

test('a sustained high p99 is red without any single long stall', () => {
  const clock = { at: Date.parse('2026-11-12T10:00:00Z') };
  const { sampler, errors, health } = watch(clock);
  sampler.delays(...Array.from({ length: 100 }, () => 1_500));
  health.tick();
  assert.equal(errors.entries.length, 1);
});

test('a lag that persists is one entry per quiet period, carrying what it held back', () => {
  const clock = { at: Date.parse('2026-11-12T10:00:00Z') };
  const { sampler, errors, health } = watch(clock);
  for (let i = 0; i < 4; i++) {
    sampler.delays(6_000);
    health.tick();
    clock.at += RUNTIME_THRESHOLDS.windowMs;
  }
  assert.equal(errors.entries.length, 1, 'a stuck loop does not write a row every window');
  clock.at += RUNTIME_THRESHOLDS.quietMs;
  sampler.delays(6_000);
  health.tick();
  assert.equal(errors.entries.length, 2);
  assert.match(errors.entries[1]?.detail ?? '', /3 more blocked windows since the last entry/);
});

test('a slow store read is named by its whole statement, grouped per statement', () => {
  const db = new Database(':memory:');
  try {
    let t = 0;
    const reads = new SlowReadTally(() => (t += 300));
    const prep = createPrepare(db, reads);
    const errors = capture();
    const clock = { at: Date.parse('2026-11-12T10:00:00Z') };
    const health = new RuntimeHealthWatch({
      errors,
      reads,
      timings: new TimingLedger(() => 0),
      sampler: new FakeSampler(),
      clock: () => clock.at,
    });

    const slow = `\n  SELECT 1 AS one\n  WHERE 1 = 1`;
    assert.deepEqual(prep(slow).get(), { one: 1 }, 'a timed statement still answers');
    assert.deepEqual(prep(slow).pluck().all(), [1], 'and still answers through its modes');
    health.tick();

    assert.equal(errors.entries.length, 1, 'two slow reads of one statement are one entry');
    assert.match(errors.entries[0]?.message ?? '', /a store read took 300 ms: SELECT 1 AS one WHERE 1 = 1$/);
    assert.match(errors.entries[0]?.detail ?? '', /^2 reads of this statement/);
    assert.deepEqual(
      health.reading().slowReads.map((r) => [r.sql, r.count]),
      [['SELECT 1 AS one WHERE 1 = 1', 2]],
    );
  } finally {
    db.close();
  }
});

test('a read under the threshold is tallied nowhere', () => {
  const reads = new SlowReadTally(() => 0);
  reads.read('SELECT 1', 249);
  assert.equal(reads.drain().size, 0);
});

test('/api/health carries the runtime reading, from a system whose store reads are timed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-runtime-health-'));
  const sampler = new FakeSampler();
  let t = 0;
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      errorMirror: () => {},
      loopDelaySampler: sampler,
      timingClock: () => (t += 1_000),
    },
  );
  const { app } = await buildApp(system);
  try {
    sampler.delays(10, 12, 7_500);
    system.runtimeHealth.tick();

    const res = await app.inject({ method: 'GET', url: '/api/health' });
    assert.equal(res.statusCode, 200);
    const body = res.json<HealthPayload>();
    assert.equal(body.ok, true);
    assert.equal(body.runtime.eventLoop?.maxMs, 7_500);
    assert.ok(body.runtime.slowReads.length > 0, 'every store read took a second on the injected clock');

    const logged = system.store.errors
      .listErrorsSince('1970-01-01T00:00:00.000Z')
      .filter((e) => e.source === 'runtime');
    assert.ok(
      logged.some((e) => e.message.startsWith('the event loop was blocked')),
      'the stall reaches the error log',
    );
    assert.ok(
      logged.some((e) => e.message.startsWith('a store read took')),
      'and so does the slow read',
    );
  } finally {
    await app.close();
    system.store.close();
  }
});

test('start enables the sampler and stop disables it', () => {
  const clock = { at: 0 };
  const { sampler, health } = watch(clock);
  health.start();
  assert.equal(sampler.enabled, true);
  health.stop();
  assert.equal(sampler.enabled, false);
});

test("a cycle's steps are timed on the ledger clock, and the slowest are named", () => {
  let t = 0;
  const ledger = new TimingLedger(() => t);
  const watch = new CycleStopwatch(ledger, 'cyc_1', 'manual');
  watch.mark('read', 'world');
  t = 5;
  watch.mark('reconcile', 'updates');
  t = 45;
  watch.mark('reconcile', 'graph');
  t = 47;
  watch.mark('reconcile', null);
  watch.mark('dispatch', 'decide');
  t = 57;
  watch.finish('2026-12-02T00:00:00.000Z');

  const { lastCycle, slowestSteps } = ledger.reading();
  assert.deepEqual(lastCycle, {
    cycleId: 'cyc_1',
    source: 'manual',
    at: '2026-12-02T00:00:00.000Z',
    totalMs: 57,
    steps: [
      { phase: 'read', step: 'world', ms: 5 },
      { phase: 'reconcile', step: 'updates', ms: 40 },
      { phase: 'reconcile', step: 'graph', ms: 2 },
      { phase: 'dispatch', step: 'decide', ms: 10 },
    ],
  });
  assert.deepEqual(
    slowestSteps.map((s) => s.step),
    ['updates', 'decide', 'world', 'graph'],
  );
});

test('state builds are kept to a bounded window, read as last, max and p95', () => {
  let t = 0;
  const ledger = new TimingLedger(() => t);
  assert.deepEqual(
    ledger.reading().stateBuilds,
    { whole: null, sections: null },
    'nothing to say before the first build',
  );
  const kept = RUNTIME_THRESHOLDS.keptStateBuilds;
  for (let i = 1; i <= kept + 10; i++) {
    ledger.timeStateBuild('whole', () => {
      t += i === 3 ? 1_000 : i;
    });
  }
  assert.equal(ledger.reading().stateBuilds.sections, null, 'whole builds never land in the sectional window');
  const builds = ledger.reading().stateBuilds.whole!;
  assert.equal(builds.samples, kept, 'the window holds no more than it keeps');
  assert.equal(builds.lastMs, kept + 10);
  assert.equal(builds.maxMs, kept + 10, 'the 1 s build has been pushed out of the window');
  assert.equal(builds.p95Ms, kept + 8);
});

test('whole snapshots and sectional builds are timed in separate windows', () => {
  let t = 0;
  const ledger = new TimingLedger(() => t);
  ledger.timeStateBuild('whole', () => {
    t += 400;
  });
  ledger.timeStateBuild('sections', () => {
    t += 3;
  });
  ledger.timeStateBuild('sections', () => {
    t += 5;
  });
  const { whole, sections } = ledger.reading().stateBuilds;
  assert.deepEqual(whole, { samples: 1, lastMs: 400, maxMs: 400, p95Ms: 400 });
  assert.deepEqual(sections, { samples: 2, lastMs: 5, maxMs: 5, p95Ms: 5 });
});

test('a cheap cycle after a world-reading one does not hide where the world-reading one went', () => {
  let t = 0;
  const ledger = new TimingLedger(() => t);
  const world = new CycleStopwatch(ledger, 'cyc_world', 'heartbeat');
  world.mark('read', 'world');
  t = 900;
  world.mark('dispatch', 'decide');
  t = 950;
  world.finish('2026-12-02T00:00:00.000Z');
  const local = new CycleStopwatch(ledger, 'cyc_local', 'local');
  local.mark('reconcile', 'graph');
  t = 951;
  local.finish('2026-12-02T00:00:01.000Z');

  const reading = ledger.reading();
  assert.equal(reading.lastCycle?.cycleId, 'cyc_local');
  assert.equal(reading.lastWorldCycle?.cycleId, 'cyc_world');
  assert.deepEqual(
    reading.slowestSteps.map((s) => `${s.phase}:${s.step}`),
    ['read:world', 'dispatch:decide'],
    "the slowest steps are the world-reading cycle's",
  );
});

test("before any cycle reads the world, the slowest steps are the last cycle's", () => {
  let t = 0;
  const ledger = new TimingLedger(() => t);
  const local = new CycleStopwatch(ledger, 'cyc_local', 'local');
  local.mark('reconcile', 'graph');
  t = 4;
  local.finish('2026-12-02T00:00:00.000Z');
  const reading = ledger.reading();
  assert.equal(reading.lastWorldCycle, null);
  assert.deepEqual(reading.slowestSteps, [{ phase: 'reconcile', step: 'graph', ms: 4 }]);
});

test('/api/health names where the last cycle spent its time and how long /api/state takes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-runtime-timings-'));
  let t = 0;
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      errorMirror: () => {},
      timingClock: () => (t += 10),
    },
  );
  const { app } = await buildApp(system);
  try {
    const before = (await app.inject({ method: 'GET', url: '/api/health' })).json<HealthPayload>();
    assert.equal(before.runtime.lastCycle, null, 'no cycle has run');

    const report = await system.harness.runCycle('manual');
    await app.inject({ method: 'GET', url: '/api/state' });
    await app.inject({ method: 'GET', url: '/api/state?sections=fleet' });

    const body = (await app.inject({ method: 'GET', url: '/api/health' })).json<HealthPayload>();
    const cycle = body.runtime.lastCycle!;
    assert.equal(cycle.cycleId, report.cycleId);
    assert.deepEqual(body.runtime.lastWorldCycle, cycle, 'a manual cycle reads the world');
    const names = cycle.steps.map((s) => `${s.phase}:${s.step}`);
    assert.equal(names[0], 'read:world', 'the provider read is the first step');
    assert.ok(names.includes('dispatch:decide') && names.includes('dispatch:execute'), names.join(', '));
    assert.ok(
      names.some((n) => n.startsWith('reconcile:')),
      'the pulse passes are timed',
    );
    assert.ok(
      cycle.steps.every((s) => s.ms >= 10 && s.ms % 10 === 0),
      'every step is whole ticks of the injected clock',
    );
    const stepped = cycle.steps.reduce((sum, s) => sum + s.ms, 0);
    assert.ok(cycle.totalMs > stepped, 'the total covers every step');
    assert.ok(body.runtime.slowestSteps.length > 0 && body.runtime.slowestSteps.length <= 5);
    const { whole, sections } = body.runtime.stateBuilds;
    assert.equal(whole?.samples, 1, 'the whole snapshot is timed in its own window');
    assert.equal(sections?.samples, 1, 'the sectional build is timed in its own window');
    assert.ok(whole.lastMs >= 10 && whole.lastMs <= whole.maxMs);
  } finally {
    await app.close();
    system.store.close();
  }
});
