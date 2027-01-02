import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OUTFITS, TOY_SETS } from '../src/town/catalogue.js';
import type { OutfitId, ToyId, Trade } from '../src/types.js';
import { HAT_BOX, hatArt, headArt, robotArt } from '../web/src/town/art/crew.js';
import { curve, mix, noise, scatter } from '../web/src/town/art/rig.js';
import { tailorArt, townHallArt, toyMachineArt } from '../web/src/town/art/square.js';
import { toyArt } from '../web/src/town/art/toys.js';
import type { Pose, Standing } from '../web/src/town/art/types.js';

const TRADES: readonly Trade[] = ['planner', 'builder', 'reviewer', 'tester', 'investigator'];
const POSES: readonly Pose[] = ['stand', 'walk', 'cheer', 'sleep', 'work'];
const OUTFIT_IDS = Object.keys(OUTFITS) as OutfitId[];
const TOY_IDS = TOY_SETS.flatMap((set) => Object.keys(set.toys)) as ToyId[];

/** Every tag closed in order, every attribute quoted and named once, and no value that failed to work out. */
function assertDraws(art: string, what: string): void {
  assert.ok(art.length > 0, `${what} is empty`);
  assert.doesNotMatch(art, /undefined|NaN|Infinity|null|\[object/, what);
  assert.doesNotMatch(art, /\sid="/, `${what} names an id, which collides when it is drawn twice`);
  const open: string[] = [];
  const rest = art.replace(
    /<(\/?)([a-z][a-zA-Z]*)((?:\s+[a-zA-Z-]+="[^"<]*")*)\s*(\/?)>/g,
    (_, end, name, attrs, self) => {
      const names = [...String(attrs).matchAll(/([a-zA-Z-]+)="/g)].map((match) => match[1]);
      assert.equal(
        new Set(names).size,
        names.length,
        `${what} repeats an attribute on <${String(name)}${String(attrs)}>`,
      );
      if (end === '/') assert.equal(open.pop(), name, `${what} closes the wrong tag`);
      else if (self !== '/') open.push(String(name));
      return '';
    },
  );
  assert.deepEqual(open, [], `${what} leaves a tag open`);
  assert.doesNotMatch(rest, /[<>&]/, `${what} is not valid XML`);
}

function assertStands(draw: () => Standing, what: string): void {
  const standing = draw();
  assertDraws(standing.art, what);
  assert.ok(standing.width > 0 && standing.height > 0, `${what} has no size`);
  assert.deepEqual(draw(), standing, `${what} is not the same twice`);
}

test('every outfit draws in every pose, for every trade', () => {
  for (const outfit of OUTFIT_IDS) {
    for (const trade of TRADES)
      for (const pose of POSES) assertStands(() => robotArt({ trade, outfit }, pose), `${trade} ${outfit} ${pose}`);
    assertStands(() => headArt({ trade: OUTFITS[outfit].trade, outfit }), `${outfit} head`);
    assertDraws(hatArt(outfit), `${outfit} hat`);
  }
  assert.equal(new Set(OUTFIT_IDS.map(hatArt)).size, OUTFIT_IDS.length);
  assert.ok(HAT_BOX.width > 80 && HAT_BOX.height > 62);
});

test('the tool says the trade, whatever it wears and whatever it is doing', () => {
  for (const trade of TRADES)
    for (const outfit of OUTFIT_IDS)
      for (const pose of POSES) {
        const tools = [...robotArt({ trade, outfit }, pose).art.matchAll(/data-tool="([a-z]+)"/g)].map((m) => m[1]);
        assert.deepEqual(tools, [trade], `${trade} ${outfit} ${pose}`);
      }
});

test('a keeper wears the captain’s hat over any outfit, and carries nothing', () => {
  for (const pose of POSES) {
    const one = robotArt({ trade: 'planner', outfit: 'artist' }, pose, { captain: true });
    assertStands(() => one, `captain ${pose}`);
    assert.doesNotMatch(one.art, /data-tool/);
    assert.deepEqual(robotArt({ trade: 'tester', outfit: 'judge' }, pose, { captain: true }), one);
  }
});

test('flipping turns a robot round and changes nothing else', () => {
  const who = { trade: 'builder', outfit: 'miner' } as const;
  const plain = robotArt(who, 'stand');
  const flipped = robotArt(who, 'stand', { flip: true });
  assert.notEqual(flipped.art, plain.art);
  assert.ok(flipped.art.includes(plain.art));
  assert.equal(flipped.width, plain.width);
});

test('every toy draws, and no two are the same', () => {
  assert.equal(TOY_IDS.length, 40);
  for (const id of TOY_IDS) assertStands(() => toyArt(id), id);
  assert.equal(new Set(TOY_IDS.map((id) => toyArt(id).art)).size, TOY_IDS.length);
});

test('the Town Hall grows, and its board is inside it', () => {
  const halls = [0, 20, 200].map(townHallArt);
  halls.forEach((hall, i) => {
    assertDraws(hall.art, `hall ${String(i)}`);
    assert.ok(Math.abs(hall.board.x) < hall.width / 2);
    assert.ok(hall.board.x + hall.board.width < hall.width / 2);
    assert.ok(-hall.board.y < hall.height && hall.board.y + hall.board.height < 0);
  });
  assert.deepEqual(
    halls.map((hall) => hall.height).sort((a, b) => a - b),
    halls.map((hall) => hall.height),
  );
  assert.equal(new Set(halls.map((hall) => hall.art)).size, 3);
});

test('the Tailor and the toy machine draw, and the handle turns', () => {
  assertStands(tailorArt, 'tailor');
  assertStands(() => toyMachineArt(), 'machine');
  assertStands(() => toyMachineArt({ crank: true }), 'machine, cranked');
  assert.notEqual(toyMachineArt({ crank: true }).art, toyMachineArt().art);
});

test('every motion class a drawing uses is one the stylesheet moves', () => {
  const css = readFileSync('web/src/town/art/motion.css', 'utf8');
  const art = [
    ...TRADES.flatMap((trade) => POSES.map((pose) => robotArt({ trade, outfit: 'judge' }, pose).art)),
    robotArt({ trade: 'planner', outfit: 'judge' }, 'stand', { captain: true }).art,
    ...TOY_IDS.map((id) => toyArt(id).art),
    townHallArt(200).art,
    toyMachineArt({ crank: true }).art,
  ].join('');
  const used = new Set([...art.matchAll(/class="([^"]+)"/g)].flatMap((match) => String(match[1]).split(' ')));
  assert.ok(used.size > 5);
  for (const name of used) assert.match(css, new RegExp(`\\.${name}[ ,]`), name);
});

test('the shared helpers give the same answer every time', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mix(mix('#ff0000', '#00ff00', 0), '#0000ff', 1), '#0000ff');
  for (let seed = 0; seed < 200; seed++) {
    assert.equal(noise(seed), noise(seed));
    assert.ok(noise(seed) >= 0 && noise(seed) < 1);
  }
  assert.match(
    curve(
      [
        [0, 0],
        [10, 5],
        [20, 0],
      ],
      true,
    ),
    /^M0 0( C[-\d. ]+){3}Z$/,
  );
  const spread = scatter(5, { x: 0, y: 0, rx: 10, ry: 5 }, 3, (x, y, i) => `${String(i)}:${String(x)},${String(y)}`);
  assert.equal(spread.length, 5);
  assert.deepEqual(
    spread.map(({ art }) => Number(art.split(':')[0])),
    [0, 1, 2, 3, 4],
  );
});
