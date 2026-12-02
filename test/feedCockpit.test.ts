import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOWHERE, placeQuery, readPlace } from '../web/src/cockpit/place.js';
import { LiveFeed } from '../web/src/cockpit/liveFeed.js';
import { feedFor, SupervisorFeedStore } from '../web/src/cockpit/supervisorFeed.js';
import { tabUsage } from '../web/src/cockpit/usage.js';
import { TAB_LABEL } from '../web/src/console/TopBar.js';
import { buildGoalNav, buildGoalPage, goalObligations, goalPanes } from '../web/src/view/goalPage.js';
import type { SupervisorFeedRow } from '../web/src/types.js';
import { buildFixtureState } from './support/cockpitFixtures.js';
import { fixtureSupervisorGoal, fixtureSupervisorSection } from './support/supervisorFixtures.js';

const row = (id: number, goal: number | null = 7): SupervisorFeedRow => ({
  id,
  at: '2026-12-01T00:00:00.000Z',
  goal,
  wakeId: 'w',
  kind: 'decided',
  text: `row ${id}`,
});

test('Feed is a tab on Place, and its goal filter survives the address bar', () => {
  const place = readPlace('?tab=feed&fgoal=390');
  assert.equal(place.tab, 'feed');
  assert.equal(place.feedGoal, 390);
  assert.equal(readPlace(placeQuery(place).slice(1)).feedGoal, 390);
  assert.equal(readPlace('?tab=feed&fgoal=abc').feedGoal, null);
  assert.equal(placeQuery({ ...NOWHERE, tab: 'feed' }), '?tab=feed', 'no filter writes nothing');
  assert.equal(TAB_LABEL.feed, 'Feed');
  assert.deepEqual(tabUsage('feed'), { counted: 'feed.view' });
});

test('a streamed row goes to the feed store, never to root state or the agent output', () => {
  const store = new SupervisorFeedStore();
  let woken = 0;
  const unsubscribe = store.subscribe(() => (woken += 1));
  const before = store.snapshot();

  assert.equal(store.apply({ type: 'supervisor:feed', row: row(2) }), true);
  assert.equal(store.apply({ type: 'supervisor:feed', row: row(2) }), true, 'a frame twice is still the feed’s');
  assert.equal(store.apply({ type: 'dirty' }), false, 'a frame for the snapshot is not the feed’s');
  assert.equal(new LiveFeed().apply({ type: 'supervisor:feed' }), false, 'agent output never takes a feed row');
  assert.equal(woken, 1, 'a row already held wakes nobody');
  assert.notEqual(store.snapshot(), before, 'readers see a new list');

  store.absorb([row(1), row(3, 8), row(2)]);
  assert.deepEqual(
    store.snapshot().map((r) => r.id),
    [3, 2, 1],
    'newest first, each once',
  );
  assert.deepEqual(
    feedFor(store.snapshot(), 7).map((r) => r.id),
    [2, 1],
  );
  const held = store.snapshot();
  store.absorb([row(1)]);
  assert.equal(store.snapshot(), held, 'nothing new keeps the same list, so nothing redraws');
  unsubscribe();
});

test('the goal page’s Supervisor tab is drawn only where supervisors decide, and is no obligation', () => {
  const state = buildFixtureState();
  const page = buildGoalPage(state, 'issue:364', [])!;
  assert.ok(goalPanes(page).includes('supervisor'));
  const entry = buildGoalNav(page).find((e) => e.tab === 'supervisor');
  assert.deepEqual(entry?.on, [], 'no environment carries it');
  assert.equal(entry?.reading, 'asleep');
  assert.ok(!('supervisor' in goalObligations(state.config.environments)));

  const rules = { ...state, supervisor: { decider: 'rules' as const, feed: [], supervisors: [] } };
  assert.ok(!goalPanes(buildGoalPage(rules, 'issue:364', [])!).includes('supervisor'));
});

test('the demo world’s goal payloads agree with its snapshot section', () => {
  const now = Date.now();
  const section = fixtureSupervisorSection(now);
  for (const line of section.supervisors) {
    const goal = fixtureSupervisorGoal(now, line.goal);
    assert.deepEqual(goal.line, line);
    assert.deepEqual(
      goal.feed,
      section.feed.filter((r) => r.goal === line.goal),
    );
  }
  assert.ok(section.feed.length >= 15);
  assert.ok(fixtureSupervisorGoal(now, 364).proofPlan !== null);
});
