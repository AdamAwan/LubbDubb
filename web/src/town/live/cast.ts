import type { ThemeId } from '../../types.js';
import { robotArt } from '../art/crew.js';
import { bridgeArt } from '../art/ground.js';
import { place } from '../art/rig.js';
import { seaParts, type Afloat } from '../art/sea.js';
import type { Dressed } from '../art/types.js';
import { once } from '../Drawn.js';
import { shade, type Standee } from '../IslandScene.js';
import { BEYOND, bridgeTheme, type IslandPlan, type TownPlan } from '../plan.js';
import type { Crowd, Walker } from './crowd.js';
import { isWalker } from './grounds.js';
import { looping, standing, still, walking, working, type Sprite } from './sprites.js';

// → docs/spec/robot-town.md#the-lively-town

export interface Placing {
  x: number;
  y: number;
  scale: number;
  frame?: number;
  flip?: boolean;
  /** How tall it is, as a part of itself. */
  tall?: number;
  /** In radians, about its own (0, 0). */
  turn?: number;
  alpha?: number;
}

/** What a part draws on. `time` is in seconds, and stops while the town does. */
export interface Brush {
  time: number;
  /** Whether the whole map is being looked at rather than one island. */
  far: boolean;
  put: (sprite: Sprite, at: Placing) => void;
  /** Has one drawn that will be wanted here soon. */
  prepare: (sprite: Sprite, at: Placing) => void;
}

export interface Part {
  /** What it is called in the still drawing, where it is something there. */
  name: string | null;
  /** How far down the map its foot is: what is further down is in front. */
  depth: () => number;
  draw: (brush: Brush) => void;
}

export interface Cast {
  /** The sea and the land, back to front. */
  under: readonly Part[];
  /** What stands on the land. It is drawn in order of depth. */
  on: readonly Part[];
  over: readonly Part[];
}

const wave = (time: number, speed: number, phase: number): number => Math.sin(time * speed + phase);

const fixed = (sprite: Sprite, at: Placing, name: string | null = null, depth = at.y): Part => ({
  name,
  depth: () => depth,
  draw: ({ put, time }) => put(sprite, { ...at, frame: sprite.frames.length === 0 ? 0 : time * 6 + at.x }),
});

const SAIL = 90;

const FLOATS: Readonly<Record<Afloat['kind'], (each: Afloat, phase: number, across: number) => Part['draw']>> = {
  ripple: ({ x, y, scale, art }, phase) => {
    const sprite = still(art);
    return ({ put, time }) =>
      put(sprite, {
        x: x + wave(time, 0.5, phase) * 14,
        y: y + wave(time, 1.1, phase) * 3,
        scale,
        alpha: 0.65 + 0.3 * wave(time, 1.1, phase),
      });
  },
  boat: ({ x, y, scale, art }, phase) => {
    const sprite = still(art);
    return ({ put, time }) =>
      put(sprite, {
        x: x + wave(time, 0.16, phase) * SAIL,
        y: y + wave(time, 1.4, phase) * 3,
        scale,
        flip: Math.cos(time * 0.16 + phase) < 0,
        turn: wave(time, 1.4, phase) * 0.055,
      });
  },
  fish: ({ x, y, scale, art }, phase) => {
    const sprite = still(art);
    return ({ put, time }) =>
      put(sprite, {
        x: x + wave(time, 0.3, phase) * SAIL,
        y: y + wave(time, 0.9, phase) * 8,
        scale,
        flip: Math.cos(time * 0.3 + phase) < 0,
        turn: wave(time, 5, phase) * 0.05,
      });
  },
  bubble: ({ x, y, scale, art }, phase) => {
    const sprite = still(art);
    return ({ put, time }) => {
      const risen = (time * 0.09 + phase) % 1;
      put(sprite, {
        x: x + wave(time, 1.3, phase * 7) * 5,
        y: y - risen * 130,
        scale,
        alpha: Math.min(1, risen * 6, (1 - risen) * 4),
      });
    };
  },
  cloud: ({ x, y, scale, art }, phase, across) => {
    const sprite = still(art);
    const speed = 8 + (phase % 4);
    return ({ put, time, far }) =>
      put(sprite, { x: ((x + BEYOND + time * speed) % across) - BEYOND, y, scale, alpha: far ? 1 : 0.3 });
  },
  flyer: ({ x, y, scale, art }, phase) => {
    const sprite = still(art);
    return ({ put, time }) =>
      put(sprite, {
        x: x + wave(time, 0.12, phase) * SAIL * 2,
        y: y + wave(time, 0.8, phase) * 10,
        scale,
        flip: Math.cos(time * 0.12 + phase) < 0,
      });
  },
};

