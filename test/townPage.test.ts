import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TownView } from '../src/wire.js';
import type { TownOpen } from '../web/src/town/open.js';
import { parseOpen, readOpen } from '../web/src/town/open.js';
import { actorsOn } from '../web/src/town/IslandScene.js';
import { actingOn } from '../web/src/town/Lively.js';
import { NOWHERE, placeQuery, readPlace } from '../web/src/cockpit/place.js';
import { repoPath } from './support/paths.js';
import { newTown, yearTown } from './support/townFixtures.js';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

(globalThis as { React?: typeof React }).React = React;

const { Town } = await import('../web/src/town/TownPage.js');
const { homesOf, planOf } = await import('../web/src/town/plan.js');
const { cameraOn } = await import('../web/src/town/camera.js');
const { namesOn } = await import('../web/src/town/IslandView.js');
const { RefLinks } = await import('../web/src/components/refs.js');

const done = async () => ({ ok: true }) as const;
const actions = {
  pick: done,
  rename: done,
  dress: done,
  buy: done,
  toy: async () => ({ ok: true, toy: null }) as const,
  theme: done,
  roof: done,
};

const draw = (town: TownView, island: string | null = null, open: TownOpen | null = null): string => {
  const links = {
    refUrls: {},
    openGoal: () => undefined,
    hasGoal: () => true,
    openPr: () => undefined,
    hasPr: () => false,
  };
  const page = createElement(Town, { town, island, open, actions, setTown: () => undefined, stale: null });
  return renderToStaticMarkup(createElement(RefLinks, { ...links, children: page }));
};

const buttonsIn = (html: string): string[] =>
  [...html.matchAll(/<g[^>]*role="button"[^>]*><title>([^<]*)<\/title>/g)].map((match) => match[1] ?? '');

test('the map has a button for every island, named in text, and nothing on them can be pressed', () => {
  const town = yearTown();
  const html = draw(town);
  for (const island of town.islands) {
    assert.match(html, new RegExp(`<button[^>]*aria-label="${island.name}: [^"]+Go to this island"`));
    assert.ok(html.includes(`<b>${island.name}</b>`), `${island.name} has a name plate`);
  }
  assert.deepEqual(buttonsIn(html), []);
});

test('on an island every building, place and robot is a button that says what it is', () => {
  const town = yearTown();
  const html = draw(town, 'module:readers');
  const said = buttonsIn(html);
  const readers = town.islands.find((island) => island.id === 'module:readers');
  for (const building of readers?.buildings ?? [])
    assert.ok(
      said.some((each) => each.startsWith(`${building.title}: `)),
      `${building.title} can be pressed`,
    );
  for (const place of readers?.places ?? [])
    assert.ok(
      said.some((each) => each.startsWith(`${place.name}: `)),
      `${place.name} can be pressed`,
    );
  assert.ok(said.some((each) => each.startsWith('Hex, ') || /, (planner|builder|reviewer|tester)/.test(each)));
  assert.ok(html.includes('Back to the map'));
  assert.ok(!html.includes('data-island='), 'and the map’s own buttons are gone');
});

test('the square has the Town Hall, the Tailor and the toy machine, and an owned toy is only looked at', () => {
  const html = draw(yearTown(), 'square');
  const said = buttonsIn(html);
  for (const name of ['Town Hall: the postcards', 'Tailor', 'Toy machine']) assert.ok(said.includes(name), name);
  assert.ok(html.includes('<title>A rubber duck</title>'));
  assert.ok(!said.includes('A rubber duck'));
});

test('a town with one island opens on it, with no map to go back to', () => {
  const html = draw(newTown());
  assert.ok(buttonsIn(html).includes('Tailor'));
  assert.ok(!html.includes('Back to the map'));
  assert.ok(html.includes('No goal has finished yet.'));
  assert.equal(
    buttonsIn(html).filter((each) => /, (planner|builder|reviewer|tester|investigator)/.test(each)).length,
    6,
  );
});

test('an island the town does not have is the map', () => {
  assert.ok(draw(yearTown(), 'module:gone').includes('data-island="square"'));
});

