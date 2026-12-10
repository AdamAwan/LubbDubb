import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adviceDeclined, adviceRecords, buildAdviceSplit } from '../src/insights/advice.js';
import type { FindingsInput } from '../src/insights/findings.js';
import type { Escalation, SupervisorLevel } from '../src/types.js';

// → docs/spec/25-insights.md#is-the-advice-any-good

const DAY = 24 * 3_600_000;
const NOW = Date.parse('2026-12-09T12:00:00.000Z');
const WINDOW = { from: NOW - 7 * DAY, to: NOW };
const BEFORE = { from: NOW - 14 * DAY, to: NOW - 7 * DAY };
const iso = (ms: number): string => new Date(ms).toISOString();

let seq = 0;
function card(
  supervisor: Record<string, unknown>,
  status: Escalation['status'],
  response: string | null,
  daysAgo: number,
  extra: Record<string, unknown> = {},
): Escalation {
  seq += 1;
  return {
    id: `esc_${seq}`,
    type: 'answer_question',
    status,
    prompt: `Suggestion ${seq}\nmore`,
    context: { supervisor, ...extra },
    agentId: null,
    taskId: null,
    response,
    createdAt: iso(NOW - (daysAgo + 1) * DAY),
    answeredAt: status === 'answered' ? iso(NOW - daysAgo * DAY) : null,
  };
}

const levelOf = (key: number): SupervisorLevel =>
  key === 0 ? 'fleet' : key < 0 ? 'module' : key === 50 ? 'feature' : 'goal';

test('each kind of suggestion is read as accepted, declined or open', () => {
  const records = adviceRecords({
    escalations: [
      card({ goal: 50, kind: 'story_change' }, 'answered', 'Accept', 1),
      card({ goal: 50, kind: 'story_change' }, 'answered', 'No, the customer wants the opposite', 1),
      card({ goal: -1, kind: 'doc_change' }, 'dismissed', null, 1),
      card({ goal: 7, kind: 'card' }, 'answered', 'Ship it', 1, { options: ['Ship it', 'Wait'], recommend: 'Ship it' }),
      card({ goal: 7, kind: 'card' }, 'answered', 'Wait', 1, { options: ['Ship it', 'Wait'], recommend: 'Ship it' }),
      card({ goal: 7, kind: 'card' }, 'answered', 'Yes', 1),
      card({ goal: 7, kind: 'proof_plan', version: 2 }, 'answered', 'Accept', 1),
      card({ goal: 8, kind: 'proof_plan', version: 1 }, 'open', null, 1),
      card({ goal: 7, kind: 'stranded' }, 'answered', 'ok', 1),
    ],
    levelOf,
  });
  assert.deepEqual(
    records.map((r) => [r.kind, r.level, r.outcome]),
    [
      ['story_change', 'feature', 'accepted'],
      ['story_change', 'feature', 'declined'],
      ['doc_change', 'module', 'declined'],
      ['recommendation', 'goal', 'accepted'],
      ['recommendation', 'goal', 'declined'],
      ['proof_plan', 'goal', 'accepted'],
      ['proof_plan', 'goal', 'open'],
    ],
    'a card with no recommendation, and a card that suggests nothing, are not advice',
  );
  assert.equal(records[0]!.title, 'Suggestion 1', 'its first line');
});

function stories(declined: number, accepted: number, stale: number, daysAgo = 1): Escalation[] {
  return [
    ...Array.from({ length: declined }, () => card({ goal: 50, kind: 'story_change' }, 'answered', 'Decline', daysAgo)),
    ...Array.from({ length: accepted }, () => card({ goal: 50, kind: 'story_change' }, 'answered', 'Accept', daysAgo)),
    ...Array.from({ length: stale }, () => card({ goal: 50, kind: 'story_change' }, 'open', null, 8)),
  ];
}

test('the split counts what was settled in the window, and what went a week unanswered in it', () => {
  const records = adviceRecords({
    escalations: [...stories(3, 1, 1), ...stories(1, 2, 0, 9)],
    levelOf,
  });
  const split = buildAdviceSplit(records, WINDOW, BEFORE);
  const row = split.byKind.find((k) => k.kind === 'story_change')!;
  assert.deepEqual(
    { accepted: row.accepted, declined: row.declined, stale: row.stale },
    { accepted: 1, declined: 3, stale: 1 },
  );
  assert.deepEqual(row.before, { accepted: 2, declined: 1, stale: 0 });
  assert.deepEqual(split.byLevel, [{ level: 'feature', accepted: 1, declined: 3, stale: 1 }]);
});

test('a level whose suggestions of one kind are turned down two times in three over five trips, and files a goal', () => {
  const records = adviceRecords({ escalations: stories(3, 1, 1), levelOf });
  const input = { window: WINDOW, advice: records } as unknown as FindingsInput;
  const { counted, found } = adviceDeclined(input);
  assert.equal(counted, true);
  assert.equal(found.length, 1);
  assert.equal(found[0]!.subject, 'advice:feature:story_change');
  assert.equal(found[0]!.lines[0]!.sentence, "Feature supervisors' story changes were turned down 4 of 5 times.");
  assert.equal(found[0]!.actions[0]!.kind, 'open_goal');

  const fewer = adviceRecords({ escalations: stories(3, 1, 0), levelOf });
  assert.deepEqual(adviceDeclined({ ...input, advice: fewer }).found, [], 'four is too few to judge');
  const mostly = adviceRecords({ escalations: stories(3, 3, 0), levelOf });
  assert.deepEqual(adviceDeclined({ ...input, advice: mostly }).found, [], 'half accepted is not turned down');
});
