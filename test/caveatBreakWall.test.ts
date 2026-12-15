import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakWall } from '../web/src/components/markdown.js';

const sentence = (n: number) =>
  `Sentence number ${n} says something about src/cockpit/tree.js that the approver must read.`;

test('a short detail is left as written', () => {
  assert.equal(breakWall('One short point.'), 'One short point.');
});

test('one long paragraph is broken into paragraphs of two sentences', () => {
  const wall = [1, 2, 3, 4, 5].map(sentence).join(' ');
  assert.deepEqual(breakWall(wall).split('\n\n'), [
    `${sentence(1)} ${sentence(2)}`,
    `${sentence(3)} ${sentence(4)}`,
    sentence(5),
  ]);
});

test('a detail the planner already shaped is not touched', () => {
  const paragraphs = [sentence(1), sentence(2), sentence(3), sentence(4)].join('\n\n');
  assert.equal(breakWall(paragraphs), paragraphs);
  const list = ['Intro.', ...[1, 2, 3, 4].map((n) => `- ${sentence(n)}`)].join('\n');
  assert.equal(breakWall(list), list);
});

test('an abbreviation followed by lowercase does not split', () => {
  const wall = `${sentence(1)} It covers e.g. the tree and i.e. nothing else. ${sentence(2)} ${sentence(3)}`;
  assert.ok(breakWall(wall).includes('e.g. the tree and i.e. nothing else.'));
});
