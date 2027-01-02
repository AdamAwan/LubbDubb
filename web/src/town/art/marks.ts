import type { MarkKind } from '../../types.js';
import {
  BLUE,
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
  ellipse,
  line,
  mix,
  path,
  place,
  rotate,
} from './rig.js';
import type { Art, Standing } from './types.js';
import { pick, piece, standing, type Piece, type Planting } from './planting.js';

// → docs/spec/robot-town.md#small-things

const BOLD: readonly string[] = [RED, BLUE, GOLD];

const pole = ({ theme, pole: colour }: Planting, d: string, width: number): Art =>
  theme === 'sweets'
    ? line(d, PAPER, width) +
      `<path d="${d}" fill="none" stroke="${RED}" stroke-width="${width}" stroke-dasharray="7 7"/>`
    : line(d, colour, width);

const postbox = (_: Planting, i: number): Art => {
  const colour = pick(BOLD, i);
  return (
    path('M-19 0 V-62 Q0 -84 19 -62 V0Z', colour, INK) +
    path('M-23 -60 Q0 -88 23 -60 Q0 -68 -23 -60Z', mix(colour, DARK, 0.18), INK) +
    box(-11, -52, 22, 6, DARK, 2) +
    box(-10, -39, 20, 14, PAPER, 2) +
    line('M-6 -34 h12 M-6 -30 h8', GREY, 2) +
    box(-22, -6, 44, 7, mix(colour, DARK, 0.3), 2, INK)
  );
};

const phonebox = (_: Planting, i: number): Art => {
  const colour = pick([RED, BLUE, '#5fae82'], i);
  const panes = [0, 1, 2].flatMap((row) =>
    [0, 1].map((across) => box(-15 + across * 16, -74 + row * 20, 14, 17, WARM, 2)),
  );
  return (
    box(-23, -92, 46, 92, colour, 4, INK) +
    path('M-26 -90 Q0 -112 26 -90Z', mix(colour, DARK, 0.18), INK) +
    box(-14, -88, 28, 8, PAPER, 2) +
    panes.join('') +
    line('M10 -30 v10', DARK, 3) +
    box(-26, -6, 52, 8, mix(colour, DARK, 0.3), 2, INK)
  );
};

const arrow = (y: number, colour: string, right: boolean): Art =>
  place(
    0,
    y,
    1,
    path('M-26 -8 H20 L31 0 L20 8 H-26Z', colour, INK) + line('M-16 0 h24', DARK, 2.5, 'opacity=".55"'),
    !right,
  );

const signpost = (look: Planting, count: number): Art =>
  pole(look, 'M0 0 V-96', 7) +
  Array.from({ length: Math.min(4, count + 1) }, (_, i) =>
    rotate(
      (i % 2 ? 1 : -1) * 4,
      arrow(-86 + i * 20, pick([GOLD, BLUE, '#7fd0a0', RED], i), i % 2 === 0),
      0,
      -86 + i * 20,
    ),
  ).join('') +
  circle(0, -98, 5, GOLD, INK);

const bike = (colour: string): Art =>
  [-19, 19].map((x) => circle(x, -14, 13, 'none', `stroke="${DARK}" stroke-width="4"`)).join('') +
  line('M-19 -14 L-6 -36 H14 L0 -14 H-19 M0 -14 L-8 -42 M14 -36 L19 -14 M14 -36 L12 -46 h9', colour, 4.5) +
  line('M-14 -43 h12', DARK, 5);

const scarecrow = ({ darkWood }: Planting, i: number): Art =>
  line('M0 0 V-62 M-30 -52 H30', darkWood, 6) +
  path('M-18 -58 H18 L22 -20 H-22Z', pick(['#7fa3c9', '#c97f9b', '#8bb79a'], i), INK) +
  line('M-12 -36 h8 M4 -30 h9', GOLD, 4) +
  line('M-28 -52 l-9 -5 M-28 -52 l-10 3 M28 -52 l9 -5 M28 -52 l10 3', '#e8c66a', 4) +
  circle(0, -74, 15, '#f0d9a8', INK) +
  circle(-5, -76, 2.3, DARK) +
  circle(5, -76, 2.3, DARK) +
  line('M-5 -69 q5 4 10 0', DARK, 2.5) +
  path('M-24 -84 Q0 -92 24 -84 L12 -86 L8 -104 H-8 L-12 -86Z', '#a8754a', INK);

const lamppost = (look: Planting, i: number): Art =>
  [30, 20].map((radius) => circle(0, -104, radius, '#ffdf96', 'opacity=".16"')).join('') +
  pole(look, 'M0 0 V-90', 6) +
  line('M-11 0 h22', look.pole, 8) +
  circle(0, -104, 14, '#ffe7ab', `stroke="${look.pole}" stroke-width="4"`) +
  line('M-9 -120 H9', look.pole, 5) +
  (i === 0 ? '' : circle(-15, -70, 8, pick(['#d9607e', '#8ab4ff'], i), INK) + line('M0 -78 H-15', look.pole, 3));

const noticeboard = ({ darkWood, wood }: Planting, count: number): Art =>
  line('M-36 0 V-74 M36 0 V-74', darkWood, 7) +
  box(-44, -76, 88, 52, wood, 4, INK) +
  path('M-52 -74 L0 -94 L52 -74Z', mix(darkWood, DARK, 0.15), INK) +
  Array.from({ length: Math.min(6, count * 2) }, (_, i) => {
    const [x, y] = [-29 + (i % 3) * 29, -64 + Math.floor(i / 3) * 21];
    return rotate(
      ((i * 37) % 15) - 7,
      box(x - 10, y - 6, 20, 17, pick([PAPER, '#ffe7ab', '#cfe3ff', '#ffd3e4'], i), 1) + circle(x, y - 4, 2, RED),
      x,
      y,
    );
  }).join('');

