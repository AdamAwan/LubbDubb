import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUESTION_CARDS } from '../src/asks/cards/questions.js';
import type { AskDraft, AskInputs } from '../src/asks/queue.js';
import type { Escalation } from '../src/types.js';

const escalation = (context: Escalation['context'], id = 'e1'): Escalation => ({
  id,
  type: 'answer_question',
  status: 'open',
  prompt: 'Which store?',
  context,
  agentId: 'a1',
  taskId: null,
  response: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  answeredAt: null,
});

const inputs = (escalations: Escalation[]): AskInputs =>
  ({
    escalations,
    humanTasks: [],
    world: { issues: [{ number: 7, appraisal: { proposedProfile: 'deep' } }] },
  }) as unknown as AskInputs;

const row = (over: Partial<AskDraft>): AskDraft =>
  ({
    id: 'e1',
    subject: { type: 'escalation', escalationId: 'e1', proposalId: null },
    goalRef: 'issue:7',
    agentId: 'a1',
    agentLabel: 'Fix the store',
    ...over,
  }) as unknown as AskDraft;

const single = (text: string): void => {
  assert.ok(text.length > 0 && text.length <= 200 && !text.includes('\n'), text);
};

for (const kind of ['escalation', 'questions', 'permission', 'profile', 'reply'] as const) {
  test(`${kind} frame is one non-empty line`, () => {
    const e = escalation({ permission: { toolName: 'Bash', summary: 'rm' } as never });
    const f = QUESTION_CARDS[kind].frame(row({}), inputs([e]));
    single(f.why);
    if (f.waiting !== null) single(f.waiting);
  });
}

test('authored whyYou and blocking win', () => {
  const i = inputs([escalation({ whyYou: 'only you know', blocking: 'the release' })]);
  for (const kind of ['escalation', 'permission', 'reply'] as const) {
    assert.deepEqual(QUESTION_CARDS[kind].frame(row({}), i), { why: 'only you know', waiting: 'the release' });
  }
});

test('escalation waiting names the parked agent', () => {
  const f = QUESTION_CARDS.escalation.frame(row({}), inputs([escalation({})]));
  assert.equal(f.waiting, 'The agent on “Fix the store” is parked until you answer');
});

test('questions and profile name the goal', () => {
  assert.match(QUESTION_CARDS.questions.frame(row({}), inputs([])).waiting ?? '', /#7/);
  const f = QUESTION_CARDS.profile.frame(row({}), inputs([]));
  assert.match(f.why, /“deep”/);
  assert.match(f.waiting ?? '', /#7/);
});
