import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLACE_STEPS, PLACES, THEMES } from '../src/town/catalogue.js';
import type { KeeperMood } from '../src/wire.js';
import type { ThemeId, ThingKind } from '../src/types.js';
import { bridgeArt, islandArt } from '../web/src/town/art/ground.js';
import { thingArt } from '../web/src/town/art/places.js';
import { seaArt } from '../web/src/town/art/sea.js';
import { mapLayout } from '../web/src/town/layout.js';

const THEME_IDS = Object.keys(THEMES) as ThemeId[];
const PLACE_KINDS = Object.keys(PLACES) as ThingKind[];
const MARK_KINDS: ThingKind[] = [
  'postbox',
  'phonebox',
  'signpost',
  'bikes',
  'scarecrow',
  'lamppost',
  'noticeboard',
  'statue',
  'clock',
  'fountain',
];
const MOODS: (KeeperMood | null)[] = ['awake', 'asleep', 'asking', 'away', null];

/** Every tag closed in order, every attribute quoted once, and no number that went wrong. */
function assertDraws(art: string, what: string): void {
  assert.doesNotMatch(art, /undefined|NaN|Infinity|\[object/, what);
  const open: string[] = [];
  const rest = art.replace(
    /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z][\w:-]*="[^"<]*")*)\s*(\/?)>/g,
    (_, close: string, name: string, attrs: string, self: string) => {
      const names = [...attrs.matchAll(/([\w:-]+)="/g)].map((match) => match[1]);
      assert.equal(new Set(names).size, names.length, `${what}: <${name}> has an attribute twice: ${attrs}`);
      if (close) assert.equal(open.pop(), name, `${what}: </${name}> closes something else`);
      else if (!self) open.push(name);
      return '';
    },
  );
  assert.deepEqual(open, [], `${what}: left open`);
  assert.doesNotMatch(rest, /[<>]/, `${what}: markup that does not parse`);
}

test('every small thing draws in every theme at every step', () => {
  for (const theme of THEME_IDS) {
    for (const kind of [...PLACE_KINDS, ...MARK_KINDS]) {
      for (const count of [0, 1, 2, 3, 4, 5, 8, 12, 40]) {
        const { art, width, height } = thingArt(kind, count, theme);
        assertDraws(art, `${kind} ${count} in ${theme}`);
        assert.ok(
          width > 20 && width < 260 && height > 20 && height < 180,
          `${kind} ${count} is ${width} by ${height}`,
        );
      }
    }
  }
});

test('a place changes at every step in the catalogue', () => {
  for (const kind of PLACE_KINDS) {
    const looks = PLACE_STEPS.map((count) => thingArt(kind, count, 'seaside').art);
    assert.equal(new Set(looks).size, PLACE_STEPS.length, kind);
  }
});

test('every island draws in every theme and mood, with no ids to clash', () => {
  for (const theme of THEME_IDS) {
    for (const keeper of MOODS) {
      for (const seed of [1, 7, 40, 96]) {
        const { back, front, bounds } = islandArt({ seed, theme, rx: 380, ry: 190, square: keeper === null, keeper });
        assertDraws(back + front, `${theme} ${String(keeper)} ${seed}`);
        assert.doesNotMatch(back + front, / id="/);
        assert.ok(bounds.x < -380 && bounds.y < -190 && bounds.width > 760 && bounds.height > 380);
      }
    }
  }
});

test('a giant wears a different face for each mood, and none when nobody keeps it', () => {
  const faces = MOODS.map((keeper) => {
    const { back, front } = islandArt({ seed: 4, theme: 'giants', rx: 380, ry: 190, square: false, keeper });
    return back + front;
  });
  assert.equal(new Set(faces).size, MOODS.length);
});

test('two islands have different coasts', () => {
  const draw = (seed: number): string =>
    islandArt({ seed, theme: 'seaside', rx: 380, ry: 190, square: false, keeper: 'awake' }).back;
  assert.notEqual(draw(3), draw(4));
  assert.equal(draw(3), draw(3));
});

test('the sea and the bridges draw in every theme', () => {
  const { width, height, islands, bridges } = mapLayout(
    Array.from({ length: 13 }, (_, i) => ({ id: i === 0 ? 'square' : `module:${i}`, goals: i * 9, buildings: 2 })),
  );
  for (const theme of THEME_IDS) {
    assertDraws(seaArt(width, height, theme, islands), `sea in ${theme}`);
    assertDraws(seaArt(900, 560, theme), `small sea in ${theme}`);
    for (const [from, to] of bridges) {
      const [one, other] = [from, to].map((id) => islands.find((island) => island.id === id));
      assert.ok(one && other);
      assertDraws(bridgeArt(one, other, theme), `bridge ${from} to ${to} in ${theme}`);
    }
  }
});
