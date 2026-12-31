import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFixtureState } from './support/cockpitFixtures.js';
import { demoPlans } from './support/demoPlans.js';
import { withAsks } from './support/asks.js';
import { smallPlans } from '../web/src/view/smallPlans.js';
import type { AppState } from '../web/src/types.js';

// → docs/spec/needs-you.md#small-plans

function world(mutate: (state: AppState) => void = () => {}): string[] {
  const state = structuredClone(demoPlans(withAsks(buildFixtureState())));
  mutate(state);
  return smallPlans(state).map((s) => s.plan.id);
}

const part = (state: AppState) => state.planParts.find((p) => p.planId === 'plan-341')!;
const plan = (state: AppState) => state.plans.find((p) => p.id === 'plan-341')!;
const proposal = (state: AppState) => state.proposals.find((p) => p.escalationId === 'esc-plan-341')!;
const caveats = (state: AppState, list: unknown[]) => {
  proposal(state).action = { ...proposal(state).action, caveats: list } as never;
};

test('a small plan is one small part on what is already there, with nothing to decide', () => {
  assert.deepEqual(world(), ['plan-341', 'plan-332'], 'and the plan with a choice and a gap is not one');
});

test('anything worth a look keeps a plan off the strip', () => {
  const reasons: Record<string, (state: AppState) => void> = {
    'a new part': (s) => void (part(s).change = 'new'),
    'an untagged part': (s) => void (part(s).change = null),
    'a bigger part': (s) => void (part(s).size = 'm'),
    'a step for a person': (s) => void (part(s).expectedKind = 'human'),
    'a second part': (s) => void s.planParts.push({ ...part(s), id: 'other', slug: 'other' }),
    'an open question': (s) => void (plan(s).openQuestions = 'Which edition?'),
    'no card': (s) => void (plan(s).card = null),
    'something to tick': (s) => caveats(s, [{ id: 'conflicts', label: 'The ticket disagrees' }]),
    'a feature that has not endorsed it': (s) =>
      void (plan(s).featureReview = { status: 'passed', feature: 50, note: null, at: '2026-07-25T00:00:00.000Z' }),
    'a gap': (s) => caveats(s, [{ id: 'gap:0', label: 'x', kind: 'gap', options: [{ label: 'Leave it out' }] }]),
    'a plan its feature sent back': (s) => caveats(s, [{ id: 'feature-sent-back', label: 'x', kind: 'note' }]),
    'a settled ask': (s) => void (proposal(s).status = 'accepted'),
  };
  for (const [why, mutate] of Object.entries(reasons)) assert.deepEqual(world(mutate), ['plan-332'], why);
});

test('a supervisor that has not looked is said, and holds nothing', () => {
  const state = structuredClone(demoPlans(withAsks(buildFixtureState())));
  caveats(state, [{ id: 'supervisor', label: 'not signed off', kind: 'note' }]);
  assert.deepEqual(smallPlans(state)[0]?.unlooked, ['not signed off']);
});

test('a small plan its feature endorsed stays small', () => {
  const small = world((s) => {
    plan(s).featureReview = { status: 'endorsed', feature: 50, note: 'Fits.', at: '2026-07-25T00:00:00.000Z' };
  });
  assert.deepEqual(small, ['plan-341', 'plan-332']);
});