/** A robot on a plinth, holding up what it is proud of. */
const statue = (_: Planting, i: number): Art => {
  const stone = pick(['#b9bccd', '#d8b25a', '#b98d6c'], i);
  const dark = mix(stone, DARK, 0.3);
  return (
    box(-27, -16, 54, 16, dark, 2, INK) +
    box(-21, -30, 42, 15, stone, 2, INK) +
    line('M-7 -32 V-44 M7 -32 V-44', dark, 7) +
    box(-14, -62, 28, 22, stone, 7, INK) +
    line('M13 -57 L24 -80 M-13 -57 L-20 -46', dark, 6) +
    box(-19, -90, 38, 28, stone, 10, INK) +
    circle(-7, -76, 3.5, DARK) +
    circle(7, -76, 3.5, DARK) +
    line('M-4 -69 q4 4 8 0', DARK, 2.5) +
    path('M25 -98 l4 8 l9 1 l-7 6 l2 9 l-8 -5 l-8 5 l2 -9 l-7 -6 l9 -1Z', GOLD, INK)
  );
};

const clock = (look: Planting, i: number): Art =>
  pole(look, 'M0 0 V-76', 9) +
  box(-15, -8, 30, 9, look.pole, 3, INK) +
  circle(0, -92, 24, pick(['#46558c', '#a8554a', '#2f6b57'], i), INK) +
  circle(0, -92, 17, PAPER) +
  line(pick(['M0 -92 V-104 M0 -92 L8 -88', 'M0 -92 V-103 M0 -92 L-9 -92', 'M0 -92 V-80 M0 -92 L9 -98'], i), DARK, 3) +
  path('M-7 -115 L0 -128 L7 -115Z', GOLD, INK);

const fountain = ({ water }: Planting, count: number): Art => {
  const shine = mix(water, '#ffffff', 0.35);
  const reach = count > 1 ? 1 : 0.8;
  const jets = [-1, -0.5, 0.5, 1].map((side) =>
    line(
      `M0 -62 Q${side * 26 * reach} -104 ${side * 50 * reach} -10`,
      '#bfe3ff',
      4,
      'stroke-dasharray="9 11" opacity=".9"',
    ),
  );
  return (
    ellipse(0, 0, 76, 21, '#8c90a6', INK) +
    ellipse(0, -6, 66, 15, water) +
    path('M-8 -6 V-52 h16 V-6Z', '#a6aabd', INK) +
    (count > 1 ? ellipse(0, -30, 44, 11, '#a6aabd', INK) + ellipse(0, -33, 37, 7, shine) : '') +
    ellipse(0, -54, 30, 8, '#a6aabd', INK) +
    ellipse(0, -57, 24, 5, shine) +
    jets.join('') +
    (count > 2 ? circle(0, -74, 9, GOLD, INK) + circle(-3, -77, 2.5, WHITE) : '')
  );
};

const ROW: readonly (readonly [number, number, number][])[] = [
  [[0, 0, 1]],
  [
    [-27, -9, 0.92],
    [25, 3, 1],
  ],
  [
    [-46, -3, 0.92],
    [0, -14, 0.9],
    [44, 5, 1],
  ],
];

const repeated = (count: number, gap: number, draw: (i: number) => Art): Piece[] =>
  pick(ROW, Math.min(3, count) - 1).map(([x, y, scale], i) => piece(x * gap, y, scale, draw(i)));

const single =
  (draw: (look: Planting, count: number) => Art, width: number, height: number) => (look: Planting, count: number) =>
    standing([piece(0, 0, 1, draw(look, count))], width, height);

const several =
  (draw: (look: Planting, i: number) => Art, gap: number, width: number, height: number) =>
  (look: Planting, count: number): Standing => {
    const extra = (Math.min(3, count) - 1) * 46 * gap;
    return standing(
      repeated(count, gap, (i) => draw(look, i)),
      width + extra,
      height,
    );
  };

const bikes = ({ pole: metal }: Planting, count: number): Standing => {
  const many = Math.min(5, count + 1);
  const row = Array.from({ length: many }, (_, i) =>
    piece((i - (many - 1) / 2) * 27, (i % 2) * 7 - 4, 0.9, bike(pick([RED, BLUE, GOLD, '#5fae82', '#d9607e'], i))),
  );
  const rack = piece(0, -9, 1, line(`M${-many * 15} 0 v-15 h${many * 30} v15`, metal, 5));
  return standing([rack, ...row], many * 27 + 40, 50);
};

const MARKS: Readonly<Record<MarkKind, (look: Planting, count: number) => Standing>> = {
  postbox: several(postbox, 1, 48, 84),
  phonebox: several(phonebox, 1.15, 54, 108),
  signpost: single(signpost, 66, 104),
  bikes,
  scarecrow: several(scarecrow, 1.5, 78, 106),
  lamppost: several(lamppost, 1.1, 60, 136),
  noticeboard: single(noticeboard, 106, 96),
  statue: several(statue, 1.35, 64, 104),
  clock: several(clock, 1.15, 50, 130),
  fountain: single(fountain, 156, 106),
};

export const isMark = (kind: string): kind is MarkKind => kind in MARKS;

export const markArt = (kind: MarkKind, count: number, look: Planting): Standing => MARKS[kind](look, count);
