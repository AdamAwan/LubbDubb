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
  PURPLE,
  RED,
  WARM,
  WHITE,
  box,
  circle,
  ellipse,
  line,
  noise,
  path,
  place,
  rotate,
} from './rig.js';
import type { Art, Standing } from './types.js';

// → docs/spec/robot-town.md#the-drawings

const toy = (width: number, height: number, ...parts: Art[]): Standing => ({ art: parts.join(''), width, height });

const moving = (name: string, art: Art): Art => `<g class="${name}">${art}</g>`;

/** A thin bar with the outline everything wears. */
const bar = (d: string, colour: string, width: number): Art => line(d, DARK, width + 5) + line(d, colour, width);

const sparkle = (x: number, y: number, size: number): Art => {
  const s = String(size);
  return place(x, y, 1, path(`M0 -${s} Q1 -1 ${s} 0 Q1 1 0 ${s} Q-1 1 -${s} 0 Q-1 -1 0 -${s}Z`, PAPER));
};

const TILES = ['#c9d3ea', '#8fa3cf', '#e9eefb', PURPLE, BLUE, '#b3bfdc', PINK];

const discoBall = (): Art => {
  const rows = [-24, -14, -4, 6, 16].map((y, row) => {
    const half = Math.sqrt(31 * 31 - (y + 4) ** 2);
    return [-1, -0.68, -0.3, 0.3, 0.68]
      .map((from, i) => {
        const to = [-0.68, -0.3, 0.3, 0.68, 1][i] ?? 1;
        const colour = TILES[Math.floor(noise(row * 7 + i + 2) * TILES.length)] ?? BLUE;
        return box(half * from, y, half * (to - from), 9, colour, 1.5, `stroke="${DARK}" stroke-width="1.5"`);
      })
      .join('');
  });
  return (
    path('M-50 0 Q-34 -16 -18 0Z', GREY, INK) +
    bar('M-34 -9 V-98 Q-34 -110 -22 -110 H8 V-94', GREY, 4) +
    box(1, -96, 14, 9, GOLD, 3, INK) +
    place(8, -54, 1, circle(0, 0, 33, '#5a6690', INK) + rows.join('')) +
    sparkle(-6, -68, 10) +
    sparkle(22, -44, 7) +
    sparkle(42, -88, 8)
  );
};

const jukebox = (): Art =>
  box(-34, -10, 68, 10, '#6b3a2e', 3, INK) +
  path('M-38 -6 V-70 C-38 -124 38 -124 38 -70 V-6Z', RED, INK) +
  line('M-29 -12 V-69 C-29 -110 29 -110 29 -69 V-12', DARK, 9) +
  line('M-29 -12 V-69 C-29 -110 29 -110 29 -69 V-12', GOLD, 5) +
  path('M-20 -58 V-70 C-20 -98 20 -98 20 -70 V-58Z', '#2f3550', INK) +
  circle(0, -73, 12, DARK, `stroke="${GREY}" stroke-width="1.500"`) +
  circle(0, -73, 4, ORANGE) +
  [-14, -5, 4, 13].map((x, i) => box(x - 4, -54, 8, 7, BRIGHT[i + 1] ?? BLUE, 2)).join('') +
  box(-20, -42, 40, 32, '#7a2f3a', 4, INK) +
  line('M-12 -36 V-16 M-4 -36 V-16 M4 -36 V-16 M12 -36 V-16', GOLD, 3) +
  bar('M33 -100 v-14 l9 -3 v13', GOLD, 2.5) +
  ellipse(31, -99, 4, 3, GOLD, INK) +
  ellipse(40, -103, 4, 3, GOLD, INK);

