import { noise, type Point } from './art/rig.js';
import { QUAYS } from './mapLayout.js';

export { bendsOf, landings, mapLayout, type Landing, type MapIsland, type MapLayout } from './mapLayout.js';

// → docs/spec/robot-town.md#where-things-stand

/** Somewhere to stand, from the middle of the island. Draw spots in order of `y`, smallest first. */
export interface Spot {
  x: number;
  y: number;
  scale: number;
}

export interface IslandShape {
  seed: number;
  rx: number;
  ry: number;
}

export interface IslandLayout {
  /** Oldest first, which are the smallest and furthest back. */
  buildings: Spot[];
  things: Spot[];
  crew: Spot[];
  keeper: Spot;
  /** Only on the Town Square. */
  fixed?: { hall: Spot; tailor: Spot; machine: Spot };
}

const COAST_POINTS = 11;

const coastReach = (seed: number, i: number): number => 0.88 + noise(seed * 17.31 + (i % COAST_POINTS)) * 0.26;

/** The coast of an island around (0, 0); `out` moves the whole line in or out. */
export const coast = ({ seed, rx, ry }: IslandShape, out = 1): Point[] =>
  Array.from({ length: COAST_POINTS }, (_, i) => {
    const angle = (i / COAST_POINTS) * Math.PI * 2;
    const reach = coastReach(seed, i) * out;
    return [Math.cos(angle) * rx * reach, Math.sin(angle) * ry * reach];
  });

/** How far out a point is: 0 in the middle, 1 on the coast, more in the sea. */
export const shoreward = ({ seed, rx, ry }: IslandShape, x: number, y: number): number => {
  const [u, v] = [x / rx, y / ry];
  const turn = ((Math.atan2(v, u) / (Math.PI * 2) + 1) % 1) * COAST_POINTS;
  const from = Math.floor(turn);
  const reach = coastReach(seed, from) + (coastReach(seed, from + 1) - coastReach(seed, from)) * (turn - from);
  return Math.hypot(u, v) / reach;
};

/** A spot and the ground it keeps to itself: `a` to each side, `b` in front and behind, `tall` above. */
interface Taken extends Spot {
  a: number;
  b: number;
  tall: number;
  berth?: Berth;
  boxy?: boolean;
}

interface Berth {
  a: number;
  b: number;
}

interface Kind {
  berth?: Berth;
  /** Two of these keep their corners apart too. */
  boxy?: boolean;
  a: number;
  b: number;
  tall: number;
  scale: number;
  least: number;
}

const BUILDING: Kind = { a: 76, b: 74, tall: 300, scale: 0.82, least: 0.24 };
const THING: Kind = { a: 92, b: 44, tall: 60, scale: 0.8, least: 0.28 };
/** As wide and as tall as the biggest of them, so that on the square none covers the hall, the Tailor or the machine. */
const SQUARE_THING: Kind = { a: 113, b: 80, tall: 160, scale: 0.7, least: 0.2, boxy: true };
/** `berth` is what a robot keeps clear of other robots: its whole box, so that two never touch. */
const ROBOT = { berth: { a: 92, b: 100 }, tall: 204 };
const CREW: Kind = { ...ROBOT, a: 46, b: 58, scale: 0.54, least: 0.24 };
const KEEPER: Kind = { ...ROBOT, a: 48, b: 46, scale: 0.66, least: 0.5 };

const take = (kind: Kind, x: number, y: number, scale: number): Taken => ({
  x,
  y,
  scale,
  a: kind.a * scale,
  b: kind.b * scale,
  tall: kind.tall * scale,
  ...(kind.boxy && { boxy: true }),
  ...(kind.berth && { berth: { a: kind.berth.a * scale, b: kind.berth.b * scale } }),
});

const spotOf = ({ x, y, scale }: Taken): Spot => ({
  x: Math.round(x * 10) / 10,
  y: Math.round(y * 10) / 10,
  scale: Math.round(scale * 1000) / 1000,
});

/** 1 is just touching. */
const gap = (one: Taken, other: Taken): number => {
  const robots = one.berth !== undefined && other.berth !== undefined;
  const p = robots ? (one.berth ?? one) : one;
  const q = robots ? (other.berth ?? other) : other;
  const [across, down] = [(one.x - other.x) / (p.a + q.a), (one.y - other.y) / (p.b + q.b)];
  if (one.boxy && other.boxy) return Math.max(Math.abs(across), Math.abs(down));
  return Math.sqrt(across * across + down * down);
};

