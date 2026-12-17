import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GoalKind } from '../src/types.js';
import type { Stretch } from '../src/insights/agentTime.js';
import type { AskRecord } from '../src/insights/askRecords.js';
import { buildKindStats } from '../src/insights/kindStats.js';
import { buildRightWork } from '../src/insights/rightWork.js';
import type { Counting } from '../src/insights/insightsVitals.js';

// → docs/spec/insights.md#kinds-of-work, docs/spec/insights.md#right-work

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-10T12:00:00.000Z');
const WEEK = 7 * 24 * HOUR;
const window = { from: NOW - WEEK, to: NOW };
const before = { from: NOW - 2 * WEEK, to: NOW - WEEK };
const iso = (ms: number): string => new Date(ms).toISOString();

const KINDS: Record<number, GoalKind> = { 1: 'feature', 2: 'bug', 3: 'bug', 4: 'tech_debt' };

function stretch(agentId: string, goal: number, from: number, to: number): Stretch {
  return { agentId, taskId: `t-${agentId}`, originRef: `issue:${goal}`, goal, from, to, fallback: false };
}

function ask(goal: number, settledAt: number, took: boolean | null): AskRecord {
  return {
    kind: 'human-task',
    title: 'a',
    openedAt: iso(settledAt - HOUR),
    settledAt: iso(settledAt),
    open: false,
    agentId: null,
    originRef: `issue:${goal}`,
    took,
  };
}

test('each kind counts its own shipped goals, their first-time hold and cost, and the asks about them', () => {
  const counting: Counting = {
    stretches: [
      stretch('a1', 1, NOW - 3 * HOUR, NOW - HOUR),
      stretch('a2', 2, NOW - 5 * HOUR, NOW - 4 * HOUR),
      stretch('a3', 3, NOW - 9 * HOUR, NOW - 6 * HOUR),
    ],
    events: [{ agentId: 'a2', at: iso(NOW - 4 * HOUR), costUsd: 4 } as never],
    goalOfAgent: new Map([
      ['a1', 1],
      ['a2', 2],
      ['a3', 3],
    ]),
    merges: [
      { pr: 10, goal: 1, at: NOW - HOUR },
      { pr: 20, goal: 2, at: NOW - 2 * HOUR },
      { pr: 30, goal: 3, at: NOW - 3 * HOUR },
      { pr: 40, goal: 4, at: NOW - WEEK - HOUR },
    ],
    sendBacks: [{ id: 1, goal: 3, kind: 'review', ref: 'r', detail: null, at: iso(NOW - 5 * HOUR) } as never],
    asks: [
      ask(2, NOW - HOUR, true),
      ask(3, NOW - HOUR, false),
      ask(2, NOW - 2 * HOUR, null),
      ask(1, NOW - WEEK - HOUR, true),
    ],
  };
  const stats = buildKindStats(counting, (g) => KINDS[g] ?? 'feature', window, before);
  assert.deepEqual(
    stats.map((s) => s.kind),
    ['feature', 'bug', 'tech_debt'],
  );
  const bug = stats.find((s) => s.kind === 'bug')!;
  assert.equal(bug.now.shipped, 2);
  assert.equal(bug.now.clean, 1, 'the one sent back did not hold the first time');
  assert.equal(bug.now.agentMsPerShipped, 2 * HOUR, 'the median of 1h and 3h');
  assert.equal(bug.now.costPerShippedUsd, 2, 'the median of $4 and $0');
  assert.deepEqual([bug.now.asksSettled, bug.now.asksSuggested, bug.now.asksTaken], [3, 2, 1]);
  const feature = stats.find((s) => s.kind === 'feature')!;
  assert.equal(feature.now.shipped, 1);
  assert.equal(feature.now.asksSettled, 0);
  assert.equal(feature.before.asksSettled, 1, 'an ask settled the week before counts there');
  const debt = stats.find((s) => s.kind === 'tech_debt')!;
  assert.equal(debt.now.shipped, 0);
  assert.equal(debt.now.agentMsPerShipped, null, 'nothing shipped is null, never a zero');
  assert.equal(debt.before.shipped, 1);
});

const facts = {
  title: (goal: number) => `Goal ${goal}`,
  rank: (goal: number) => (goal <= 6 ? goal : null),
};

const byGoal = new Map<number | null, { agentMs: number; costUsd: number }>([
  [1, { agentMs: 4 * HOUR, costUsd: 10 }],
  [6, { agentMs: 2 * HOUR, costUsd: 5 }],
  [9, { agentMs: 2 * HOUR, costUsd: 5 }],
  [null, { agentMs: 8 * HOUR, costUsd: 20 }],
]);

test('right work: the share of goal time an opportunity reaches, the goals with no why, and the top five', () => {
  const read = buildRightWork(byGoal, facts, { state: 'read', readAt: iso(NOW), goals: new Set([1]) });
  assert.equal(read.goalMs, 8 * HOUR, 'work on no goal is not in the whole');
  assert.equal(read.traced, 0.5);
  assert.equal(read.top, 0.5, 'goal 6 is ranked sixth');
  assert.deepEqual(
    read.untraced.map((g) => [g.goal, g.rank]),
    [
      [6, 6],
      [9, null],
    ],
  );
});

test('right work off or unread has no traced share and no untraced goals, never a zero', () => {
  for (const state of ['off', 'no_reading'] as const) {
    const work = buildRightWork(byGoal, facts, { state });
    assert.equal(work.trace, state);
    assert.equal(work.traced, null);
    assert.equal(work.readAt, null);
    assert.deepEqual(work.untraced, []);
    assert.equal(work.top, 0.5);
  }
  assert.equal(buildRightWork(new Map(), facts, { state: 'read', readAt: iso(NOW), goals: new Set() }).traced, null);
});
