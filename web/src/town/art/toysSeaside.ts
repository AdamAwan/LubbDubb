import type { ToyId } from '../../types.js';
import {
  BLUE,
  BRIGHT,
  BROWN,
  DARK,
  GOLD,
  GREEN,
  GREY,
  INK,
  ORANGE,
  PAPER,
  PINK,
  RED,
  WHITE,
  box,
  circle,
  ellipse,
  line,
  path,
  place,
  rotate,
} from './rig.js';
import type { Art, Standing } from './types.js';

// → docs/spec/robot-town.md#the-drawings

const SAND = '#ecd09a';
const SAND_DARK = '#cfae72';

const toy = (width: number, height: number, ...parts: Art[]): Standing => ({ art: parts.join(''), width, height });

const moving = (name: string, art: Art): Art => `<g class="${name}">${art}</g>`;

const mound = (half: number, height: number): Art =>
  path(
    `M${String(-half)} 0 Q${String(-half * 0.5)} ${String(-height * 1.6)} 0 ${String(-height)} T${String(half)} 0Z`,
    SAND,
    INK,
  );

const duck = (): Art =>
  place(
    -2,
    -1,
    0.8,
    path(
      'M-64 -40 Q-84 -64 -60 -62 Q-20 -58 6 -58 C-14 -116 66 -122 62 -74 Q60 -58 52 -50 Q64 -2 10 0 H-20 Q-58 0 -64 -40Z',
      '#ffd84d',
      INK,
    ) +
      path('M58 -84 q32 2 30 12 q-14 10 -32 2Z', ORANGE, INK) +
      circle(38, -86, 6, DARK) +
      circle(40, -88, 2, PAPER) +
      line('M-34 -40 q22 26 44 2', '#d9a92c', 5),
  );

const KITE_TAIL =
  line('M12 -44 q16 10 6 20 q-10 10 6 20', GREY, 3) +
  [
    [20, -30, BLUE],
    [17, -14, GOLD],
  ]
    .map(([x, y, colour]) =>
      place(Number(x), Number(y), 1, path('M0 0 L-9 -6 V6Z M0 0 L9 -6 V6Z', String(colour), INK)),
    )
    .join('');

const kite = (): Art =>
  line('M12 -74 Q-28 -50 -32 0', WHITE, 2.5) +
  path('M-38 0 L-35 -14 H-29 L-26 0Z', BROWN, INK) +
  moving(
    'tw-sway',
    KITE_TAIL +
      path('M16 -118 L12 -82 L-18 -86Z', RED) +
      path('M16 -118 L44 -78 L12 -82Z', GOLD) +
      path('M-18 -86 L12 -82 L12 -44Z', BLUE) +
      path('M44 -78 L12 -82 L12 -44Z', GREEN) +
      path('M16 -118 L44 -78 L12 -44 L-18 -86Z', 'none', INK) +
      line('M16 -117 L12 -46 M-17 -86 L43 -78', DARK, 2),
  );

const gnome = (): Art =>
  path('M-20 0 q-4 -12 8 -14 h10 V0Z M20 0 q4 -12 -8 -14 h-10 V0Z', '#6b4c3a', INK) +
  path('M-24 -10 Q-26 -46 0 -48 Q26 -46 24 -10Z', '#5b7fc7', INK) +
  box(-24, -24, 48, 8, '#6b4c3a', 0, INK) +
  box(-6, -26, 12, 12, GOLD, 2, INK) +
  path('M-21 -58 Q-22 -26 0 -18 Q22 -26 21 -58Z', PAPER, INK) +
  path('M-17 -60 Q-18 -46 0 -45 Q18 -46 17 -60Z', '#f3c7a4') +
  circle(-8, -56, 2.6, DARK) +
  circle(8, -56, 2.6, DARK) +
  circle(0, -49, 5.5, '#eb9a82', INK) +
  path('M-25 -58 Q-14 -92 6 -108 Q18 -84 25 -58 Q0 -68 -25 -58Z', RED, INK);

const FLAMINGO_LEGS = 'M0 -46 V-4 H10 M8 -46 L20 -28 L4 -24';

const flamingo = (): Art =>
  line(FLAMINGO_LEGS, DARK, 9) +
  line(FLAMINGO_LEGS, '#f08a72', 4) +
  path('M-36 -58 Q-20 -84 10 -76 Q30 -68 22 -52 Q8 -36 -14 -44 Q-24 -46 -36 -58Z', '#f58fae', INK) +
  line('M-20 -58 Q-6 -46 8 -58', PINK, 5) +
  line('M16 -64 Q42 -74 24 -90 Q12 -100 22 -108', DARK, 16) +
  line('M16 -64 Q42 -74 24 -90 Q12 -100 22 -108', '#f58fae', 10) +
  circle(23, -107, 10, '#f58fae', INK) +
  path('M31 -112 Q46 -110 40 -94 Q36 -100 30 -101Z', '#fff0d8', INK) +
  path('M43 -106 Q45 -99 40 -94 Q38 -98 36.500 -100Z', DARK) +
  circle(24, -109, 2.6, DARK);

