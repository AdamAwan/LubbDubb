import { test } from 'node:test';
import assert from 'node:assert/strict';

import { diffLines, plainText, ticketChangeOf } from '../web/src/components/ticketChange.js';

test('plainText drops HTML and entities, keeping lines and list items', () => {
  assert.equal(
    plainText('<div><b>Login</b>&nbsp;must work</div><ul><li>fast &amp; safe</li><li>a&lt;b</li></ul>'),
    'Login must work\n\n• fast & safe\n• a<b',
  );
});

test('diffLines marks what was removed and what was added', () => {
  assert.deepEqual(diffLines('a\nb\nc', 'a\nx\nc'), [
    { kind: 'same', text: 'a' },
    { kind: 'removed', text: 'b' },
    { kind: 'added', text: 'x' },
    { kind: 'same', text: 'c' },
  ]);
});

test('a story change card reads as a plain diff of each part, the composed Azure body split back', () => {
  const change = ticketChangeOf({
    change: {
      story: 7,
      before: '<h3>Description</h3>\n<p>Old line</p>\n<h3>Acceptance criteria</h3>\n<p>Works</p>',
      beforeTitle: 'Old title',
      title: 'New title',
      description: '<p>New line</p>',
      acceptanceCriteria: null,
      source: 'call',
      reason: 'customer asked',
    },
  });
  assert.ok(change);
  assert.equal(change.why, 'customer asked');
  assert.deepEqual(
    change.parts.map((p) => [p.label, p.lines]),
    [
      [
        'Title',
        [
          { kind: 'removed', text: 'Old title' },
          { kind: 'added', text: 'New title' },
        ],
      ],
      [
        'Description',
        [
          { kind: 'removed', text: 'Old line' },
          { kind: 'added', text: 'New line' },
        ],
      ],
    ],
  );
});

test('long unchanged runs fold to a count', () => {
  const before = ['1', '2', '3', '4', '5', '6', '7', '8'].join('\n');
  const after = before + '\n9';
  const change = ticketChangeOf({ change: { before, beforeTitle: 't', description: after, source: 's', reason: 'r' } });
  assert.deepEqual(change!.parts[0]!.lines, [
    { kind: 'gap', count: 6 },
    { kind: 'same', text: '7' },
    { kind: 'same', text: '8' },
    { kind: 'added', text: '9' },
  ]);
});

test('a card with no change is not a ticket change', () => {
  assert.equal(ticketChangeOf({}), null);
});

test('plainText drops script and style with their contents, and breaks at block tags', () => {
  assert.equal(plainText('a<script>x</script>b<style>p{}</style>c'), 'abc');
  assert.equal(plainText('<style>p{}</style><p>One</p><h2>Two</h2>Three'), 'One\n\nTwo\n\nThree');
});

test('a module document change reads as a diff of its markdown, with the whole new text to commit', () => {
  const change = ticketChangeOf({
    docChange: {
      module: 'billing',
      doc: 'docs/billing.md',
      before: '# Billing\n\nRetry twice.',
      text: '# Billing\n\nRetry once.',
      source: 's',
      reason: 'r',
    },
  });
  assert.deepEqual(change?.parts, [
    {
      label: 'docs/billing.md',
      lines: [
        { kind: 'same', text: '# Billing' },
        { kind: 'same', text: '' },
        { kind: 'removed', text: 'Retry twice.' },
        { kind: 'added', text: 'Retry once.' },
      ],
    },
  ]);
  assert.deepEqual(change?.commit, { doc: 'docs/billing.md', text: '# Billing\n\nRetry once.' });
});

test('a document change card raised before it carried the old text keeps its prompt', () => {
  assert.equal(ticketChangeOf({ docChange: { doc: 'd.md', text: 'x', source: 's', reason: 'r' } }), null);
});
