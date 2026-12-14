import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepToldLines } from '../src/supervisor/keepTold.js';
import type { SupervisorEvent } from '../src/types.js';

function event(kind: SupervisorEvent['kind'], payload: Record<string, unknown>): SupervisorEvent {
  return {
    id: 1,
    goal: 7,
    kind,
    summary: 'something',
    payload,
    dedupeKey: null,
    createdAt: '2026-12-14T12:00:00.000Z',
    wakeId: null,
    deliveredAt: null,
    held: false,
  };
}

test('a wake carrying the operator’s words tells the supervisor to keep them in its notes', () => {
  const answered = event('operator_answered', { kind: 'question', goal: 9, response: 'Only EU customers for now' });
  const text = keepToldLines([answered], 'goal').join('\n');
  assert.match(text, /## Keep what the operator told you/);
  assert.match(text, /notes_write/);
  assert.match(
    keepToldLines([event('operator_answered', { kind: 'note', text: 'ship it' })], 'goal').join(),
    /1 operator_answered/,
  );
  assert.match(
    keepToldLines([event('operator_answered', { kind: 'outcome', note: 'fine' })], 'goal').join(),
    /notes_write/,
  );
});

test('a feature is told to suggest it onto the story’s ticket, a module into its document', () => {
  const answered = [event('operator_answered', { kind: 'question', response: 'Yes' })];
  assert.match(keepToldLines(answered, 'feature').join('\n'), /suggest_change/);
  assert.match(keepToldLines(answered, 'module').join('\n'), /suggest_doc_change/);
  assert.doesNotMatch(keepToldLines(answered, 'goal').join('\n'), /suggest_/);
});

test('nothing said is nothing to keep: a dismissal, a story change’s outcome, any other event', () => {
  assert.deepEqual(keepToldLines([], 'goal'), []);
  assert.deepEqual(keepToldLines([event('operator_answered', { kind: 'card', response: null })], 'goal'), []);
  assert.deepEqual(keepToldLines([event('operator_answered', { kind: 'card', response: '  ' })], 'goal'), []);
  assert.deepEqual(
    keepToldLines([event('operator_answered', { kind: 'story_change', story: 4, outcome: 'applied' })], 'feature'),
    [],
  );
  assert.deepEqual(keepToldLines([event('timer', { note: 'look again' })], 'goal'), []);
});
