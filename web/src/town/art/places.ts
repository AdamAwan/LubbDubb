import type { PlaceKind, ThemeId, ThingKind } from '../../types.js';
import { isMark, markArt } from './marks.js';
import { allotment, bandstand, campsite, harbour, playground } from './placesMore.js';
import {
  boat,
  bunting,
  duck,
  flower,
  patch,
  pick,
  piece,
  planting,
  standing,
  tree,
  type Piece,
  type Planting,
} from './planting.js';
import {
  BLUE,
  DARK,
  GOLD,
  GREEN,
  INK,
  ORANGE,
  PAPER,
  PINK,
  PURPLE,
  RED,
  WARM,
  box,
  circle,
  ellipse,
  line,
  mix,
  path,
  place,
  rotate,
  scatter,
  type Point,
} from './rig.js';
import type { Art, Standing } from './types.js';

// → docs/spec/robot-town.md#small-things

const STEPS: readonly number[] = [1, 3, 5, 8, 12];

const stepOf = (count: number): number => Math.max(0, STEPS.filter((step) => count >= step).length - 1);

const keep = (pieces: readonly (Piece | false)[]): Piece[] => pieces.filter((each) => each !== false);

const soilBed = (look: Planting, seed: number): Art =>
  ellipse(0, 0, 25, 8.5, mix(look.soil, DARK, 0.2)) +
  ellipse(0, -1.5, 24, 7.5, look.soil) +
  [-15, -5, 6, 16].map((x, i) => place(x, (i % 2) * 4 - 2, 0.95 + (i % 2) * 0.12, flower(look, seed + i * 2))).join('');

const beehive = (): Art =>
  line('M-13 0 V-9 M13 0 V-9', '#7a5a42', 5) +
  [0, 1, 2, 3].map((i) => box(-20 + i * 3.5, -20 - i * 11, 40 - i * 7, 13, i % 2 ? '#e0ab3a' : GOLD, 6, INK)).join('') +
  circle(0, -15, 4.5, DARK) +
  [
    [-27, -42],
    [24, -58],
    [32, -30],
  ]
    .map(
      ([x = 0, y = 0]) =>
        ellipse(x, y, 4.5, 3.2, GOLD, `stroke="${DARK}" stroke-width="1.5"`) + ellipse(x - 1, y - 4, 2.6, 2, PAPER),
    )
    .join('');

const arbour = (look: Planting): Art =>
  line(
    'M-24 0 V-54 Q0 -92 24 -54 V0 M-14 0 V-52 Q0 -74 14 -52 V0 M-24 -20 h10 M-24 -38 h10 M14 -20 h10 M14 -38 h10',
    PAPER,
    4,
  ) +
  Array.from({ length: 11 }, (_, i) => {
    const angle = Math.PI * (1 + i / 10);
    const [x, y] = [Math.cos(angle) * 23, -50 + Math.sin(angle) * 25 + (i === 0 || i === 10 ? 12 : 0)];
    return circle(x, y, 7, look.stem) + (i % 2 ? circle(x, y - 2, 4, pick([PINK, RED, '#ffd3e4'], i)) : '');
  }).join('');

const butterfly = (colour: string): Art =>
  path('M0 0 Q-14 -14 -12 0 Q-10 10 0 2 Q10 10 12 0 Q14 -14 0 0Z', colour, `stroke="${DARK}" stroke-width="1.5"`) +
  line('M0 -3 V5', DARK, 2.5);

const BEDS: readonly Point[] = [
  [-28, 2],
  [30, 8],
  [3, -15],
  [-66, -10],
  [70, -9],
  [-50, 16],
  [40, -28],
  [-32, -29],
  [84, 12],
  [-88, 8],
  [5, 20],
  [-72, -32],
];

const garden = (look: Planting, count: number, step: number): Standing => {
  const beds = Math.min(count, BEDS.length);
  const pieces = keep([
    step > 0 && {
      y: -999,
      art: place(0, -6, 1, patch(step > 1 ? 106 : 74, step > 1 ? 36 : 27, 2, look.grass, 'opacity=".55"')),
    },
    ...Array.from({ length: beds }, (_, i) => {
      const [x, y] = count < 3 ? [count === 1 ? 0 : i * 52 - 26, i * 5] : pick(BEDS, i);
      return piece(x, y, 1, soilBed(look, i * 3));
    }),
    step > 1 && piece(step > 2 ? 62 : 44, step > 2 ? -38 : -26, 0.85, beehive()),
    step > 2 && piece(-4, -37, 1, arbour(look)),
    step > 3 && { y: 99, art: place(-46, -62, 0.9, butterfly(PURPLE)) + place(34, -84, 0.75, butterfly(ORANGE)) },
  ]);
  return standing(pieces, step > 1 ? 218 : step > 0 ? 156 : count * 54, step > 2 ? 118 : step > 1 ? 88 : 36);
};