const tower = (x: number, top: number): Art =>
  path(
    `M${String(x - 15)} 0 L${String(x - 13)} ${String(top)} v-8 h7 v5 h4 v-5 h6 v5 h4 v-5 h7 v8 L${String(x + 15)} 0Z`,
    SAND,
    INK,
  ) + path(`M${String(x - 4)} ${String(top + 22)} v-7 q4 -6 8 0 v7Z`, '#8b6a3c');

const sandcastle = (): Art =>
  line('M-30 -62 V-90', BROWN, 3.5) +
  moving('tw-sway tw-from-left', path('M-29 -90 L-9 -83 L-29 -75Z', RED, INK)) +
  path('M-22 0 V-36 h9 v5 h6 v-5 h12 v5 h6 v-5 h9 V0Z', SAND_DARK, INK) +
  tower(-30, -58) +
  tower(28, -48) +
  path('M-11 0 v-14 q10 -14 20 0 V0Z', '#8b6a3c', INK) +
  path('M-58 0 Q-48 -12 -36 -6 Q-28 0 -20 0Z M20 0 Q32 -10 44 -6 Q54 -6 58 0Z', SAND, INK) +
  path('M44 -8 q-10 -4 -7 -12 q7 -7 14 0 q3 8 -7 12Z', '#f3a6c0', INK);

const beachBall = (): Art =>
  rotate(
    -22,
    circle(0, -38, 36, PAPER) +
      path('M0 -74 A36 36 0 0 0 0 -2 Q-50 -38 0 -74Z', RED) +
      path('M0 -74 Q-18 -38 0 -2 Q18 -38 0 -74Z', BLUE) +
      path('M0 -74 A36 36 0 0 1 0 -2 Q50 -38 0 -74Z', GOLD) +
      circle(0, -38, 36, 'none', INK) +
      circle(0, -69, 6, PAPER, INK),
    0,
    -38,
  ) + line('M-28 -32 q-1 -12 6 -20', PAPER, 4, 'opacity=".8"');

/** One stripe of the seat, `from` and `to` being how far across it is. */
const canvas = (from: number, to: number, colour: string): Art => {
  const at = (across: number, x: number, y: number): string => `${String(x + across * 34)} ${String(y - across * 10)}`;
  return path(
    `M${at(from, 12, -78)} Q${at(from, 0, -24)} ${at(from, -38, -32)} L${at(to, -38, -32)} Q${at(to, 0, -24)} ${at(to, 12, -78)}Z`,
    colour,
  );
};

const deckchair = (): Art =>
  line('M46 -88 L2 -8 M-4 -42 L54 -8', DARK, 9) +
  line('M46 -88 L2 -8 M-4 -42 L54 -8', '#8b6a3c', 5) +
  [RED, PAPER, RED, PAPER, RED].map((colour, i) => canvas(i / 5, (i + 1) / 5, colour)).join('') +
  path('M12 -78 Q0 -24 -38 -32 L-4 -42 Q34 -34 46 -88Z', 'none', INK) +
  line('M12 -78 L-32 -2 M-38 -32 L22 -2', DARK, 9) +
  line('M12 -78 L-32 -2 M-38 -32 L22 -2', BROWN, 5) +
  line('M9 -78 L49 -90 M-41 -31 L-1 -43', DARK, 9) +
  line('M9 -78 L49 -90 M-41 -31 L-1 -43', BROWN, 5);

const parasol = (): Art =>
  place(
    -7,
    -2,
    1,
    rotate(
      8,
      line('M0 -6 V-103', DARK, 9) +
        line('M0 -6 V-103', BROWN, 5) +
        path(
          'M-58 -66 C-52 -116 52 -116 58 -66 Q46 -76 35 -66 Q23 -76 12 -66 Q0 -76 -12 -66 Q-23 -76 -35 -66 Q-46 -76 -58 -66Z',
          PAPER,
        ) +
        path('M-58 -66 C-52 -92 -28 -103 0 -103.500 Q-28 -94 -35 -66 Q-46 -76 -58 -66Z', RED) +
        path('M-12 -66 Q-12 -94 0 -103.500 Q12 -94 12 -66 Q0 -76 -12 -66Z', RED) +
        path('M58 -66 C52 -92 28 -103 0 -103.500 Q28 -94 35 -66 Q46 -76 58 -66Z', RED) +
        path(
          'M-58 -66 C-52 -116 52 -116 58 -66 Q46 -76 35 -66 Q23 -76 12 -66 Q0 -76 -12 -66 Q-23 -76 -35 -66 Q-46 -76 -58 -66Z',
          'none',
          INK,
        ) +
        circle(0, -107, 5, GOLD, INK),
    ),
  ) + mound(26, 9);

