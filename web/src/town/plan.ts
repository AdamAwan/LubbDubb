import type { ThemeId, TownIsland, TownRobotView, TownView, ToyId } from '../types.js';
import type { Pose } from './art/types.js';
import { islandArt } from './art/ground.js';
import { once } from './Drawn.js';
import { islandLayout, mapLayout, type IslandLayout, type MapIsland, type MapLayout, type Spot } from './layout.js';

// → docs/spec/robot-town.md#where-things-stand

export interface Resident {
  robot: TownRobotView;
  spot: Spot;
  /** Null while it is out on a job: its spot is kept for it. */
  pose: Pose | null;
  strolls: boolean;
  flip: boolean;
}

export interface IslandPlan {
  island: TownIsland;
  square: boolean;
  seed: number;
  at: MapIsland;
  layout: IslandLayout;
  ground: ReturnType<typeof islandArt>;
  residents: Resident[];
  toys: { toy: { id: ToyId; name: string }; spot: Spot }[];
}

export interface TownPlan {
  map: MapLayout;
  islands: IslandPlan[];
}

/** How much sea there is beyond the islands on every side. */
export const BEYOND = 900;

/** A giant's arm needs a giant at each end to hold hands with. */
export const bridgeTheme = (one: IslandPlan, other: IslandPlan): ThemeId =>
  other.island.theme === 'giants' ? one.island.theme : other.island.theme;

const SQUARE_TOYS = 16;

const seedOf = (id: string): number => {
  let sum = 7;
  for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) % 9973;
  return (sum % 96) + 1;
};

const goalsOn = (island: TownIsland): Set<number> =>
  new Set([
    ...island.buildings.flatMap((building) => building.floors.map((floor) => floor.goal)),
    ...island.places.flatMap((place) => place.goals.map((goal) => goal.goal)),
  ]);

/** Each robot lives where its last goal went, unless that island already has its share. */
export function homesOf(islands: readonly TownIsland[], crew: readonly TownRobotView[]): TownRobotView[][] {
  const homes: TownRobotView[][] = islands.map(() => []);
  const share = Math.ceil(crew.length / Math.max(1, islands.length)) + 1;
  const ground = islands.map(goalsOn);
  for (const robot of crew) {
    const last = robot.goals[0]?.goal;
    const wanted = last === undefined ? -1 : ground.findIndex((goals) => goals.has(last));
    const room = (at: number): number => homes[at]?.length ?? share;
    const emptiest = homes.reduce((best, _, at) => (room(at) < room(best) ? at : best), 0);
    homes[wanted >= 0 && room(wanted) < share ? wanted : emptiest]?.push(robot);
  }
  return homes;
}

const residentOf = (robot: TownRobotView, spot: Spot): Resident => {
  const strolls = robot.out === null && robot.id % 4 === 1;
  const asleep = robot.id % 7 === 3;
  return {
    robot,
    spot,
    pose: robot.out !== null ? null : strolls ? 'walk' : asleep ? 'sleep' : 'stand',
    strolls,
    flip: robot.id % 2 === 0,
  };
};

const toysFor = (town: TownView, at: number): TownView['shop']['toys']['owned'] => {
  const { owned } = town.shop.toys;
  if (at === 0) return owned.slice(0, SQUARE_TOYS);
  const others = town.islands.length - 1;
  return owned.slice(SQUARE_TOYS).filter((_, i) => i % others === at - 1);
};

const inOrder = (islands: readonly TownIsland[]): MapLayout =>
  mapLayout(islands.map(({ id, goals, buildings }) => ({ id, goals, buildings: buildings.length })));

/** Between one coast and the next: the roofs of the lower one, and the name of the upper. */
const STACK_GAP = 400;
/** How much further down a giant's island goes: it is standing in the sea. */
const GIANT = 1.15;

/** One above another, for a screen too narrow to hold the map. */
function stacked(map: MapLayout, giants: ReadonlySet<string>): MapLayout {
  const widest = Math.max(...map.islands.map((island) => island.rx));
  const width = widest * 2.5;
  let top = 200;
  const islands = map.islands.map((island) => {
    const placed = { ...island, x: width / 2, y: top + island.ry };
    top += island.ry * 2 + STACK_GAP + (giants.has(island.id) ? island.rx * GIANT : 0);
    return placed;
  });
  const bridges = islands.slice(1).map((island, i): [string, string] => [islands[i]?.id ?? '', island.id]);
  return { width, height: top, islands, bridges };
}

/** How much room a giant's face and name need above the island below it on the map. */
const FACE = 0.6;

/** The map, with each island under a giant moved down clear of its face. */
function clearOfFaces(map: MapLayout, giants: ReadonlySet<string>): MapLayout {
  const moved = new Map<string, number>();
  const downward = [...map.islands].sort((a, b) => a.y - b.y);
  for (const [i, island] of downward.entries()) {
    const over = downward
      .slice(0, i)
      .filter((each) => island.y - each.y > each.ry && Math.abs(island.x - each.x) < (island.rx + each.rx) * 0.7);
    const down = over.map((each) => (moved.get(each.id) ?? 0) + (giants.has(each.id) ? each.rx * FACE : 0));
    moved.set(island.id, Math.max(0, ...down));
  }
  const islands = map.islands.map((island) => ({ ...island, y: island.y + (moved.get(island.id) ?? 0) }));
  return { ...map, islands, height: map.height + Math.max(0, ...moved.values()) };
}

export function planOf(town: TownView, narrow: boolean): TownPlan {
  const wide = inOrder(town.islands);
  const giants = new Set(town.islands.filter((each) => each.theme === 'giants').map((each) => each.id));
  const map = narrow ? stacked(wide, giants) : clearOfFaces(wide, giants);
  const homes = homesOf(town.islands, town.crew);
  const islands = town.islands.flatMap((each, i): IslandPlan[] => {
    const island = { ...each, buildings: [...each.buildings].sort((a, b) => a.feature - b.feature) };
    const at = map.islands.find((each) => each.id === island.id);
    if (at === undefined) return [];
    const crew = homes[i] ?? [];
    const toys = toysFor(town, i);
    const square = i === 0;
    const seed = seedOf(island.id);
    const ask = {
      seed,
      rx: at.rx,
      ry: at.ry,
      square,
      buildings: island.buildings.length,
      things: island.places.length,
      crew: crew.length + toys.length,
    };
    const look = { seed, theme: island.theme, rx: at.rx, ry: at.ry, square, keeper: island.keeper };
    const layout = once(`layout ${JSON.stringify(ask)}`, () => islandLayout(ask));
    return [
      {
        island,
        square,
        seed,
        at,
        layout,
        ground: once(`ground ${JSON.stringify(look)}`, () => islandArt(look)),
        residents: crew.flatMap((robot, n) => {
          const spot = layout.crew[n];
          return spot === undefined ? [] : [residentOf(robot, spot)];
        }),
        toys: toys.flatMap((toy, n) => {
          const spot = layout.crew[crew.length + n];
          return spot === undefined ? [] : [{ toy, spot }];
        }),
      },
    ];
  });
  return { map, islands };
}
