import { test } from 'node:test';
import assert from 'node:assert/strict';
import { robotArt } from '../web/src/town/art/crew.js';
import { thingArt } from '../web/src/town/art/places.js';
import { tailorArt, townHallArt, toyMachineArt } from '../web/src/town/art/square.js';
import { islandLayout, landings, mapLayout, shoreward, type MapIsland, type Spot } from '../web/src/town/layout.js';

const sizes = (modules: number, goals: (i: number) => number, buildings = 3): Parameters<typeof mapLayout>[0] => [
  { id: 'square', goals: goals(99), buildings: 0 },
  ...Array.from({ length: modules }, (_, i) => ({ id: `module:${i}`, goals: goals(i), buildings })),
];

/** The beach and shallows all round, and a giant's head below. */
const covers = (island: MapIsland, x: number, y: number): boolean => {
  const inWater = Math.hypot((x - island.x) / (island.rx * 1.16), (y - island.y) / (island.ry * 1.16)) < 1;
  const inHead =
    Math.abs(x - island.x) < island.rx * 0.76 && y > island.y && y < island.y + island.ry + island.rx * 0.5;
  return inWater || inHead;
};

const outline = (island: MapIsland): [number, number][] => {
  const round = Array.from({ length: 48 }, (_, i): [number, number] => {
    const angle = (i / 48) * Math.PI * 2;
    return [island.x + Math.cos(angle) * island.rx * 1.16, island.y + Math.sin(angle) * island.ry * 1.16];
  });
  const head = Array.from({ length: 9 }, (_, i): [number, number][] => {
    const chin = island.ry + island.rx * 0.5;
    return [
      [island.x + (i / 4 - 1) * island.rx * 0.76, island.y + chin],
      [island.x - island.rx * 0.76, island.y + (i / 8) * chin],
      [island.x + island.rx * 0.76, island.y + (i / 8) * chin],
    ];
  });
  return [...round, ...head.flat()];
};

test('no two islands on the map overlap, whatever their size', () => {
  const growths: ((i: number) => number)[] = [() => 0, () => 5000, (i) => (i * 37) % 90, (i) => (i % 2 ? 400 : 1)];
  for (let modules = 0; modules <= 24; modules++) {
    for (const goals of growths) {
      const { width, height, islands } = mapLayout(sizes(modules, goals, 30));
      assert.equal(islands.length, modules + 1);
      for (const island of islands) {
        for (const [x, y] of outline(island)) {
          assert.ok(x > 0 && x < width && y > 0 && y < height, `${island.id} is off the map`);
          const hit = islands.find((other) => other !== island && covers(other, x, y));
          assert.equal(hit, undefined, `${island.id} overlaps ${hit?.id ?? ''} with ${modules} modules`);
        }
      }
    }
  }
});

test('islands never line up in rows or columns', () => {
  const { islands } = mapLayout(sizes(12, () => 20));
  for (const one of islands) {
    for (const other of islands) {
      if (one === other) continue;
      assert.ok(Math.abs(one.x - other.x) > 4 || Math.abs(one.y - other.y) > 4);
      assert.ok(islands.filter((each) => Math.abs(each.y - one.y) < 20).length <= 2);
    }
  }
});

const fromSquare = (islands: readonly MapIsland[]): Map<string, string> => {
  const square = islands[0];
  assert.ok(square);
  return new Map(
    islands.map((each) => [each.id, `${(each.x - square.x).toFixed(3)} ${(each.y - square.y).toFixed(3)}`]),
  );
};

test('an island keeps its place when one grows or another is added', () => {
  const before = fromSquare(mapLayout(sizes(5, () => 10)).islands);
  const grown = fromSquare(mapLayout(sizes(5, (i) => (i === 2 ? 300 : 10))).islands);
  const added = fromSquare(mapLayout(sizes(6, () => 10)).islands);
  for (const [id, at] of before) {
    assert.equal(grown.get(id), at);
    assert.equal(added.get(id), at);
  }
});

test('every island can be reached from the square', () => {
  const { bridges } = mapLayout(sizes(14, () => 10));
  const reached = new Set(['square']);
  for (const [from, to] of bridges) {
    assert.ok(reached.has(from), `${to} is joined to ${from}, which nothing reaches`);
    reached.add(to);
  }
  assert.equal(reached.size, 15);
});

