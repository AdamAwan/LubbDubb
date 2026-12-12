import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askRecords } from '../src/insights/askRecords.js';
import type { HumanTask } from '../src/types.js';

const T = '2026-03-10T12:00:00.000Z';

function task(id: string, resolvedAt: string | null, status: HumanTask['status']): HumanTask {
  return {
    id,
    title: id,
    detail: null,
    whyYou: null,
    blocking: null,
    originRef: null,
    partId: null,
    kind: 'ask',
    agentId: null,
    taskId: null,
    status,
    resolution: null,
    createdAt: T,
    updatedAt: resolvedAt ?? T,
    resolvedAt,
    dismissedAt: null,
  };
}

test('a declined ask is settled, and an open one has no settled time', () => {
  const later = '2026-03-10T14:00:00.000Z';
  const asks = askRecords({
    escalations: [],
    proposals: [],
    humanTasks: [task('done', later, 'done'), task('declined', later, 'declined'), task('open', null, 'open')],
  });
  assert.deepEqual(
    asks.map((a) => [a.title, a.settledAt, a.open]),
    [
      ['done', later, false],
      ['declined', later, false],
      ['open', null, true],
    ],
  );
});