const sea = ({ map, islands }: TownPlan): { back: Part; afloat: Part[]; sky: Part[] } => {
  const theme: ThemeId = islands[0]?.island.theme ?? 'seaside';
  const [across, down] = [map.width + BEYOND * 2, map.height + BEYOND * 2];
  const moved = map.islands.map((each) => ({ ...each, x: each.x + BEYOND, y: each.y + BEYOND }));
  const { back, afloat } = once(`sea parts ${theme} ${JSON.stringify(map)}`, () => {
    const parts = seaParts(across, down, theme, moved);
    return { back: { ...still(place(-BEYOND, -BEYOND, 1, parts.still)), pad: 0 }, afloat: parts.afloat };
  });
  const parts = afloat.map((each, i) => {
    const at = { ...each, x: each.x - BEYOND, y: each.y - BEYOND };
    return {
      sky: each.kind === 'cloud',
      part: { name: null, depth: () => 0, draw: FLOATS[each.kind](at, i * 1.7, across) },
    };
  });
  return {
    back: fixed(back, { x: 0, y: 0, scale: 1 }),
    afloat: parts.filter(({ sky }) => !sky).map(({ part }) => part),
    sky: parts.filter(({ sky }) => sky).map(({ part }) => part),
  };
};

const SHADE = still(shade(44));

const HOP: Readonly<Record<Walker['mood'], (time: number, phase: number) => number>> = {
  stand: () => 0,
  work: () => 0,
  walk: (time, phase) => Math.abs(wave(time, 7.5, phase)) * 5,
  cheer: (time, phase) => Math.abs(wave(time, 6, phase)) * 26,
};

const FRAME: Readonly<Record<Walker['mood'], (time: number, phase: number) => number>> = {
  stand: (time, phase) => ((time + phase) % 3.7 < 0.13 ? 1 : 0),
  work: (time) => time * 9,
  walk: (time, phase) => time * 9.5 + phase,
  cheer: () => 0,
};

const robot = (me: Walker, who: Dressed, name: string): Part => {
  const art = (pose: 'stand' | 'walk' | 'work' | 'cheer'): string =>
    once(`robot ${who.trade} ${who.outfit} ${pose}`, () => robotArt(who, pose).art);
  const looks = {
    stand: standing(art('stand')),
    walk: walking(art('walk')),
    work: working(art('work')),
    cheer: still(art('cheer')),
  };
  return {
    name,
    depth: () => me.y,
    draw: ({ put, prepare, time }) => {
      const { x, y, scale, facing, phase } = me;
      const mood = me.waited > 0.1 ? 'stand' : me.mood;
      const hop = HOP[mood](time, phase);
      for (const look of Object.values(looks)) prepare(look, me);
      put(SHADE, { x, y, scale: scale * (1 - hop * 0.006) });
      const tall = mood === 'stand' ? 1 + wave(time, 2.6, phase) * 0.012 : 1;
      put(looks[mood], { x, y: y - hop * scale, scale, flip: facing < 0, tall, frame: FRAME[mood](time, phase) });
    },
  };
};

const site = ({ spot, crane }: Standee, at: { x: number; y: number }, name: string): Part | null => {
  if (crane === undefined) return null;
  const [load, mast, rest] = [still(crane.load), still(crane.mast), still(crane.rest)];
  const { scale } = spot;
  const phase = at.x % 9;
  return {
    name,
    depth: () => at.y,
    draw: ({ put, time }) => {
      const x = at.x + (crane.at[0] + (wave(time, 0.35, phase) - wave(0, 0.35, phase)) * 14) * scale;
      const turn = wave(time, 1.5, phase) * 0.06;
      put(load, { x, y: at.y + crane.at[1] * scale, scale, turn, tall: 1 + wave(time, 0.6, phase) * 0.08 });
      put(mast, { ...at, scale });
      put(rest, { ...at, scale });
    },
  };
};

const onIsland = (plan: IslandPlan, stands: readonly Standee[], crowd: Crowd): Part[] =>
  stands.flatMap((each): Part[] => {
    const name = `${plan.island.id}/${each.key}`;
    const at = { x: plan.at.x + each.spot.x, y: plan.at.y + each.spot.y };
    if (!isWalker(each))
      return [site(each, at, name) ?? fixed(looping(each.art), { ...at, scale: each.spot.scale }, name)];
    const me = crowd.walkers.find(({ id }) => `r${String(id)}` === each.key);
    const who = plan.residents.find(({ robot: { id } }) => id === me?.id)?.robot;
    return me === undefined || who === undefined ? [] : [robot(me, who, name)];
  });

/** Everything in the town, each in the order it is drawn in. */
export function castOf(plan: TownPlan, stands: readonly (readonly Standee[])[], crowd: Crowd): Cast {
  const { back, afloat, sky } = sea(plan);
  const at = (id: string): IslandPlan | undefined => plan.islands.find((each) => each.island.id === id);
  const bridges = plan.map.bridges.flatMap(([from, to]): Part[] => {
    const [one, other] = [at(from), at(to)];
    if (one === undefined || other === undefined) return [];
    return [fixed(still(bridgeArt(one.at, other.at, bridgeTheme(one, other))), { x: 0, y: 0, scale: 1 })];
  });
  const land = plan.islands.map(({ ground, at: { x, y } }) => fixed(still(ground.back), { x, y, scale: 1 }));
  const fronts = plan.islands
    .filter(({ ground }) => ground.front !== '')
    .map(({ ground, at: { x, y, ry } }) => fixed(still(ground.front), { x, y, scale: 1 }, null, y + ry));
  return {
    under: [back, ...afloat, ...land, ...bridges],
    on: [...plan.islands.flatMap((each, i) => onIsland(each, stands[i] ?? [], crowd)), ...fronts],
    over: sky,
  };
}
