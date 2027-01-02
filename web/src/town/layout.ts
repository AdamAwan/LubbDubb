import { noise, type Point } from './art/rig.js';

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

interface IslandSize {
  id: string;
  goals: number;
  buildings: number;
}

export interface MapIsland {
  id: string;
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export interface MapLayout {
  width: number;
  height: number;
  islands: MapIsland[];
  bridges: [string, string][];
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

const SQUARE = 'square';
const COAST_POINTS = 11;

/** Where each module's island goes, from the middle of the Town Square, and which earlier one its bridge reaches. */
const SLOTS: readonly { x: number; y: number; to: number }[] = [
  { x: -790, y: -320, to: 0 },
  { x: 785, y: 330, to: 0 },
  { x: 890, y: -375, to: 0 },
  { x: -790, y: 380, to: 0 },
  { x: 50, y: -680, to: 1 },
  { x: -1590, y: -860, to: 1 },
  { x: -1685, y: -85, to: 1 },
  { x: 940, y: -1075, to: 5 },
  { x: -1730, y: 615, to: 4 },
  { x: 1720, y: 130, to: 2 },
  { x: -740, y: -1230, to: 5 },
  { x: 1780, y: -625, to: 3 },
];

/** Past those, loose rows below the map. */
const OVERFLOW = { across: 4, top: 1330, down: 800, joins: [9, 4, 2, 10] };

/** What the map shows past the land: shallows at each side, roofs above, and a name or a giant's head below. */
const EDGE = { side: 1.3, top: 290, bare: 130, bottom: 0.5, margin: 30 };
const SMALLEST_MAP = { width: 960, height: 600 };
const SHAPES = { least: 1.6, most: 1.95 };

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

const towards = (size: number, half: number): number => size / (size + half);

const islandSize = ({ id, goals, buildings }: IslandSize, alone: boolean): { rx: number; ry: number } => {
  const size = goals + buildings * 1.5;
  const square = id === SQUARE;
  const grown = square ? 70 * towards(size, 20) + (alone ? 100 * towards(size, 60) : 0) : 140 * towards(size, 10);
  const rx = Math.round((290 + grown) * 10) / 10;
  return { rx, ry: Math.round(rx * (square ? 5.4 : 5)) / 10 };
};

const slotAt = (i: number): { x: number; y: number; to: number } => {
  const slot = SLOTS[i];
  if (slot) return slot;
  const past = i - SLOTS.length;
  const [row, column] = [Math.floor(past / OVERFLOW.across), past % OVERFLOW.across];
  return {
    x: -1650 + column * 1090 + (row % 2) * 150 + noise(i) * 50,
    y: OVERFLOW.top + row * OVERFLOW.down + noise(i + 7) * 60,
    to: row === 0 ? (OVERFLOW.joins[column] ?? 0) : i + 1 - OVERFLOW.across,
  };
};

const frameOf = (
  placed: readonly (MapIsland & { roofs: boolean })[],
): { width: number; height: number; x: number; y: number } => {
  const left = Math.min(...placed.map((island) => island.x - island.rx * EDGE.side)) - EDGE.margin;
  const right = Math.max(...placed.map((island) => island.x + island.rx * EDGE.side)) + EDGE.margin;
  const top = Math.min(...placed.map((island) => island.y - island.ry - (island.roofs ? EDGE.top : EDGE.bare)));
  const bottom = Math.max(...placed.map((island) => island.y + island.ry + island.rx * EDGE.bottom)) + EDGE.margin;
  const wide = Math.max(SMALLEST_MAP.width, right - left);
  const height = Math.ceil(Math.max(SMALLEST_MAP.height, bottom - top, wide / SHAPES.most));
  const width = Math.ceil(Math.max(wide, height * SHAPES.least));
  return { width, height, x: (width - left - right) / 2, y: (height - top - bottom) / 2 };
};

/** The Town Square is in the middle; the rest keep the place they were given. */
export const mapLayout = (sizes: readonly IslandSize[]): MapLayout => {
  const square = sizes.find((island) => island.id === SQUARE);
  const modules = sizes.filter((island) => island !== square);
  const all = [square ?? { id: SQUARE, goals: 0, buildings: 0 }, ...modules];
  const placed = all.map((island, i) => {
    const at = i === 0 ? { x: 0, y: 0 } : slotAt(i - 1);
    return { id: island.id, x: at.x, y: at.y, ...islandSize(island, modules.length === 0) };
  });
  const { width, height, x, y } = frameOf(
    placed.map((island, i) => ({ ...island, roofs: (all[i]?.buildings ?? 0) > 0 })),
  );
  return {
    width,
    height,
    islands: placed
      .map((island) => ({ ...island, x: island.x + x, y: island.y + y }))
      .filter((island) => square !== undefined || island.id !== SQUARE),
    bridges: modules.map((island, i) => [all[slotAt(i).to]?.id ?? SQUARE, island.id]),
  };
};

/** Where bridges may land, across and down an island, each facing out to sea. Nothing stands on one. */
const QUAYS: readonly Point[] = [
  [-0.82, 0.3],
  [0.82, 0.3],
  [-0.5, 0.72],
  [0.5, 0.72],
];

export interface Landing {
  at: Point;
  /** Which way is out to sea, one long. */
  out: Point;
}

const landingsOn = ({ x, y, rx, ry }: MapIsland): Landing[] =>
  QUAYS.map(([u, v]) => {
    const [dx, dy] = [u / rx, v / ry];
    const length = Math.hypot(dx, dy);
    return { at: [x + u * rx, y + v * ry], out: [dx / length, dy / length] };
  });

const detour = (from: Landing, to: Landing): number => {
  const [dx, dy] = [to.at[0] - from.at[0], to.at[1] - from.at[1]];
  const length = Math.hypot(dx, dy);
  const turned = 2 - (from.out[0] * dx + from.out[1] * dy) / length + (to.out[0] * dx + to.out[1] * dy) / length;
  return length * (1 + turned * 0.45);
};

/** The two landings that make the straightest way from one island to another. */
export const landings = (from: MapIsland, to: MapIsland): { start: Landing; end: Landing } =>
  landingsOn(from)
    .flatMap((start) => landingsOn(to).map((end) => ({ start, end })))
    .reduce((best, each) => (detour(each.start, each.end) < detour(best.start, best.end) ? each : best));

/** A spot and the ground it keeps to itself: `a` to each side, `b` in front and behind, `tall` above. */
interface Taken extends Spot {
  a: number;
  b: number;
  tall: number;
}

interface Kind {
  a: number;
  b: number;
  tall: number;
  scale: number;
  least: number;
}

const BUILDING: Kind = { a: 76, b: 74, tall: 300, scale: 0.82, least: 0.24 };
const THING: Kind = { a: 92, b: 44, tall: 60, scale: 0.8, least: 0.28 };
const CREW: Kind = { a: 46, b: 64, tall: 190, scale: 0.54, least: 0.24 };
const KEEPER: Kind = { a: 48, b: 46, tall: 170, scale: 0.66, least: 0.5 };

const take = (kind: Kind, x: number, y: number, scale: number): Taken => ({
  x,
  y,
  scale,
  a: kind.a * scale,
  b: kind.b * scale,
  tall: kind.tall * scale,
});

const spotOf = ({ x, y, scale }: Taken): Spot => ({
  x: Math.round(x * 10) / 10,
  y: Math.round(y * 10) / 10,
  scale: Math.round(scale * 1000) / 1000,
});

/** 1 is just touching. */
const gap = (one: Taken, other: Taken): number =>
  Math.hypot((one.x - other.x) / (one.a + other.a), (one.y - other.y) / (one.b + other.b));

const room = (one: Taken, others: readonly Taken[]): number =>
  others.reduce((least, other) => (other === one ? least : Math.min(least, gap(one, other))), 9);

const hides = (front: Taken, back: Taken): boolean =>
  front.y > back.y && front.y - back.y < front.tall * 0.9 && Math.abs(front.x - back.x) < front.a * 0.8 + back.a * 0.5;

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
}

const TRIES = 260;

const bestSpot = (land: IslandShape, wish: Wish, taken: readonly Taken[], i: number, scale: number): Taken | null => {
  let [best, bestScore]: [Taken | null, number] = [null, -Infinity];
  for (let t = 1; t <= TRIES; t++) {
    const u = radicalInverse(t + i * 31 + (land.seed % 97), 2) * 2.2 - 1.1;
    const v = radicalInverse(t + i * 31 + (land.seed % 89), 3) * 2.2 - 1.1;
    const spot = take(wish.kind, u * land.rx, v * land.ry, scale * (wish.size?.(i) ?? 1));
    if (!standsOnLand(land, spot) || !wish.allowed(spot, u, v)) continue;
    const space = room(spot, taken);
    if (space < 1) continue;
    const score = Math.min(space, 1.7) * 0.5 + wish.like(u, v, i);
    if (score > bestScore) [best, bestScore] = [spot, score];
  }
  return best;
};

/** One at a time, each in the best place left, and all of them smaller when they do not fit. */
const settle = (land: IslandShape, wish: Wish, taken: readonly Taken[]): Taken[] => {
  let found: Taken[] = [];
  for (let { scale } = wish.kind; scale >= wish.kind.least; scale *= 0.94) {
    found = [];
    for (let i = 0; i < wish.count; i++) {
      const spot = bestSpot(land, wish, [...taken, ...found], i, scale);
      if (!spot) break;
      found.push(spot);
    }
    if (found.length === wish.count) return found;
  }
  return [...found, ...squeezeIn(land, wish.kind, wish.count - found.length)];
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
  machine: { x: land.rx * 0.54, y: land.ry * 0.28, scale: 0.54, a: 38, b: 34, tall: 125 },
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
  const things = settle(
    island,
    {
      kind: THING,
      count: island.things,
      like: (u, v) => v * 0.35 + Math.abs(u) * 0.3,
      allowed: (spot, u, v) => (v > -0.05 || Math.abs(u) > 0.6) && inSight(spot),
    },
    [...tall, ...quays, keeper],
  );
  const crew = settle(
    island,
    {
      kind: { ...CREW, scale: CREW.scale * Math.max(0.72, crowding(island.buildings)) },
      count: island.crew,
      like: (_, v) => v * 0.06 - (v < -0.35 ? 0.4 : 0),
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
