import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askRecords } from '../src/insights/askRecords.js';
import { buildAskKinds } from '../src/insights/askKinds.js';
import type { Escalation, HumanTask, Proposal } from '../src/types.js';

// → docs/spec/insights.md#are-your-asks-worth-your-time

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-09T12:00:00.000Z');
const WINDOW = { from: NOW - 7 * 24 * HOUR, to: NOW };
const iso = (ms: number): string => new Date(ms).toISOString();

let seq = 0;
function card(
  raisedHoursAgo: number,
  waitHours: number | null,
  response: string | null,
  recommend?: string,
): Escalation {
  seq += 1;
  return {
    id: `esc_${seq}`,
    type: 'answer_question',
    status: waitHours === null ? 'open' : 'answered',
    prompt: `Card ${seq}`,
    context: {
      originRef: 'issue:12',
      supervisor: { goal: 12, kind: 'card' },
      ...(recommend === undefined ? {} : { recommend }),
    },
    agentId: null,
    taskId: null,
    response,
    createdAt: iso(NOW - raisedHoursAgo * HOUR),
    answeredAt: waitHours === null ? null : iso(NOW - raisedHoursAgo * HOUR + waitHours * HOUR),
  };
}

function plan(raisedHoursAgo: number, waitHours: number, status: Proposal['status']): Proposal {
  seq += 1;
  return {
    id: `prop_${seq}`,
    kind: 'plan',
    ref: 'issue:30',
    status,
    action: {} as Proposal['action'],
    note: null,
    decidedBy: 'human',
    decidedAt: iso(NOW - raisedHoursAgo * HOUR + waitHours * HOUR),
    escalationId: null,
    createdAt: iso(NOW - raisedHoursAgo * HOUR),
  };
}

function closeOut(raisedHoursAgo: number, detail: string): HumanTask {
  seq += 1;
  const at = iso(NOW - raisedHoursAgo * HOUR);
  return {
    id: `ht_${seq}`,
    title: 'Close out the export goal',
    detail,
    whyYou: null,
    blocking: null,
    originRef: 'issue:40',
    partId: null,
    kind: 'close_out',
    agentId: null,
    taskId: null,
    status: 'open',
    resolution: null,
    createdAt: at,
    updatedAt: at,
    resolvedAt: null,
    dismissedAt: null,
  };
}

test('each kind counts how often it was settled as suggested, and how long it waited', () => {
  const asks = askRecords({
    escalations: [
      ...Array.from({ length: 5 }, () => card(20, 1, 'Ship it', 'Ship it')),
      card(20, 2, 'Wait', 'Ship it'),
      card(20, 3, 'Yes'),
    ],
    proposals: [plan(30, 10, 'accepted'), plan(30, 20, 'rejected')],
    humanTasks: [closeOut(5, 'short')],
  });
  const { kinds } = buildAskKinds(asks, WINDOW);
  const byKey = new Map(kinds.map((k) => [k.key, k]));

  const cards = byKey.get('supervisor:card')!;
  assert.equal(cards.label, 'Supervisor card');
  assert.deepEqual([cards.settled, cards.suggested, cards.taken], [7, 6, 5]);
  assert.equal(cards.reading, 'mostly_taken');
  assert.equal(cards.medianMs, 1 * HOUR);

  const plans = byKey.get('plan')!;
  assert.deepEqual([plans.settled, plans.suggested, plans.taken, plans.reading], [2, 2, 1, null]);
  assert.equal(plans.slowMs, 19 * HOUR);

  const closeOuts = byKey.get('close_out')!;
  assert.deepEqual([closeOuts.settled, closeOuts.open, closeOuts.oldestOpenMs], [0, 1, 5 * HOUR]);

  assert.equal(kinds[0]!.key, 'plan', 'the slowest kind comes first');
});

test('a kind settled as suggested nearly every time reads maybe stop asking, and rarely reads worth asking', () => {
  const taken = askRecords({
    escalations: Array.from({ length: 10 }, () => card(10, 1, 'Ship it', 'Ship it')),
    proposals: [],
    humanTasks: [],
  });
  assert.equal(buildAskKinds(taken, WINDOW).kinds[0]!.reading, 'maybe_skip');
  const declined = askRecords({
    escalations: Array.from({ length: 5 }, () => card(10, 1, 'Wait', 'Ship it')),
    proposals: [],
    humanTasks: [],
  });
  assert.equal(buildAskKinds(declined, WINDOW).kinds[0]!.reading, 'worth_asking');
});

test('the longest waits carry the clues of how each was raised', () => {
  const busy = Array.from({ length: 3 }, () => card(100, null, null, 'Ship it'));
  const bare = card(50, 40, 'Yes');
  const long = closeOut(30, Array.from({ length: 200 }, () => 'word').join(' '));
  const asks = askRecords({ escalations: [...busy, bare], proposals: [], humanTasks: [long] });
  const { slowest } = buildAskKinds(asks, WINDOW);

  assert.equal(slowest.length, 5);
  assert.equal(slowest[0]!.open, true);
  const bareRow = slowest.find((s) => s.title === bare.prompt)!;
  assert.equal(bareRow.waitedMs, 40 * HOUR);
  assert.equal(bareRow.goal, 12);
  assert.deepEqual(bareRow.clues, [{ kind: 'others_open', count: 3 }, { kind: 'no_recommendation' }]);
  const longRow = slowest.find((s) => s.label === 'Close-out')!;
  assert.deepEqual(
    longRow.clues.map((c) => c.kind),
    ['others_open', 'long'],
  );
});

test('a proposal asked through an escalation is one ask, filed as Needs you files it', () => {
  const escalation = card(20, 2, 'approve');
  escalation.context = { originRef: 'issue:30' };
  const proposal = { ...plan(20, 2, 'accepted'), escalationId: escalation.id };
  const asks = askRecords({ escalations: [escalation], proposals: [proposal], humanTasks: [] });
  assert.equal(asks.length, 1);
  assert.deepEqual(asks[0]!.sort, { key: 'plan', label: 'Plan' });
  assert.equal(asks[0]!.took, true);
});

test('a dismissed escalation, with no settle time, is never counted as open', () => {
  const dismissed = { ...card(200, null, null), status: 'dismissed' as const };
  const slow = card(50, 40, 'Yes');
  const { slowest } = buildAskKinds(
    askRecords({ escalations: [dismissed, slow], proposals: [], humanTasks: [] }),
    WINDOW,
  );
  assert.deepEqual(slowest.find((s) => s.title === slow.prompt)!.clues, [{ kind: 'no_recommendation' }]);
});