const iceCream = (): Art =>
  mound(24, 8) +
  path('M10 -92 L22 -116 L31 -111 L20 -86Z', '#7a5138', INK) +
  path('M-21 -56 L0 -3 L21 -56Z', '#e0a95f', INK) +
  line('M-13 -52 L5 -18 M-2 -52 L9 -30 M13 -52 L-5 -18 M2 -52 L-9 -30', '#b9803c', 2.5) +
  circle(0, -88, 18, '#fff3d6', INK) +
  path(
    'M-26 -58 Q-28 -84 0 -84 Q28 -84 26 -58 Q20 -50 13 -57 Q7 -46 0 -56 Q-8 -46 -13 -57 Q-20 -50 -26 -58Z',
    '#f3a6c0',
    INK,
  ) +
  circle(-4, -108, 6, RED, INK) +
  line('M-14 -72 l4 3 M8 -76 l4 -3 M-1 -66 l4 2 M15 -66 l2 -3', BLUE, 3);

const bunting = (): Art => {
  const flags = [-44, -26, -9, 9, 26, 44]
    .map((x, i) => {
      const y = -78 + (1 - (x / 54) ** 2) * 18;
      return path(
        `M${String(x - 8)} ${String(y - 1)} H${String(x + 8)} L${String(x)} ${String(y + 21)}Z`,
        BRIGHT[i] ?? RED,
        INK,
      );
    })
    .join('');
  return (
    line('M-56 -3 V-82 M56 -3 V-82', DARK, 9) +
    line('M-56 -3 V-82 M56 -3 V-82', BROWN, 5) +
    circle(-56, -86, 5, GOLD, INK) +
    circle(56, -86, 5, GOLD, INK) +
    line('M-54 -79 Q0 -42 54 -79', WHITE, 3) +
    moving('tw-sway tw-from-top', flags)
  );
};

const bucket = (): Art =>
  place(
    -9,
    0,
    1,
    line('M-36 -46 Q-12 -92 14 -46', DARK, 8) +
      line('M-36 -46 Q-12 -92 14 -46', WHITE, 4) +
      path('M-36 -48 Q-24 -66 -10 -60 Q6 -66 14 -48Z', SAND, INK) +
      path('M-40 -48 H18 L10 -1 H-32Z', RED, INK) +
      box(-43, -53, 64, 9, '#c94d4d', 4, INK) +
      path('M-11 -36 l4 8 l9 1 l-7 6 l2 9 l-8 -5 l-8 5 l2 -9 l-7 -6 l9 -1Z', GOLD, INK) +
      rotate(
        14,
        line('M36 -34 V-72', DARK, 9) +
          line('M36 -34 V-72', BLUE, 5) +
          box(26, -80, 20, 8, BLUE, 4, INK) +
          path('M24 -36 H48 V-12 Q36 4 24 -12Z', BLUE, INK),
        36,
        0,
      ),
  );

const seagull = (): Art =>
  path('M-12 0 V-34 h24 V0Z', '#8a6446', INK) +
  line('M-5 -8 V-22 M4 -6 V-26', '#6b4c3a', 2.5) +
  box(-15, -40, 30, 9, '#a5825a', 3, INK) +
  line('M-5 -52 V-41 M5 -52 V-41', ORANGE, 4) +
  path('M-46 -62 L-22 -72 Q-10 -82 6 -84 Q6 -106 22 -104 Q38 -102 34 -86 Q32 -52 0 -50 Q-20 -50 -46 -62Z', PAPER, INK) +
  path('M-50 -66 Q-24 -82 6 -74 Q-4 -56 -30 -58Z', '#9aa3b5', INK) +
  path('M-50 -66 L-34 -72 L-32 -59Z', DARK) +
  path('M34 -94 L50 -88 L34 -85Z', GOLD, INK) +
  circle(26, -93, 3, DARK);

