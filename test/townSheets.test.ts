import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TownView } from '../web/src/types.js';
import type { TownOpen } from '../web/src/town/open.js';
import type { TownActions } from '../web/src/town/useTown.js';
import { OUTFITS, PLACE_STEPS, THEMES } from '../src/town/catalogue.js';
import { newTown, yearTown } from './support/townFixtures.js';

(globalThis as { React?: typeof React }).React = React;

const { RefLinks } = await import('../web/src/components/refs.js');
const { TownSheets } = await import('../web/src/town/sheets/TownSheets.js');
const { PLAIN, nextLook } = await import('../web/src/town/sheets/names.js');

// → docs/spec/robot-town.md#the-sheets

const actions = new Proxy({}, { get: () => async () => ({ ok: true }) }) as TownActions;

function draw(town: TownView, open: TownOpen | null): string {
  const children = createElement(TownSheets, { town, open, actions, onOpen: () => undefined });
  const links = { refUrls: {}, openGoal: () => {}, hasGoal: () => true, openPr: () => {}, hasPr: () => true };
  return renderToStaticMarkup(createElement(RefLinks, { ...links, children }));
}

/** Each button with its own markup, and a failure where one holds another. */
function buttons(html: string): string[] {
  const all = [...html.matchAll(/<button\b[^>]*>.*?<\/button>/gs)].map(([found]) => found);
  for (const each of all) assert.equal(each.match(/<(button|a)\b/g)?.length, 1, `a control inside a button: ${each}`);
  return all;
}

const named = (html: string, words: string): string => {
  const found = buttons(html).find((each) => each.replace(/<[^>]*>/g, '').includes(words));
  assert.ok(found !== undefined, `no button says ${words}`);
  return found;
};

const isOff = (button: string): boolean => /^<button[^>]* disabled=""/.test(button);

const yearOpens: TownOpen[] = [
  'robot:3',
  'feature:100',
  'feature:139',
  'place:module:readers:garden',
  'tailor',
  'toys',
  'themes',
  'cards',
  'card:2002',
  'pick:410',
];

test('every sheet draws, is a named dialog, and keeps each reference outside its buttons', () => {
  const towns: [TownView, TownOpen[]][] = [
    [yearTown(), yearOpens],
    [newTown(), ['robot:1', 'tailor', 'toys', 'themes', 'cards']],
  ];
  for (const [town, opens] of towns)
    for (const open of opens) {
      const html = draw(town, open);
      assert.match(html, /role="dialog" aria-modal="true" aria-label="[^"]+"/, open);
      assert.ok(!html.includes('Not here'), open);
      for (const each of buttons(html))
        if (each.includes('class="ref-goal"')) assert.match(each, /^<button type="button" class="ref-goal"/, open);
    }
});

test('nothing open draws nothing, and a thing that is gone says so', () => {
  assert.equal(draw(yearTown(), null), '');
  for (const open of ['robot:99', 'feature:9', 'place:square:pond', 'card:9', 'pick:9'] as TownOpen[])
    assert.match(draw(yearTown(), open), /aria-label="Not here"/, open);
});

test('the Tailor prices what is not yours, and says how many more cogs it needs', () => {
  const town = newTown();
  const html = draw(town, 'tailor');
  for (const outfit of Object.values(OUTFITS).filter((each) => each.trade === 'builder'))
    assert.ok(named(html, outfit.name).includes(outfit.cogs === 0 ? 'Yours' : `${outfit.cogs} cogs`), outfit.name);
  assert.ok(html.includes('Bolt is wearing this.'));

  const first = town.crew[0];
  assert.ok(first);
  first.outfit = 'welder';
  town.shop.outfits = town.shop.outfits.filter((each) => each.trade !== 'builder' || each.id === 'miner');
  town.cogs = 24;
  const short = draw(town, 'tailor');
  assert.ok(isOff(named(short, 'Buy and wear, 35 cogs')));
  assert.ok(short.includes('11 more cogs needed.'));
  town.cogs = 35;
  assert.ok(!isOff(named(draw(town, 'tailor'), 'Buy and wear, 35 cogs')));
});

