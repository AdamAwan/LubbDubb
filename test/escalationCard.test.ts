import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Escalation } from '../web/src/types.js';

(globalThis as { React?: typeof React }).React = React;

const { EscalationCard } = await import('../web/src/components/EscalationCard.js');

const escalation = (over: Partial<Escalation> = {}): Escalation => ({
  id: 'esc-1',
  type: 'resolve_ambiguity',
  status: 'open',
  prompt: 'issue:412 is on hold — release it when you’re ready.\n\nAn agent concluded it blocked.',
  context: {
    originRef: 'issue:412',
    blocked: {
      originRef: 'issue:412',
      reason: 'Needs the column #398 adds',
      note: 'Retry loop written',
      agentId: 'a1',
    },
  },
  agentId: null,
  taskId: null,
  response: null,
  createdAt: '2026-12-01T00:00:00Z',
  answeredAt: null,
  ...over,
});

const card = (e: Escalation): string =>
  renderToStaticMarkup(
    createElement(EscalationCard, {
      escalation: e,
      refUrls: {},
      desktopFolder: '/home/you/shop',
      onAnswer: () => undefined,
      onDismiss: () => undefined,
    }),
  );

test('a card names its kind in plain words, not the type id in an accent badge', () => {
  const html = card(escalation({ context: {}, type: 'answer_question', prompt: 'Which table?' }));
  assert.ok(html.includes('esc-kind'), 'no kind label in the head');
  assert.ok(html.includes('Question'));
  assert.ok(!html.includes('answer question'), 'the raw type id is still drawn');
});

test('a blocked goal reads as labelled facts, and its answers say they release it', () => {
  const html = card(escalation());
  assert.ok(html.includes('Goal on hold'));
  assert.ok(html.includes('Why it stopped') && html.includes('Needs the column #398 adds'));
  assert.ok(html.includes('Done so far') && html.includes('Retry loop written'));
  assert.ok(!html.includes('An agent concluded it blocked'), 'the prose that restates the facts is still drawn');
  assert.ok(html.includes('Release with note') && html.includes('Release now'));
  assert.ok(!html.includes('>Dismiss<'), 'a second control that releases under another name');
});

test('the agent’s recent output is folded, not open by default', () => {
  const html = card(escalation({ context: { recentOutput: 'npm test\nFAIL' }, type: 'answer_question' }));
  assert.ok(html.includes('What the agent was doing'));
  assert.ok(!/<details[^>]*open/.test(html), 'terminal output opens with the card');
});

test('a block card leads with the goal on hold, whatever its prompt says, and offers no Yes/No', () => {
  const html = card(escalation({ prompt: 'An agent stopped on issue:412. Should it wait? In its words:' }));
  assert.ok(html.includes('is on hold — release it'), 'the headline is not built from the block');
  assert.ok(!html.includes('In its words:'), 'an old prompt still leads the card');
  assert.ok(!/>Yes</.test(html), 'a ? in the prompt became a Yes/No chip');
});

test('a block with no note is still drawn, and a malformed one is not a block', () => {
  const noNote = card(escalation({ context: { blocked: { originRef: 'issue:412', reason: 'x' } as never } }));
  assert.ok(noNote.includes('Why it stopped') && !noNote.includes('Done so far'));
  const malformed = card(escalation({ context: { blocked: { reason: 'x' } as never } }));
  assert.ok(!malformed.includes('Goal on hold'));
});

test('a recommended answer is the card’s one filled button, and Send leads only without one', () => {
  const filled = (html: string): number => [...html.matchAll(/<button[^>]*data-variant="filled"/g)].length;
  const options = ['At 02:00', 'After 03:30'];
  const ask = { type: 'answer_question' as const, prompt: 'Which time?' };
  const recommended = card(
    escalation({ ...ask, context: { options, recommend: 'After 03:30', recommendWhy: 'Files settle' } }),
  );
  assert.ok(recommended.includes('★'), 'the recommended answer is marked');
  assert.equal(filled(recommended), 1);
  assert.equal(filled(card(escalation({ ...ask, context: { options } }))), 1);
});
