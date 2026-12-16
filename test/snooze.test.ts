import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store/store.js';
import { goalPauseOrigin, pauseByIssue, snoozeStretches } from '../src/goalPause.js';
import { askRecords, waitedMs, type AskRecord } from '../src/insights/askRecords.js';
import { buildAskQueue } from '../src/asks/queue.js';
import { buildApp } from '../src/server/app.js';
import type { Issue } from '../src/types.js';
import { buildViewModel, type CockpitView } from '../web/src/view/viewModel.js';
import { goalLine } from '../web/src/view/goalLine.js';
import { snoozeUntil, snoozeWords } from '../web/src/view/snooze.js';
import { loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';

const { buildFixtureState } = await import('./support/cockpitFixtures.js');

const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-01T09:00:00.000Z');
const iso = (ms: number): string => new Date(ms).toISOString();

function clocked(): { store: Store; set: (ms: number) => void } {
  let now = T0;
  return { store: new Store(':memory:', () => iso(now)), set: (ms) => (now = ms) };
}

test('a dated snooze ends on its own and a snooze until woken lasts until lifted', () => {
  const { store, set } = clocked();
  store.pauses.setGoalPause('issue:4', true, iso(T0 + 24 * HOUR));
  store.pauses.setGoalPause('issue:5', true, null);
  assert.deepEqual(
    store.pauses.listGoalPauses().map((p) => [p.originRef, p.until]),
    [
      ['issue:4', iso(T0 + 24 * HOUR)],
      ['issue:5', null],
    ],
  );
  set(T0 + 25 * HOUR);
  assert.deepEqual(
    store.pauses.listGoalPauses().map((p) => p.originRef),
    ['issue:5'],
    'the dated one is over',
  );
  store.pauses.setGoalPause('issue:5', false);
  assert.deepEqual(store.pauses.listGoalPauses(), []);
  store.close();
});

test('every stretch a goal was snoozed is kept after it ends', () => {
  const { store, set } = clocked();
  store.pauses.setGoalPause('issue:4', true, null);
  set(T0 + 2 * HOUR);
  store.pauses.setGoalPause('issue:4', false);
  set(T0 + 3 * HOUR);
  store.pauses.setGoalPause('issue:4', true, iso(T0 + 5 * HOUR));
  assert.deepEqual(
    store.pauses.listGoalPauseSpans().map((s) => [s.from, s.to]),
    [
      [iso(T0), iso(T0 + 2 * HOUR)],
      [iso(T0 + 3 * HOUR), iso(T0 + 5 * HOUR)],
    ],
  );
  set(T0 + 4 * HOUR);
  store.pauses.setGoalPause('issue:4', false);
  assert.equal(store.pauses.listGoalPauseSpans()[1]?.to, iso(T0 + 4 * HOUR), 'waking early ends the stretch then');
  store.close();
});

const feature: Issue = {
  id: 'f',
  number: 900,
  title: 'Feature',
  body: '',
  labels: [],
  state: 'open',
  linkedPrNumber: null,
  issueType: 'Feature',
  children: [{ number: 12, title: 'Story', issueType: 'User Story', workItemState: 'Active', state: 'open' }],
};
const story: Issue = {
  id: 's',
  number: 12,
  title: 'Story',
  body: '',
  labels: [],
  state: 'open',
  linkedPrNumber: null,
  issueType: 'User Story',
  parent: { number: 900, title: 'Feature', issueType: 'Feature', workItemState: 'Active', state: 'open' },
};

test('a snoozed feature snoozes the stories under it, and a story’s own snooze wins', () => {
  const featurePause = { originRef: goalPauseOrigin(900), since: iso(T0), until: null };
  const own = { originRef: goalPauseOrigin(12), since: iso(T0), until: iso(T0 + HOUR) };
  const cascaded = pauseByIssue([featurePause], [feature, story], ['Feature']);
  assert.equal(cascaded.get(12), featurePause);
  assert.equal(pauseByIssue([featurePause, own], [feature, story], ['Feature']).get(12), own);
});

test('the time an ask’s goal was snoozed is not counted as a wait', () => {
  const spans = [{ originRef: 'issue:900', from: iso(T0 + HOUR), to: iso(T0 + 3 * HOUR) }];
  const [ask] = askRecords({
    escalations: [],
    proposals: [],
    humanTasks: [
      {
        originRef: 'issue:12:plan',
        createdAt: iso(T0),
        resolvedAt: iso(T0 + 4 * HOUR),
        status: 'done',
        agentId: null,
        title: 'approve the plan',
        kind: 'ask',
      } as never,
    ],
    snoozes: snoozeStretches(spans, [feature, story], ['Feature']),
  });
  assert.equal(waitedMs(ask!, T0 + 4 * HOUR), 2 * HOUR, 'four hours raised, two of them snoozed');
  const unsnoozed: AskRecord = { ...ask!, snoozed: [] };
  assert.equal(waitedMs(unsnoozed, T0 + 4 * HOUR), 4 * HOUR);
  const open: AskRecord = { ...ask!, settledAt: null, open: true, snoozed: [{ from: T0 + HOUR, to: null }] };
  assert.equal(waitedMs(open, T0 + 5 * HOUR), HOUR, 'a snooze that still lasts stops the clock until now');
});

type State = CockpitView['state'];

function snoozedView(until: string | null): CockpitView {
  const state = buildFixtureState() as State;
  state.world.issues = state.world.issues.map((i) =>
    i.number === 390 ? { ...i, snoozed: { originRef: 'issue:390', since: iso(T0), until } } : i,
  );
  const asks = buildAskQueue(state);
  return buildViewModel({
    state: { ...state, asks },
    now: Date.now(),
    connected: true,
    setup: null,
    selected: null,
    lastPulseAt: Date.now(),
    viewingPlan: null,
    viewingRetro: null,
    hatching: null,
    viewingScratchpad: null,
    selectedGoal: null,
    consolePanel: null,
    tab: 'needs',
  });
}

test('a snoozed goal’s asks leave the queue but stay on its train, which is drawn snoozed and last in its group', () => {
  const v = snoozedView(null);
  const asks = v.state.asks.filter((a) => a.goalRef === 'issue:390');
  assert.ok(asks.length > 0, 'the fixture goal has asks');
  assert.ok(
    asks.every((a) => !a.standing && a.snoozed !== undefined),
    'none of them stands',
  );
  assert.ok(!v.needsYou.some((a) => a.goalRef === 'issue:390'), 'so none is in Needs you');

  const line = goalLine(v);
  const goal = line.goals.find((g) => g.ref === 'issue:390');
  assert.equal(goal?.state, 'snoozed');
  assert.deepEqual(goal?.asks, [], 'no signal: nothing on it is put in front');
  assert.deepEqual(
    goal?.snoozedAsks.map((a) => a.id),
    asks.map((a) => a.id),
  );
  const group = line.goals.filter((g) => g.module === goal?.module && g.feature?.number === goal?.feature?.number);
  assert.equal(group.at(-1)?.ref, 'issue:390');
  assert.ok(!line.loose.some((a) => a.goalRef === 'issue:390'));
});

test('a snooze reads as when it ends', () => {
  assert.equal(snoozeWords({ until: null }), 'snoozed');
  assert.match(snoozeWords({ until: '2026-12-15T09:00:00.000Z' }), /^snoozed until \w+ 15 Dec$/);
  assert.equal(snoozeUntil('woken', T0), null);
  const day = new Date(snoozeUntil('day', T0)!);
  assert.ok(day.getTime() > T0 && day.getTime() <= T0 + 2 * 24 * HOUR);
  assert.equal(day.getHours(), 9);
});

function build(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-snooze-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
}

test('the route snoozes a goal until a date or until woken, refuses a date gone by, and wakes it', async () => {
  const system = build();
  const { app } = await buildApp(system);
  try {
    const until = iso(Date.now() + 24 * HOUR);
    const on = await app.inject({ method: 'POST', url: '/api/issues/4/snooze', payload: { snoozed: true, until } });
    assert.equal(on.statusCode, 200);
    assert.deepEqual(
      system.store.pauses.listGoalPauses().map((p) => [p.originRef, p.until]),
      [['issue:4', until]],
    );

    const past = await app.inject({
      method: 'POST',
      url: '/api/issues/4/snooze',
      payload: { snoozed: true, until: iso(Date.now() - HOUR) },
    });
    assert.equal(past.statusCode, 400);

    await app.inject({ method: 'POST', url: '/api/issues/4/snooze', payload: { snoozed: true } });
    assert.equal(system.store.pauses.listGoalPauses()[0]?.until, null, 'no date: until woken');

    await app.inject({ method: 'POST', url: '/api/issues/4/snooze', payload: { snoozed: false } });
    assert.deepEqual(system.store.pauses.listGoalPauses(), []);

    const bad = await app.inject({ method: 'POST', url: '/api/issues/4/snooze', payload: {} });
    assert.equal(bad.statusCode, 400);
  } finally {
    await app.close();
    await system.harness.idle();
    system.store.close();
  }
});