const telescope = (): Art =>
  bar('M0 -52 L-28 -3 M0 -52 L28 -3 M0 -52 V-5', BROWN, 5) +
  rotate(
    -32,
    path('M-44 -66 H-8 V-48 H-44Z', '#46558c', INK) +
      path('M-8 -70 H32 V-44 H-8Z', '#5b7fc7', INK) +
      path('M30 -74 H44 V-40 H30Z', GOLD, INK) +
      box(-52, -62, 9, 10, GOLD, 2, INK) +
      box(-12, -71, 8, 28, GOLD, 2, INK) +
      line('M2 -64 H24', '#a9c0ef', 4),
    0,
    -56,
  ) +
  circle(0, -51, 7, GREY, INK);

const spaceHopper = (): Art =>
  bar('M-15 -66 Q-30 -76 -24 -88 M15 -66 Q30 -76 24 -88', ORANGE, 8) +
  line('M-27 -79 l8 -3 M27 -79 l-8 -3 M-24 -72 l7 -5 M24 -72 l-7 -5', '#c9562f', 2.5) +
  path('M0 -74 C34 -74 42 -48 40 -32 C38 -8 22 -1 0 -1 C-22 -1 -38 -8 -40 -32 C-42 -48 -34 -74 0 -74Z', ORANGE, INK) +
  [-13, 13].map((x) => ellipse(x, -48, 8, 10, PAPER, INK) + circle(x + 2, -46, 4, DARK)).join('') +
  path('M-22 -30 Q0 -22 22 -30 Q18 -10 0 -10 Q-18 -10 -22 -30Z', DARK, INK) +
  path('M-12 -26.500 Q0 -23 12 -26.500 V-20 H-12Z', PAPER) +
  line('M-31 -50 q3 -10 10 -15', '#ffc9ad', 4);

const trampoline = (): Art =>
  bar('M-50 -30 V-3 M50 -30 V-3 M-26 -20 V-1 M26 -20 V-1', GREY, 4) +
  ellipse(0, -34, 58, 17, BLUE, INK) +
  ellipse(0, -35, 45, 11, '#2c313b', INK) +
  line('M-36 -35 H36 M-22 -41 L22 -29 M22 -41 L-22 -29', '#4a5162', 2) +
  moving(
    'tw-bob',
    place(
      4,
      -60,
      0.42,
      circle(0, 0, 36, PAPER) +
        path('M0 -36 A36 36 0 0 0 0 36 Q-50 0 0 -36Z', RED) +
        path('M0 -36 A36 36 0 0 1 0 36 Q50 0 0 -36Z', GOLD) +
        circle(0, 0, 36, 'none', `stroke="${DARK}" stroke-width="7"`),
    ),
  ) +
  line('M-20 -62 q-3 6 0 12 M28 -62 q3 6 0 12', WHITE, 3);

const skateboard = (): Art =>
  path('M-58 0 Q-2 -2 34 -50 H58 V0Z', '#8f6fa8', INK) +
  path('M34 -50 H58 V-42 H29Z', GREY, INK) +
  line('M42 -30 V-8 M50 -30 V-8', '#6d5185', 3) +
  place(
    -2,
    -25,
    1,
    rotate(
      -36,
      [-20, 18].map((x) => path(`M${String(x - 4)} -14 h8 l3 8 h-14Z`, GREY, INK)).join('') +
        line('M-46 -26 Q-36 -17 -28 -17 H26 Q34 -17 44 -26', DARK, 13) +
        line('M-46 -26 Q-36 -17 -28 -17 H26 Q34 -17 44 -26', RED, 7) +
        line('M-26 -18 H24', GOLD, 2.5) +
        [-20, 18].map((x) => circle(x, -4, 7, PAPER, INK) + circle(x, -4, 2.2, DARK)).join(''),
    ),
  );

