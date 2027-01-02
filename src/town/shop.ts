import type { Store } from '../store/store.js';
import type { OutfitId, ThemeId, ToyId, TownBuy } from '../types.js';
import type { TownShop } from '../wire.js';
import { OUTFITS, THEMES, TOWN_RULES, TOY_SETS } from './catalogue.js';

// → docs/spec/robot-town.md#what-things-cost

type ToySet = { number: number; name: string; of: number; left: { id: ToyId; name: string }[] };

const toysOf = (set: (typeof TOY_SETS)[number]): { id: ToyId; name: string }[] =>
  (Object.entries(set.toys) as [ToyId, string][]).map(([id, name]) => ({ id, name }));

/** The cogs there are to spend: added up each time, never stored. */
export function purse(store: Store): { cogs: number; freeGoes: number; goals: number } {
  const { earned, spent, freeGoes, goals } = store.town.sums();
  return { cogs: Math.max(0, TOWN_RULES.giftCogs + earned - spent), freeGoes: Math.max(0, freeGoes), goals };
}

export function owned(buys: readonly TownBuy[]) {
  const has = (kind: TownBuy['kind'], item: string): boolean => buys.some((b) => b.kind === kind && b.item === item);
  return {
    outfit: (id: OutfitId): boolean => OUTFITS[id].cogs === 0 || has('outfit', id),
    theme: (id: ThemeId): boolean => THEMES[id].cogs === 0 || has('theme', id),
    toy: (id: ToyId): boolean => has('toy', id),
  };
}

/** The set the next go draws from, and what is left in it; null once every set is out. */
export function toySet(buys: readonly TownBuy[]): ToySet | null {
  const mine = owned(buys);
  for (const [at, set] of TOY_SETS.entries()) {
    const toys = toysOf(set);
    const left = toys.filter((toy) => !mine.toy(toy.id));
    if (left.length > 0) return { number: at + 1, name: set.name, of: toys.length, left };
  }
  return null;
}

export function shopView(buys: readonly TownBuy[]): TownShop {
  const mine = owned(buys);
  const set = toySet(buys);
  const names = new Map(TOY_SETS.flatMap(toysOf).map((toy) => [toy.id as string, toy]));
  return {
    outfits: (Object.keys(OUTFITS) as OutfitId[]).map((id) => ({ id, ...OUTFITS[id], owned: mine.outfit(id) })),
    themes: (Object.keys(THEMES) as ThemeId[]).map((id) => ({ id, ...THEMES[id], owned: mine.theme(id) })),
    toys: {
      owned: buys.filter((b) => b.kind === 'toy').flatMap((b) => names.get(b.item) ?? []),
      set: set === null ? null : { number: set.number, name: set.name, left: set.left.length, of: set.of },
      cogs: TOWN_RULES.toyCogs,
    },
  };
}

export function isOutfit(value: string): value is OutfitId {
  return Object.hasOwn(OUTFITS, value);
}

export function isTheme(value: string): value is ThemeId {
  return Object.hasOwn(THEMES, value);
}
