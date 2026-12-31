import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import { buildApp } from '../src/server/app.js';
import { Hub, type ServerEvent } from '../src/server/hub.js';
import { buildStateSections, buildStateSnapshot } from '../src/server/stateSnapshot.js';
import { HistoryRetentionDesk } from '../src/retention/historyRetention.js';
import { ErrorLog } from '../src/errorLog.js';
import { Store } from '../src/store/store.js';
import { DAY_MS } from '../src/primitives.js';
import { buildSystem, type System } from './support/system.js';
import { refusedAsks } from '../src/supervisor/wakeCards.js';
import type { SupervisorFeedPage, SupervisorGoalPayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';

function build(): System {
  return buildSystem(loadConfig({ dbPath: ':memory:', auth: { enabled: false } as never }), {
    worktrees: new FakeWorktreeManager(),
  });
}

function socket(): { socket: WebSocket; sent: ServerEvent[] } {
  const sent: ServerEvent[] = [];
  const ws = {
    OPEN: 1,
    readyState: 1,
    send: (raw: string) => sent.push(JSON.parse(raw) as ServerEvent),
    on: () => {},
  } as unknown as WebSocket;
  return { socket: ws, sent };
}

test('the supervisor section holds the newest 200 rows and a line per live supervisor', () => {
  const system = build();
  const { feed, events } = system.supervisor;
  events.enqueue({ goal: 12, kind: 'arrived', summary: 'on prod' });
  events.enqueue({ goal: 13, kind: 'arrived', summary: 'on prod' });
  system.store.supervisor.retire(13);
  system.store.supervisor.addTimer({ goal: 12, dueAt: '2030-01-02T00:00:00.000Z', note: 'later' });
  system.store.supervisor.addTimer({ goal: 12, dueAt: '2030-01-01T00:00:00.000Z', note: 'sooner' });
  system.store.supervisor.addPick({ goal: 12, key: 'k', action: null, note: null, reason: 'r' });
  for (let i = 0; i < 205; i++) feed.append({ goal: 12, wakeId: 'w', kind: 'read', text: `row ${i}` });

  const { supervisor } = buildStateSnapshot(system);
  assert.equal(supervisor.feed.length, 200);
  assert.equal(supervisor.feed[0]?.text, 'row 204', 'newest first');
  assert.deepEqual(supervisor.supervisors, [
    {
      goal: 12,
      status: 'idle',
      lastWakeAt: null,
      turns: 0,
      sessionTurns: 0,
      failedWakes: 0,
      nextTimerAt: '2030-01-01T00:00:00.000Z',
      pendingPicks: 1,
      wakesThisHour: 0,
      queuedEvents: 2,
      lastWord: null,
      noModule: false,
      questions: [],
    },
  ]);
  assert.deepEqual(
    supervisor.timers.map((t) => t.note),
    ['sooner', 'later'],
    'every pending timer, soonest first',
  );
  assert.equal(supervisor.budget.fleetWakesThisHour, 0);
  assert.deepEqual(Object.keys(buildStateSections(system, new Set(['supervisor']))).sort(), ['refUrls', 'supervisor']);
  system.store.close();
});

test('an appended row is broadcast as a typed event, and only a line-moving row dirties the section', () => {
  const system = build();
  const hub = new Hub(system);
  const { socket: ws, sent } = socket();
  hub.add(ws);

  const row = system.supervisor.feed.append({ goal: 12, wakeId: 'w', kind: 'read', text: 'Read the goal' });
  assert.deepEqual(sent, [{ type: 'supervisor:feed', row }], 'the row itself, and no refetch of anything');

  sent.length = 0;
  const slept = system.supervisor.feed.append({ goal: 12, wakeId: 'w', kind: 'slept', text: 'No timer set' });
  assert.deepEqual(sent, [
    { type: 'supervisor:feed', row: slept },
    { type: 'dirty', sections: ['supervisor'] },
  ]);

  sent.length = 0;
  system.supervisor.events.enqueue({ goal: 12, kind: 'timer', summary: 'due' });
  assert.deepEqual(sent, [{ type: 'dirty', sections: ['supervisor'] }]);
  system.store.close();
});

test('the feed route pages back by id, filtered by goal, and refuses a bad parameter by name', async () => {
  const system = build();
  for (let i = 0; i < 5; i++) system.supervisor.feed.append({ goal: 7, wakeId: null, kind: 'read', text: `a${i}` });
  system.supervisor.feed.append({ goal: 8, wakeId: null, kind: 'read', text: 'other' });
  const { app } = await buildApp(system);

  const first = (
    await app.inject({ method: 'GET', url: '/api/supervisor/feed?goal=7&limit=2' })
  ).json() as SupervisorFeedPage;
  assert.deepEqual(
    first.rows.map((r) => r.text),
    ['a4', 'a3'],
  );
  assert.equal(first.more, true);
  const before = first.rows[1]!.id;
  const next = (
    await app.inject({ method: 'GET', url: `/api/supervisor/feed?goal=7&before=${before}` })
  ).json() as SupervisorFeedPage;
  assert.deepEqual(
    next.rows.map((r) => r.text),
    ['a2', 'a1', 'a0'],
  );
  assert.equal(next.more, false);

  const all = (await app.inject({ method: 'GET', url: '/api/supervisor/feed' })).json() as SupervisorFeedPage;
  assert.equal(all.rows[0]?.text, 'other');

  for (const bad of ['limit=201', 'limit=0', 'goal=x', 'before=-3']) {
    const res = await app.inject({ method: 'GET', url: `/api/supervisor/feed?${bad}` });
    assert.equal(res.statusCode, 400, bad);
    assert.ok((res.json() as { error: string }).error.startsWith(bad.split('=')[0]!), bad);
  }
  await app.close();
  system.store.close();
});

test('the goal route answers the line, picks, timers, newest proof plan, evidence and feed', async () => {
  const system = build();
  const { store } = system;
  system.supervisor.events.enqueue({ goal: 9, kind: 'arrived', summary: 'on prod' });
  store.supervisor.addPick({ goal: 9, key: 'k', action: null, note: null, reason: 'r' });
  store.supervisor.addTimer({ goal: 9, dueAt: '2030-01-01T00:00:00.000Z', note: 'read again' });
  const item = { id: 'smoke', kind: 'test' as const, what: 'w', how: 'h', passWhen: 'p' };
  store.supervisor.writeProofPlan({ goal: 9, items: [item], doneWhen: 'd1' });
  store.supervisor.writeProofPlan({ goal: 9, items: [item], doneWhen: 'd2' });
  store.supervisor.recordEvidence({
    goal: 9,
    item: 'smoke',
    environment: null,
    verdict: 'pass',
    seen: 1,
    summary: 's',
    detail: 'raw',
    capture: null,
    byAgent: null,
  });
  system.supervisor.feed.append({ goal: 9, wakeId: 'w', kind: 'decided', text: 'hold' });
  const { app } = await buildApp(system);

  const res = await app.inject({ method: 'GET', url: '/api/supervisor/goal/9' });
  assert.equal(res.statusCode, 200);
  const body = res.json() as SupervisorGoalPayload;
  assert.equal(body.line?.pendingPicks, 1);
  assert.equal(body.line?.nextTimerAt, '2030-01-01T00:00:00.000Z');
  assert.equal(body.picks.length, 1);
  assert.equal(body.timers[0]?.note, 'read again');
  assert.equal(body.proofPlan?.version, 2);
  assert.equal(body.proofPlan?.doneWhen, 'd2');
  assert.equal(body.evidence[0]?.detail, 'raw');
  assert.deepEqual(
    body.feed.map((r) => r.text),
    ['hold'],
  );

  const none = (await app.inject({ method: 'GET', url: '/api/supervisor/goal/40' })).json() as SupervisorGoalPayload;
  assert.equal(none.line, null);
  assert.equal((await app.inject({ method: 'GET', url: '/api/supervisor/goal/abc' })).statusCode, 400);
  await app.close();
  system.store.close();
});

test('feed rows older than feedRetentionDays are removed by the retention desk, at most once a day', () => {
  const start = Date.parse('2026-01-01T00:00:00.000Z');
  let at = start;
  const store = new Store(':memory:', () => new Date(at).toISOString());
  store.supervisor.appendFeed({ goal: 1, wakeId: null, kind: 'read', text: 'old' });
  at = start + 25 * DAY_MS;
  store.supervisor.appendFeed({ goal: 1, wakeId: null, kind: 'read', text: 'new' });
  let clock = start + 31 * DAY_MS;
  const desk = new HistoryRetentionDesk({
    store,
    retentionDays: 0,
    feedRetentionDays: 30,
    errors: new ErrorLog(store),
    now: () => clock,
  });

  desk.run();
  assert.deepEqual(
    store.supervisor.listFeed({ limit: 10 }).map((r) => r.text),
    ['new'],
  );
  at = start;
  store.supervisor.appendFeed({ goal: 1, wakeId: null, kind: 'read', text: 'late' });
  clock += DAY_MS / 2;
  desk.run();
  assert.equal(store.supervisor.listFeed({ limit: 10 }).length, 2, 'the second sweep waits a day');
  clock += DAY_MS;
  desk.run();
  assert.deepEqual(
    store.supervisor.listFeed({ limit: 10 }).map((r) => r.text),
    ['new'],
  );
  store.close();
});

test('buildSystem hands the retention desk supervisor.feedRetentionDays', () => {
  const system = build();
  system.store.supervisor.appendFeed({ goal: 1, wakeId: null, kind: 'read', text: 'kept' });
  assert.equal(system.retention.sweepFeed(), 0, 'a row written now is inside the thirty days');
  system.store.close();
});

test("the fleet's line carries its last word, though its rows are written with no goal", () => {
  const system = build();
  const { store, supervisor } = system;
  store.supervisor.ensure(0);
  store.supervisor.startWake(0, 'fleet-wake');
  supervisor.feed.append({ goal: 0, wakeId: 'fleet-wake', kind: 'decided', text: 'held the fleet' });
  supervisor.feed.append({ goal: null, wakeId: 'standup-1', kind: 'decided', text: 'not the fleet' });
  supervisor.feed.append({ goal: 7, wakeId: 'w7', kind: 'decided', text: 'goal 7' });

  const { supervisor: section } = buildStateSnapshot(system);
  assert.equal(section.feed.find((r) => r.text === 'held the fleet')?.goal, null, 'a reserved row has no goal');
  assert.equal(section.fleet?.lastWord?.text, 'held the fleet');
  assert.equal(store.supervisor.lastWord(7)?.text, 'goal 7', 'an issue goal still reads its own rows');
  store.close();
});

test("the fleet's next wake hears the asks its last wake had refused", () => {
  const system = build();
  const { store, supervisor } = system;
  store.supervisor.ensure(0);
  store.supervisor.startWake(0, 'fleet-1');
  supervisor.feed.append({ goal: 0, wakeId: 'fleet-1', kind: 'refused', text: 'ask_operator: over budget' });
  store.supervisor.startWake(0, 'fleet-2');

  assert.deepEqual(refusedAsks(system, 0, 'fleet-2'), ['ask_operator: over budget']);
  store.close();
});