const crab = (): Art =>
  line('M-26 -18 L-42 -14 L-46 -2 M-22 -12 L-32 -2 M26 -18 L42 -14 L46 -2 M22 -12 L32 -2', DARK, 8) +
  line('M-26 -18 L-42 -14 L-46 -2 M-22 -12 L-32 -2 M26 -18 L42 -14 L46 -2 M22 -12 L32 -2', '#e0555a', 4) +
  line('M-28 -30 Q-46 -30 -44 -44 M28 -30 Q46 -30 44 -44', DARK, 10) +
  line('M-28 -30 Q-46 -30 -44 -44 M28 -30 Q46 -30 44 -44', '#e0555a', 5) +
  path('M-44 -42 Q-64 -52 -52 -70 L-46 -58 L-36 -70 Q-30 -48 -44 -42Z', RED, INK) +
  path('M44 -42 Q64 -52 52 -70 L46 -58 L36 -70 Q30 -48 44 -42Z', RED, INK) +
  line('M-10 -40 V-54 M10 -40 V-54', DARK, 7) +
  path('M-34 -24 Q-32 -46 0 -46 Q32 -46 34 -24 Q26 -6 0 -6 Q-26 -6 -34 -24Z', RED, INK) +
  [-10, 10].map((x) => circle(x, -56, 7, PAPER, INK) + circle(x + 1, -55, 3, DARK)).join('') +
  line('M-8 -22 q8 8 16 0', DARK, 4) +
  circle(-20, -24, 4, '#ff9a92') +
  circle(20, -24, 4, '#ff9a92');

const BOTTLE = 'M-20 2 V-46 Q-20 -58 -8 -64 V-82 H8 V-64 Q20 -58 20 -46 V2Z';

const messageBottle = (): Art =>
  place(
    0,
    -9,
    0.96,
    rotate(
      16,
      path(BOTTLE, '#7cc7a5') +
        box(-9, -48, 20, 42, '#fbf3dc', 3, INK) +
        line('M-4 -40 h10 M-4 -33 h10 M-4 -18 h7', BROWN, 2.5) +
        box(-10, -29, 22, 6, RED, 1) +
        path(BOTTLE, GREEN, `fill-opacity=".25" ${INK}`) +
        line('M-13 -44 V-20', PAPER, 4, 'opacity=".8"') +
        box(-7, -94, 14, 15, '#c99a62', 2, INK) +
        box(-11, -83, 22, 7, '#7cc7a5', 3, INK),
    ),
  ) + path('M-43 0 Q-32 -16 -14 -13 Q8 -20 22 -12 Q34 -12 43 0Z', SAND, INK);

const windsock = (): Art =>
  path('M-34 0 Q-26 -10 -18 0Z', GREY, INK) +
  line('M-26 -2 V-108', DARK, 8) +
  line('M-26 -2 V-108', WHITE, 4) +
  circle(-26, -111, 5, GOLD, INK) +
  moving(
    'tw-sway tw-from-left',
    path('M-22 -106 L-2 -103 V-69 L-22 -66Z', ORANGE) +
      path('M-2 -103 L16 -98 V-70 L-2 -69Z', PAPER) +
      path('M16 -98 L32 -92 V-69 L16 -70Z', ORANGE) +
      path('M32 -92 L46 -84 L44 -66 L32 -69Z', PAPER) +
      path('M-22 -106 L-2 -103 L16 -98 L32 -92 L46 -84 L44 -66 L32 -69 L16 -70 L-2 -69 L-22 -66Z', 'none', INK) +
      ellipse(-22, -86, 6, 20, '#a8553a', INK),
  );

const pinwheel = (): Art =>
  line('M0 -2 V-72', DARK, 8) +
  line('M0 -2 V-72', PAPER, 4) +
  place(
    0,
    -72,
    1,
    moving(
      'tw-spin',
      [RED, GOLD, GREEN, BLUE]
        .map((colour, i) =>
          rotate(
            i * 90,
            path('M0 0 L0 -36 Q26 -34 24 -10Z', colour, INK) + path('M0 0 L24 -10 L10 -3Z', DARK, 'opacity=".25"'),
          ),
        )
        .join(''),
    ) + circle(0, 0, 6, PAPER, INK),
  ) +
  path('M-16 0 Q0 -14 16 0Z', '#4f8f5f', INK);

const rubberRing = (): Art =>
  circle(0, -44, 31, 'none', `stroke="${DARK}" stroke-width="28"`) +
  circle(0, -44, 31, 'none', `stroke="${PAPER}" stroke-width="22"`) +
  circle(
    0,
    -44,
    31,
    'none',
    `stroke="${RED}" stroke-width="22" pathLength="8" stroke-dasharray="1 1" stroke-dashoffset=".5"`,
  ) +
  line('M-27 -65 Q-16 -78 0 -79', PAPER, 4, 'opacity=".7"');