const room = (one: Taken, others: readonly Taken[]): number =>
  others.reduce((least, other) => (other === one ? least : Math.min(least, gap(one, other))), 9);

const hides = (front: Taken, back: Taken): boolean =>
  front.y > back.y && front.y - back.y < front.tall * 0.9 && Math.abs(front.x - back.x) < front.a * 0.8 + back.a * 0.5;

/** Neither in front of it nor tall enough to reach it. */
const leavesClear = (back: Taken, spot: Taken): boolean =>
  spot.y < back.y - 1 || spot.y - spot.tall > back.y + 1 || Math.abs(spot.x - back.x) > back.a + spot.a + 1;

const standsOnLand = (land: IslandShape, spot: Taken): boolean =>
  [-0.8, 0, 0.8].every((side) => shoreward(land, spot.x + spot.a * side, spot.y) < 0.95) &&
  shoreward(land, spot.x, spot.y + 8) < 0.95;

const radicalInverse = (index: number, base: number): number => {
  let [result, fraction, rest] = [0, 1 / base, index];
  while (rest > 0) {
    result += (rest % base) * fraction;
    rest = Math.floor(rest / base);
    fraction /= base;
  }
  return result;
};

interface Wish {
  kind: Kind;
  count: number;
  /** How much a spot is wanted, with `u` and `v` from -1 to 1 across and down the island. */
  like: (u: number, v: number, i: number) => number;
  allowed: (spot: Taken, u: number, v: number) => boolean;
  size?: (i: number) => number;
  /** How many different tries to make at each size. */
  goes?: number;
}

const TRIES = 260;

const bestSpot = (
  land: IslandShape,
  wish: Wish,
  taken: readonly Taken[],
  i: number,
  scale: number,
  go: number,
): Taken | null => {
  let [best, bestScore]: [Taken | null, number] = [null, -Infinity];
  for (let t = 1; t <= TRIES; t++) {
    const u = radicalInverse(t + (i + go * 9) * 31 + (land.seed % 97), 2) * 2.2 - 1.1;
    const v = radicalInverse(t + (i + go * 9) * 31 + (land.seed % 89), 3) * 2.2 - 1.1;
    const spot = take(wish.kind, u * land.rx, v * land.ry, scale * (wish.size?.(i) ?? 1));
    if (!standsOnLand(land, spot) || !wish.allowed(spot, u, v)) continue;
    const space = room(spot, taken);
    if (space < 1) continue;
    const score = Math.min(space, 1.7) * 0.5 + wish.like(u, v, i);
    if (score > bestScore) [best, bestScore] = [spot, score];
  }
  return best;
};

/** One at a time, each in the best place left, and all of them smaller when they do not fit. May come back short. */
const fit = (land: IslandShape, wish: Wish, taken: readonly Taken[]): Taken[] => {
  let found: Taken[] = [];
  for (let { scale } = wish.kind; scale >= wish.kind.least; scale *= 0.94) {
    for (let go = 0; go < (wish.goes ?? 1); go++) {
      found = [];
      for (let i = 0; i < wish.count; i++) {
        const spot = bestSpot(land, wish, [...taken, ...found], i, scale, go);
        if (!spot) break;
        found.push(spot);
      }
      if (found.length === wish.count) return found;
    }
  }
  return found;
};

const settle = (land: IslandShape, wish: Wish, taken: readonly Taken[]): Taken[] => {
  const found = fit(land, wish, taken);
  return [...found, ...squeezeIn(land, wish.kind, wish.count - found.length)];
};

/** Robots get a little smaller first, and only then stand closer together. */
const settleCrew = (land: IslandShape, wish: Wish, taken: readonly Taken[]): Taken[] => {
  const { kind } = wish;
  const standing = (close: number): Kind => ({
    ...kind,
    berth: { a: ROBOT.berth.a * close, b: ROBOT.berth.b * close },
  });
  for (const close of [1, 0.88, 0.76, 0.64, 0.52]) {
    const least = kind.scale * 0.66;
    const found = fit(land, { ...wish, goes: 3, kind: { ...standing(close), least } }, taken);
    if (found.length === wish.count) return found;
  }
  return settle(land, { ...wish, kind: standing(0.5) }, taken);
};

