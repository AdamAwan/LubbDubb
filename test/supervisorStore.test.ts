import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store/store.js';

function clocked(): { store: Store; at: (iso: string) => void } {
  let now = '2026-12-01T00:00:00.000Z';
  return { store: new Store(':memory:', () => now), at: (iso) => (now = iso) };
}

const T = '2026-12-01T10:00:00.000Z';

test('a supervisor is created idle once, and listed until it retires', () => {
  const store = new Store(':memory:', () => T);
  const s = store.supervisor;
  assert.equal(s.get(12), null);
  assert.equal(s.ensure(12).created, true);
  assert.equal(s.ensure(12).created, false, 'a second ensure finds the row it made');
  assert.deepEqual(s.get(12), {
    goal: 12,
    sessionId: null,
    status: 'idle',
    notes: '',
    turns: 0,
    sessionTurns: 0,
    failedWakes: 0,
    lastWakeAt: null,
    watchStartedAt: null,
    watchLimitAt: null,
    watchExtendedAt: null,
    watchExtensionNote: null,
    createdAt: T,
  });

  s.setStatus(12, 'waking');
  s.bumpTurns(12);
  s.bumpTurns(12);
  s.setSession(12, 'sess-2');
  s.bumpTurns(12);
  s.setNotes(12, 'decided to wait for CI');
  s.setWatch(12, T, '2026-12-22T10:00:00.000Z');
  assert.equal(s.recordWakeFailure(12), 1);
  assert.equal(s.recordWakeFailure(12), 2);
  s.recordWakeSuccess(12);
  const after = s.get(12)!;
  assert.deepEqual(
    {
      status: after.status,
      sessionId: after.sessionId,
      turns: after.turns,
      sessionTurns: after.sessionTurns,
      notes: after.notes,
      failedWakes: after.failedWakes,
      watchLimitAt: after.watchLimitAt,
    },
    {
      status: 'waking',
      sessionId: 'sess-2',
      turns: 3,
      sessionTurns: 1,
      notes: 'decided to wait for CI',
      failedWakes: 0,
      watchLimitAt: '2026-12-22T10:00:00.000Z',
    },
    'a new session resets its own turn count and keeps the total',
  );

  s.ensure(13);
  s.retire(12);
  assert.deepEqual(
    s.list().map((r) => r.goal),
    [13],
  );
});

test('an event with a dedupe key already seen is not written twice', () => {
  const s = new Store(':memory:', () => T).supervisor;
  assert.equal(
    s.enqueueEvent({ goal: 12, kind: 'arrived', summary: 'on staging', dedupeKey: 'arrived:12:staging' }),
    true,
  );
  assert.equal(s.enqueueEvent({ goal: 12, kind: 'arrived', summary: 'again', dedupeKey: 'arrived:12:staging' }), false);
  assert.equal(s.enqueueEvent({ goal: 12, kind: 'world', summary: 'a', payload: { n: 1 } }), true);
  assert.equal(s.enqueueEvent({ goal: 12, kind: 'world', summary: 'b' }), true, 'no key, no dedupe');
  const events = s.undeliveredEvents(12);
  assert.deepEqual(
    events.map((e) => [e.kind, e.summary]),
    [
      ['arrived', 'on staging'],
      ['world', 'a'],
      ['world', 'b'],
    ],
  );
  assert.deepEqual(events[1]?.payload, { n: 1 });
});

test('a wake claims, then acknowledges or releases, exactly its own events', () => {
  const s = new Store(':memory:', () => T).supervisor;
  s.enqueueEvent({ goal: 12, kind: 'world', summary: 'one' });
  s.enqueueEvent({ goal: 12, kind: 'timer', summary: 'two' });
  s.enqueueEvent({ goal: 14, kind: 'world', summary: 'other goal' });
  assert.deepEqual(s.goalsWithUndeliveredEvents(), [12, 14]);

  const claimed = s.claimEvents(12, 'w1');
  assert.deepEqual(
    claimed.map((e) => [e.summary, e.wakeId]),
    [
      ['one', 'w1'],
      ['two', 'w1'],
    ],
  );
  assert.deepEqual(s.goalsWithUndeliveredEvents(), [14], 'claimed events wake nobody else');
  s.enqueueEvent({ goal: 12, kind: 'world', summary: 'during the wake' });
  assert.deepEqual(s.goalsWithUndeliveredEvents(), [12, 14]);

  s.releaseEvents('w1');
  assert.equal(s.claimEvents(12, 'w2').length, 3, 'a failed wake hands its events to the next one');
  s.acknowledgeEvents('w2');
  assert.deepEqual(s.undeliveredEvents(12), []);
  assert.deepEqual(s.goalsWithUndeliveredEvents(), [14]);
});

test('wakes started are counted per goal since a time', () => {
  const { store, at } = clocked();
  const s = store.supervisor;
  s.ensure(12);
  at('2026-12-01T09:00:00.000Z');
  s.startWake(12, 'w1');
  at('2026-12-01T09:30:00.000Z');
  s.startWake(12, 'w2');
  at('2026-12-01T10:15:00.000Z');
  s.startWake(13, 'w3');
  assert.equal(s.countWakesSince(12, '2026-12-01T09:15:00.000Z'), 1);
  assert.equal(s.countWakesSince(12, '2026-12-01T08:00:00.000Z'), 2);
  assert.equal(s.get(12)?.lastWakeAt, '2026-12-01T09:30:00.000Z');
});