const treasure = (): Art =>
  path('M-42 -40 L-36 -74 Q0 -88 36 -74 L42 -40Z', '#7a5138', INK) +
  path('M-36 -42 L-31 -68 Q0 -80 31 -68 L36 -42Z', '#4b3222') +
  [
    [-26, -44],
    [-12, -50],
    [4, -53],
    [19, -49],
    [29, -43],
    [-4, -43],
    [12, -42],
  ]
    .map(([x = 0, y = 0]) => circle(x, y, 9, GOLD, INK))
    .join('') +
  path('M-20 -52 l6 -9 h10 l6 9 l-11 11Z', BLUE, INK) +
  box(-44, -40, 88, 39, '#a5703f', 4, INK) +
  line('M-41 -21 H41', '#7a5138', 3) +
  box(-34, -40, 9, 39, GOLD, 0, INK) +
  box(25, -40, 9, 39, GOLD, 0, INK) +
  box(-10, -44, 20, 21, GOLD, 4, INK) +
  circle(0, -36, 3, DARK) +
  line('M0 -35 V-29', DARK, 3);

const ANCHOR = 'M0 -80 V-14 M-20 -66 H20 M-36 -38 Q-34 -8 0 -8 Q34 -8 36 -38';

const anchor = (): Art =>
  rotate(
    9,
    circle(0, -93, 10, 'none', `stroke="${DARK}" stroke-width="12"`) +
      circle(0, -93, 10, 'none', 'stroke="#6d7fa8" stroke-width="6"') +
      line(ANCHOR, DARK, 16) +
      path('M-46 -32 L-35 -52 L-22 -34Z M46 -32 L35 -52 L22 -34Z', '#6d7fa8', INK) +
      line(ANCHOR, '#6d7fa8', 10) +
      line('M-3 -76 V-22', '#a9b8d8', 3),
  ) +
  line('M8 -78 Q36 -84 26 -66 Q-16 -58 -12 -44 Q30 -44 24 -26 Q18 -8 50 -5', DARK, 8) +
  line('M8 -78 Q36 -84 26 -66 Q-16 -58 -12 -44 Q30 -44 24 -26 Q18 -8 50 -5', SAND, 4);

const surfboard = (): Art =>
  place(
    0,
    -7,
    0.96,
    rotate(
      7,
      path('M0 -120 C28 -92 27 -26 14 4 H-14 C-27 -26 -28 -92 0 -120Z', '#7fd6d0', INK) +
        path('M-23 -66 Q0 -56 23 -66 L22.500 -48 Q0 -38 -22.500 -48Z', PAPER) +
        path('M-22.500 -44 Q0 -34 22.500 -44 L21 -32 Q0 -22 -21 -32Z', RED) +
        line('M0 -112 V4', DARK, 2, 'opacity=".5"') +
        circle(0, -84, 9, GOLD, INK),
    ),
  ) + mound(34, 11);

type SeasideToy = Extract<
  ToyId,
  | 'duck'
  | 'kite'
  | 'gnome'
  | 'flamingo'
  | 'sandcastle'
  | 'beach-ball'
  | 'deckchair'
  | 'parasol'
  | 'ice-cream'
  | 'bunting'
  | 'bucket'
  | 'seagull'
  | 'crab'
  | 'message-bottle'
  | 'windsock'
  | 'pinwheel'
  | 'rubber-ring'
  | 'treasure'
  | 'anchor'
  | 'surfboard'
>;

export const SEASIDE_TOYS: Readonly<Record<SeasideToy, Standing>> = {
  duck: toy(144, 96, duck()),
  kite: toy(96, 124, kite()),
  gnome: toy(56, 112, gnome()),
  flamingo: toy(92, 122, flamingo()),
  sandcastle: toy(120, 94, sandcastle()),
  'beach-ball': toy(78, 78, beachBall()),
  deckchair: toy(122, 98, deckchair()),
  parasol: toy(134, 116, parasol()),
  'ice-cream': toy(68, 120, iceCream()),
  bunting: toy(126, 94, bunting()),
  bucket: toy(110, 90, bucket()),
  seagull: toy(106, 108, seagull()),
  crab: toy(120, 74, crab()),
  'message-bottle': toy(90, 98, messageBottle()),
  windsock: toy(96, 118, windsock()),
  pinwheel: toy(80, 112, pinwheel()),
  'rubber-ring': toy(92, 92, rubberRing()),
  treasure: toy(92, 86, treasure()),
  anchor: toy(108, 108, anchor()),
  surfboard: toy(72, 124, surfboard()),
};