test('every goal moves the coast out, by less and less', () => {
  const reach = [0, 1, 2, 10, 11, 100, 101].map(
    (goals) => mapLayout([{ id: 'm', goals, buildings: 2 }]).islands[0]?.rx ?? 0,
  );
  const [none = 0, one = 0, two = 0, ten = 0, eleven = 0, hundred = 0, more = 0] = reach;
  assert.ok(one > none && two > one && eleven > ten && more > hundred);
  assert.ok(one - none > eleven - ten && eleven - ten > more - hundred);
});

const everyIsland = (
  run: (layout: ReturnType<typeof islandLayout>, land: Parameters<typeof islandLayout>[0]) => void,
): void => {
  for (const square of [false, true]) {
    for (const buildings of [0, 1, 6, 12, 30]) {
      for (const things of [0, 3, 20]) {
        for (const seed of [1, 8, 37, 96]) {
          const at = mapLayout([{ id: square ? 'square' : 'm', goals: buildings * 3 + things, buildings }]).islands[0];
          assert.ok(at);
          const land = { seed, rx: at.rx, ry: at.ry, square, buildings, things, crew: 6 };
          run(islandLayout(land), land);
        }
      }
    }
  }
};

test('everything stands on the land, and there is a place for each', () => {
  everyIsland((layout, land) => {
    assert.equal(layout.buildings.length, land.buildings);
    assert.equal(layout.things.length, land.things);
    assert.equal(layout.crew.length, land.crew);
    assert.equal(layout.fixed !== undefined, land.square);
    const all = [
      ...layout.buildings,
      ...layout.things,
      ...layout.crew,
      layout.keeper,
      ...Object.values(layout.fixed ?? {}),
    ];
    for (const { x, y, scale } of all) {
      assert.ok([x, y, scale].every(Number.isFinite) && scale > 0);
      assert.ok(shoreward(land, x, y) < 1, `(${x}, ${y}) is in the sea`);
    }
  });
});

const closest = (spots: readonly Spot[], width: number, depth: number): number => {
  let least = Infinity;
  spots.forEach((one, i) =>
    spots.slice(i + 1).forEach((other) => {
      const size = (one.scale + other.scale) / 2;
      least = Math.min(least, Math.hypot((one.x - other.x) / (width * size), (one.y - other.y) / (depth * size)));
    }),
  );
  return least;
};

test('nothing stands on top of its neighbour', () => {
  everyIsland(({ buildings, things, crew }, { square, buildings: count }) => {
    assert.ok(
      closest(buildings, 120, 90) > 0.85,
      `buildings are too close with ${count} on ${square ? 'the square' : 'a module'}`,
    );
    assert.ok(closest(things, 120, 50) > 0.85, `small things are too close with ${count} buildings`);
    assert.ok(closest(crew, 70, 60) > 0.85, `robots are too close with ${count} buildings`);
  });
});

test('older buildings are smaller and further back once there are many', () => {
  const { buildings } = islandLayout({ seed: 5, rx: 440, ry: 220, square: false, buildings: 30, things: 5, crew: 3 });
  const mean = (spots: readonly Spot[], of: (spot: Spot) => number): number =>
    spots.reduce((sum, spot) => sum + of(spot), 0) / spots.length;
  const [old, recent] = [buildings.slice(0, 10), buildings.slice(-10)];
  assert.ok(mean(old, (spot) => spot.y) < mean(recent, (spot) => spot.y) - 40);
  assert.ok(mean(old, (spot) => spot.scale) < mean(recent, (spot) => spot.scale));
});

test('the same island is laid out the same way every time', () => {
  const land = { seed: 12, rx: 380, ry: 190, square: false, buildings: 7, things: 9, crew: 4 };
  assert.deepEqual(islandLayout(land), islandLayout(land));
});

