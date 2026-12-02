import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildViewModel, type CockpitView } from '../web/src/view/viewModel.js';
import { goalLine } from '../web/src/view/goalLine.js';
import { askContext } from '../web/src/view/askContext.js';
import { withAsks } from './support/asks.js';
import { buildFixtureState } from './support/cockpitFixtures.js';

function view(mutate: (state: CockpitView['state']) => void = () => {}): CockpitView {
  const state = buildFixtureState();
  mutate(state);
  return buildViewModel({
    state: withAsks(state),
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

test('an ask with no goal on the line has nothing beside it', () => {
  const v = view();
  const line = goalLine(v);
  for (const row of line.loose)
    assert.deepEqual(askContext(v, line, row, v.state.supervisor.feed), { thinks: null, ifYes: null, waiting: null });
});

test('a merge ask says what a yes moves, and only the supervisor’s reasons are quoted', () => {
  const v = view();
  const line = goalLine(v);
  const merge = v.needsYou.find((row) => row.kind === 'merge' && line.goals.some((g) => g.ref === row.goalRef));
  assert.ok(merge !== undefined, 'the fixture world has a merge ask on a goal');
  const context = askContext(v, line, merge, v.state.supervisor.feed);
  assert.equal(context.ifYes?.words, 'say merge');
  assert.ok((context.ifYes?.outcomes.length ?? 0) > 0);
  const thinks = context.thinks;
  if (thinks !== null) {
    const row = v.state.supervisor.feed.find((r) => r.text === thinks.text);
    assert.ok(row !== undefined && ['asked', 'decided', 'action'].includes(row.kind));
  }
});

test('the newest reason the goal’s supervisor gave is the one quoted', () => {
  const v = view();
  const line = goalLine(v);
  const row = v.needsYou.find((r) => r.goalRef !== null && line.goals.some((g) => g.ref === r.goalRef));
  assert.ok(row !== undefined);
  const number = Number(/\d+$/.exec(row.goalRef ?? '')?.[0]);
  const at = new Date().toISOString();
  const quoted = view((state) => {
    state.supervisor.feed.unshift(
      { id: 9001, at, goal: number, wakeId: null, kind: 'read', text: 'read the PR' },
      { id: 9000, at, goal: number, wakeId: null, kind: 'decided', text: 'Merge is safe: CI green' },
    );
  });
  assert.equal(
    askContext(quoted, goalLine(quoted), row, quoted.state.supervisor.feed).thinks?.text,
    'Merge is safe: CI green',
  );
});
