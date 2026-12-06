import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SUPERVISOR_PROMPTS } from '../src/dispatcher/supervisorPrompts.js';

test('the goal supervisor prompt keeps evidence in the notes and never copies the ticket', () => {
  const prompt = SUPERVISOR_PROMPTS.supervisor.template;
  assert.match(prompt, /the evidence it rests on/);
  assert.match(prompt, /The ticket is the record; the notes never copy it\./);
});