test('picks stand pending until closed', () => {
  const s = new Store(':memory:', () => T).supervisor;
  const menu = s.addPick({
    goal: 12,
    key: 'dispatch:issue:12:plan',
    action: null,
    note: 'mind the schema',
    reason: 'r',
  });
  const free = s.addPick({ goal: 12, key: null, action: { type: 'dispatch_desk_agent' }, note: null, reason: 'r' });
  s.addPick({ goal: 13, key: 'k', action: null, note: null, reason: 'r' });
  assert.deepEqual(free.action, { type: 'dispatch_desk_agent' });
  assert.equal(s.countPendingPicks(12), 2);
  assert.equal(s.pendingPicks().length, 3);
  s.closePick(menu.id, 'executed', 'dispatched');
  s.closePick(menu.id, 'dropped', 'too late');
  assert.deepEqual(
    s.pendingPicks(12).map((p) => p.id),
    [free.id],
  );
  assert.equal(s.countPendingPicks(12), 1);
});

test('timers come due once', () => {
  const s = new Store(':memory:', () => T).supervisor;
  const early = s.addTimer({ goal: 12, dueAt: '2026-12-01T11:00:00.000Z', note: 'read again' });
  s.addTimer({ goal: 12, dueAt: '2026-12-02T11:00:00.000Z', note: 'tomorrow' });
  assert.equal(s.pendingTimers(12).length, 2);
  assert.deepEqual(
    s.dueTimers('2026-12-01T12:00:00.000Z').map((t) => t.id),
    [early.id],
  );
  s.markTimerFired(early.id);
  assert.deepEqual(s.dueTimers('2026-12-01T12:00:00.000Z'), []);
  assert.deepEqual(
    s.pendingTimers(12).map((t) => t.note),
    ['tomorrow'],
  );
});

test('the feed pages newest first, per goal, and is trimmed by age', () => {
  const { store, at } = clocked();
  const s = store.supervisor;
  at('2026-11-01T00:00:00.000Z');
  const old = s.appendFeed({ goal: 12, wakeId: 'w0', kind: 'woke', text: 'old' });
  at('2026-12-01T00:00:00.000Z');
  s.appendFeed({ goal: 12, wakeId: 'w1', kind: 'woke', text: 'a' });
  const b = s.appendFeed({ goal: null, wakeId: null, kind: 'error', text: 'b' });
  s.appendFeed({ goal: 12, wakeId: 'w1', kind: 'slept', text: 'c' });
  assert.deepEqual(old, {
    id: old.id,
    at: '2026-11-01T00:00:00.000Z',
    goal: 12,
    wakeId: 'w0',
    kind: 'woke',
    text: 'old',
  });
  assert.deepEqual(
    s.listFeed({ limit: 10 }).map((r) => r.text),
    ['c', 'b', 'a', 'old'],
  );
  assert.deepEqual(
    s.listFeed({ limit: 10, goal: 12, before: b.id }).map((r) => r.text),
    ['a', 'old'],
  );
  assert.deepEqual(
    s.listFeed({ limit: 1, goal: 12 }).map((r) => r.text),
    ['c'],
  );
  assert.equal(s.deleteFeedBefore('2026-11-15T00:00:00.000Z'), 1);
  assert.equal(s.listFeed({ limit: 10 }).length, 3);
});

test('a proof plan is versioned, and only the newest is read', () => {
  const s = new Store(':memory:', () => T).supervisor;
  assert.equal(s.newestProofPlan(12), null);
  const items = [{ id: 'export', kind: 'watch' as const, what: 'w', how: 'h', passWhen: 'p', seenWhen: 's' }];
  const v1 = s.writeProofPlan({ goal: 12, items, doneWhen: 'd1' });
  s.setProofPlanStatus(12, 1, 'sent_back', 'name the export skill');
  const v2 = s.writeProofPlan({ goal: 12, items, doneWhen: 'd2' });
  s.writeProofPlan({ goal: 13, items, doneWhen: 'other' });
  assert.equal(v1.version, 1);
  assert.equal(v2.version, 2);
  assert.deepEqual(s.newestProofPlan(12), {
    goal: 12,
    version: 2,
    items,
    doneWhen: 'd2',
    cannotCheck: null,
    status: 'proposed',
    note: null,
    createdAt: T,
  });
  s.setProofPlanStatus(12, 2, 'accepted', null);
  assert.equal(s.newestProofPlan(12)?.status, 'accepted');
});

test('evidence is appended and read back in order', () => {
  const s = new Store(':memory:', () => T).supervisor;
  const base = { goal: 12, item: 'export', environment: 'prod', summary: 's', capture: null, byAgent: 'a1' };
  s.recordEvidence({ ...base, verdict: 'unknown', seen: 0, detail: '{"seen":0}' });
  s.recordEvidence({ ...base, verdict: 'pass', seen: 4, detail: '{"seen":4}' });
  const read = s.listEvidence(12);
  assert.deepEqual(
    read.map((e) => [e.verdict, e.seen, e.byAgent]),
    [
      ['unknown', 0, 'a1'],
      ['pass', 4, 'a1'],
    ],
  );
  assert.deepEqual(s.listEvidence(13), []);
});