test('a robot wears what the town owns, and is sent to the Tailor for the rest', () => {
  const html = draw(newTown(), 'robot:1');
  assert.ok(isOff(named(html, 'Hard hat')), 'it is wearing this one');
  assert.match(named(html, 'Miner'), /aria-label="Miner: see it at the Tailor"/);
  assert.match(html, /maxLength="20"/i);
  assert.match(draw(yearTown(), 'robot:3'), /Out now, reviewing <button[^>]*class="ref-goal"[^>]*>#333</);
});

test('the toy machine takes a free go first, then cogs, and says when there is nothing left', () => {
  const town = yearTown();
  assert.ok(draw(town, 'toys').includes('8 of 20 toys left'));
  assert.ok(!isOff(named(draw(town, 'toys'), 'Use a free go')));
  town.freeGoes = 0;
  assert.ok(!isOff(named(draw(town, 'toys'), 'Have a go, 10 cogs')));
  town.cogs = 9;
  const short = draw(town, 'toys');
  assert.ok(isOff(named(short, 'Have a go, 10 cogs')) && short.includes('1 more cog needed.'));
  town.shop.toys.set = null;
  const out = draw(town, 'toys');
  assert.ok(out.includes('Every toy in every set is out.') && out.includes('There is nothing left to win for now.'));
  assert.ok(!buttons(out).some((each) => each.includes('Have a go')));
  town.freeGoes = 1;
  assert.ok(!isOff(named(draw(town, 'toys'), 'Swap a free go for 10 cogs')));
});

test('a look is shown on your own island, and only an owned one can be worn', () => {
  const town = newTown();
  const html = draw(town, 'themes');
  assert.ok(named(html, THEMES.giants.name).includes('400 cogs') && named(html, 'Seaside').includes('Yours'));
  assert.ok(html.includes('aria-label="Town Square in the Seaside look"'));
  assert.ok(html.includes('Islands that wear it'));
  town.shop.themes = town.shop.themes.filter((each) => each.id === 'giants');
  const shut = draw(town, 'themes');
  assert.ok(isOff(named(shut, 'Buy and use, 400 cogs')) && shut.includes('300 more cogs needed.'));
  assert.ok(!shut.includes('Islands that wear it'));
});

test('a feature says why each floor is lit or not, and picks its roof once it is finished', () => {
  const town = yearTown();
  const search = town.islands.flatMap((island) => island.buildings).find((each) => each.feature === 100);
  assert.ok(search);
  search.suggested = 'telescope';
  const html = draw(town, 'feature:100');
  assert.ok(html.includes('Nothing is watching this one.') && html.includes('Curtains shut'));
  assert.equal((html.match(/aria-pressed=/g) ?? []).length, 40);
  assert.match(html, /aria-pressed="true" aria-label="Telescope, suggested"/);
  Object.assign(search, { roof: 'teacup', roofChosen: true });
  const swapped = draw(town, 'feature:100');
  assert.match(swapped, /aria-pressed="false" aria-label="Telescope, suggested"/);
  assert.match(swapped, /aria-pressed="true" aria-label="Teacup"/);
  const going = draw(yearTown(), 'feature:139');
  assert.ok(going.includes('Still to come') && going.includes('Reopened'));
  assert.ok(!going.includes('aria-pressed='), 'no roof before the feature is finished');
});

test('a feature is a stack of robots in the looks that build them', () => {
  const pictures = (['seaside', 'circuit', 'giants', 'moon'] as const).map((theme) => {
    const town = yearTown();
    for (const island of town.islands) island.theme = theme;
    return draw(town, 'feature:100').split('class="ts-side"')[0];
  });
  assert.notEqual(pictures[0], pictures[1]);
  assert.equal(pictures[1], pictures[2]);
  assert.equal(pictures[1], pictures[3]);
});

test('the album draws the first cards at once and leaves the rest until they are near', () => {
  const html = draw(yearTown(), 'cards');
  assert.equal((html.match(/aria-label="Postcard from goal/g) ?? []).length, 40);
  assert.equal((html.match(/class="tw-postcard-face"/g) ?? []).length, 6);
  assert.ok(html.indexOf('June 2026') < html.indexOf('May 2026'));
  assert.ok(isOff(named(draw(yearTown(), 'card:2000'), 'Newer')));
  assert.ok(isOff(named(draw(yearTown(), 'card:2039'), 'Older')));
});

test('a pick offers three, and says plainly what happens if it is left', () => {
  const html = draw(yearTown(), 'pick:410');
  assert.equal(buttons(html).filter((each) => each.includes('class="ts-pick"')).length, 3);
  assert.match(html, /If you leave it, LubbDubb picks on [A-Z][a-z]+day\./);
});

test('a name or title from outside is text, wherever it is drawn', () => {
  const bad = '<img src=x onerror="alert(1)">';
  const town = yearTown();
  for (const robot of town.crew) robot.name = bad;
  for (const card of town.cards) Object.assign(card, { title: bad, lines: [bad], street: bad });
  for (const pick of town.picks) pick.title = bad;
  for (const island of town.islands) {
    island.name = bad;
    for (const building of island.buildings) {
      building.title = bad;
      for (const floor of building.floors) Object.assign(floor, { title: bad, why: bad });
    }
    for (const place of island.places) for (const goal of place.goals) goal.title = bad;
  }
  for (const open of yearOpens) assert.ok(!draw(town, open).includes('<img'), open);
});

test('what the sheets know by heart agrees with the catalogue', () => {
  for (const [trade, outfit] of Object.entries(PLAIN)) {
    assert.equal(OUTFITS[outfit].trade, trade);
    assert.equal(OUTFITS[outfit].cogs, 0);
  }
  PLACE_STEPS.slice(1).forEach((step, i) => {
    assert.match(nextLook('garden', PLACE_STEPS[i] ?? 0), new RegExp(`^When ${step} goals`));
  });
});
