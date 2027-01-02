import { noise, type Point } from './art/rig.js';

// → docs/spec/robot-town.md#where-things-stand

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

const SQUARE = 'square';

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
export const QUAYS: readonly Point[] = [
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

/** The two points a plank bridge bends towards between its landings. */
export const bendsOf = ({ start, end }: { start: Landing; end: Landing }): readonly [Point, Point] => {
  const reach = Math.hypot(end.at[0] - start.at[0], end.at[1] - start.at[1]) * 0.36;
  const bend = ({ at, out }: Landing): Point => [at[0] + out[0] * reach, at[1] + out[1] * reach * 0.8];
  return [bend(start), bend(end)];
};