const snowman = (): Art =>
  bar('M-20 -52 L-42 -66 M20 -52 L42 -68', '#7a5138', 2.5) +
  line('M-36 -62 l-2 -9 M36 -64 l8 2', '#7a5138', 3) +
  circle(0, -28, 28, '#f6f9ff', INK) +
  circle(0, -70, 20, '#f6f9ff', INK) +
  path('M-20 -58 Q0 -46 20 -58 L21 -49 Q0 -38 -21 -49Z', RED, INK) +
  path('M8 -48 L18 -50 L20 -28 L10 -26Z', RED, INK) +
  circle(0, -32, 3, DARK) +
  circle(0, -18, 3, DARK) +
  circle(-7, -74, 2.8, DARK) +
  circle(7, -74, 2.8, DARK) +
  path('M0 -71 L21 -65 L0 -63Z', ORANGE, INK) +
  path('M-15 -87 L-13 -112 H13 L15 -87Z', '#3a3550', INK) +
  path('M-14.500 -95 H14.500 L15 -89 H-15Z', RED) +
  line('M-24 -87 H24', DARK, 8) +
  line('M-24 -87 H24', '#3a3550', 3);

const cactus = (): Art =>
  path('M-22 -46 Q-44 -46 -42 -72 Q-41 -80 -34 -80 Q-27 -80 -28 -70 Q-28 -60 -20 -60Z', '#4f9a62', INK) +
  path('M20 -54 Q42 -54 40 -82 Q39 -90 32 -90 Q25 -90 26 -80 Q26 -68 18 -68Z', '#4f9a62', INK) +
  path('M-17 -26 V-88 Q-17 -106 0 -106 Q17 -106 17 -88 V-26Z', '#5fb174', INK) +
  line('M-7 -94 V-34 M7 -94 V-34', '#3f7a55', 3) +
  line('M-12 -76 l-4 -2 M0 -84 v-5 M12 -62 l4 -2 M0 -60 v-5 M-12 -48 l-4 -2', '#e6f4dc', 2.5) +
  [0, 72, 144, 216, 288].map((turn) => rotate(turn, circle(0, -114, 5, '#f58fae', INK), 0, -108)).join('') +
  circle(0, -108, 4, GOLD) +
  path('M-24 -22 H24 L18 -1 H-18Z', '#d9774f', INK) +
  box(-28, -32, 56, 12, '#e88a5f', 3, INK);

const piano = (): Art => {
  const keys = [-16, -9, 5, 12, 19].map((x) => box(x - 12, -46, 4, 7, DARK)).join('');
  return (
    box(-50, -84, 100, 80, '#7a4a3a', 4, INK) +
    box(-56, -91, 112, 11, '#94604a', 4, INK) +
    box(-40, -74, 80, 20, '#5f3629', 3) +
    path('M-20 -56 L-17 -78 L0 -74 L17 -78 L20 -56Z', PAPER, INK) +
    line('M0 -73 V-58 M-12 -70 l8 2 M-12 -64 l7 2 M12 -70 l-8 2 M12 -64 l-7 2', GREY, 2.5) +
    path('M-52 -46 H52 L56 -34 H-56Z', PAPER, INK) +
    place(3, 0, 1, keys) +
    line(
      'M-36 -45 L-38 -35 M-25 -45 L-27 -35 M-14 -45 L-15 -35 M-3 -45 V-35 M8 -45 V-35 M19 -45 L20 -35 M30 -45 L31 -35 M41 -45 L43 -35',
      GREY,
      1.5,
    ) +
    box(-56, -35, 112, 9, '#94604a', 3, INK) +
    box(-52, -26, 9, 26, '#94604a', 2, INK) +
    box(43, -26, 9, 26, '#94604a', 2, INK) +
    line('M-7 -4 h6 M5 -4 h6', GOLD, 4) +
    box(-38, -108, 14, 17, GREEN, 3, INK) +
    [0, 90, 180, 270].map((turn) => rotate(turn, circle(-31, -119, 5, PINK, INK), -31, -113)).join('') +
    circle(-31, -113, 3.5, GOLD)
  );
};

const drum = (): Art =>
  path('M-42 -52 V-12 Q0 10 42 -12 V-52Z', RED, INK) +
  line('M-40 -46 L-28 -8 L-14 -36 L0 -3 L14 -36 L28 -8 L40 -46', PAPER, 3.5) +
  path('M-44 -20 Q0 4 44 -20 V-10 Q0 14 -44 -10Z', GOLD, INK) +
  path('M-45 -54 H45 V-44 Q0 -22 -45 -44Z', GOLD, INK) +
  ellipse(0, -54, 45, 13, '#fbf3dc', INK) +
  bar('M-34 -84 L4 -56 M36 -88 L2 -60', BROWN, 4) +
  circle(5, -55, 5, PAPER, INK) +
  circle(-2, -58, 5, PAPER, INK);

