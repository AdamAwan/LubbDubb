import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CockpitActions } from '../web/src/cockpit/actions.js';
import type { AppState, TownGlance } from '../web/src/types.js';
import { buildViewModel } from '../web/src/view/viewModel.js';
import { withAsks } from './support/asks.js';
import { decode } from './support/html.js';

(globalThis as { React?: typeof React }).React = React;

const { buildFixtureState } = await import('./support/cockpitFixtures.js');
const { RefLinks } = await import('../web/src/components/refs.js');
const { HomePage } = await import('../web/src/components/HomePage.js');
const { NeedsYouPage } = await import('../web/src/console/NeedsYouPage.js');

// → docs/spec/needs-you.md#the-strip-of-town

const TOWN: TownGlance = {
  out: {},
  crew: [
    { name: 'Pip', trade: 'builder', outfit: 'miner', out: true },
    { name: 'Maud', trade: 'planner', outfit: 'artist', out: false },
  ],
  ...{ cogs: 420, freeGoes: 1, goals: 120, buildings: 20, picks: 2, paid: {} },
};

function draw(Page: typeof HomePage | typeof NeedsYouPage, town: AppState['town']): string {
  const view = buildViewModel({
    state: withAsks({ ...buildFixtureState(), town }),
    now: Date.now(),
    connected: true,
    setup: null,
    selected: null,
    lastPulseAt: Date.now(),
    viewingPlan: null,
    viewingRetro: null,
    hatching: null,
    viewingScratchpad: null,
    selectedGoal: null,
    consolePanel: null,
    tab: 'home',
  });
  const actions = new Proxy({}, { get: () => () => undefined }) as CockpitActions;
  const children = createElement(Page, { view, actions });
  const links = { refUrls: {}, openGoal: () => {}, hasGoal: () => true, openPr: () => {}, hasPr: () => true };
  return decode(renderToStaticMarkup(createElement(RefLinks, { ...links, children })));
}

test('Home ends in a strip of town that says what is so and asks for nothing', () => {
  const html = draw(HomePage, TOWN);
  assert.match(html, /aria-label="Robot Town: 120 goals finished, 420 cogs, 1 free go, 1 at home, 1 out — open it"/);
  assert.ok(html.includes('title="Pip is out"') && html.includes('title="Maud"'));
  const strip = html.slice(html.indexOf('home-town'));
  assert.ok(!/waiting|pick/i.test(strip), 'the picks are never mentioned');
  assert.ok(!draw(HomePage, null).includes('home-town'));
});

test('a postcard stands where the trophy shelf would, once the town has a goal', () => {
  const without = draw(NeedsYouPage, null);
  assert.ok(without.includes('cn-trophy-shelf') && !without.includes('cn-postcard'));
  const html = draw(NeedsYouPage, TOWN);
  assert.ok(html.includes('cn-postcard') && !html.includes('cn-trophy-shelf'));
  assert.ok(!draw(NeedsYouPage, { ...TOWN, goals: 0 }).includes('cn-postcard'));
});