const fruitTree = (look: Planting, i: number): Art =>
  place(
    0,
    0,
    0.72,
    tree({ ...look, leaves: look.theme === 'undersea' ? look.leaves : [look.leaves[i % 2] ?? GREEN] }, i),
  ) +
  (
    [
      [-13, -32],
      [7, -48],
      [13, -29],
      [-6, -54],
      [1, -35],
    ] as const
  )
    .map(([x, y]) =>
      circle(x, y, 4, look.theme === 'sweets' ? GOLD : RED, `stroke="${mix(RED, DARK, 0.45)}" stroke-width="1.5"`),
    )
    .join('');

const appleCart = ({ wood, darkWood }: Planting): Art =>
  [-16, -6, 5, 15, -10, 0, 10]
    .map((x, i) => circle(x, i < 4 ? -25 : -32, 6, RED, `stroke="${DARK}" stroke-width="1.5"`))
    .join('') +
  path('M-28 -24 H28 L22 -6 H-22Z', wood, INK) +
  line('M26 -20 L44 -28', darkWood, 5) +
  circle(-10, -5, 9, darkWood, INK) +
  circle(-10, -5, 3, PAPER);

const ladder = (): Art => line('M-9 0 L3 -62 M9 0 L15 -62 M-6 -14 h17 M-3 -28 h16 M0 -42 h14', '#c9a36a', 4);

const fence = (from: number, to: number, colour: string): Art => {
  const posts = Math.round((to - from) / 16);
  return (
    line(`M${from} -9 H${to} M${from} -18 H${to}`, colour, 3.5) +
    line(Array.from({ length: posts + 1 }, (_, i) => `M${from + i * 16} 0 V-24`).join(' '), colour, 4.5)
  );
};

const TREES: readonly Point[] = [
  [-22, -4],
  [24, 4],
  [2, -24],
  [-60, -12],
  [62, -10],
  [-44, 12],
  [44, -30],
  [-38, -36],
  [84, 10],
  [-84, 6],
  [4, 16],
  [-80, -32],
];

const orchard = (look: Planting, count: number, step: number): Standing => {
  const pieces = keep([
    step > 0 && {
      y: -999,
      art: place(0, -8, 1, patch(step > 1 ? 106 : 66, step > 1 ? 36 : 25, 6, look.grass, 'opacity=".5"')),
    },
    ...Array.from({ length: Math.min(count, 12) }, (_, i) => {
      const [x, y] = count === 1 ? [0, 0] : pick(TREES, i);
      return piece(x, y, 0.94 + (i % 3) * 0.06, fruitTree(look, i));
    }),
    step > 1 && piece(20, -2, 0.9, ladder()),
    step > 2 && {
      y: 26,
      art: place(-54, 27, 1, fence(-34, 34, look.darkWood)) + place(66, 27, 1, fence(-26, 26, look.darkWood)),
    },
    step > 3 && piece(6, 30, 0.85, appleCart(look)),
  ]);
  return standing(pieces, step > 1 ? 222 : step > 0 ? 138 : 50 + count * 22, step > 1 ? 104 : 76);
};

const reeds = (): Art =>
  line('M0 0 V-30 M8 0 V-40 M15 0 V-26', '#4f8f5f', 3) +
  [
    [0, -32],
    [8, -42],
    [15, -28],
  ]
    .map(([x = 0, y = 0]) => box(x - 3, y - 5, 6, 14, '#7a5a42', 3))
    .join('');

const lily = (colour: string): Art =>
  ellipse(0, 0, 11, 4.5, '#5fd39a', `stroke="#3f8a5f" stroke-width="1.5"`) +
  path('M-5 -1 L-3 -8 L0 -3 L3 -8 L5 -1Z', colour);