const dinosaur = (): Art =>
  path(
    'M-8 -50 L-2 -62 L6 -50Z M10 -60 L17 -72 L22 -58Z M21 -76 L30 -86 L31 -72Z M-24 -43 L-20 -54 L-12 -47Z',
    GOLD,
    INK,
  ) +
  box(-20, -22, 14, 21, '#4f9a62', 4, INK) +
  box(16, -22, 14, 21, '#4f9a62', 4, INK) +
  path(
    'M-58 -10 Q-46 -14 -36 -30 Q-22 -50 2 -50 Q18 -52 22 -74 Q24 -104 44 -104 Q62 -102 60 -88 Q58 -80 44 -80 Q40 -76 40 -60 Q42 -20 16 -16 H-20 Q-40 -12 -58 -10Z',
    '#6cc07f',
    INK,
  ) +
  box(-32, -20, 14, 20, '#6cc07f', 5, INK) +
  box(4, -20, 14, 20, '#6cc07f', 5, INK) +
  path('M-30.500 -19 h11 v6 h-11Z M5.500 -19 h11 v6 h-11Z', '#6cc07f') +
  circle(-14, -34, 5, '#4f9a62') +
  circle(2, -38, 4, '#4f9a62') +
  circle(14, -30, 5, '#4f9a62') +
  circle(45, -94, 3.2, DARK) +
  line('M48 -86 q5 1 8 -3', DARK, 2.5);

const ufo = (): Art =>
  bar('M-30 -26 L-40 -3 M30 -26 L40 -3 M0 -22 V-3', GREY, 4) +
  line('M-46 -2 h12 M34 -2 h12 M-6 -2 h12', DARK, 5) +
  path('M-28 -46 C-28 -94 28 -94 28 -46Z', '#bfe3ff', INK) +
  path('M-14 -46 C-20 -76 20 -76 14 -46Z', GREEN, INK) +
  ellipse(-6, -60, 3.5, 5, DARK) +
  ellipse(6, -60, 3.5, 5, DARK) +
  line('M-4 -51 q4 3 8 0', DARK, 2.5) +
  line('M-19 -62 q3 -12 12 -16', PAPER, 4) +
  ellipse(0, -36, 58, 16, '#8f9bbd', INK) +
  path('M-36 -45 Q0 -56 36 -45 Q0 -34 -36 -45Z', '#b9c4e0', INK) +
  [-40, -20, 0, 20, 40]
    .map((x, i) => circle(x, -29 - Math.abs(x) * 0.12, 4.5, [RED, GOLD, GREEN, GOLD, RED][i] ?? RED, INK))
    .join('');

const gardenRobot = (): Art =>
  place(
    32,
    -26,
    1,
    bar('M-10 0 H0', GOLD, 4) +
      moving('tw-spin', bar('M0 -10 V10', GOLD, 5) + circle(0, -9, 5, GOLD, INK) + circle(0, 9, 5, GOLD, INK)),
  ) +
  box(-18, -10, 14, 10, DARK, 3, INK) +
  box(4, -10, 14, 10, DARK, 3, INK) +
  box(-22, -42, 44, 34, '#79b3b0', 6, INK) +
  circle(0, -25, 9, PAPER, INK) +
  line('M0 -25 L4 -30', RED, 3) +
  bar('M-22 -32 Q-36 -32 -36 -46', GREY, 4) +
  line('M-36 -48 V-64', '#4f8f5f', 3.5) +
  [0, 72, 144, 216, 288].map((turn) => rotate(turn, circle(-36, -76, 5, PINK, INK), -36, -69)).join('') +
  circle(-36, -69, 4, GOLD) +
  bar('M8 -78 V-86', WHITE, 3) +
  circle(8, -89, 5, RED, INK) +
  box(-18, -76, 52, 34, '#9bd0cc', 8, INK) +
  circle(-2, -60, 6, DARK) +
  circle(18, -60, 6, DARK) +
  circle(0, -62, 2, PAPER) +
  circle(20, -62, 2, PAPER) +
  line('M4 -50 h8', DARK, 3.5);

