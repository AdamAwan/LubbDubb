import { test } from 'node:test';
import assert from 'node:assert/strict';
import { earnedOf, type EarnedFacts } from '../src/autonomy/earned.js';
import type { AutonomyPass, Earned } from '../src/types.js';
import { verdictOutcomeOf, verdictTitle } from '../src/supervisor/verdict.js';

const NOW = Date.parse('2026-12-17T12:00:00.000Z');
const DAY = 86_400_000;
const ago = (days: number): string => new Date(NOW - days * DAY).toISOString();
const goals = (n: number, from = 100): number[] => Array.from({ length: n }, (_, i) => from + i);

function facts(over: Partial<EarnedFacts> = {}): EarnedFacts {
  return { now: NOW, releaseGate: true, proofPlans: [], merges: [], sendBacks: [], outcomes: [], passes: [], ...over };
}

function of(signOff: Earned['signOff'], f: EarnedFacts): Earned {
  return earnedOf(f).find((e) => e.signOff === signOff)!;
}

function pass(signOff: AutonomyPass['signOff'], goal: number, ref: string): AutonomyPass {
  return { id: goal, kind: 'bug', signOff, goal, ref, note: 'n', at: ago(1), sentBackAt: null };
}

test('nothing settled earns nothing, and says how far it has to go', () => {
  const none = earnedOf(facts({ releaseGate: false }));
  assert.deepEqual(
    none.map((e) => [e.signOff, e.earned, e.short]),
    [
      ['proof_plan', false, '0 of 10 proof plans so far'],
      ['merge', false, 'needs a release-gate script; 0 of 10 merges so far'],
      ['verdict', false, '0 of 10 verdicts so far'],
    ],
  );
});

test('proof plans earn at ten settled, nine in ten accepted as written; older ones and passes do not count', () => {
  const plans = goals(10).map((goal) => ({ goal, version: 1, status: 'accepted' as const, createdAt: ago(3) }));
  assert.equal(of('proof_plan', facts({ proofPlans: plans })).earned, true);

  const sent = [...plans.slice(1), { ...plans[0]!, status: 'sent_back' as const }, { ...plans[0]!, version: 2 }];
  const withOne = of('proof_plan', facts({ proofPlans: sent }));
  assert.deepEqual([withOne.counted, withOne.asSuggested, withOne.earned], [10, 9, true]);

  const two = sent.concat({ goal: 101, version: 2, status: 'sent_back', createdAt: ago(3) });
  assert.equal(of('proof_plan', facts({ proofPlans: two })).short, '8 of 10 accepted as written; needs 90%');

  const old = plans.map((p, i) => (i === 0 ? { ...p, createdAt: ago(50) } : p));
  assert.equal(of('proof_plan', facts({ proofPlans: old })).short, '9 of 10 proof plans so far');

  const passed = of('proof_plan', facts({ proofPlans: plans, passes: [pass('proof_plan', 100, 'proof_plan:100:1')] }));
  assert.deepEqual([passed.counted, passed.earned], [9, false], 'a pass is not evidence for its own switch');
});

test('merges earn at ten clean, with a release gate and nothing sent back after merge in a fortnight', () => {
  const merges = goals(10).map((goal) => ({ goal, at: ago(20) }));
  assert.equal(of('merge', facts({ merges })).earned, true);
  assert.equal(of('merge', facts({ merges, releaseGate: false })).short, 'needs a release-gate script');

  const lateOld = of('merge', facts({ merges, sendBacks: [{ goal: 100, at: ago(19) }] }));
  assert.deepEqual([lateOld.asSuggested, lateOld.earned], [9, true], 'one in ten, and not in the last fortnight');

  const lateNew = of('merge', facts({ merges, sendBacks: [{ goal: 100, at: ago(2) }] }));
  assert.equal(lateNew.short, '#100 was sent back after it merged, in the last fortnight');

  const passed = of('merge', facts({ merges, passes: [pass('merge', 100, 'pr:1:merge')] }));
  assert.equal(passed.counted, 9);
});

test('verdicts earn at ten settled, nine in ten signed off, and none regressed', () => {
  const outcomes = goals(10).map((goal) => ({
    id: `t${goal}`,
    goal,
    status: 'done' as const,
    outcome: 'proven' as const,
    createdAt: ago(5),
    resolvedAt: ago(4),
  }));
  assert.equal(of('verdict', facts({ outcomes })).earned, true);

  const declined = outcomes.map((o, i) => (i < 2 ? { ...o, status: 'declined' as const } : o));
  assert.equal(of('verdict', facts({ outcomes: declined })).short, '8 of 10 signed off; needs 90%');

  const regressed = [
    ...outcomes,
    { ...outcomes[0]!, id: 'tr', status: 'open' as const, outcome: 'regressed' as const, resolvedAt: null },
  ];
  assert.equal(of('verdict', facts({ outcomes: regressed })).short, '#100 regressed');

  const passed = of('verdict', facts({ outcomes, passes: [pass('verdict', 100, `human_task:t100:${ago(4)}`)] }));
  assert.deepEqual([passed.counted, passed.asSuggested], [9, 9]);
});

test('an outcome task’s title gives back the outcome it was written with', () => {
  for (const outcome of ['proven', 'not_proven', 'regressed'] as const)
    assert.equal(verdictOutcomeOf(verdictTitle('#12 “A: b, usage c”', outcome, 'usage not measured')), outcome);
  assert.equal(verdictOutcomeOf('Do something by hand'), null);
});
