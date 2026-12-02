import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildViewModel, type CockpitView } from '../web/src/view/viewModel.js';
import { branchesOpen, goalLine } from '../web/src/view/goalLine.js';
import { withAsks } from './support/asks.js';

const { buildFixtureState } = await import('./support/cockpitFixtures.js');

type State = CockpitView['state'];

function view(mutate: (state: State) => void = () => {}): CockpitView {
  const state = withAsks(buildFixtureState());
  mutate(state);
  return buildViewModel({
    state,
    now: Date.now(),
    connected: true,
    setup: null,
    selected: null,
    lastPulseAt: Date.now(),
    viewingPlan: null,
    viewingRetro: null,
    hatching: null,
    viewingScratchpad: null,
    insightsView: 'economics',
    insightsWindow: '7d',
    selectedGoal: null,
    consolePanel: null,
    tab: 'needs',
  });
}

test('every standing ask is on a train or among the asks not on the line, once', () => {
  const v = view();
  const line = goalLine(v);
  const drawn = [
    ...line.goals.flatMap((goal) => [...goal.asks, ...goal.parts.flatMap((part) => part.asks)]),
    ...line.loose,
  ].map((ask) => ask.id);
  assert.ok(v.needsYou.length > 0);
  assert.deepEqual([...drawn].sort(), v.needsYou.map((ask) => ask.id).sort());
  assert.ok(line.loose.length > 0, 'the fixture world has asks about no goal');
  assert.ok(line.loose.every((ask) => !line.goals.some((goal) => goal.ref === ask.goalRef)));
});

test('an ask that names a part’s pull request stops that part, and any other stops the goal', () => {
  const plain = goalLine(view()).goals.find((goal) => goal.ref === 'issue:390');
  assert.ok(plain !== undefined && plain.parts.length >= 2, 'the fixture goal has a plan of several parts');
  assert.equal(plain.state, 'stopped', 'its merge ask names no pull request, so it is the goal’s own');

  const onPart = goalLine(
    view((state) => {
      state.asks = state.asks.map((ask) => (ask.id === 'esc-7' ? { ...ask, prNumber: 413 } : ask));
    }),
  ).goals.find((goal) => goal.ref === 'issue:390');
  const payment = onPart?.parts.find((part) => part.label === 'payment');
  assert.equal(payment?.state, 'stopped');
  assert.deepEqual(
    payment?.asks.map((ask) => ask.id),
    ['esc-7'],
  );
  assert.ok(!onPart?.asks.some((ask) => ask.id === 'esc-7'), 'and it is drawn once');
  assert.equal(onPart?.parts.find((part) => part.label === 'client')?.state, 'done');
});

test('a goal’s parts are open where it is stopped, until the operator says otherwise', () => {
  const goals = goalLine(
    view((state) => {
      state.asks = state.asks.filter((ask) => ask.goalRef !== 'issue:390');
    }),
  ).goals;
  const stopped = goals.find((goal) => goal.parts.length > 0 && goal.stopped);
  const clear = goals.find((goal) => goal.parts.length > 0 && !goal.stopped);
  assert.ok(stopped !== undefined && clear !== undefined, 'the fixture world has both');
  assert.equal(branchesOpen(stopped, new Map()), true);
  assert.equal(branchesOpen(clear, new Map()), false);
  assert.equal(branchesOpen(stopped, new Map([[stopped.ref, false]])), false);
  assert.equal(branchesOpen(clear, new Map([[clear.ref, true]])), true);
  const single = goals.find((goal) => goal.parts.length === 0);
  assert.ok(single !== undefined);
  assert.equal(branchesOpen(single, new Map([[single.ref, true]])), false, 'nothing to branch into');
});