const KNIGHT =
  'M-20 -22 Q-20 -40 -6 -52 Q-16 -50 -22 -46 L-30 -54 Q-26 -70 -12 -78 L-8 -92 L2 -82 Q26 -76 24 -46 Q23 -32 20 -22Z';

const giantChess = (): Art =>
  path('M-62 0 L-46 -20 H46 L62 0Z', '#f6e7c9', INK) +
  path(
    'M-60 -1 L-53 -10 H-27 L-31 -1Z M-23 -18.5 H0 V-10 H-27Z M0 -1 V-10 H27 L31 -1Z M23 -18.5 H45 L53 -10 H27Z',
    '#5b9a78',
  ) +
  place(
    -20,
    -4,
    1,
    path(KNIGHT, '#3a3550', INK) +
      path('M-26 -4 L-22 -22 H22 L26 -4Z', '#3a3550', INK) +
      box(-30, -7, 60, 9, '#3a3550', 4, INK) +
      circle(-9, -66, 3, PAPER) +
      line('M8 -76 Q17 -64 15 -44', '#6d6690', 4) +
      line('M-17 -18 H17', '#6d6690', 3),
  ) +
  place(
    36,
    -2,
    1,
    path('M-9 -6 Q-4 -20 -7 -30 H7 Q4 -20 9 -6Z', '#f6e7c9', INK) +
      circle(0, -40, 10, '#f6e7c9', INK) +
      box(-10, -31, 20, 6, '#f6e7c9', 3, INK) +
      box(-15, -8, 30, 9, '#f6e7c9', 4, INK),
  );

const hotTub = (): Art =>
  line('M-30 -72 q-7 -9 0 -18 t0 -16 M26 -70 q-7 -9 0 -18 t0 -16', WHITE, 4, 'opacity=".8"') +
  ellipse(0, -48, 57, 17, '#a5703f', INK) +
  ellipse(0, -47, 47, 11, '#6fc0e3', INK) +
  place(
    -8,
    -44,
    0.3,
    path(
      'M-64 -40 Q-84 -64 -60 -62 Q-20 -58 6 -58 C-14 -116 66 -122 62 -74 Q60 -58 52 -50 Q64 -2 10 0 H-20 Q-58 0 -64 -40Z',
      '#ffd84d',
      `stroke="${DARK}" stroke-width="9"`,
    ) +
      path('M58 -84 q32 2 30 12 q-14 10 -32 2Z', ORANGE, `stroke="${DARK}" stroke-width="9"`) +
      circle(38, -86, 8, DARK),
  ) +
  path('M-57 -48 Q-52 -31 0 -31 Q52 -31 57 -48 L52 -8 Q44 0 0 0 Q-44 0 -52 -8Z', '#b9804c', INK) +
  line('M-38 -32 L-35 -3 M-19 -29 L-17 -1 M0 -29 V-1 M19 -29 L17 -1 M38 -32 L35 -3', '#7a5138', 3) +
  line('M-54 -19 Q0 -4 54 -19', GREY, 5) +
  [
    [-34, -46, 6],
    [-24, -42, 4.5],
    [24, -44, 6],
    [34, -48, 4.5],
    [14, -40, 4],
  ]
    .map(([x = 0, y = 0, r = 0]) => circle(x, y, r, PAPER, `stroke="#8fb9d6" stroke-width="1.5"`))
    .join('');

const CORN: readonly (readonly [number, number])[] = [
  [-22, -50],
  [-11, -52],
  [0, -50],
  [11, -52],
  [22, -50],
  [-17, -58],
  [-5, -60],
  [7, -59],
  [18, -58],
  [-8, -67],
  [3, -68],
];

