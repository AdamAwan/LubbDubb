import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoAnswer } from '../scripts/demoWorld.js';
import type { AppState } from '../web/src/types.js';
import { buildFixtureState } from './support/cockpitFixtures.js';
import { demoReading, demoRoutes, demoStory } from './support/demoRoutes.js';
import {
  fixtureOrchestration,
  fixtureSupervisorGoal,
  fixtureSupervisorTranscript,
  fixtureTrace,
} from './support/supervisorFixtures.js';

// → docs/spec/10-development.md#the-hosted-demo

const fixtures = {
  buildFixtureState,
  fixtureSupervisorGoal,
  fixtureSupervisorTranscript,
  fixtureOrchestration,
  fixtureTrace,
  routes: demoRoutes,
  reading: demoReading,
  story: demoStory,
};

const PAGE_READS = [
  '/api/inbox',
  '/api/inbox/related/300',
  '/api/discussions/300',
  '/api/tickets',
  '/api/work',
  '/api/bot-prs',
  '/api/handled',
  '/api/app-errors',
  '/api/features',
  '/api/pets/catalogue',
  '/api/config',
  '/api/setup',
  '/api/plugin',
  '/api/insights',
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
];

const ask = (method: string, path: string) => demoAnswer(fixtures, method, new URL(path, 'http://demo'));

for (const path of PAGE_READS) {
  test(`the demo answers ${path}`, () => {
    assert.equal(ask('GET', path).status, 200);
  });
}

test('the demo draws the inbox tab', () => {
  const state = ask('GET', '/api/state').body as AppState;
  assert.equal(state.config.discussions, true);
});

test('the demo refuses every write', () => {
  assert.equal(ask('POST', '/api/inbox').status, 409);
});

test('the demo answers 404 for a read it has no data for', () => {
  assert.equal(ask('GET', '/api/nothing-here').status, 404);
});
