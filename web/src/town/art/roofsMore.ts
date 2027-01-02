import {
  BLUE,
  BROWN,
  DARK,
  GOLD,
  GREEN,
  INK,
  ORANGE,
  PAPER,
  RED,
  WARM,
  WHITE,
  box,
  circle,
  ellipse,
  line,
  path,
  place,
  rotate,
} from './rig.js';
import type { Art } from './types.js';

// → docs/spec/robot-town.md#the-drawings

/** A roof stands on (0, 0), the middle of the roof line. `height` is at a width of 120. */
export interface Roof {
  height: number;
  draw: (width: number) => Art;
}

export const SLATE = '#2c3044';
export const STEEL = '#4a5162';
export const WOOD = '#7a5a42';
const BEAM = '#4b3628';
const NAVY = '#46558c';

/** The ledge that joins a thing to the walls under it. */
export const ledge = (width: number, colour: string, height = 10): Art =>
  path(`M${-width / 2 - 4} 0 v${-height} h${width + 8} v${height}Z`, colour, INK);

const castle = (width: number): Art => {
  const gap = (width - 58) / 3;
  const top = `v-12 h20 v12 h${gap - 2}`;
  return (
    path(`M${-width / 2 - 4} 0 V-40 h20 v12 h${gap - 6} ${top} v-12 h20 v12 h${gap - 6} v-12 h20 V0Z`, '#b9bccd', INK) +
    line('M0 -40 V-84', STEEL, 5) +
    path('M0 -84 l34 11 l-34 11Z', RED, INK)
  );
};

const book = (width: number): Art =>
  path(
    'M0 -12 C-20 -26 -50 -26 -70 -16 V-70 C-50 -80 -20 -80 0 -66 C20 -80 50 -80 70 -70 V-16 C50 -26 20 -26 0 -12Z',
    PAPER,
    INK,
  ) +
  line('M0 -66 V-12', DARK, 3) +
  line('M-56 -58 q22 -6 42 2 M-56 -42 q22 -6 42 2 M14 -56 q20 -8 42 -2 M14 -40 q20 -8 42 -2', '#8a93a8', 4) +
  ledge(width, WOOD);

const pen = (width: number): Art =>
  ledge(width, SLATE) +
  line('M-58 -18 q10 -14 20 0 t22 -2', BLUE, 5) +
  place(
    -4,
    -12,
    1,
    rotate(
      32,
      path('M-13 -28 L0 0 L13 -28Z', GOLD, INK) +
        box(-14, -104, 28, 78, NAVY, 5, INK) +
        box(-14, -118, 28, 18, RED, 5, INK),
    ),
  );

const SAIL = line('M0 0 V-64', BEAM, 5) + box(2, -64, 17, 46, PAPER, 0, `stroke="${BEAM}" stroke-width="2"`);

const windmill = (): Art =>
  path('M-36 0 L-22 -66 H22 L36 0Z', '#e3c9a0', INK) +
  path('M-26 -64 L0 -92 L26 -64Z', '#a8554a', INK) +
  place(
    0,
    -66,
    1,
    rotate(22, [0, 90, 180, 270].map((turn) => rotate(turn, SAIL)).join('') + circle(0, 0, 6, BEAM, INK)),
  );

const rocket = (width: number): Art =>
  ledge(width, STEEL) +
  place(
    0,
    -22,
    1.05,
    path('M-14 -4 L-30 12 V-18 L-14 -34Z M14 -4 L30 12 V-18 L14 -34Z', RED, INK) +
      path('M-16 0 V-56 Q0 -96 16 -56 V0Z', WHITE, INK) +
      circle(0, -44, 8, BLUE, INK),
  );

const tent = (width: number): Art => {
  const half = width / 2 + 10;
  const strip = (half * 2) / 6;
  const cloth = [0, 1, 2, 3, 4, 5]
    .map((i) => path(`M0 -84 L${-half + i * strip} 0 h${strip}Z`, i % 2 ? PAPER : RED))
    .join('');
  return (
    cloth +
    path(`M0 -84 L${-half} 0 H${half}Z`, 'none', INK) +
    line('M0 -84 V-112', STEEL, 4) +
    path('M0 -112 l26 9 l-26 9Z', GOLD, INK)
  );
};

const PILES = [
  [-38, 3],
  [38, 4],
  [0, 6],
] as const;

const coins = (): Art =>
  PILES.map(([x, count]) =>
    Array.from({ length: count }, (_, i) => ellipse(x, -7 - i * 12, 21, 9, GOLD, INK)).join(''),
  ).join('');

const parcel = (): Art =>
  box(-46, -62, 92, 62, BROWN, 3, INK) +
  box(-9, -61, 18, 60, '#e3c9a0') +
  line('M22 -22 h16 m-6 -7 l7 7 l-7 7', DARK, 4);

const fish = (width: number): Art =>
  ledge(width, '#5f9bc9', 7) +
  place(
    0,
    -6,
    1,
    path(
      'M34 -26 C48 -34 50 -54 44 -72 C60 -68 72 -58 74 -46 C84 -38 88 -24 84 -10 C66 -6 48 -12 34 -22Z',
      ORANGE,
      INK,
    ) +
      path('M-24 -44 C-16 -66 14 -66 26 -42Z', '#e0703f', INK) +
      path('M-64 -22 C-50 -54 14 -58 44 -24 C20 2 -46 4 -64 -22Z', ORANGE, INK) +
      line('M-22 -42 q12 20 0 36', '#e0703f', 4) +
      path('M-10 -20 q20 -4 24 10 q-18 4 -24 -10Z', '#e0703f', INK) +
      circle(-40, -28, 9, PAPER, INK) +
      circle(-42, -28, 3.5, DARK) +
      line('M-62 -18 q8 4 12 -1', DARK, 3),
  );

const lighthouse = (width: number): Art =>
  path('M0 -62 L-190 -104 V-22Z', '#fff3b0', 'opacity="0.2"') +
  ledge(width, SLATE, 14) +
  path('M-34 -14 L-26 -48 H26 L34 -14Z', PAPER, INK) +
  path('M-31 -26 L-28 -38 H28 L31 -26Z', RED) +
  box(-20, -78, 40, 30, WARM, 0, `stroke="${SLATE}" stroke-width="4"`) +
  path('M-28 -78 L0 -106 L28 -78Z', RED, INK);

const arrows = (width: number): Art =>
  ledge(width, SLATE, 12) +
  place(
    0,
    -54,
    1,
    line('M30 -14 A33 33 0 1 0 32 14', DARK, 20) +
      path('M14 -18 L46 -34 L44 2Z', GREEN, INK) +
      line('M30 -14 A33 33 0 1 0 32 14', GREEN, 13),
  );

export const MORE_ROOFS = {
  lighthouse: { height: 108, draw: lighthouse },
  arrows: { height: 98, draw: arrows },
  castle: { height: 86, draw: castle },
  book: { height: 80, draw: book },
  pen: { height: 124, draw: pen },
  windmill: { height: 132, draw: windmill },
  rocket: { height: 104, draw: rocket },
  tent: { height: 114, draw: tent },
  coins: { height: 78, draw: coins },
  parcel: { height: 64, draw: parcel },
  fish: { height: 80, draw: fish },
} satisfies Record<string, Roof>;
