import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoAnswer, storyStep } from '../scripts/demoWorld.js';
import type { AppState, LocalQueuePayload, TownView } from '../web/src/types.js';
import { buildFixtureState } from './support/cockpitFixtures.js';
import { demoReading, demoRoutes, demoStory } from './support/demoRoutes.js';
import {
  fixtureOrchestration,
  fixtureSupervisorGoal,
  fixtureSupervisorTranscript,
  fixtureTrace,
} from './support/supervisorFixtures.js';

// → docs/spec/development.md#the-hosted-demo

const fixtures = {
  buildFixtureState,
  fixtureSupervisorGoal,
  fixtureSupervisorTranscript,
  fixtureOrchestration,
  fixtureTrace,
  routes: demoRoutes,
  reading: demoReading,
  story: demoStory,
  town: true,
};

const PAGE_READS = [
  '/api/inbox',
  '/api/inbox/related/300',
  '/api/discussions/300',
  '/api/tickets',
  '/api/work',
  '/api/bot-prs',
  '/api/handled',
  '/api/search?q=checkout',
  '/api/app-errors',
  '/api/features',
  '/api/pets/catalogue',
  '/api/town',
  '/api/config',
  '/api/setup',
  '/api/plugin',
  '/api/insights',
  '/api/autonomy',
  '/api/local-queue',
  '/api/signals',
  '/api/standups',
  '/api/supervisor/feed',
  '/api/issues/filing-target',
  '/api/work/issue%3A390',
  '/api/agents/agent-a1/transcript',
  '/api/agents/agent-a1/files',
  '/api/issues/390/agents',
  '/api/goals/390/descriptions',
  '/api/prs/413/description',
  '/api/retrospectives/issue%3A364',
  '/api/scratchpads/issue%3A364',
  '/api/plans/plan-390/history',
  '/api/plans/plan-333/picture',
];

const ask = (method: string, path: string) => demoAnswer(fixtures, method, new URL(path, 'http://demo'));
const story = (step: number, path: string) =>
  demoAnswer(fixtures, 'GET', new URL(path, 'http://demo'), storyStep(`theme=dark; lubbdubb-story=${step}`));

for (const path of PAGE_READS) {
  test(`the demo answers ${path}`, () => {
    assert.equal(ask('GET', path).status, 200);
  });
}

test('the demo draws the inbox tab', () => {
  const state = ask('GET', '/api/state').body as AppState;
  assert.equal(state.config.discussions, true);
});

test('the demo hides pets, as a fresh install does', () => {
  assert.equal((ask('GET', '/api/state').body as AppState).pets, null);
});

test('without its town the demo is a fresh install: no glance, and nothing to read', () => {
  const plain = (path: string) => demoAnswer({ ...fixtures, town: false }, 'GET', new URL(path, 'http://demo'));
  assert.equal((plain('/api/state').body as AppState).town, null);
  assert.equal(plain('/api/town').status, 404);
});

test('the demo’s town says the same of itself on its page and in the state, with its crew on the demo’s tasks', () => {
  const { town: glance, tasks } = ask('GET', '/api/state').body as AppState;
  const town = ask('GET', '/api/town').body as TownView;
  assert.ok(glance !== null);
  const out = town.crew.filter((robot) => robot.out !== null);
  assert.ok(out.length >= 5 && town.crew.length === 24);
  for (const robot of out) {
    assert.ok(tasks.some((task) => task.id === robot.out?.taskId));
    assert.equal(glance.out[robot.out?.taskId ?? '']?.name, robot.name);
  }
  assert.deepEqual([glance.cogs, glance.freeGoes, glance.picks], [420, 1, 2]);
  assert.deepEqual([town.cogs, town.freeGoes, town.picks.length], [420, 1, 2]);
  assert.equal(ask('POST', '/api/town/toy').status, 409);
});

test('the demo refuses every write', () => {
  assert.equal(ask('POST', '/api/inbox').status, 409);
});

test('the demo answers 404 for a read it has no data for', () => {
  assert.equal(ask('GET', '/api/nothing-here').status, 404);
});

test('without the story cookie the demo is the plain world', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  assert.equal(storyStep('theme=dark'), null);
  assert.deepEqual(story(0, '/api/inbox').body, ask('GET', '/api/inbox').body);
});

for (let step = 1; step <= 12; step++) {
  test(`the story answers every page read at step ${step}`, () => {
    for (const path of ['/api/state', ...PAGE_READS]) assert.equal(story(step, path).status, 200, path);
  });
}

const firstAsk = (step: number) => (story(step, '/api/state').body as AppState).asks.find((a) => a.focusRank === 0);

test('each step of the story that needs a person opens Needs you on #333', () => {
  assert.equal(firstAsk(3)?.id, 'esc-story');
  assert.equal(firstAsk(4)?.id, 'intake:issue:333');
  assert.equal(firstAsk(5)?.id, 'esc-3');
  assert.equal(firstAsk(10)?.id, 'hum-story');
});

test('the story runs #333 on this machine before it merges', () => {
  const queue = story(8, '/api/local-queue').body as LocalQueuePayload;
  assert.equal(queue.running?.goal, 333);
  assert.ok(queue.running.captures.length > 0);
  assert.equal((ask('GET', '/api/local-queue').body as LocalQueuePayload).running?.goal, 390);
});

test('the story moves #333 from its plan to merged', () => {
  const parts = (step: number) =>
    (story(step, '/api/state').body as AppState).planParts.filter((p) => p.planId === 'plan-333').map((p) => p.status);
  assert.deepEqual(parts(2), []);
  assert.deepEqual(parts(6), ['dispatched', 'ready', 'ready']);
  assert.deepEqual(parts(9), ['merged', 'merged', 'merged']);
});
