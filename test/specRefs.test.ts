import { test } from 'node:test';
import assert from 'node:assert/strict';
import { danglingMentions, specMentions, wordsOf } from '../scripts/specRefs.js';

test('a spec mention is a code-shaped name, once per name', () => {
  const found = specMentions(
    'a.md',
    'Calls `fooBarQux()`, then `fooBarQux`, reads `store.tasks.quxGetFoo(id, all)`, `QUX_FOO_ROWS`, ' +
      'but not `npm run check`, `queued`, `Store` or `src/x.ts`.',
  );
  assert.deepEqual(
    found.map((m) => m.name),
    ['fooBarQux', 'quxGetFoo', 'QUX_FOO_ROWS'],
  );
});

test('without a base, every name no code holds is dangling', () => {
  const mentions = specMentions('a.md', '`keptName` and `goneName`');
  assert.deepEqual(
    danglingMentions(mentions, wordsOf(['export const keptName = 1;'])).map((m) => m.ref),
    ['goneName'],
  );
});

test('against a base, only what the change removed is reported, and not a mention the change wrote', () => {
  const before = specMentions('a.md', '`renamedName` and `longGone`');
  const after = [...before, ...specMentions('b.md', '`renamedName` was removed')];
  const base = { removed: wordsOf(['-function renamedName() {}']), mentions: before };
  assert.deepEqual(
    danglingMentions(after, wordsOf(['function newName() {}']), base).map((m) => [m.spec, m.ref]),
    [['a.md', 'renamedName']],
  );
});
