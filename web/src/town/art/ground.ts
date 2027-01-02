import type { KeeperMood, ThemeId } from '../../types.js';
import { coast, shoreward, type IslandShape, type MapIsland } from '../layout.js';
import { giantArms, giantBack, giantFront } from './giants.js';
import { circuitBack, growthLine, moonBack, sweetsBack, underseaBack, underseaFront } from './groundThemes.js';
import {
  DARK,
  GOLD,
  GREY,
  INK,
  PAPER,
  RED,
  WARM,
  WHITE,
  box,
  circle,
  curve,
  ellipse,
  line,
  mix,
  noise,
  path,
  place,
  type Point,
} from './rig.js';
import type { Art } from './types.js';

// → docs/spec/robot-town.md#islands

interface IslandLook extends IslandShape {
  theme: ThemeId;
  square: boolean;
  /** Null on the Town Square, which nobody keeps. */
  keeper: KeeperMood | null;
}

export interface IslandArt {
  /** Drawn first, under everything that stands on the island. */
  back: Art;
  /** Drawn last, over everything on it. */
  front: Art;
  bounds: { x: number; y: number; width: number; height: number };
}

interface Soil {
  grass: string;
  kind: 'woods' | 'meadow' | 'sand';
}

const SOILS: readonly Soil[] = [
  { grass: '#6fae68', kind: 'woods' },
  { grass: '#8cc27a', kind: 'meadow' },
  { grass: '#c7bd78', kind: 'sand' },
  { grass: '#a3bf6c', kind: 'meadow' },
  { grass: '#7db88a', kind: 'woods' },
];

const palm = (): Art =>
  line('M0 0 Q-12 -50 6 -96', '#8a6040', 11) +
  [
    [-60, 16],
    [-46, -24],
    [6, -42],
    [48, -12],
    [46, 26],
  ]
    .map(([x = 0, y = 0]) => line(`M6 -96 Q${6 + x * 0.5} ${-116 + y} ${6 + x} ${-96 + y}`, '#3f8a5f', 11))
    .join('');

const onCoast = (shape: IslandShape, angle: number, out: number): Point => {
  const [u, v] = [Math.cos(angle) * shape.rx, Math.sin(angle) * shape.ry];
  const reach = out / shoreward(shape, u, v);
  return [u * reach, v * reach];
};

const tufts = (look: IslandShape, colour: string, bloom: string | null): Art =>
  Array.from({ length: 16 }, (_, i) => {
    const [x, y] = onCoast(look, i * 2.39996 + look.seed, 0.25 + noise(look.seed + i * 3) * 0.66);
    return bloom && i % 3 === 0
      ? circle(x, y, 3, bloom) + circle(x + 7, y + 3, 2.4, PAPER)
      : line(`M${(x - 5).toFixed(1)} ${y.toFixed(1)} l-3 -6 m5 6 v-8 m5 8 l3 -6`, colour, 2);
  }).join('');

const soilArt = (look: IslandLook, { grass, kind }: Soil): Art => {
  if (look.square) return '';
  if (kind === 'sand') {
    return [3.35, 5.9, 2.5]
      .map((angle, i) => {
        const [x, y] = onCoast(look, angle + noise(look.seed + i) * 0.2, 0.98);
        return place(x, y, 0.62 + i * 0.05, palm(), i === 1);
      })
      .join('');
  }
  return tufts(look, mix(grass, '#1e3e38', 0.3), kind === 'meadow' ? '#ffe7ab' : null);
};

const plaza = (look: IslandShape, colour: string): Art =>
  ellipse(0, look.ry * 0.36, look.rx * 0.68, look.ry * 0.42, mix(colour, DARK, 0.12)) +
  ellipse(0, look.ry * 0.35, look.rx * 0.66, look.ry * 0.4, colour);

const footpath = ({ rx, ry, seed }: IslandShape): Art => {
  const bend = (salt: number): number => (noise(seed + salt) - 0.5) * ry * 0.24;
  const way = curve([
    [-rx * 0.62, ry * 0.2 + bend(1)],
    [-rx * 0.2, ry * 0.26 + bend(2)],
    [rx * 0.2, ry * 0.12 + bend(3)],
    [rx * 0.64, ry * 0.22 + bend(4)],
  ]);
  return line(way, '#c9ab78', 22) + line(way, '#e6cf9c', 16);
};

const seasideBack = (look: IslandLook): Art => {
  const soil = look.square
    ? { grass: '#86b877', kind: 'meadow' as const }
    : (SOILS[Math.floor(noise(look.seed + 2) * SOILS.length)] ?? SOILS[0]);
  const { grass } = soil as Soil;
  const land = (out: number, fill: string): Art => path(curve(coast(look, out), true), fill);
  return (
    growthLine(look) +
    land(1.16, '#8fd3df') +
    land(1.08, '#f2dca6') +
    land(1, grass) +
    land(0.8, mix(grass, '#e9f5a8', 0.13)) +
    land(0.6, mix(grass, '#e9f5a8', 0.26)) +
    (look.square ? plaza(look, '#e6cf9c') : footpath(look)) +
    soilArt(look, soil as Soil)
  );
};

