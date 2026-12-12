import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AskDraft, AskInputs } from '../src/asks/queue.js';
import type { HumanTask } from '../src/types.js';
import { WORK_CARDS } from '../src/asks/cards/work.js';
import { WRONG_CARDS } from '../src/asks/cards/wrong.js';
import { DESCRIPTION_CARDS } from '../src/asks/cards/descriptions.js';

const cards = { ...WORK_CARDS, ...WRONG_CARDS, ...DESCRIPTION_CARDS };

function human(over: Partial<HumanTask>): HumanTask {
  return {
    id: 't1',
    title: 'Do a thing',
    detail: null,
    whyYou: null,
    blocking: null,
    originRef: 'issue:12',
    partId: null,
    kind: 'ask',
    agentId: null,
    taskId: null,
    status: 'open',
    resolution: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    resolvedAt: null,
    dismissedAt: null,
    ...over,
  };
}

function draft(kind: keyof typeof cards, over: Partial<AskDraft> = {}): AskDraft {
  return {
    id: 'r1',
    kind,
    subject: { type: 'human_task', taskId: 't1' },
    group: 'yours',
    title: 'x',
    goalRef: 'issue:12',
    originRef: 'issue:12',
    opens: 'pr',
    prNumber: 7,
    agentId: null,
    agentLabel: null,
    holding: 0,
    raisedAt: '',
    ...over,
  } as AskDraft;
}

const inputs = (tasks: HumanTask[]): AskInputs => ({ humanTasks: tasks, escalations: [] }) as unknown as AskInputs;

const TASK_KINDS = ['bench', 'close_out', 'validate', 'watch_reading', 'unwatched', 'watch'] as const;
const PR_KINDS = ['describe', 'description_wrong', 'description_note'] as const;

for (const kind of [...TASK_KINDS, ...PR_KINDS]) {
  test(`${kind} says why in one short line`, () => {
    const { why, waiting } = cards[kind].frame(draft(kind), inputs([human({})]));
    assert.ok(why !== '' && why.length <= 200 && !why.includes('\n'));
    if (waiting !== null) assert.ok(waiting.length <= 200 && !waiting.includes('\n'));
  });
}

for (const kind of TASK_KINDS) {
  test(`${kind} lets the author's words win`, () => {
    const t = human({ whyYou: 'Only you hold the key', blocking: 'The launch' });
    assert.deepEqual(cards[kind].frame(draft(kind), inputs([t])), {
      why: 'Only you hold the key',
      waiting: 'The launch',
    });
  });
}

test('a harness-filed close-out names the goal it holds', () => {
  const frame = cards.close_out.frame(draft('close_out'), inputs([human({ kind: 'close_out' })]));
  assert.equal(frame.waiting, '#12 can’t close until this is done');
});

test('a task with no goal waits on nothing', () => {
  assert.equal(cards.bench.frame(draft('bench', { goalRef: null }), inputs([human({})])).waiting, null);
});

test('description cards name the PR; a note blocks nothing', () => {
  assert.match(cards.describe.frame(draft('describe'), inputs([])).waiting ?? '', /^PR #7 /);
  assert.match(cards.description_wrong.frame(draft('description_wrong'), inputs([])).waiting ?? '', /^PR #7 /);
  assert.equal(cards.description_note.frame(draft('description_note'), inputs([])).waiting, null);
});