const footbridge = (cloth: string): Art =>
  line('M-76 8 Q0 -74 76 8', mix(cloth, DARK, 0.4), 15) +
  line('M-76 8 Q0 -74 76 8', mix(cloth, DARK, 0.1), 10) +
  line(
    'M-72 -12 Q0 -92 72 -12 M-72 6 v-19 M-38 -18 v-22 M0 -33 v-20 M38 -18 v-22 M72 6 v-19',
    mix(cloth, DARK, 0.25),
    4,
  );

const ducks = ({ theme }: Planting, step: number): Piece[] => {
  const size = theme === 'circuit' || theme === 'giants' ? 0.25 : 0.23;
  return keep([
    step > 0 && piece(-30, 2, size, duck()),
    step > 0 && piece(6, 7, size * 0.7, duck()),
    step > 2 && piece(36, 8, size * 0.75, duck(), true),
  ]);
};

const pond = (look: Planting, _: number, step: number): Standing => {
  const rx = pick([50, 70, 94, 102, 106], step);
  const ry = pick([17, 22, 27, 31, 33], step);
  const shine = mix(look.water, '#ffffff', 0.4);
  const water =
    patch(rx, ry, 14, look.water, `stroke="${look.rim}" stroke-width="9"`) +
    line(`M${-rx * 0.55} -5 q9 -6 18 0 t18 0 M${rx * 0.12} ${ry * 0.45} q9 -6 18 0 t18 0`, shine, 3);
  const pieces = keep([
    { y: -999, art: place(0, -8, 1, water) },
    step === 0 && piece(-4, -2, 1, lily(PINK)),
    ...ducks(look, step),
    step > 0 && piece(26, -14, 1, lily(PINK)),
    step > 1 && { y: -20, art: place(6, -18, 1, footbridge(look.cloth === RED ? '#c9605a' : look.cloth)) },
    step > 2 && piece(-88, 6, 1, reeds()),
    step > 2 && piece(66, 14, 1, lily(PAPER)),
    step > 2 && piece(-58, 10, 1, lily(GOLD)),
    step > 3 && piece(68, -2, 0.4, boat(ORANGE), true),
    step > 3 && piece(88, 14, 0.85, reeds()),
  ]);
  return standing(pieces, rx * 2 + 14, step > 1 ? 76 : step > 0 ? 42 : 30);
};

const stall = (roof: string, goods: readonly string[], { wood, darkWood }: Planting): Art =>
  line('M-36 0 V-66 M36 0 V-66', darkWood, 5) +
  box(-41, -30, 82, 28, wood, 2, INK) +
  Array.from({ length: 7 }, (_, i) =>
    circle(-31 + i * 10.4, -33, 5.8, pick(goods, i), `stroke="${DARK}" stroke-width="1"`),
  ).join('') +
  Array.from({ length: 6 }, (_, i) =>
    path(`M${-48 + i * 16} -77 h16 v18 a8 8 0 0 1 -16 0Z`, i % 2 ? PAPER : roof),
  ).join('') +
  line('M-48 -77 H48', mix(roof, DARK, 0.3), 3);

const STALLS: readonly { roof: string; goods: string[]; x: number; y: number; turn: number }[] = [
  { roof: RED, goods: [ORANGE, GOLD], x: -34, y: 2, turn: -4 },
  { roof: GREEN, goods: [RED, ORANGE], x: 50, y: 10, turn: 3 },
  { roof: BLUE, goods: [PURPLE, PINK], x: 12, y: -30, turn: -2 },
  { roof: GOLD, goods: [GREEN, '#8bd17c'], x: -76, y: -24, turn: 4 },
  { roof: PINK, goods: [PAPER, BLUE], x: 82, y: -24, turn: -3 },
];

const marketGate = (): Art =>
  line('M-34 0 V-112 M34 0 V-112', '#7a5a42', 7) +
  path('M-46 -108 Q0 -140 46 -108 V-88 Q0 -118 -46 -88Z', RED, INK) +
  [-26, 0, 26].map((x, i) => circle(x, -105 - (i === 1 ? 10 : 2), 5, WARM)).join('');

