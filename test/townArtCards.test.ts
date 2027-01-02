import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CardFront, TownCard } from '../src/wire.js';
import type { Dressed } from '../web/src/town/art/types.js';
import { cardFrontArt } from '../web/src/town/art/card.js';

(globalThis as { React?: typeof React }).React = React;
const { Postcard, PostcardBack, PostcardFront } = await import('../web/src/town/Postcard.js');

const FRONTS: Readonly<Record<CardFront, true>> = {
  'grand-opening': true,
  'found-bug': true,
  match: true,
  ghost: true,
  'wish-dry': true,
  'twenty-questions': true,
  'full-speed': true,
  'all-parts': true,
  'night-shift': true,
  express: true,
  'long-haul': true,
  'hole-in-one': true,
  'no-questions': true,
  'small-mighty': true,
  greetings: true,
};
const fronts = Object.keys(FRONTS) as CardFront[];

const CREW: Dressed[] = [
  { trade: 'builder', outfit: 'hard-hat' },
  { trade: 'builder', outfit: 'hard-hat' },
  { trade: 'investigator', outfit: 'detective' },
];

function assertWellFormed(art: string, name: string): void {
  const open: string[] = [];
  const rest = art.replace(
    /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z:-]+="[^"<>]*")*)\s*(\/?)>/g,
    (_all, end, tag, attrs, self) => {
      const names = [...String(attrs).matchAll(/\s([a-zA-Z:-]+)="/g)].map((m) => m[1]);
      assert.equal(new Set(names).size, names.length, `${name}: <${String(tag)}> repeats an attribute`);
      if (end === '/') assert.equal(open.pop(), tag, `${name}: </${String(tag)}> closes something else`);
      else if (self !== '/') open.push(String(tag));
      return '';
    },
  );
  assert.deepEqual(open, [], `${name}: left open`);
  assert.doesNotMatch(rest, /[<>&]/, `${name}: markup that is not an element`);
}

test('every front draws with nobody, one, two or three robots', () => {
  for (const front of fronts)
    for (let count = 0; count <= 3; count += 1)
      for (let seed = 0; seed < 5; seed += 1) {
        const art = cardFrontArt(front, { crew: CREW.slice(0, count), score: '3 – 2', seed });
        const name = `${front} with ${count}`;
        assertWellFormed(art, name);
        assert.doesNotMatch(art, /undefined|NaN|null|Infinity/, name);
        assert.equal([...art.matchAll(/data-tool=/g)].length, count, `${name} shows everyone who was there`);
      }
});

test('a front holds no id, so a board of them cannot collide', () => {
  for (const front of fronts)
    assert.doesNotMatch(cardFrontArt(front, { crew: CREW, score: '4', seed: 7 }), /\sid=|url\(|href|class=/, front);
});

test('a front is the same every time, and two of a kind differ', () => {
  for (const front of fronts) {
    const draw = (seed: number): string => cardFrontArt(front, { crew: CREW, score: '4', seed });
    assert.equal(draw(352), draw(352), front);
    assert.notEqual(draw(352), draw(353), front);
  }
});

test('a score is digits, a dash and spaces, and anything else is dropped', () => {
  const draw = (front: CardFront, score: string | null): string => cardFrontArt(front, { crew: CREW, score, seed: 1 });
  assert.match(draw('match', '3 – 2'), />3 – 2</);
  assert.match(draw('wish-dry', '4'), />×4</);
  assert.match(draw('all-parts', '6'), />ALL SIX</);
  const hostile = [
    '<script>alert(1)</script>',
    '3"/><image href="x"/>',
    '3 – 2<',
    '&lt;',
    '3\n– 2',
    '–',
    '',
    ' ',
    '1'.repeat(40),
  ];
  for (const front of fronts)
    for (const score of hostile) assert.equal(draw(front, score), draw(front, null), `${front} ${score}`);
});

const card = (over: Partial<TownCard> = {}): TownCard => ({
  goal: 352,
  title: 'Show when a book is back in stock',
  at: '2026-12-14T12:00:00.000Z',
  front: 'wish-dry',
  score: '4',
  crew: [{ name: 'Rusty', trade: 'builder', outfit: 'hard-hat' }],
  street: 'Search',
  roof: 'telescope',
  lines: ['Dear all,', 'It rained four times.', 'Love, Rusty'],
  ...over,
});

const HOSTILE = '<img src=x onerror="alert(1)">';

test('the back writes what it was given as text', () => {
  const html = renderToStaticMarkup(
    React.createElement(PostcardBack, { card: card({ lines: [HOSTILE], street: HOSTILE, title: HOSTILE }) }),
  );
  assert.doesNotMatch(html, /<img/);
  assert.equal(html.split('&lt;img src=x').length - 1, 2, 'the line and the street');
  assert.match(html, /14 Dec/);
  assert.match(html, /Goal 352/);
});

test('a front names its goal, and a card with no roof still has a stamp', () => {
  const front = renderToStaticMarkup(React.createElement(PostcardFront, { card: card({ title: HOSTILE }) }));
  assert.match(front, /aria-label="&lt;img/);
  assert.doesNotMatch(front, /<img/);
  assert.match(
    renderToStaticMarkup(React.createElement(PostcardBack, { card: card({ roof: null }) })),
    /tw-stamp-edge/,
  );
});

test('a longer note is written smaller', () => {
  const hand = (lines: string[]): number =>
    Number(
      /font-size:([\d.]+)cqw/.exec(
        renderToStaticMarkup(React.createElement(PostcardBack, { card: card({ lines }) })),
      )?.[1],
    );
  const long = Array.from({ length: 7 }, () => 'x'.repeat(45));
  assert.ok(hand(['Dear all,', 'Done.']) > hand(long));
  assert.ok(hand(long) >= 2.5);
});

test('the card is a button that says its title and its note, whichever side is up', () => {
  for (const turned of [false, true]) {
    const html = renderToStaticMarkup(React.createElement(Postcard, { card: card(), turned, onTurn: () => undefined }));
    assert.match(html, /^<button type="button"/);
    assert.match(html, /aria-label="Postcard from goal 352, Show when a book is back in stock\. Dear all, It rained/);
    assert.match(html, new RegExp(`aria-pressed="${String(turned)}"`));
  }
});
