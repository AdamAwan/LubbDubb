import type { Standee } from '../IslandScene.js';
import type { IslandPlan, TownPlan } from '../plan.js';
import { wayBetween, type Block, type Ground, type Home, type Way } from './crowd.js';

// → docs/spec/robot-town.md#the-lively-town

/** Half as wide as each thing is at the foot, and how tall it is, before it is scaled. Robots walk round these. */
const SIZES: readonly (readonly [RegExp, number, number])[] = [
  [/^hall$/, 190, 330],
  [/^tailor$/, 130, 190],
  [/^machine$/, 75, 240],
  [/^keeper$/, 76, 150],
  [/^b/, 105, 330],
  [/^p/, 110, 130],
  [/^t/, 40, 90],
  [/^r/, 46, 150],
];

export const isWalker = ({ key, act }: Standee): boolean => key.startsWith('r') && act !== undefined;

const blockOf = ({ key, spot }: Standee): Block => {
  const [, across, up] = SIZES.find(([kind]) => kind.test(key)) ?? [key, 60, 60];
  const wide = across * spot.scale;
  const foot = { x: spot.x, y: spot.y - 8 * spot.scale };
  return { ...foot, a: wide + 14, b: Math.max(20, wide * 0.36 + 12), tall: up * spot.scale };
};

const CROWDED = 0.45;

const groundOf = ({ at, seed, residents }: IslandPlan, stands: readonly Standee[]): Ground => {
  const sizes = residents.map(({ spot }) => spot.scale);
  return {
    at,
    seed,
    scale: sizes.length === 0 ? CROWDED : Math.min(...sizes),
    blocks: stands.filter((each) => !isWalker(each)).map(blockOf),
  };
};

/** An arm or a cable car is not something a robot can walk over. */
const walkable = (one: IslandPlan, other: IslandPlan): boolean =>
  ![one, other].some(({ island }) => island.theme === 'giants') && other.island.theme !== 'circuit';

export function groundsOf(
  { islands, map }: TownPlan,
  stands: readonly (readonly Standee[])[],
): { grounds: Ground[]; ways: Way[]; homes: Home[] } {
  const ways = map.bridges.flatMap(([from, to]): Way[] => {
    const [a, b] = [from, to].map((id) => islands.findIndex((each) => each.island.id === id));
    const [one, other] = [islands[a ?? -1], islands[b ?? -1]];
    if (a === undefined || b === undefined || one === undefined || other === undefined) return [];
    return walkable(one, other) ? [wayBetween(a, b, one.at, other.at)] : [];
  });
  const homes = islands.flatMap(({ at }, ground) =>
    (stands[ground] ?? []).filter(isWalker).map(({ key, spot }): Home => ({
      id: Number(key.slice(1)),
      ground,
      x: at.x + spot.x,
      y: at.y + spot.y,
      scale: spot.scale,
    })),
  );
  return { grounds: islands.map((each, i) => groundOf(each, stands[i] ?? [])), ways, homes };
}