const squeezeIn = (land: IslandShape, kind: Kind, count: number): Taken[] =>
  Array.from({ length: count }, (_, i) => {
    const out = 0.72 * Math.sqrt((i + 0.5) / count);
    const angle = i * 2.39996 + land.seed;
    return take(kind, Math.cos(angle) * out * land.rx, Math.sin(angle) * out * land.ry, kind.least);
  });

const rowsFor = (count: number): number => (count <= 8 ? 1 : count <= 14 ? 2 : count <= 22 ? 3 : 4);

/** Loose arcs from the back of the island forward; each `go` is a different try at them. */
const arcs = (land: IslandShape, count: number, scale: number, go: number): Taken[] => {
  const rows = rowsFor(count);
  const found: Taken[] = [];
  for (let row = 0; row < rows; row++) {
    const first = Math.round((count * row) / rows);
    const inRow = Math.round((count * (row + 1)) / rows) - first;
    const spread = inRow < 4 ? 0.3 + inRow * 0.09 : 0.8;
    const stagger = rows === 1 ? 0.1 + inRow * 0.045 : 0.13;
    const shifted = row % 2 ? 0.5 : 0;
    for (let j = 0; j < inRow; j++) {
      const i = first + j;
      const loose = (salt: number): number => noise(land.seed * 3.7 + i * 7.1 + salt + go * 53.9) - 0.5;
      const across = inRow === 1 ? loose(1) * 0.9 : ((j + shifted) / (inRow - 1 + (rows > 1 ? 0.5 : 0))) * 2 - 1;
      const u = (across + (loose(2) * 0.7) / inRow) * spread;
      const v =
        -0.7 +
        row * (rows > 3 ? 0.25 : 0.29) +
        across * across * (0.5 - row * 0.12) +
        (j % 2) * stagger +
        loose(3) * 0.1;
      const size = rows === 1 ? 1 + loose(4) * 0.12 : 0.84 + (0.26 * i) / count;
      found.push(take(BUILDING, u * land.rx, v * land.ry, scale * size));
    }
  }
  return found;
};

/** Many buildings are each a little smaller, so that the front of the island stays free. */
const crowding = (count: number): number => Math.min(1, (8 / Math.max(1, count)) ** 0.52);

const nudgeApart = (land: IslandShape, spots: Taken[], quays: readonly Taken[]): void => {
  for (const one of spots) {
    if (!quays.every((quay) => isOpen(quay, one))) {
      one.x *= 0.97;
      one.y -= land.ry * 0.02;
    }
    for (const other of spots) {
      const near = other === one ? 9 : gap(one, other);
      if (near >= 1.03) continue;
      const side = one.x === other.x ? (one.scale > other.scale ? 1 : -1) : Math.sign(one.x - other.x);
      const push = (1.03 - near) * 0.5;
      one.x += side * push * one.a;
      one.y += Math.sign(one.y - other.y) * push * one.b * 0.6;
    }
    for (let i = 0; i < 20 && !standsOnLand(land, one); i++) {
      one.x *= 0.975;
      one.y *= 0.975;
    }
  }
};

const GOES = 8;

const inArcs = (land: IslandShape, count: number, quays: readonly Taken[]): Taken[] => {
  let spots: Taken[] = [];
  for (let scale = BUILDING.scale * crowding(count); scale >= BUILDING.least; scale *= 0.94) {
    const stands = (spot: Taken): boolean =>
      standsOnLand(land, spot) && room(spot, spots) >= 0.97 && quays.every((quay) => isOpen(quay, spot));
    for (let go = 0; go < GOES; go++) {
      spots = arcs(land, count, scale, go);
      for (let i = 0; i < 80; i++) nudgeApart(land, spots, quays);
      if (spots.every(stands)) return spots;
    }
  }
  return spots;
};

const quaysOf = ({ rx, ry }: IslandShape): Taken[] =>
  QUAYS.map(([u, v]) => ({ x: u * rx, y: v * ry, scale: 1, a: 24, b: 16, tall: 30 }));

/** A building neither on a landing nor in front of it. */
const isOpen = (quay: Taken, building: Taken): boolean => gap(quay, building) >= 1 && !hides(building, quay);

