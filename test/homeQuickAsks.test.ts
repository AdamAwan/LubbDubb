import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AppState } from '../web/src/types.js';
import type { NeedRow } from '../web/src/view/needsYou.js';

const { buildFixtureState } = await import('./support/cockpitFixtures.js');
const { quickAsks, homeAttention } = await import('../web/src/view/home.js');

// → docs/spec/11-needs-you.md#rattle-through

function stateWithShortlist(pr: number): AppState {
  const base = buildFixtureState();
  const pullRequests = [{ ...base.world.pullRequests[0]!, number: pr, assignAsk: [{ id: 'u1', name: 'Sam' }] }];
  return { ...base, world: { ...base.world, pullRequests } };
}

const assign = { id: 'assign:pr:10', kind: 'assign', prNumber: 10, goalRef: null } as NeedRow;
const plan = { id: 'e1', kind: 'plan', goalRef: null } as NeedRow;
const lost = { id: 'assign:pr:99', kind: 'assign', prNumber: 99, goalRef: null } as NeedRow;

test('an ask answered on its row is quick; every other ask, and one whose answer is gone, is not', () => {
  const { quick, rest } = quickAsks([plan, assign, lost], stateWithShortlist(10));
  assert.deepEqual(
    quick.map((r) => r.id),
    ['assign:pr:10'],
  );
  assert.deepEqual(
    rest.map((r) => r.id),
    ['e1', 'assign:pr:99'],
  );
});

test('the attention list counts only the asks that are not quick', () => {
  const state = stateWithShortlist(10);
  const { rest } = quickAsks([plan, assign], state);
  const items = homeAttention(rest, state.supervisor);
  assert.equal(items.find((i) => i.open.kind === 'needs')?.title, '1 ask waits on you');
});
