import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoAnswer } from '../scripts/demoWorld.js';
import type { AppState } from '../web/src/types.js';
import { buildFixtureState } from './support/cockpitFixtures.js';
import { demoRoutes } from './support/demoRoutes.js';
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
  '/api/spend?window=24h',
  '/api/spend/trend?window=24h',
  '/api/reliability?window=24h',
  '/api/allowance?window=24h',
  '/api/throughput?window=24h',
  '/api/mcp/usage?window=24h',
  '/api/usage?window=24h',
  '/api/pool',
  '/api/pool/insights',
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
