import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SUPERVISOR_PROMPTS } from '../src/dispatcher/supervisorPrompts.js';

test('the goal supervisor prompt keeps evidence in the notes and never copies the ticket', () => {
  const prompt = SUPERVISOR_PROMPTS.supervisor.template;
  assert.match(prompt, /the evidence it rests on/);
  assert.match(prompt, /The ticket is the record; the notes never copy it\./);
});

test('the goal supervisor prompt keeps the bar on proof items and queues a local run only when there is a local item', () => {
  const prompt = SUPERVISOR_PROMPTS.supervisor.template;
  assert.match(prompt, /An item is something only running the delivered change can show\./);
  assert.match(prompt, /Rerunning the project's test suite, or a test the pull request adds, is not an item/);
  assert.match(prompt, /branch-level correctness is covered by the PR build's test run/);
  assert.match(prompt, /if the plan has `local` items, have them run on its branch/);
  assert.match(prompt, /A plan with no `local` item queues nothing/);
});