test('a robot that is out keeps its place, and says what it is out on', () => {
  const town = yearTown();
  const homes = homesOf(town.islands, town.crew);
  assert.equal(homes.flat().length, town.crew.length, 'everyone lives somewhere, once');
  const out = town.crew.find((robot) => robot.out !== null);
  const at = town.islands[homes.findIndex((home) => home.some((robot) => robot.id === out?.id))];
  assert.ok(out && at);
  const said = buttonsIn(draw(town, at.id));
  assert.ok(said.includes(`${out.name}, ${out.trade}, out on #${String(out.out?.goal)}`));
});

test('picks are a quiet button, drawn only where there is one', () => {
  assert.ok(draw(yearTown()).includes('3 goals to pick for'));
  assert.ok(!draw(newTown()).includes('to pick for'));
});

test('a title is always text, never markup', () => {
  const town = newTown();
  const [square] = town.islands;
  assert.ok(square);
  square.name = '<img src=x>';
  const robot = town.crew[0];
  assert.ok(robot);
  robot.name = '<script>alert(1)</script>';
  const html = draw(town);
  assert.ok(!html.includes('<img') && !html.includes('<script'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('no two names are drawn over each other, however crowded the island', () => {
  const town = yearTown();
  const [square] = town.islands;
  assert.ok(square);
  square.buildings = town.islands.flatMap((island) => island.buildings);
  town.islands = [square];
  const plan = planOf(town, false);
  const [only] = plan.islands;
  assert.ok(only);
  const names = namesOn(only, cameraOn(plan, only, { width: 1400, height: 730 }, false));
  assert.ok(names.length > 5);
  for (const [i, one] of names.entries())
    for (const other of names.slice(i + 1))
      assert.ok(Math.abs(one.x - other.x) * 2 > one.width + other.width || Math.abs(one.y - other.y) > 18);
});

test('on a phone the islands stack in one column no wider than the screen', () => {
  const plan = planOf(yearTown(), true);
  const camera = cameraOn(plan, null, { width: 350, height: 600 }, true);
  assert.equal(Math.round(camera.width), 350);
  const [first, ...rest] = plan.map.islands;
  assert.ok(first);
  let above = first;
  for (const island of rest) {
    assert.equal(island.x, above.x);
    assert.ok(island.y - island.ry > above.y + above.ry);
    above = island;
  }
});

test('where the town is, and what is open over it, is kept in the address bar', () => {
  const opens: TownOpen[] = [
    'robot:3',
    'feature:112',
    'place:module:web app:garden',
    'tailor',
    'toys',
    'themes',
    'cards',
    'card:2001',
    'pick:410',
  ];
  for (const townOpen of opens) {
    const place = { ...NOWHERE, tab: 'town' as const, townIsland: 'module:web app', townOpen };
    assert.deepEqual(readPlace(placeQuery(place)), place);
  }
  assert.deepEqual(readOpen('place:module:web app:garden'), {
    kind: 'place',
    island: 'module:web app',
    thing: 'garden',
  });
  for (const nonsense of ['robot:x', 'robot:0', 'place:garden', 'pets', '']) assert.equal(parseOpen(nonsense), null);
});

test('Drawn is the one place the cockpit puts markup on the page', () => {
  const inside = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? inside(join(dir, entry.name)) : [join(dir, entry.name)],
    );
  const raw = inside(repoPath('web/src')).filter((path) =>
    readFileSync(path, 'utf8').includes('dangerouslySetInnerHTML'),
  );
  assert.deepEqual(raw, [repoPath('web/src/town/Drawn.tsx')]);
});

test('only a few robots move at a time, in turn, and the big drawing never does', () => {
  const town = yearTown();
  const actors = planOf(town, false).islands.flatMap((each) => actorsOn(each, town.cards, town.goals));
  assert.ok(actors.length > 2);
  const seen = new Set<string>();
  for (let turn = 0; turn < actors.length; turn++) {
    const acting = actingOn(turn, actors, 2);
    assert.equal(new Set(acting.map((actor) => actor.key)).size, 2);
    for (const actor of acting) seen.add(actor.key);
  }
  assert.ok(seen.size > 2, 'not the same two every time');
  assert.deepEqual(actingOn(4, [], 3), []);
  const away = town.crew.filter((robot) => robot.out !== null).map((robot) => `/r${robot.id}`);
  assert.ok(!actors.some((actor) => away.some((key) => actor.key.endsWith(key))));
  assert.doesNotMatch(readFileSync('web/src/town/town.css', 'utf8'), /infinite/);
});
