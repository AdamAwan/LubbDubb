import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CockpitActions } from '../web/src/cockpit/actions.js';
import type { CockpitView } from '../web/src/view/viewModel.js';
import { trophies } from '../web/src/view/trophies.js';
import { decode } from './support/html.js';

(globalThis as { React?: typeof React }).React = React;

const { buildFixtureState } = await import('./support/cockpitFixtures.js');
const { TrophyShelf } = await import('../web/src/console/trophyShelf.js');

// → docs/spec/needs-you.md#the-trophy-shelf

type State = CockpitView['state'];
const NOW = Date.now();
const DAY = 86_400_000;

/** The fixture's closed goal once per entry, closed that many days ago with that many live parts and one retired. */
function closed(...goals: { days: number; parts: number }[]): State {
  const state = buildFixtureState();
  const [run] = state.retainedRuns;
  const [plan] = state.plans;
  const [part] = state.planParts;
  assert.ok(run !== undefined && plan !== undefined && part !== undefined);
  const at = (days: number): string => new Date(NOW - days * DAY).toISOString();
  state.retainedRuns = goals.map(({ days }, i) => ({
    ...run,
    number: 900 + i,
    title: `Goal ${String(i)}`,
    stale: { lastSeenAt: at(days), tracker: { state: 'closed', workItemState: null, changedAt: at(days) } },
  }));
  state.plans = goals.map((_, i) => ({ ...plan, id: `p${String(i)}`, originRef: `issue:${String(900 + i)}` }));
  state.planParts = goals.flatMap(({ parts }, i) =>
    Array.from({ length: parts + 1 }, (_, k) => ({
      ...part,
      id: `p${String(i)}-${String(k)}`,
      planId: `p${String(i)}`,
      status: k === parts ? ('retired' as const) : ('merged' as const),
    })),
  );
  return state;
}

test('a goal closed in the last thirty days has a trophy, oldest first', () => {
  const shelf = trophies(closed({ days: 2, parts: 0 }, { days: 29, parts: 0 }, { days: 31, parts: 0 }), NOW);
  assert.deepEqual(
    shelf.map((t) => t.ref),
    ['issue:901', 'issue:900'],
  );
});

test('a trophy is sized by its live parts', () => {
  const sizes = [0, 1, 2, 3, 4, 9].map((parts) => trophies(closed({ days: 1, parts }), NOW)[0]?.size);
  assert.deepEqual(sizes, ['medal', 'medal', 'silver', 'silver', 'gold', 'gold']);
});

const draw = (state: State): string =>
  decode(
    renderToStaticMarkup(
      React.createElement(TrophyShelf, {
        view: { state, now: NOW } as CockpitView,
        actions: {} as CockpitActions,
        won: [],
      }),
    ),
  );

test('the shelf says what each trophy is for, and is not drawn with none', () => {
  const html = draw(closed({ days: 2, parts: 5 }));
  assert.match(html, /1 goal closed in the last 30 days/);
  assert.match(html, /#900 Goal 0 · closed .* · 5 parts — open it/);
  assert.equal(draw(closed()), '');
});
