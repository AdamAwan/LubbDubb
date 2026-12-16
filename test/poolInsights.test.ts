import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store/store.js';
import { FakePoolTransport } from '../src/integrations/fake/fakePool.js';
import { POOL_SCHEMA_VERSION, poolDocumentPath } from '../src/pool/document.js';
import { PoolDesk } from '../src/pool/poolDesk.js';
import type { PoolDigestDocument, PoolWeek } from '../src/types.js';

const NOW = '2026-08-24T12:00:00.000Z';
const TODAY = '2026-08-24';
const HOUR = 3_600_000;

function week(over: { askWaitMs: number; merged: number; mergedClean: number; goalCost: number }): PoolWeek {
  return {
    to: NOW,
    vitals: {
      askWaitMs: over.askWaitMs,
      asksSettled: 4,
      merged: over.merged,
      mergedClean: over.mergedClean,
      agentMsPerShippedGoal: 2 * HOUR,
      costPerShippedGoalUsd: 10,
      due: 2,
      checked: 1,
      runsOutBeforeReset: false,
    },
    asks: [{ key: 'other', settled: 5, suggested: 5, taken: 5, medianMs: over.askWaitMs, slowMs: null, open: 0 }],
    supervisors: [{ level: 'goal', supervisors: 2, wakes: 10, acted: 8, costUsd: over.goalCost, idleCostUsd: 1 }],
  };
}

function doc(fleetId: string, project: string, over: Partial<PoolDigestDocument>): PoolDigestDocument {
  return {
    pool: POOL_SCHEMA_VERSION,
    kind: 'digest',
    fleetId,
    project,
    publishedAt: NOW,
    harnessVersion: '0.1.0',
    byPhase: [],
    byCause: [],
    byCheck: [],
    unaccounted: [],
    unmeasured: [],
    byUsage: [],
    byThroughput: [],
    poolableThroughput: [],
    byFault: [],
    byChoice: [],
    byRule: [],
    byVersion: [],
    lessons: [],
    week: null,
    ...over,
  };
}

const row = (key: string, count: number, costUsd: number | null = null) => ({
  day: TODAY,
  key,
  count,
  costUsd,
  partial: true,
});

async function pool() {
  const s = new Store(':memory:', () => NOW);
  s.errors.recordError({ source: 'provider', message: 'listing checks failed', detail: 'HTTP 429' });
  const transport = new FakePoolTransport()
    .seed(
      doc('bob@acme-api', 'acme-api', {
        byFault: [row('provider.rate-limit', 9), row('agent.network', 2)],
        byUsage: [row('plan.accept', 3), row('inbox.view', 1)],
        byPhase: [row('build', 2, 5)],
        week: week({ askWaitMs: 3 * HOUR, merged: 4, mergedClean: 2, goalCost: 7 }),
      }),
    )
    .seed(
      doc('carol@web', 'web', {
        byFault: [row('provider.rate-limit', 1)],
        byUsage: [row('plan.accept', 2)],
        week: week({ askWaitMs: 1 * HOUR, merged: 2, mergedClean: 2, goalCost: 3 }),
      }),
    )
    .seedText('dan@web', poolDocumentPath('dan@web', 'digest'), {
      addressedTo: 'dan@web',
      text: JSON.stringify({ ...doc('dan@web', 'web', { byFault: [row('provider.rate-limit', 500)] }), pool: 1 }),
    });
  const desk = new PoolDesk({
    store: s,
    transport,
    fleetId: 'alice@acme-api',
    project: 'acme-api',
    harnessVersion: '0.1.0',
    now: () => NOW,
    digestIntervalMs: HOUR,
    worldScope: { pullRequests: true, issues: true },
    week: () => week({ askWaitMs: 2 * HOUR, merged: 3, mergedClean: 3, goalCost: 5 }),
  });
  await desk.run();
  return desk.insights()!;
}

test('the pool counts this fleet once and every current fleet, and lists an older one without counting it', async () => {
  const p = await pool();
  assert.equal(p.fleetId, 'alice@acme-api');
  assert.equal(p.fleets, 3);
  assert.equal(p.projects, 2);
  assert.equal(p.behind, 1);
});

test('a fault code reads how many fleets hit it, its times summed, and this fleet’s own beside it', async () => {
  const p = await pool();
  assert.deepEqual(
    p.faults.map((f) => [f.code, f.times, f.fleets, f.you]),
    [
      ['provider.rate-limit', 11, 3, 1],
      ['agent.network', 2, 1, 0],
    ],
  );
});

test('a vital each fleet has one of is set side by side; a count is summed out of its whole', async () => {
  const p = await pool();
  assert.deepEqual(
    { median: p.vitals.askWaitMs.median, low: p.vitals.askWaitMs.low, high: p.vitals.askWaitMs.high },
    { median: 2 * HOUR, low: HOUR, high: 3 * HOUR },
  );
  assert.equal(p.vitals.askWaitMs.you, 2 * HOUR);
  assert.deepEqual(
    { part: p.vitals.mergedClean.part, whole: p.vitals.mergedClean.whole, you: p.vitals.mergedClean.you },
    { part: 7, whole: 9, you: { part: 3, whole: 3 } },
  );
});

test('a feature reads how many fleets used it, and one nobody used is still listed', async () => {
  const p = await pool();
  const plan = p.features.find((f) => f.subject === 'plan')!;
  assert.deepEqual([plan.uses, plan.fleets], [5, 2]);
  const inbox = p.features.find((f) => f.subject === 'inbox')!;
  assert.deepEqual([inbox.uses, inbox.fleets, inbox.you], [1, 1, 0]);
  assert.ok(
    p.features.some((f) => f.fleets === 0),
    'a feature nobody reached for is the reading',
  );
});

test('supervisor cost is summed per level with this fleet’s own beside it', async () => {
  const p = await pool();
  const goal = p.supervisors.find((s) => s.level === 'goal')!;
  assert.deepEqual([goal.fleets, goal.wakes, goal.costUsd, goal.you?.costUsd], [3, 30, 15, 5]);
});
