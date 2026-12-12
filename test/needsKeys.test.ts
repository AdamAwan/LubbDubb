import { test } from 'node:test';
import assert from 'node:assert/strict';

import { needsKey } from '../web/src/console/needsKeys.js';

const press = (key: string, mods: Partial<Record<'metaKey' | 'ctrlKey' | 'altKey', boolean>> = {}) =>
  needsKey({ key, metaKey: false, ctrlKey: false, altKey: false, target: null, ...mods });

test('the arrows and J/K step through the asks, and O folds the one in front', () => {
  assert.equal(press('ArrowLeft'), -1);
  assert.equal(press('k'), -1);
  assert.equal(press('ArrowRight'), 1);
  assert.equal(press('j'), 1);
  assert.equal(press('o'), 'fold');
  assert.equal(press('Escape'), 'close', 'Esc shrinks or closes the callout');
});

test('a key with a modifier, or one the page does not use, is left alone', () => {
  assert.equal(press('j', { ctrlKey: true }), null);
  assert.equal(press('ArrowRight', { metaKey: true }), null);
  assert.equal(press('Enter'), null, 'no key answers an ask');
  assert.equal(press('ArrowDown'), null, 'the page still scrolls');
});
