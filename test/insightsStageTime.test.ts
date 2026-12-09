import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStageTimes, goalClock, type StageInput } from '../src/insights/stageTime.js';
import type { Stretch } from '../src/insights/agentTime.js';
import type { TaskSummary } from '../src/types.js';

// → docs/spec/25-insights.md#where-the-time-goes

const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-01T00:00:00.000Z');
const at = (h: number): number => T0 + h * HOUR;
const iso = (h: number): string => new Date(at(h)).toISOString();

function task(id: string, originRef: string, createdH: number): TaskSummary {
  return {
    id,
    kind: 'code',
    title: id,
    branch: null,
    originRef,
    originTitle: null,
    originSummary: null,
    dispatchReason: null,
    status: 'done',
    agentId: null,
    createdAt: iso(createdH),
  } as TaskSummary;
}

function stretch(agentId: string, from: number, to: number, goal = 7): Stretch {
  return { agentId, taskId: agentId, originRef: `issue:${goal}`, goal, from: at(from), to: at(to), fallback: false };
}

/**
 * Goal 7: task made at 0, agent builds 2–4, PR opened at 4, checks report at 5, the agent fixes 6–7,
 * checks report at 7.5, the person describes it at 9, an ask is open 10–11, merged at 14, arrives at 20.
 */
function goal7(over: Partial<StageInput> = {}): StageInput {
  return {
    now: at(100),
    stretches: [stretch('a1', 2, 4), stretch('a2', 6, 7)],
    goalOfAgent: new Map([
      ['a1', 7],
      ['a2', 7],
    ]),
    tasks: [task('t1', 'issue:7', 0)],
    parentOf: new Map([['pr:70', 'issue:7:part:api']]),
    asks: [
      {
        kind: 'human-task',
        title: 'q',
        openedAt: iso(10),
        settledAt: iso(11),
        open: false,
        agentId: null,
        originRef: 'issue:7',
      },
    ],
    merges: [{ pr: 70, goal: 7, at: at(14) }],
    prs: [{ pr: 70, goal: 7, part: 'issue:7:part:api', openedAt: at(4) }],
    described: new Map([['issue:7:part:api', at(9)]]),
    checkVerdicts: [
      { pr: 70, check: 'ci', headSha: 'a', status: 'failing', at: iso(5) },
      { pr: 70, check: 'ci', headSha: 'b', status: 'passing', at: iso(7.5) },
    ],
    arrivals: [{ goal: 7, at: at(20) }],
    ...over,
  };
}

test('every moment of a goal from its first task to its arrival goes to exactly one stage', () => {
  const clock = goalClock(goal7(), 7, at(14));
  const hours = Object.fromEntries(Object.entries(clock).map(([k, v]) => [k, v / HOUR]));
  assert.deepEqual(hours, {
    queued: 2,
    building: 2,
    checks: 1.5,
    fixing: 1,
    description: 2.5,
    asks: 1,
    review: 4,
    deploy: 6,
    after_merge: 0,
  });
  assert.equal(
    Object.values(clock).reduce((a, b) => a + b, 0),
    20 * HOUR,
  );
});

test('an agent running outranks everything else holding the goal at the same moment', () => {
  const clock = goalClock(goal7({ stretches: [stretch('a1', 2, 4), stretch('a2', 8, 11)] }), 7, at(14));
  assert.equal(clock.asks, 0);
  assert.equal(clock.fixing, 3 * HOUR);
});

test('without an arrival the clock stops at the merge', () => {
  const clock = goalClock(goal7({ arrivals: [] }), 7, at(14));
  assert.equal(clock.deploy, 0);
  assert.equal(
    Object.values(clock).reduce((a, b) => a + b, 0),
    14 * HOUR,
  );
});

test('the page averages the goals merged in the window, compares the week before, and names who held it', () => {
  const input = goal7();
  const times = buildStageTimes(
    input,
    { window: { from: at(10), to: at(30) }, before: { from: at(-10), to: at(10) } },
    [],
    HOUR,
  );
  assert.equal(times.goals, 1);
  assert.equal(times.totalMs.now, 20 * HOUR);
  assert.equal(times.totalMs.before, null);
  const you = times.holders.find((h) => h.holder === 'you');
  assert.equal(you?.ms.now, 7.5 * HOUR);
  const nothing = buildStageTimes(
    input,
    { window: { from: at(30), to: at(40) }, before: { from: at(20), to: at(30) } },
    [],
    HOUR,
  );
  assert.equal(nothing.goals, 0);
  assert.equal(nothing.totalMs.now, null);
});

test('a week with fewer than three goals shipped draws no point', () => {
  const times = buildStageTimes(
    goal7(),
    { window: { from: at(10), to: at(30) }, before: { from: at(-10), to: at(10) } },
    [at(10)],
    20 * HOUR,
  );
  assert.equal(times.weeks[0]?.count, 1);
  assert.equal(times.weeks[0]?.parts, null);
});