const market = (look: Planting, _: number, step: number): Standing => {
  const stalls = pick([1, 2, 3, 4, 5], step);
  const pieces = keep([
    step > 0 && { y: -999, art: place(0, -8, 1, patch(step > 1 ? 108 : 92, 30, 17, '#e6cf9c', 'opacity=".7"')) },
    ...STALLS.slice(0, stalls).map(({ roof, goods, x, y, turn }) =>
      piece(step === 0 ? 0 : x, step === 0 ? 0 : y, 0.86, rotate(turn, stall(roof, goods, look))),
    ),
    step > 2 && { y: 50, art: line('M-104 0 V-96 M104 0 V-96', look.darkWood, 4) + bunting(-104, -94, 104, -94, 12) },
    step > 3 && piece(0, -44, 0.95, marketGate()),
  ]);
  return standing(pieces, step > 2 ? 226 : step > 0 ? 190 : 86, step > 3 ? 160 : step > 1 ? 100 : 74);
};

const toadstool = (colour: string): Art =>
  box(-3.5, -12, 7, 12, '#f3e8d6', 3) +
  path('M-12 -10 Q0 -28 12 -10Z', colour, INK) +
  circle(-4, -15, 2, PAPER) +
  circle(4, -14, 2, PAPER);

const treehouse = ({ darkWood, wood }: Planting): Art =>
  box(-8, -44, 16, 44, darkWood, 2, INK) +
  line('M16 0 V-38 M26 0 V-38 M16 -9 h10 M16 -19 h10 M16 -29 h10', '#c9a36a', 3) +
  box(-29, -40, 60, 6, darkWood, 2, INK) +
  box(-21, -70, 42, 31, wood, 2, INK) +
  box(-13, -61, 13, 12, WARM, 2, INK) +
  box(5, -61, 11, 21, darkWood, 2) +
  path('M-29 -68 L0 -92 L29 -68Z', '#a8554a', INK);

const owl = (): Art =>
  path('M-11 0 Q-15 -26 -9 -30 L-4 -26 H4 L9 -30 Q15 -26 11 0Z', '#9a6d4a', INK) +
  circle(-4.5, -18, 4.5, PAPER) +
  circle(4.5, -18, 4.5, PAPER) +
  circle(-4, -18, 2, DARK) +
  circle(4, -18, 2, DARK) +
  path('M-2.500 -14 h5 l-2.500 5Z', ORANGE);

const fireflies = (): Art =>
  [
    [-76, -60],
    [-30, -84],
    [62, -88],
    [88, -50],
  ]
    .map(([x = 0, y = 0]) => circle(x, y, 8, WARM, 'opacity=".3"') + circle(x, y, 3, WARM))
    .join('');

const woods = (look: Planting, count: number, step: number): Standing => {
  if (count === 1) return standing([piece(0, 0, 0.8, tree(look, 1))], 62, 72);
  const wide = step > 1;
  const over = { x: 0, y: -8, rx: wide ? 88 : 46, ry: wide ? 27 : 15 };
  const trees = scatter(Math.min(count + 1, 13), over, 5, (x, y, i) =>
    place(x, y, 0.72 + (i % 4) * 0.06, tree(look, i)),
  );
  const clearing = patch(wide ? 108 : 66, wide ? 35 : 24, 8, look.grass, 'opacity=".5"');
  const pieces = keep([
    step > 0 && { y: -999, art: place(0, -6, 1, clearing) },
    ...trees,
    wide && piece(-24, 24, 0.95, toadstool(RED)),
    wide && piece(-6, 27, 0.75, toadstool(ORANGE)),
    step > 2 && piece(30, 14, 1, treehouse(look)),
    step > 3 && piece(-62, 24, 1, line('M-20 0 H20', look.darkWood, 11) + place(-2, -5, 0.9, owl())),
    step > 3 && { y: 98, art: fireflies() },
  ]);
  return standing(pieces, wide ? 222 : 138, wide ? 108 : 88);
};

const PLACES: Readonly<Record<PlaceKind, (look: Planting, count: number, step: number) => Standing>> = {
  garden,
  orchard,
  pond,
  market,
  woods,
  playground: (look, _, step) => playground(look, step),
  campsite: (look, _, step) => campsite(look, step),
  allotment: (look, _, step) => allotment(look, step),
  bandstand: (look, _, step) => bandstand(look, step),
  harbour: (look, _, step) => harbour(look, step),
};

/** A small thing as `count` goals have made it. */
export const thingArt = (kind: ThingKind, count: number, theme: ThemeId): Standing => {
  const look = planting(theme);
  const goals = Math.max(1, Math.floor(count));
  return isMark(kind) ? markArt(kind, goals, look) : PLACES[kind](look, goals, stepOf(goals));
};
