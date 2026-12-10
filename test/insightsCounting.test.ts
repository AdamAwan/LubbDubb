import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentStretches, clippedMs, timeByGoal } from '../src/insights/agentTime.js';
import { effortByKind } from '../src/insights/insightsEffort.js';
import { buildVitals, countWindow, firstSendBacks, type Counting } from '../src/insights/insightsVitals.js';
import { verdictOf } from '../src/insights/insightsTrends.js';
import type { Agent, AgentSpan, TaskSummary } from '../src/types.js';

// → docs/spec/25-insights.md

const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-01T00:00:00.000Z');
const at = (hours: number): string => new Date(T0 + hours * HOUR).toISOString();

function agent(id: string, taskId: string, startedAt: string, endedAt: string | null): Agent {
  return { id, taskId, startedAt, endedAt } as Agent;
}

function task(id: string, originRef: string | null): TaskSummary {
  return { id, originRef } as TaskSummary;
}

test('agent time is the spans, clipped to the window, with unspanned agents counted start to end', () => {
  const agents = [agent('a1', 't1', at(0), at(10)), agent('a2', 't2', at(2), at(5))];
  const spans: AgentSpan[] = [
    { agentId: 'a1', startedAt: at(0), endedAt: at(2) },
    { agentId: 'a1', startedAt: at(6), endedAt: null },
  ];
  const stretches = agentStretches({
    agents,
    spans,
    spanned: new Set(['a1']),
    tasks: [task('t1', 'issue:12:review'), task('t2', 'pr:41:comments')],
    nodes: [{ ref: 'pr:41', parentRef: 'issue:12' }],
    now: T0 + 8 * HOUR,
  });
  assert.deepEqual(
    stretches.map((s) => [s.agentId, s.goal, (s.to - s.from) / HOUR, s.fallback]),
    [
      ['a1', 12, 2, false],
      ['a1', 12, 2, false],
      ['a2', 12, 3, true],
    ],
  );
  assert.equal(clippedMs(stretches[0]!, T0 + HOUR, T0 + 10 * HOUR), HOUR);
  const byGoal = timeByGoal(
    stretches,
    [{ agentId: 'a2', costUsd: 2, at: at(3) }],
    new Map([['a2', 12]]),
    T0 + HOUR,
    T0 + 7 * HOUR,
  );
  assert.deepEqual(byGoal.get(12), { agentMs: 5 * HOUR, costUsd: 2 });
});

test('agent time after a goal’s first send-back is rework; a bug label makes the rest a bug fix', () => {
  const stretches = [
    { agentId: 'a', taskId: 't', originRef: 'issue:1', goal: 1, from: T0, to: T0 + 4 * HOUR, fallback: false },
    { agentId: 'b', taskId: 't', originRef: 'issue:2', goal: 2, from: T0, to: T0 + 2 * HOUR, fallback: false },
    { agentId: 'c', taskId: 't', originRef: null, goal: null, from: T0, to: T0 + 9 * HOUR, fallback: false },
  ];
  const kinds = effortByKind(
    {
      stretches,
      events: [],
      goalOfAgent: new Map(),
      firstSendBack: firstSendBacks([{ id: 1, goal: 1, at: at(3), kind: 'verdict', ref: 'x', detail: null }]),
      kind: (goal) => (goal === 2 ? 'bug' : 'feature'),
    },
    T0,
    T0 + 24 * HOUR,
  );
  assert.deepEqual(
    kinds.map((k) => [k.kind, k.agentMs / HOUR]),
    [
      ['feature', 3],
      ['bug', 2],
      ['tech_debt', 0],
      ['rework', 1],
    ],
  );
});

test('the vitals compare the window with the one before and call a quarter the wrong way worse', () => {
  const week = 7 * 24 * HOUR;
  const now = T0 + 2 * week;
  const counting: Counting = {
    stretches: [
      { agentId: 'a', taskId: 't', originRef: null, goal: 1, from: T0, to: T0 + 2 * HOUR, fallback: false },
      {
        agentId: 'b',
        taskId: 't',
        originRef: null,
        goal: 2,
        from: T0 + week,
        to: T0 + week + 4 * HOUR,
        fallback: false,
      },
    ],
    events: [],
    goalOfAgent: new Map(),
    merges: [
      { pr: 10, goal: 1, at: T0 + 3 * HOUR },
      { pr: 20, goal: 2, at: T0 + week + 5 * HOUR },
    ],
    sendBacks: [
      { id: 1, goal: 2, at: new Date(T0 + week + HOUR).toISOString(), kind: 'review_changes', ref: 'r', detail: null },
    ],
    asks: [
      {
        kind: 'escalation',
        title: 'q',
        openedAt: at(0),
        settledAt: at(1),
        open: false,
        agentId: null,
        originRef: null,
      },
      {
        kind: 'escalation',
        title: 'q',
        openedAt: new Date(T0 + week).toISOString(),
        settledAt: new Date(T0 + week + 3 * HOUR).toISOString(),
        open: false,
        agentId: null,
        originRef: null,
      },
    ],
  };
  assert.equal(countWindow(counting, T0, T0 + week).shipped.length, 1);
  const vitals = buildVitals({
    counting,
    window: { from: now - week, to: now },
    before: { from: now - 2 * week, to: now - week },
    allowance: { now: null, before: null },
    proof: { inUse: false, arrivals: [], evidence: [] },
  });
  assert.deepEqual(vitals.askWaitMs, { now: 3 * HOUR, before: HOUR, worse: true, oldestOpenMs: null, answered: 1 });
  assert.deepEqual(vitals.mergedClean, { now: 0, before: 1, worse: true, clean: 0, merged: 1 });
  assert.equal(vitals.agentMsPerShippedGoal.now, 4 * HOUR);
  assert.equal(vitals.agentMsPerShippedGoal.before, 2 * HOUR);
  assert.equal(vitals.agentMsPerShippedGoal.worse, true);
  assert.equal(vitals.allowanceRunsOut.now, null);
});

test('a trend verdict needs four counted weeks a side and calls under 15% steady', () => {
  assert.equal(verdictOf([1, 1, 1, null, 1, 1, 1, 1], true), 'too_early');
  assert.equal(verdictOf([10, 10, 10, 10, 11, 11, 11, 11], true), 'steady');
  assert.equal(verdictOf([10, 10, 10, 10, 5, 5, 5, 5], true), 'better');
  assert.equal(verdictOf([10, 10, 10, 10, 5, 5, 5, 5], false), 'worse');
});
