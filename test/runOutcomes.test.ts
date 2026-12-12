import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tallyRunOutcomes } from '../src/insights/runOutcomes.js';
import type { Agent, AgentStatus } from '../src/types.js';

const agent = (id: string, status: AgentStatus): Agent => ({ id, status }) as Agent;

test('a live run is not an outcome, and a stopped run is not a fault', () => {
  const tally = tallyRunOutcomes([
    agent('a1', 'done'),
    agent('a2', 'done'),
    agent('a3', 'failed'),
    agent('a4', 'killed'),
    agent('a5', 'running'),
    agent('a6', 'waiting'),
  ]);
  assert.equal(tally.live, 2, 'the two live agents are outside every rate');
  assert.equal(tally.settled, 4);
  assert.equal(tally.completed, 2);
  assert.equal(tally.lost, 1, 'only the failure is a fault');
  assert.equal(tally.stopped, 1, 'the killed run is someone’s decision, counted apart');
  assert.equal(tally.completionRate, 0.5);
});

test('nothing settled is null, never a perfect score', () => {
  assert.equal(tallyRunOutcomes([agent('a1', 'running')]).completionRate, null);
});