const popcorn = (): Art =>
  bar('M30 -36 L52 -46', BROWN, 4) +
  box(-32, -88, 64, 46, '#3d4668', 2, INK) +
  CORN.map(([x, y]) => circle(x, y, 6.5, '#fff3cf', 'stroke="#d9a94a" stroke-width="2"')).join('') +
  box(-32, -88, 64, 46, BLUE, 2, `fill-opacity=".15" ${INK}`) +
  line('M-24 -80 V-66', PAPER, 3.5, 'opacity=".7"') +
  box(-36, -44, 72, 30, RED, 4, INK) +
  line('M-24 -42 V-16 M-12 -42 V-16 M12 -42 V-16 M24 -42 V-16 M0 -42 V-16', PAPER, 5) +
  [0, 1, 2, 3, 4, 5]
    .map((i) =>
      path(
        `M${String(-39 + i * 13)} -92 L${String(-30 + i * 10)} -110 h10 L${String(-26 + i * 13)} -92 a6.5 7 0 0 1 -13 0Z`,
        i % 2 === 1 ? PAPER : RED,
        `stroke="${DARK}" stroke-width="2.5" stroke-linejoin="round"`,
      ),
    )
    .join('') +
  circle(0, -115, 6, GOLD, INK) +
  line('M28 -14 V-2', DARK, 7) +
  circle(-14, -14, 14, GOLD, INK) +
  line('M-14 -25 V-3 M-25 -14 H-3 M-22 -22 L-6 -6 M-6 -22 L-22 -6', '#a5703f', 2.5) +
  circle(-14, -14, 4, DARK);

const swing = (): Art =>
  bar('M-34 -92 L-52 -3 M-34 -92 L-20 -3 M34 -92 L20 -3 M34 -92 L52 -3', GREEN, 5) +
  bar('M-40 -93 H40', GREEN, 6) +
  moving('tw-sway tw-from-top', bar('M-14 -86 L-12 -28 M14 -86 L16 -28', GREY, 2) + box(-20, -30, 44, 9, RED, 3, INK));

const bubble = (x: number, y: number, r: number): Art =>
  circle(x, y, r, '#bfe3ff', 'fill-opacity=".45" stroke="#6fa8d8" stroke-width="2.5"') +
  line(
    `M${String(x - r * 0.45)} ${String(y - r * 0.1)} q${String(r * 0.1)} ${String(-r * 0.4)} ${String(r * 0.45)} ${String(-r * 0.45)}`,
    PAPER,
    2.5,
  );

const bubbleMachine = (): Art =>
  moving(
    'tw-bob',
    bubble(24, -64, 7) + bubble(38, -82, 11) + bubble(10, -86, 9) + bubble(26, -106, 7) + bubble(-8, -106, 5),
  ) +
  path('M-2 -38 L10 -58 L32 -44 L16 -26Z', GOLD, INK) +
  path('M7 -62 L37 -42', 'none', `stroke="${DARK}" stroke-width="10" stroke-linecap="round"`) +
  line('M7 -62 L37 -42', GOLD, 5) +
  box(-40, -42, 52, 38, '#8f6fa8', 8, INK) +
  circle(-20, -23, 11, '#2f3550', INK) +
  line('M-20 -32 V-14 M-29 -23 H-11', BLUE, 3) +
  circle(1, -30, 3.5, RED) +
  circle(1, -19, 3.5, GREEN) +
  box(-34, -5, 10, 5, DARK, 2) +
  box(-4, -5, 10, 5, DARK, 2);

