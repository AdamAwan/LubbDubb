import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { watchBoard } from '../src/server/watchBoard.js';
import type { ReadSpec } from '../src/types.js';
import { NOWHERE, placeQuery, readPlace } from '../web/src/cockpit/place.js';
import { toRow, watchSummary } from '../web/src/components/WatchPage.js';
import type { WatchGoal } from '../src/wire.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/post-merge.md#the-watch-tab

const NOW = Date.parse('2026-12-07T12:00:00.000Z');
const DAY = 86_400_000;
const iso = (ms: number): string => new Date(ms).toISOString();

function bench(): { sys: System; close: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-watch-'));
  const sys = buildSystem(loadConfig({ dbPath: ':memory:', repoRoot: dir }), {
    projectConfigFile: join(dir, 'absent.json'),
    errorMirror: () => {},
  });
  return {
    sys,
    close: () => {
      sys.store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('a goal is on the watch once it has merged or its watch has started', () => {
  const { sys, close } = bench();
  try {
    const { store } = sys;
    store.supervisor.ensure(1);
    store.supervisor.ensure(2);
    store.supervisor.ensure(3);
    store.environments.recordGoalLanding({ prNumber: 20, goalRef: 'issue:2', sha: 'a1', mergedAt: iso(NOW - DAY) });
    store.environments.recordGoalLanding({ prNumber: 30, goalRef: 'issue:3', sha: 'b1', mergedAt: iso(NOW - 3 * DAY) });
    store.environments.recordGoalArrival({ goalRef: 'issue:3', environment: 'prod', arrivedAt: iso(NOW - 2 * DAY) });
    store.supervisor.setWatch(3, iso(NOW - 2 * DAY), iso(NOW + 12 * DAY));
    store.supervisor.writeProofPlan({
      goal: 3,
      items: [{ id: 'errs', kind: 'watch', looksFor: 'harm', what: 'w', how: 'h', passWhen: 'p', seenWhen: 's' }],
      doneWhen: 'd',
    });
    store.supervisor.recordEvidence({
      goal: 3,
      item: 'errs',
      environment: 'prod',
      verdict: 'pass',
      seen: 4,
      summary: 'fine',
      detail: '{}',
      capture: null,
      byAgent: null,
    });
    store.supervisor.addTimer({ goal: 3, dueAt: iso(NOW + 3_600_000), note: 'again' });

    const board = watchBoard(store, NOW);
    assert.deepEqual(
      board.goals.map((g) => g.goal),
      [2, 3],
      'the goal with no merge and no watch is left out; newest first, by watch start or else merge',
    );
    const [merged, watched] = board.goals;
    assert.equal(merged!.watchStartedAt, null);
    assert.equal(merged!.mergedAt, iso(NOW - DAY));
    assert.deepEqual(watched!.arrivals, [{ environment: 'prod', arrivedAt: iso(NOW - 2 * DAY) }]);
    assert.equal(watched!.proofPlan?.items[0]?.id, 'errs');
    assert.equal(watched!.evidence.length, 1);
    assert.equal(watched!.timers.length, 1);
  } finally {
    close();
  }
});

test('a goal carries the newest verdict that was not declined', () => {
  const { sys, close } = bench();
  try {
    const { store } = sys;
    store.supervisor.ensure(5);
    store.supervisor.setWatch(5, iso(NOW - DAY), iso(NOW + DAY));
    const older = store.humanTasks.recordHumanTask({
      kind: 'outcome',
      title: 'Sign off the verdict on #5: regressed, usage not yet known',
      detail: null,
      originRef: 'issue:5',
      agentId: null,
      taskId: null,
    });
    store.humanTasks.settleHumanTask(older.task.id, 'declined', 'A newer verdict was proposed.');
    store.humanTasks.recordHumanTask({
      kind: 'outcome',
      title: 'Sign off the verdict on #5 “Faster exports”: not proven, usage below expectations',
      detail: null,
      originRef: 'issue:5',
      agentId: null,
      taskId: null,
    });
    const verdict = watchBoard(store, NOW).goals[0]!.verdict;
    assert.equal(verdict?.outcome, 'not_proven', 'not proven is read as itself, never as proven');
    assert.equal(verdict?.open, true);
  } finally {
    close();
  }
});

test('a feature carries its goals and its active standing reads, over the window', () => {
  const { sys, close } = bench();
  try {
    const { store } = sys;
    store.supervisor.ensure(7);
    store.supervisor.setWatch(7, iso(NOW - DAY), iso(NOW + DAY));
    store.features.mark(40);
    store.features.setFeatureOf(7, 40);
    store.features.mark(50);
    const spec: ReadSpec = { kind: 'script', script: 'check-health', args: {}, sinceMinutes: 60 };
    const add = (owner: number) =>
      store.reads.addStanding({
        owner,
        spec,
        everyMinutes: 60,
        untilAt: null,
        condition: { kind: 'always' },
        deliver: 'wake',
        reason: 'r',
        nextDueAt: iso(NOW),
        lastRunId: null,
        lastAnswered: null,
      });
    const read = add(40);
    add(50);
    const run = (startedAt: number, summary: string) =>
      store.reads.recordRun({
        owner: 40,
        standing: read.id,
        readKey: 'k',
        spec,
        personal: false,
        reading: {
          status: 'answered',
          verdict: 'pass',
          seen: 1,
          summary,
          rows: null,
          rowCount: 0,
          values: {},
          detail: null,
        },
        startedAt: iso(startedAt),
        ms: 1,
      });
    run(NOW - 20 * DAY, 'too old');
    run(NOW - 2 * DAY, 'first');
    run(NOW - DAY, 'second');

    const board = watchBoard(store, NOW);
    assert.equal(board.goals[0]!.feature, 40);
    const features = new Map(board.features.map((f) => [f.feature, f]));
    assert.ok(features.has(50), 'a feature with an ongoing check is listed though no goal of it is watched');
    const reads = features.get(40)!.reads;
    assert.equal(reads[0]!.label, 'check-health');
    assert.deepEqual(
      reads[0]!.readings.map((r) => r.summary),
      ['first', 'second'],
      'oldest first, and only within the window',
    );
  } finally {
    close();
  }
});

test('the Watch tab keeps its filter in the address bar', () => {
  const place = { ...NOWHERE, tab: 'watch' as const, watchFilter: 'wants' as const };
  assert.deepEqual(readPlace(placeQuery(place)), place);
  assert.equal(readPlace('?tab=watch&wfilter=nonsense').watchFilter, 'all');
  assert.equal(placeQuery({ ...NOWHERE, tab: 'watch' }).includes('wfilter'), false);
});

test('the Watch tab copies an overview for the team: problems, not used yet, proven and watching, never what has not arrived', () => {
  const goal = (n: number, over: Partial<WatchGoal>): WatchGoal => ({
    goal: n,
    feature: null,
    status: 'idle',
    watchStartedAt: null,
    watchLimitAt: null,
    mergedAt: null,
    arrivals: [],
    proofPlan: null,
    evidence: [],
    timers: [],
    verdict: null,
    ...over,
  });
  const item = {
    id: 'errs',
    kind: 'watch' as const,
    looksFor: 'harm' as const,
    what: 'errors stay flat',
    how: 'h',
    passWhen: 'p',
    seenWhen: 's',
  };
  const failing = goal(1, {
    watchStartedAt: iso(NOW - 2 * DAY),
    watchLimitAt: iso(NOW + 12 * DAY),
    arrivals: [{ environment: 'prod', arrivedAt: iso(NOW - 2 * DAY) }],
    proofPlan: { goal: 1, items: [item], doneWhen: 'd' } as WatchGoal['proofPlan'],
    evidence: [
      {
        id: 1,
        goal: 1,
        item: 'errs',
        environment: 'prod',
        verdict: 'fail',
        seen: 3,
        summary: '12 new 500s',
        detail: '{}',
        capture: null,
        byAgent: null,
        createdAt: iso(NOW - DAY),
      },
    ],
  });
  const waiting = goal(2, { mergedAt: iso(NOW - DAY) });
  const quiet = goal(3, {
    ...failing,
    goal: 3,
    evidence: [{ ...failing.evidence[0]!, goal: 3, verdict: 'pass', seen: 0, summary: 'no calls' }],
  });
  const rows = [toRow(failing, 'Export <csv>', NOW), toRow(waiting, 'Login', NOW), toRow(quiet, 'Search', NOW)];
  const text = watchSummary(rows, { 'issue:1': 'https://example.test/1' }, NOW);
  assert.match(text, /^\*\*Released work\*\* — /);
  assert.match(text, /\n1 with problems · 1 not used yet · 0 shown to work · 0 being watched\n/);
  assert.match(
    text,
    /\n\*\*❌ Problems\*\*\n- \[#1 Export <csv>\]\(https:\/\/example.test\/1\) — Failing a reading · in prod · day 2 of 14 · 0 of 1 checks passing · failing: errors stay flat \(seen 3 · 12 new 500s\)$/m,
  );
  assert.match(
    text,
    /\n\*\*🤫 Not used yet\*\*\n- #3 Search — in prod · day 2 of 14 · 0 of 1 checks passing · not used yet: errors stay flat$/m,
  );
  assert.doesNotMatch(text, /#2|Login|SHOWN TO WORK|sign off/);
});
