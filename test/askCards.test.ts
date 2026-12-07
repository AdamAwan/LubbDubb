import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, familyOf } from '../src/asks/cards/index.js';
import { FAMILY_KINDS, type AskKind } from '../src/asks/cards/card.js';
import { askRows } from './support/asks.js';

const { buildFixtureState } = await import('./support/cockpitFixtures.js');

// → docs/spec/11-needs-you.md#one-card

const KINDS = Object.values(FAMILY_KINDS).flat() as AskKind[];

test('every declared kind has one card, in one family, with a name and a press', () => {
  assert.equal(new Set(KINDS).size, KINDS.length, 'no kind is in two families');
  assert.deepEqual(Object.keys(CARDS).sort(), [...KINDS].sort());
  for (const kind of KINDS) {
    const card = CARDS[kind];
    assert.ok(card.label.trim() !== '', `${kind} has a label`);
    assert.ok(card.verb.trim() !== '', `${kind} has a verb`);
    assert.ok(
      FAMILY_KINDS[familyOf(kind)].some((k) => k === kind),
      `${kind} is in its family`,
    );
  }
});

test('every ask in the queue carries a one-line why, and a waiting line that is one line or nothing', () => {
  const rows = askRows(buildFixtureState());
  assert.ok(rows.length > 5, 'the fixture holds a spread of asks');
  for (const row of rows) {
    assert.ok(row.frame.why !== '', `${row.kind} says why it is yours`);
    assert.ok(!row.frame.why.includes('\n'), `${row.kind}'s why is one line`);
    assert.ok(!row.frame.why.endsWith('.'), `${row.kind}'s why reads like every other card's`);
    if (row.frame.waiting !== null) assert.ok(!row.frame.waiting.includes('\n'), `${row.kind}'s waiting is one line`);
  }
});

test('parts held behind an ask are said once, after whatever else waits', () => {
  const rows = askRows(buildFixtureState()).filter((row) => row.holding > 0);
  for (const row of rows) assert.match(row.frame.waiting ?? '', /later parts? of the plan can’t start until then$/);
});