const squareFixtures = (land: IslandShape): { hall: Taken; tailor: Taken; machine: Taken } => ({
  hall: { x: 0, y: -land.ry * 0.16, scale: 0.68, a: 134, b: 50, tall: 230 },
  tailor: { x: -land.rx * 0.5, y: land.ry * 0.3, scale: 0.52, a: 64, b: 36, tall: 96 },
  machine: { x: land.rx * 0.54, y: land.ry * 0.28, scale: 0.54, a: 39, b: 34, tall: 131 },
});

const aroundTheSquare = (land: IslandShape, count: number, fixed: readonly Taken[], quays: readonly Taken[]): Taken[] =>
  settle(
    land,
    {
      kind: { ...BUILDING, scale: BUILDING.scale * crowding(count * 1.5) },
      count,
      size: (i) => 0.84 + (0.26 * i) / Math.max(1, count),
      like: (u, v, i) => -Math.abs(v + 0.62 - (1.1 * i) / Math.max(8, count)) + Math.abs(u) * 0.2,
      allowed: (spot, u, v) =>
        (v < 0 || (Math.abs(u) > 0.58 && v < 0.5)) &&
        !fixed.some((other) => hides(other, spot) || hides(spot, other)) &&
        quays.every((quay) => isOpen(quay, spot)),
    },
    fixed,
  );

/** On the square they go along the front edge while they fit there, and up the sides once they do not. */
const settleThings = (
  island: IslandShape & { square: boolean; things: number },
  fixed: readonly Taken[],
  inSight: (spot: Taken) => boolean,
  taken: readonly Taken[],
): Taken[] => {
  const wish: Wish = {
    kind: THING,
    count: island.things,
    like: (u, v) => v * 0.35 + Math.abs(u) * 0.3,
    allowed: (spot, u, v) => (v > -0.05 || Math.abs(u) > 0.6) && inSight(spot),
  };
  if (!island.square) return settle(island, wish, taken);
  const clear = (spot: Taken): boolean => inSight(spot) && fixed.every((each) => leavesClear(each, spot));
  const front = fit(
    island,
    { ...wish, goes: 3, kind: { ...SQUARE_THING, least: 0.42 }, allowed: (spot, _, v) => v > 0 && clear(spot) },
    taken,
  );
  if (front.length === wish.count) return front;
  const allowed: Wish['allowed'] = (spot, u, v) => (v > -0.05 || Math.abs(u) > 0.4) && clear(spot);
  return settle(island, { ...wish, goes: 3, kind: SQUARE_THING, allowed }, taken);
};

/** Where everything on one island stands. */
export const islandLayout = (
  island: IslandShape & { square: boolean; buildings: number; things: number; crew: number },
): IslandLayout => {
  const quays = quaysOf(island);
  const fixtures = island.square ? squareFixtures(island) : null;
  const fixed = fixtures ? [fixtures.hall, fixtures.tailor, fixtures.machine] : [];
  const buildings = island.square
    ? aroundTheSquare(island, island.buildings, fixed, quays)
    : inArcs(island, island.buildings, quays);
  const tall = [...fixed, ...buildings];
  const inSight = (spot: Taken): boolean => !tall.some((other) => hides(other, spot));
  const front = (u: number, v: number): number =>
    -Math.abs(u - (noise(island.seed + 5) - 0.5) * 0.3) - Math.abs(v - 0.55);
  const [keeper = take(KEEPER, 0, island.ry * 0.6, KEEPER.scale)] = settle(
    island,
    { kind: KEEPER, count: 1, like: front, allowed: (_, __, v) => v > 0 },
    [...tall, ...quays],
  );
  const things = settleThings(island, fixed, inSight, [...tall, ...quays, keeper]);
  const crew = settleCrew(
    island,
    {
      kind: { ...CREW, scale: CREW.scale * Math.max(0.72, crowding(island.buildings)) },
      count: island.crew,
      like: (_, v) => v * (v < 0 ? 0.6 : 0.15),
      allowed: inSight,
    },
    [...tall, ...quays, keeper, ...things],
  );
  return {
    buildings: buildings.map(spotOf),
    things: things.map(spotOf),
    crew: crew.map(spotOf),
    keeper: spotOf(keeper),
    ...(fixtures && {
      fixed: { hall: spotOf(fixtures.hall), tailor: spotOf(fixtures.tailor), machine: spotOf(fixtures.machine) },
    }),
  };
};
