import type { RoofId } from '../types.js';
import { ROOF_WORDS } from './catalogue.js';
import { hasWord, seedOf } from './words.js';

// → docs/spec/robot-town.md#features

const ROOFS = Object.keys(ROOF_WORDS) as RoofId[];

/** A roof for each feature of one island: what its title says, else its number's own, and no roof twice while there are others left. */
export function suggestRoofs(features: readonly { number: number; title: string }[]): Map<number, RoofId> {
  const used = new Set<RoofId>();
  const given = new Map<number, RoofId>();
  let last: RoofId | null = null;
  for (const { number, title } of [...features].sort((a, b) => a.number - b.number)) {
    if (used.size === ROOFS.length) used.clear();
    const start = seedOf(`roof ${String(number)}`) % ROOFS.length;
    const wanted = [
      ...ROOFS.filter((roof) => ROOF_WORDS[roof].some((word) => hasWord(title, word))),
      ...ROOFS.slice(start),
      ...ROOFS.slice(0, start),
    ];
    const roof: RoofId = wanted.find((r) => !used.has(r) && r !== last) ?? (wanted[0] as RoofId);
    used.add(roof);
    given.set(number, roof);
    last = roof;
  }
  return given;
}

export function isRoof(value: string): value is RoofId {
  return Object.hasOwn(ROOF_WORDS, value);
}
