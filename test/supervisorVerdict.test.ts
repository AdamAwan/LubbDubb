import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proofPlanAnswer, proofPlanProblems } from '../src/supervisor/proofPlans.js';
import { timerRefusal } from '../src/supervisor/timers.js';
import { provenShortfalls, reception } from '../src/supervisor/verdict.js';
import { watchLimitAt, watchStart } from '../src/supervisor/watch.js';
import type { GoalEvidence, ProofItem, ProofPlan } from '../src/types.js';

const TEST: ProofItem = { id: 'smoke', kind: 'test', looksFor: 'effect', what: 'w', how: 'h', passWhen: 'p' };
const WATCH: ProofItem = { id: 'reads', kind: 'watch', what: 'w', how: 'h', passWhen: 'p', seenWhen: 's' };

function plan(status: ProofPlan['status'] = 'accepted', items: ProofItem[] = [TEST, WATCH]): ProofPlan {
  return {
    goal: 1,
    version: 3,
    items,
    doneWhen: 'd',
    cannotCheck: null,
    status,
    note: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

let nextId = 1;
function ev(
  item: string,
  verdict: GoalEvidence['verdict'],
  seen: number,
  createdAt = '2026-02-01T00:00:00.000Z',
): GoalEvidence {
  return {
    id: nextId++,
    goal: 1,
    item,
    environment: null,
    verdict,
    seen,
    summary: '',
    detail: '{}',
    capture: null,
    byAgent: null,
    createdAt,
  };
}

const STARTED = '2026-01-15T00:00:00.000Z';

test('proven needs a plan, and an accepted one', () => {
  assert.deepEqual(provenShortfalls({ plan: null, evidence: [], watchStartedAt: STARTED }), [
    'the goal has no proof plan',
  ]);
  assert.deepEqual(provenShortfalls({ plan: plan('proposed'), evidence: [], watchStartedAt: STARTED }), [
    'proof plan v3 is proposed, not accepted',
  ]);
  assert.deepEqual(provenShortfalls({ plan: plan('sent_back'), evidence: [], watchStartedAt: STARTED }), [
    'proof plan v3 is sent_back, not accepted',
  ]);
});

test('proven needs every item’s newest reading to pass, and names each that falls short', () => {
  const short = provenShortfalls({
    plan: plan(),
    evidence: [ev('smoke', 'pass', 1), ev('smoke', 'fail', 1), ev('reads', 'unknown', 2)],
    watchStartedAt: STARTED,
  });
  assert.deepEqual(short, ['smoke: the newest reading is fail', 'reads: the newest reading is unknown']);
  assert.deepEqual(provenShortfalls({ plan: plan('accepted', [TEST]), evidence: [], watchStartedAt: null }), [
    'smoke: no evidence recorded',
  ]);
  assert.deepEqual(
    provenShortfalls({
      plan: plan('accepted', [TEST]),
      evidence: [ev('smoke', 'fail', 0), ev('smoke', 'pass', 0)],
      watchStartedAt: null,
    }),
    [],
    'a later pass stands over an earlier fail, and a test item needs no sighting',
  );
});

test('a watch item must have been seen running inside the watch; silence is never a pass', () => {
  const unseen = provenShortfalls({
    plan: plan(),
    evidence: [ev('smoke', 'pass', 1), ev('reads', 'pass', 0)],
    watchStartedAt: STARTED,
  });
  assert.deepEqual(unseen, ['reads: the changed path was never seen running since the watch started']);
  const before = provenShortfalls({
    plan: plan(),
    evidence: [ev('smoke', 'pass', 1), ev('reads', 'pass', 5, '2026-01-01T00:00:00.000Z'), ev('reads', 'pass', 0)],
    watchStartedAt: STARTED,
  });
  assert.deepEqual(before, ['reads: the changed path was never seen running since the watch started']);
  const notStarted = provenShortfalls({
    plan: plan(),
    evidence: [ev('smoke', 'pass', 1), ev('reads', 'pass', 2)],
    watchStartedAt: null,
  });
  assert.deepEqual(notStarted, ['reads: the watch has not started, so the changed path was never seen in it']);
  const held = provenShortfalls({
    plan: plan(),
    evidence: [ev('smoke', 'pass', 1), ev('reads', 'pass', 2), ev('reads', 'pass', 0)],
    watchStartedAt: STARTED,
  });
  assert.deepEqual(held, [], 'one sighting in the watch is enough, and the newest reading passes');
});

test('the timer guard', () => {
  const now = new Date('2026-12-02T12:00:00.000Z');
  const base = { now, pending: 0, watchLimitAt: null, awaitingArrival: false };
  assert.equal(timerRefusal({ ...base, inMinutes: 5 }), null);
  assert.match(timerRefusal({ ...base, inMinutes: 4 }) ?? '', /at least 5 minutes/);
  assert.equal(timerRefusal({ ...base, inMinutes: 14 * 24 * 60 }), null);
  assert.match(timerRefusal({ ...base, inMinutes: 14 * 24 * 60 + 1 }) ?? '', /at most 14 days/);
  assert.match(timerRefusal({ ...base, inMinutes: 60, pending: 5 }) ?? '', /the most is 5/);
  assert.equal(timerRefusal({ ...base, inMinutes: 60, pending: 4 }), null);
  assert.match(timerRefusal({ ...base, inMinutes: 60, awaitingArrival: true }) ?? '', /`arrived` event/);
  const limit = '2026-12-02T13:00:00.000Z';
  assert.equal(timerRefusal({ ...base, inMinutes: 60, watchLimitAt: limit }), null);
  assert.match(timerRefusal({ ...base, inMinutes: 61, watchLimitAt: limit }) ?? '', /ends at 2026-12-02T13:00:00.000Z/);
  assert.match(
    timerRefusal({ ...base, now: new Date(limit), inMinutes: 5, watchLimitAt: limit }) ?? '',
    /maximum watch ended/,
  );
});

test('the watch starts at the first arrival, or at the merge only where no environment is configured', () => {
  const arrivals = [{ arrivedAt: '2026-03-02T00:00:00.000Z' }, { arrivedAt: '2026-03-01T00:00:00.000Z' }];
  const landings = [{ mergedAt: null, recordedAt: '2026-02-01T00:00:00.000Z' }];
  assert.equal(watchStart({ arrivals, landings, environmentsConfigured: true }), '2026-03-01T00:00:00.000Z');
  assert.equal(watchStart({ arrivals: [], landings, environmentsConfigured: true }), null);
  assert.equal(watchStart({ arrivals: [], landings, environmentsConfigured: false }), '2026-02-01T00:00:00.000Z');
  assert.equal(watchStart({ arrivals: [], landings: [], environmentsConfigured: false }), null);
  assert.equal(watchLimitAt('2026-03-01T00:00:00.000Z', 86_400_000), '2026-03-02T00:00:00.000Z');
});

test('a proof plan’s items and the operator’s answer', () => {
  assert.deepEqual(proofPlanProblems([TEST, WATCH]), []);
  assert.deepEqual(proofPlanProblems([]), ['a proof plan has at least one item']);
  assert.match(proofPlanProblems([TEST, TEST]).join(), /used twice/);
  assert.match(proofPlanProblems([{ ...WATCH, seenWhen: undefined }]).join(), /needs seenWhen/);
  assert.match(proofPlanProblems([{ ...TEST, how: ' ' }]).join(), /how is empty/);
  assert.match(proofPlanProblems([WATCH]).join(), /every item looks for harm/, 'an item without looksFor is harm');
  assert.match(proofPlanProblems([TEST, { ...TEST, id: 'u', looksFor: 'usage' }]).join(), /usage item is a watch/);

  assert.deepEqual(proofPlanAnswer('Accept'), { status: 'accepted', note: null });
  assert.deepEqual(proofPlanAnswer('approved — but read nightly'), { status: 'accepted', note: 'but read nightly' });
  assert.deepEqual(proofPlanAnswer('Send back'), { status: 'sent_back', note: 'Send back' });
  assert.deepEqual(proofPlanAnswer('watch the CSV path too'), { status: 'sent_back', note: 'watch the CSV path too' });
  assert.deepEqual(proofPlanAnswer('acceptable only with a CSV item'), {
    status: 'sent_back',
    note: 'acceptable only with a CSV item',
  });
});

const USAGE: ProofItem = { ...WATCH, id: 'used', looksFor: 'usage' };

test('a usage item needs an answer, pass or fail, and a sighting; a low reading does not block proven', () => {
  const items = [TEST, WATCH, USAGE];
  const base = [ev('smoke', 'pass', 1), ev('reads', 'pass', 3)];
  assert.deepEqual(
    provenShortfalls({
      plan: plan('accepted', items),
      evidence: [...base, ev('used', 'fail', 2)],
      watchStartedAt: STARTED,
    }),
    [],
  );
  assert.deepEqual(
    provenShortfalls({
      plan: plan('accepted', items),
      evidence: [...base, ev('used', 'unknown', 0)],
      watchStartedAt: STARTED,
    }),
    ['used: the newest reading is unknown', 'used: the changed path was never seen running since the watch started'],
  );
});

test('reception reads the newest usage readings', () => {
  const items = [TEST, WATCH, USAGE];
  assert.equal(reception(plan('accepted', [TEST, WATCH]), []), 'unmeasured');
  assert.equal(reception(null, []), 'unmeasured');
  assert.equal(reception(plan('accepted', items), []), 'unknown');
  assert.equal(reception(plan('accepted', items), [ev('used', 'fail', 2), ev('used', 'pass', 9)]), 'met');
  assert.equal(reception(plan('accepted', items), [ev('used', 'pass', 9), ev('used', 'fail', 12)]), 'below');
});