test('a bridge lands on open shore, with no building on it or in front of it', () => {
  const { islands, bridges } = mapLayout(sizes(14, (i) => (i * 13) % 70, 8));
  for (const [from, to] of bridges) {
    const [one, other] = [from, to].map((id) => islands.find((island) => island.id === id));
    assert.ok(one && other);
    const { start, end } = landings(one, other);
    for (const [island, { at }] of [
      [one, start],
      [other, end],
    ] as const) {
      for (const buildings of [1, 4, 8, 15, 30]) {
        for (const seed of [1, 8, 37, 96]) {
          const square = island.id === 'square';
          const land = { seed, rx: island.rx, ry: island.ry, square, buildings, things: 6, crew: 4 };
          const [x, y] = [at[0] - island.x, at[1] - island.y];
          assert.ok(shoreward(land, x, y) < 1, 'a bridge ends in the sea');
          const covered = islandLayout(land).buildings.some(
            (spot) =>
              Math.abs(spot.x - x) < 64 * spot.scale && spot.y > y - 20 * spot.scale && spot.y - y < 240 * spot.scale,
          );
          assert.ok(!covered, `a building covers the bridge on ${island.id} with ${buildings} buildings`);
        }
      }
    }
  }
});

test('the map keeps the shape of a screen while there are few modules', () => {
  for (let modules = 0; modules <= 6; modules++) {
    const { width, height } = mapLayout(sizes(modules, () => 25));
    assert.ok(width / height > 1.55 && width / height < 2, `${modules} modules make it ${width} by ${height}`);
  }
});

test('a module with up to eight buildings draws them large', () => {
  for (let buildings = 1; buildings <= 8; buildings++) {
    const at = mapLayout(sizes(1, () => buildings * 5, buildings)).islands[1];
    assert.ok(at);
    for (let seed = 1; seed <= 20; seed++) {
      const land = { seed, rx: at.rx, ry: at.ry, square: false, buildings, things: 5, crew: 3 };
      const least = Math.min(...islandLayout(land).buildings.map((spot) => spot.scale));
      assert.ok(least > 0.7, `${buildings} buildings shrink to ${least} with seed ${seed}`);
    }
  }
});

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const boxOf = ({ x, y, scale }: Spot, { width, height }: { width: number; height: number }): Box => ({
  left: x - (width / 2) * scale,
  right: x + (width / 2) * scale,
  top: y - height * scale,
  bottom: y,
});

const meet = (one: Box, other: Box): boolean =>
  one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;

test('nothing that grows on the square reaches the hall, the Tailor or the toy machine', () => {
  const playground = thingArt('playground', 12, 'seaside');
  const fountain = thingArt('fountain', 12, 'seaside');
  for (const goals of [0, 17, 60, 200]) {
    const at = mapLayout(sizes(4, () => goals)).islands[0];
    assert.ok(at);
    for (let things = 1; things <= 12; things++) {
      for (let seed = 1; seed <= 20; seed++) {
        const land = { seed, rx: at.rx, ry: at.ry, square: true, buildings: 0, things, crew: 4 };
        const layout = islandLayout(land);
        assert.ok(layout.fixed);
        const { hall, tailor, machine } = layout.fixed;
        const shops = [boxOf(hall, townHallArt(goals)), boxOf(tailor, tailorArt()), boxOf(machine, toyMachineArt())];
        for (const spot of layout.things) {
          const grown = boxOf(spot, playground);
          const inFront = shops.filter((shop) => grown.bottom > shop.bottom);
          assert.ok(
            !inFront.some((shop) => meet(grown, shop)),
            `a playground covers a shop, ${things} with seed ${seed}`,
          );
        }
        const [first, second] = layout.things;
        if (things === 2 && first && second) {
          assert.ok(!meet(boxOf(first, playground), boxOf(second, fountain)), `they run together with seed ${seed}`);
        }
      }
    }
  }
});

test('robots stand at least a robot apart', () => {
  const robot = robotArt({ trade: 'builder', outfit: 'miner' }, 'stand');
  for (let buildings = 0; buildings <= 6; buildings++) {
    const at = mapLayout(sizes(1, () => buildings * 6, buildings)).islands[1];
    assert.ok(at);
    for (let seed = 1; seed <= 30; seed++) {
      const land = { seed, rx: at.rx, ry: at.ry, square: false, buildings, things: 4, crew: 5 };
      const { crew, keeper } = islandLayout(land);
      const robots = [keeper, ...crew];
      robots.forEach((one, i) =>
        robots.slice(i + 1).forEach((other) => {
          const apart = Math.hypot(one.x - other.x, one.y - other.y);
          const width = (robot.width * (one.scale + other.scale)) / 2;
          assert.ok(apart >= width, `two touch among ${buildings} buildings with seed ${seed}`);
        }),
      );
      assert.ok(crew.every((spot) => spot.scale > 0.34));
    }
  }
});
