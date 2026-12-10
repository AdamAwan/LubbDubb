import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shippedCheckedVital, shippedUnchecked, type ProofFacts } from '../src/insights/shippedChecked.js';
import type { FindingsInput } from '../src/insights/findings.js';
import type { Merge } from '../src/insights/insightsVitals.js';

// → docs/spec/25-insights.md#shipped-and-checked

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-12-09T12:00:00.000Z');
const WINDOW = { from: NOW - 7 * DAY, to: NOW };
const BEFORE = { from: NOW - 14 * DAY, to: NOW - 7 * DAY };

const merge = (goal: number, daysAgo: number): Merge => ({ pr: goal * 10, goal, at: NOW - daysAgo * DAY });

const MERGES: Merge[] = [merge(1, 5), merge(2, 4), merge(3, 6), merge(4, 1), merge(5, 10)];

const PROOF: ProofFacts = {
  inUse: true,
  arrivals: [
    { goal: 3, at: NOW - 1 * DAY },
    { goal: 1, at: NOW - 4 * DAY },
  ],
  evidence: [
    { goal: 1, at: NOW - 3 * DAY },
    { goal: 2, at: NOW - 4 * DAY - HOUR },
    { goal: 5, at: NOW - 9 * DAY },
  ],
};

test('a shipped goal counts once its grace from arrival has run, and is checked by a reading after its merge', () => {
  const v = shippedCheckedVital(MERGES, PROOF, WINDOW, BEFORE);
  assert.equal(v.due, 2, '#3 arrived a day ago and #4 merged a day ago: neither is due yet');
  assert.equal(v.checked, 1, 'a reading before the merge does not check it');
  assert.equal(v.now, 0.5);
  assert.equal(v.before, 1);
  assert.equal(v.worse, true);
});

test('without a proof plan anywhere nothing is counted', () => {
  const v = shippedCheckedVital(MERGES, { ...PROOF, inUse: false }, WINDOW, BEFORE);
  assert.deepEqual(v, { now: null, before: null, worse: false, checked: 0, due: 0 });
  const input = { window: WINDOW, merges: MERGES, proof: { ...PROOF, inUse: false }, stretches: [] };
  assert.equal(shippedUnchecked(input as unknown as FindingsInput).counted, false);
});

test('one finding names every shipped goal with nothing to show it works, and opens their Validate panes', () => {
  const stretches = [
    {
      agentId: 'a',
      taskId: 't',
      originRef: null,
      goal: 2,
      from: NOW - 6 * DAY,
      to: NOW - 6 * DAY + 2 * HOUR,
      fallback: false,
    },
  ];
  const input = { window: WINDOW, merges: MERGES, proof: PROOF, stretches } as unknown as FindingsInput;
  const { counted, found } = shippedUnchecked(input);
  assert.equal(counted, true);
  assert.equal(found.length, 1);
  const f = found[0]!;
  assert.equal(f.subject, 'shipped:unchecked');
  assert.deepEqual(f.lines[0]!.goals, [2]);
  assert.match(f.lines[0]!.sentence, /^1 shipped goal has nothing to show it works\.$/);
  assert.equal(f.cost.agentMs, 2 * HOUR);
  assert.deepEqual(
    f.actions.map((a) => [a.kind, a.goal, a.label]),
    [['proof', 2, 'Open its Validate pane']],
    'the goal is beside the button, never in its label',
  );
  const checked = { ...input, proof: { ...PROOF, evidence: [...PROOF.evidence, { goal: 2, at: NOW - DAY }] } };
  assert.deepEqual(shippedUnchecked(checked), { counted: true, found: [] });
});
