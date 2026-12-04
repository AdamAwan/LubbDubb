import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store/store.js';
import { recordWorldSendBacks } from '../src/insights/sendBackSightings.js';
import { diffWorlds } from '../src/world/worldDiff.js';
import type { Issue, PullRequest, WorldSnapshot } from '../src/types.js';

// → docs/spec/25-insights.md#send-backs

const errors = { record: (): void => assert.fail('nothing fails') } as never;

function issue(state: Issue['state']): Issue {
  return { id: 'i12', number: 12, title: 'Goal', body: '', labels: [], state, linkedPrNumber: 41 };
}

const pr: PullRequest = {
  id: 'pr41',
  number: 41,
  title: 'Goal',
  branch: 'b',
  ciStatus: 'passing',
  unresolvedComments: [],
  changesRequested: [{ by: 'reviewer', at: '2026-12-01T10:00:00.000Z' }],
};

function world(issueState: Issue['state'], pullRequests: PullRequest[]): WorldSnapshot {
  return { takenAt: '2026-12-01T12:00:00.000Z', pullRequests, issues: [issue(issueState)] };
}

test('a person’s change request is a send-back, recorded once however often it is read', () => {
  const store = new Store(':memory:');
  recordWorldSendBacks(store, world('open', [pr]), [], errors);
  recordWorldSendBacks(store, world('open', [pr]), [], errors);
  assert.deepEqual(
    store.sendBacks.listForGoal(12).map((s) => [s.kind, s.at]),
    [['review_changes', '2026-12-01T10:00:00.000Z']],
  );
  store.close();
});

test('a goal reopened after its work merged is a send-back; one never merged is not', () => {
  const store = new Store(':memory:');
  const reopen = diffWorlds(world('closed', []), world('open', []));
  assert.deepEqual(
    reopen.map((e) => e.kind),
    ['issue_reopened'],
  );
  recordWorldSendBacks(store, world('open', []), store.world.recordWorldEvents(reopen), errors);
  assert.equal(store.sendBacks.listForGoal(12).length, 0, 'nothing merged yet');

  store.world.recordWorldEvents([{ kind: 'pr_merged', ref: 'pr:41', summary: 'PR #41 merged' }]);
  recordWorldSendBacks(store, world('open', []), store.world.recordWorldEvents(reopen), errors);
  assert.deepEqual(
    store.sendBacks.listForGoal(12).map((s) => s.kind),
    ['reopened'],
  );
  store.close();
});