const PLAZAS: Readonly<Record<ThemeId, string | null>> = {
  seaside: null,
  circuit: '#59627f',
  giants: '#e0968c',
  moon: '#c3c7d6',
  undersea: '#f6e6bb',
  sweets: '#ffd3e4',
};

const BACKS: Readonly<Record<ThemeId, (look: IslandLook) => Art>> = {
  seaside: seasideBack,
  circuit: circuitBack,
  giants: giantBack,
  moon: moonBack,
  undersea: underseaBack,
  sweets: sweetsBack,
};

const FRONTS: Readonly<Partial<Record<ThemeId, (look: IslandLook) => Art>>> = {
  giants: giantFront,
  undersea: underseaFront,
};

/** How far below its own coast each theme reaches, as a part of `rx`. */
const DEPTHS: Readonly<Record<ThemeId, number>> = {
  seaside: 0.03,
  circuit: 0.44,
  giants: 0.49,
  moon: 0.12,
  undersea: 0.12,
  sweets: 0.13,
};

/** An island around (0, 0), with nothing standing on it. */
export const islandArt = (look: IslandLook): IslandArt => {
  const { theme, rx, ry, square } = look;
  const paving = square ? PLAZAS[theme] : null;
  const [across, up, down] = [rx * 1.43, ry * 1.43, Math.max(ry * 1.43, ry * 1.14 + rx * DEPTHS[theme])];
  return {
    back: BACKS[theme](look) + (paving ? plaza(look, paving) : ''),
    front: FRONTS[theme]?.(look) ?? '',
    bounds: { x: -across, y: -up, width: across * 2, height: up + down },
  };
};

const shoreToward = (from: MapIsland, to: MapIsland, out: number): Point => {
  const [u, v] = [(to.x - from.x) / from.rx, (to.y - from.y) / from.ry];
  const length = Math.hypot(u, v) || 1;
  return [from.x + (u / length) * from.rx * out, from.y + (v / length) * from.ry * out];
};

const cableCar = (start: Point, end: Point): Art => {
  const middle: Point = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2 + 30];
  const cable = curve([[start[0], start[1] - 58], middle, [end[0], end[1] - 58]]);
  const post = ([x, y]: Point): Art => place(x, y, 1, line('M0 0 V-58', '#4a5162', 10) + circle(0, -58, 11, RED, INK));
  const cabin =
    line('M0 -6 V18', '#4a5162', 5) +
    circle(0, -6, 7, GREY, INK) +
    path('M-36 18 H36 L31 74 H-31Z', GOLD, INK) +
    box(-26, 26, 22, 22, WARM, 4, INK) +
    box(4, 26, 22, 22, WARM, 4, INK);
  return (
    line(cable, '#11131f', 13) +
    line(cable, RED, 5, 'stroke-dasharray="30 26"') +
    post(start) +
    post(end) +
    place(middle[0], middle[1], 0.9, cabin)
  );
};

const PLANKS: Readonly<Record<Exclude<ThemeId, 'circuit' | 'giants'>, { side: string; deck: string; dash: string }>> = {
  seaside: { side: '#7a5238', deck: '#c28d5d', dash: '11 4' },
  moon: { side: '#6d7288', deck: '#dfe3ee', dash: '26 5' },
  undersea: { side: '#8a6b4a', deck: '#cfae74', dash: '14 5' },
  sweets: { side: RED, deck: WHITE, dash: '13 9' },
};

const planks = (start: Point, end: Point, { side, deck, dash }: { side: string; deck: string; dash: string }): Art => {
  const [dx, dy] = [end[0] - start[0], end[1] - start[1]];
  const way = curve([start, [start[0] + dx / 2 + Math.abs(dy) * 0.05, start[1] + dy / 2 - Math.abs(dx) * 0.07], end]);
  return (
    path(way, 'none', `stroke="${side}" stroke-width="34"`) +
    path(way, 'none', `stroke="${deck}" stroke-width="25" stroke-dasharray="${dash}"`)
  );
};

/** What joins two islands on the map, in the map's own coordinates. Drawn over the land and under what stands on it. */
export const bridgeArt = (from: MapIsland, to: MapIsland, theme: ThemeId): Art => {
  if (theme === 'giants') return giantArms(from, to);
  const [start, end] = [shoreToward(from, to, 0.86), shoreToward(to, from, 0.86)];
  return theme === 'circuit' ? cableCar(start, end) : planks(start, end, PLANKS[theme]);
};
