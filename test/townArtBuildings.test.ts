import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOF_WORDS } from '../src/town/catalogue.js';
import type { RoofId } from '../src/types.js';
import { buildingArt } from '../web/src/town/art/building.js';
import { roofArt, roofIcon } from '../web/src/town/art/roofs.js';
import type { BuildingLook, FloorLook, Standing } from '../web/src/town/art/types.js';

const ROOFS = Object.keys(ROOF_WORDS) as RoofId[];
const STYLES = ['walls', 'robots'] as const;
const LIGHTS = ['lit', 'dark', 'curtains'] as const;

const floor = (windows: number, light: FloorLook['light'] = 'lit', scaffold = false): FloorLook => ({
  windows,
  light,
  scaffold,
});

const look = (over: Partial<BuildingLook> = {}): BuildingLook => ({
  seed: 101,
  floors: [floor(2), floor(3)],
  roof: 'teacup',
  style: 'walls',
  ...over,
});

const count = (art: string, part: string): number => art.split(part).length - 1;

/** Every tag closes, every attribute is quoted and appears once, and no number went missing. */
const assertDrawable = (art: string, what: string): void => {
  assert.doesNotMatch(art, /undefined|NaN|Infinity|null|\bid=|<text/, what);
  const open: string[] = [];
  const rest = art.replace(/<(\/?)([a-z]+)((?:\s+[a-zA-Z-]+="[^"<&]*")*)\s*(\/?)>/gi, (_, close, tag, attrs, self) => {
    const names = [...String(attrs).matchAll(/([a-zA-Z-]+)="/g)].map((match) => match[1]);
    assert.equal(new Set(names).size, names.length, `${what}: an attribute is given twice in <${tag}${attrs}>`);
    if (close) assert.equal(open.pop(), tag, what);
    else if (!self) open.push(tag);
    return '';
  });
  assert.equal(rest, '', what);
  assert.deepEqual(open, [], what);
};

const assertStanding = (standing: Standing, what: string): void => {
  assertDrawable(standing.art, what);
  assert.ok(standing.width > 0 && standing.height > 0, what);
};

test('every roof draws on both kinds of building, and as an icon', () => {
  assert.equal(ROOFS.length, 40);
  for (const roof of ROOFS) {
    assertStanding(roofIcon(roof), `${roof} icon`);
    for (const style of STYLES) {
      const drawn = buildingArt(look({ roof, style }));
      assertStanding(drawn, `${roof} on ${style}`);
      assert.equal(count(drawn.art, `data-roof="${roof}"`), 1);
      assert.equal(count(drawn.art, 'data-crane'), 0);
    }
  }
  assert.equal(new Set(ROOFS.map((roof) => roofArt(roof, 120))).size, 40);
});

test('a floor has a window for each part, in the light it was given', () => {
  for (const style of STYLES)
    for (const windows of [1, 2, 3, 4, 5, 6, 7, 8])
      for (const light of LIGHTS) {
        const { art } = buildingArt(look({ style, floors: [floor(windows, light), floor(windows, light)] }));
        assert.equal(count(art, `data-window="${light}"`), windows * 2, `${windows} ${light} on ${style}`);
        assert.equal(count(art, 'data-window'), windows * 2);
      }
});

test('the same feature always looks the same, and features differ', () => {
  for (const style of STYLES) {
    assert.deepEqual(buildingArt(look({ style })), buildingArt(look({ style })));
    const seeds = Array.from({ length: 30 }, (_, i) => buildingArt(look({ style, seed: i + 1 })).art);
    assert.equal(new Set(seeds).size, 30);
    seeds.forEach((art, i) => assertDrawable(art, `seed ${i + 1} on ${style}`));
  }
});

test('an unfinished feature has a crane and no roof, and its goals to come are outlines without windows', () => {
  for (const style of STYLES) {
    const drawn = buildingArt(look({ style, roof: null, floors: [floor(4, 'planned'), floor(2)] }));
    assertStanding(drawn, style);
    assert.equal(count(drawn.art, 'data-crane'), 1);
    assert.equal(count(drawn.art, 'data-roof'), 0);
    assert.equal(count(drawn.art, 'data-planned'), 1);
    assert.equal(count(drawn.art, 'data-window'), 2);
  }
});

test('a feature with nothing built yet, or no goals yet, still draws', () => {
  for (const style of STYLES)
    for (const floors of [[], [floor(1, 'planned'), floor(1, 'planned')]]) {
      const drawn = buildingArt(look({ style, roof: null, floors }));
      assertStanding(drawn, style);
      assert.equal(count(drawn.art, 'data-crane'), 1);
      assert.equal(count(drawn.art, 'data-window'), 0);
    }
});

test('a reopened goal keeps its floor and its light, with scaffolding on it', () => {
  for (const style of STYLES) {
    const { art } = buildingArt(look({ style, floors: [floor(2), floor(3, 'dark', true)] }));
    assert.equal(count(art, 'data-scaffold'), 1);
    assert.equal(count(art, 'data-window="dark"'), 3);
  }
});

test('a tall building gets lower floors rather than taller', () => {
  for (const style of STYLES) {
    const height = (floors: number): number =>
      buildingArt(look({ style, floors: Array.from({ length: floors }, () => floor(2)) })).height;
    assert.ok(height(7) > height(3));
    assert.ok(height(12) <= height(7) + 20, `${style}: ${height(12)} against ${height(7)}`);
  }
});