const fairyLights = (): Art => {
  const strings = [-58, -24, 24, 58];
  const bulbs = strings.flatMap((foot, s) =>
    (Math.abs(foot) > 40 ? [0.2, 0.42, 0.64, 0.86] : [0.54, 0.8]).map((t, i) => {
      const x = foot * t;
      const y = -106 + 102 * t + Math.sin(t * Math.PI) * 9;
      const colour = BRIGHT[(s * 2 + i) % BRIGHT.length] ?? GOLD;
      return circle(x, y, 9, colour, 'opacity=".3"') + circle(x, y, 5, colour, INK);
    }),
  );
  return (
    bar('M0 -3 V-108', BROWN, 5) +
    strings
      .map((foot) => line(`M0 -106 Q${String(foot * 0.5)} ${String(-37)} ${String(foot)} -4`, '#2f5a46', 3))
      .join('') +
    bulbs.join('') +
    strings.map((foot) => path(`M${String(foot - 5)} 0 l3 -9 h4 l3 9Z`, BROWN, INK)).join('') +
    circle(0, -112, 7, WARM, INK)
  );
};

const cuckooClock = (): Art =>
  bar('M0 -40 V-3', '#6b4c3a', 7) +
  path('M-16 0 Q0 -12 16 0Z', '#4f8f5f', INK) +
  moving('tw-sway tw-from-top', line('M-14 -44 V-24', GOLD, 3) + circle(-14, -20, 6, GOLD, INK)) +
  line('M14 -44 V-32', GREY, 3) +
  path('M14 -34 q8 8 0 18 q-8 -10 0 -18Z', '#8a5a3a', INK) +
  box(-28, -86, 56, 44, '#a5703f', 3, INK) +
  path('M-28 -84 L0 -112 L28 -84Z', '#a5703f') +
  path('M-38 -78 L0 -118 L38 -78 L32 -70 L0 -104 L-32 -70Z', '#6b3f2a', INK) +
  box(-8, -98, 16, 17, '#3b2418', 2) +
  path('M-3 -82 Q-6 -96 6 -95 Q14 -94 13 -86 L10 -82Z', BLUE, INK) +
  path('M13 -91 L22 -88 L13 -85Z', GOLD, INK) +
  circle(8, -90, 1.8, DARK) +
  circle(0, -62, 16, '#fbf3dc', INK) +
  line('M0 -62 V-72 M0 -62 L7 -58', DARK, 3) +
  path('M-25 -46 q-4 -12 7 -12 q0 10 -7 12Z M25 -46 q4 -12 -7 -12 q0 10 7 12Z', '#5fb174', INK);

export const PARTY_TOYS: Readonly<Record<PartyToy, Standing>> = {
  'disco-ball': toy(104, 118, discoBall()),
  jukebox: toy(98, 126, jukebox()),
  telescope: toy(108, 100, telescope()),
  'space-hopper': toy(86, 98, spaceHopper()),
  trampoline: toy(122, 80, trampoline()),
  skateboard: toy(122, 86, skateboard()),
  snowman: toy(98, 116, snowman()),
  cactus: toy(90, 126, cactus()),
  piano: toy(118, 127, piano()),
  drum: toy(96, 96, drum()),
  dinosaur: toy(124, 108, dinosaur()),
  ufo: toy(120, 86, ufo()),
  'garden-robot': toy(100, 98, gardenRobot()),
  'giant-chess': toy(128, 100, giantChess()),
  'hot-tub': toy(118, 108, hotTub()),
  popcorn: toy(114, 124, popcorn()),
  swing: toy(114, 100, swing()),
  'bubble-machine': toy(104, 118, bubbleMachine()),
  'fairy-lights': toy(132, 122, fairyLights()),
  'cuckoo-clock': toy(84, 122, cuckooClock()),
};

type PartyToy = Extract<
  ToyId,
  | 'disco-ball'
  | 'jukebox'
  | 'telescope'
  | 'space-hopper'
  | 'trampoline'
  | 'skateboard'
  | 'snowman'
  | 'cactus'
  | 'piano'
  | 'drum'
  | 'dinosaur'
  | 'ufo'
  | 'garden-robot'
  | 'giant-chess'
  | 'hot-tub'
  | 'popcorn'
  | 'swing'
  | 'bubble-machine'
  | 'fairy-lights'
  | 'cuckoo-clock'
>;
