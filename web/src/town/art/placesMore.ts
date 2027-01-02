import {
  BLUE,
  BRIGHT,
  DARK,
  GOLD,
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
  mix,
  path,
  place,
  rotate,
  type Point,
} from './rig.js';
import type { Art, Standing } from './types.js';
import { boat, bunting, patch, pick, piece, standing, tree, type Piece, type Planting } from './planting.js';

// → docs/spec/robot-town.md#small-things

const ground = (rx: number, ry: number, seed: number, fill: string): Piece => ({
  y: -999,
  art: place(0, -14, 1, patch(rx, ry, seed, fill, 'opacity=".55"')),
});

const swing = (): Art =>
  line('M-40 0 L-28 -76 H28 L40 0 M-28 -76 L-16 0 M28 -76 L16 0', RED, 6) +
  line('M-13 -74 L-19 -24 M7 -74 L1 -24', WHITE, 2.5) +
  box(-24, -26, 30, 7, GOLD, 2, INK);

const slide = (): Art =>
  line('M-20 0 V-62 M0 0 V-62 M-20 -16 H0 M-20 -32 H0', BLUE, 5) +
  path('M-26 -62 H6 V-70 H-26Z', BLUE, INK) +
  line('M4 -60 Q28 -12 58 -5', mix(GOLD, DARK, 0.3), 15) +
  line('M4 -60 Q28 -12 58 -5', GOLD, 10);

const roundabout = (): Art =>
  ellipse(0, -3, 38, 11, mix(PINK, DARK, 0.35), INK) +
  ellipse(0, -9, 38, 11, PINK, INK) +
  path('M0 -9 L38 -9 A38 11 0 0 1 0 2Z M0 -9 L-38 -9 A38 11 0 0 1 0 -20Z', WHITE) +
  line('M0 -9 V-36 M-22 -9 V-28 H22 V-9', GREY, 4) +
  circle(0, -38, 5, GOLD, INK);

const climbing = (): Art =>
  line(
    'M-32 0 Q-30 -56 0 -58 Q30 -56 32 0 M-16 0 Q-14 -48 0 -58 Q14 -48 16 0 M-30 -22 H30 M-24 -42 H24',
    '#7fd0a0',
    5,
  ) + circle(0, -60, 5, RED, INK);

const bigWheel = (): Art => {
  const arms = [0, 45, 90, 135, 180, 225, 270, 315].map((turn) => {
    const angle = (turn * Math.PI) / 180;
    return { x: Math.cos(angle) * 54, y: Math.sin(angle) * 54 };
  });
  return (
    line('M0 -72 L-32 0 M0 -72 L32 0', '#4a5162', 7) +
    circle(0, -72, 54, 'none', `stroke="${PAPER}" stroke-width="5"`) +
    line(arms.map(({ x, y }) => `M0 -72 L${x.toFixed(1)} ${(y - 72).toFixed(1)}`).join(' '), GREY, 2.5) +
    arms.map(({ x, y }, i) => place(x, y - 72, 1, path('M-9 -3 H9 L7 9 H-7Z', pick(BRIGHT, i), INK))).join('') +
    circle(0, -72, 8, GOLD, INK)
  );
};

export const playground = (look: Planting, step: number): Standing => {
  const pieces = [
    ground(step > 1 ? 104 : 62, 26, 4, '#e6cf9c'),
    step > 0 ? piece(-46, -8, 0.95, swing()) : piece(0, 0, 1, swing()),
    step > 0 && piece(18, -2, 0.95, slide()),
    step > 1 && piece(-34, 12, 0.85, roundabout()),
    step > 2 && piece(66, 12, 0.82, climbing()),
    step > 3 && piece(4, -30, 1.02, bigWheel()),
    step > 3 && piece(-88, 2, 0.5, tree(look, 1)),
  ];
  return standing(
    pieces.filter((each) => each !== false),
    step > 1 ? 212 : 130,
    step > 3 ? 160 : 80,
  );
};

const tent = (colour: string): Art =>
  path('M-42 0 L0 -56 L42 0Z', colour, INK) +
  path('M0 -56 L42 0 H22Z', mix(colour, DARK, 0.25), INK) +
  path('M-15 0 L0 -40 L13 0Z', '#3a2f45') +
  line('M0 -56 V-66 M-42 0 l-9 3 M42 0 l9 3', GREY, 3);

const campfire = (): Art =>
  circle(0, -12, 30, ORANGE, 'opacity=".16"') +
  line('M-15 0 L12 -7 M15 0 L-12 -7', '#6b4c3a', 7) +
  path('M-11 -5 Q-17 -22 -3 -36 Q2 -26 7 -30 Q16 -16 10 -5Z', ORANGE, INK) +
  path('M-5 -5 Q-7 -15 1 -22 Q8 -13 5 -5Z', GOLD);

const logSeat = ({ wood, darkWood }: Planting): Art =>
  box(-19, -12, 38, 12, darkWood, 6, INK) + ellipse(17, -6, 5, 6, wood, INK);

const caravan = (colour: string): Art =>
  circle(-12, -4, 9, '#4a5162', INK) +
  circle(18, -4, 9, '#4a5162', INK) +
  path('M-44 -8 V-40 Q-44 -58 -22 -58 H24 Q46 -56 46 -28 V-8Z', PAPER, INK) +
  path('M-44 -8 V-26 H46 V-8Z', colour, INK) +
  box(-34, -47, 24, 16, WARM, 4, INK) +
  box(6, -48, 18, 40, mix(colour, DARK, 0.25), 3, INK) +
  line('M46 -12 h14', GREY, 4);

const fairyLights = (x1: number, x2: number, y: number): Art =>
  line(`M${x1} 0 V${y} M${x2} 0 V${y}`, '#6b4c3a', 4) +
  line(`M${x1} ${y} Q${(x1 + x2) / 2} ${y + 34} ${x2} ${y}`, '#4a5162', 2) +
  [0.1, 0.3, 0.5, 0.7, 0.9]
    .map((t) => {
      const [x, drop] = [x1 + (x2 - x1) * t, y + 34 * 2 * t * (1 - t) + 4];
      return circle(x, drop, 8, WARM, 'opacity=".3"') + circle(x, drop, 4, WARM);
    })
    .join('');

export const campsite = (look: Planting, step: number): Standing => {
  const pieces = [
    step > 0 && ground(step > 1 ? 104 : 74, 25, 9, look.grass),
    step > 0 ? piece(-44, -14, 0.9, tent(ORANGE)) : piece(0, 0, 1, tent(ORANGE)),
    step > 0 && piece(12, 8, 0.85, campfire()),
    step > 0 && piece(-22, 12, 0.8, logSeat(look)),
    step > 1 && piece(50, -18, 0.82, tent(BLUE)),
    step > 2 && piece(74, 9, 0.78, caravan('#7fd0a0')),
    step > 3 && piece(-84, 10, 0.68, tent(PURPLE)),
    step > 3 && piece(0, -34, 1, fairyLights(-92, 92, -72)),
  ];
  return standing(
    pieces.filter((each) => each !== false),
    step > 1 ? 212 : step > 0 ? 156 : 100,
    step > 3 ? 108 : 66,
  );
};

const cabbage = (i: number): Art => {
  const colour = pick(['#8bd17c', ORANGE, '#5fa37c', PURPLE], i);
  return (
    circle(-4, -5, 6, mix(colour, DARK, 0.2)) + circle(4, -5, 6, mix(colour, DARK, 0.1)) + circle(0, -8, 6.5, colour)
  );
};

const vegetableBed = ({ soil }: Planting, i: number): Art =>
  path('M-30 -7 H26 L32 7 H-36Z', soil, INK) + [-20, -2, 16].map((x) => place(x, 2, 1, cabbage(i))).join('');

const shed = ({ wood, darkWood }: Planting): Art =>
  path('M-27 0 L-25 -46 H25 L27 0Z', wood, INK) +
  line('M-25 -15 H25 M-25 -31 H25', darkWood, 2, 'opacity=".6"') +
  box(-9, -33, 19, 33, darkWood, 2, INK) +
  path('M-34 -43 L-4 -66 L34 -43Z', '#a8554a', INK);

const greenhouse = ({ leaves }: Planting): Art =>
  [-16, 0, 16]
    .map((x, i) => place(x, 0, 0.36, line('M0 0 V-40', '#5fa37c', 9) + circle(0, -56, 26, pick(leaves, i))))
    .join('') +
  path('M-34 0 V-36 L0 -58 L34 -36 V0Z', '#bfe3ff', 'fill-opacity=".42"') +
  line('M-34 0 V-36 L0 -58 L34 -36 V0Z M-34 -36 H34 M-12 0 V-50 M12 0 V-50', PAPER, 3);

const pumpkin = (): Art =>
  [-17, 17].map((x) => ellipse(x, -19, 16, 19, mix(ORANGE, DARK, 0.14), INK)).join('') +
  ellipse(0, -20, 17, 21, ORANGE, INK) +
  line('M0 -40 q-2 -9 7 -12', '#4f8f5f', 6);

const BED_SPOTS: readonly Point[] = [
  [-38, 6],
  [34, 10],
  [-4, -14],
  [-72, -12],
  [66, -16],
  [-10, 16],
];

export const allotment = (look: Planting, step: number): Standing => {
  const beds = pick([1, 3, 3, 4, 5], step);
  const pieces = [
    step > 0 && ground(step > 1 ? 104 : 76, 27, 12, look.grass),
    ...Array.from({ length: beds }, (_, i) => {
      const [x, y] = step === 0 ? [0, 0] : pick(BED_SPOTS, i);
      return piece(x, y, 0.95, vegetableBed(look, i));
    }),
    step === 0 && piece(42, 4, 0.9, line('M0 0 V-26 M-7 -2 H7', '#8a6040', 4) + path('M-8 -26 H8 L0 -40Z', GREY, INK)),
    step > 1 && piece(-58, -32, 0.95, shed(look)),
    step > 2 && piece(30, -34, 0.95, greenhouse(look)),
    step > 3 && piece(84, 8, 0.95, pumpkin()),
  ];
  return standing(
    pieces.filter((each) => each !== false),
    step > 1 ? 212 : step > 0 ? 160 : 98,
    step > 1 ? 96 : 40,
  );
};

const stand = (roof: string): Art =>
  path('M-62 0 L-56 -16 H56 L62 0Z', '#d8cbb8', INK) +
  line('M-48 -16 V-76 M-18 -16 V-76 M18 -16 V-76 M48 -16 V-76', PAPER, 6) +
  line('M-48 -30 H-18 M18 -30 H48', PAPER, 3) +
  path('M-66 -74 Q0 -128 66 -74Z', roof, INK) +
  line('M-32 -77 Q-22 -98 0 -100 Q22 -98 32 -77', mix(roof, DARK, 0.25), 3) +
  circle(0, -106, 6, GOLD, INK);

const chair = (colour: string): Art =>
  line('M-7 0 V-24 M7 0 V-12 H-7', mix(colour, DARK, 0.3), 4) + box(-9, -28, 6, 15, colour, 2);

const notes = (): Art =>
  line('M0 0 v-20 l15 -5 v20', DARK, 3) + ellipse(-4, 1, 5, 4, DARK) + ellipse(11, -4, 5, 4, DARK);

const drums = (): Art =>
  circle(0, -15, 15, RED, INK) +
  circle(0, -15, 10, PAPER) +
  box(13, -16, 14, 12, BLUE, 2, INK) +
  line('M20 -16 V-28 M12 -29 H29', GOLD, 3);

const speaker = (): Art =>
  box(-12, -46, 24, 46, '#3a3f55', 3, INK) +
  circle(0, -32, 6, GREY) +
  circle(0, -14, 9, GREY) +
  circle(0, -14, 4, DARK);

export const bandstand = ({ cloth }: Planting, step: number): Standing => {
  const roof = cloth === RED ? '#5fd39a' : cloth;
  const chairs = pick([0, 3, 4, 6, 8], step);
  const pieces = [
    step > 0 && ground(98, 27, 21, '#e6cf9c'),
    piece(0, step > 0 ? -16 : 0, 1, stand(roof) + (step > 3 ? place(0, -16, 0.9, drums()) : '')),
    ...Array.from({ length: chairs }, (_, i) =>
      piece((i - (chairs - 1) / 2) * 18 + (i % 2) * 4, 8 + (i % 2) * 7, 0.9, chair(pick(BRIGHT, i)), i >= chairs / 2),
    ),
    step > 1 &&
      piece(
        0,
        -10,
        1,
        bunting(-90, -78, -52, -66, 7) + bunting(52, -66, 90, -78, 7) + line('M-90 6 V-78 M90 6 V-78', PAPER, 4),
      ),
    step > 2 && piece(-76, -84, 0.9, notes()),
    step > 2 && piece(66, -94, 0.9, rotate(14, notes())),
    step > 3 && piece(-76, 2, 0.95, speaker()),
    step > 3 && piece(76, 2, 0.95, speaker()),
  ];
  return standing(
    pieces.filter((each) => each !== false),
    step > 1 ? 196 : step > 0 ? 170 : 136,
    step > 0 ? 130 : 114,
  );
};

const jetty = ({ wood, darkWood }: Planting, length: number): Art =>
  [0, 0.5, 1].map((t) => line(`M${-length / 2 + t * length} 8 V-10`, darkWood, 6)).join('') +
  path(`M${-length / 2 - 6} -12 H${length / 2 + 6} L${length / 2 + 12} 0 H${-length / 2 - 12}Z`, wood, INK) +
  line(
    Array.from({ length: Math.round(length / 14) }, (_, i) => `M${-length / 2 + 6 + i * 14} -11 v10`).join(' '),
    darkWood,
    2,
  );

const crates = ({ wood, darkWood }: Planting): Art =>
  box(-25, -22, 24, 22, wood, 2, INK) +
  box(3, -19, 21, 19, mix(wood, darkWood, 0.5), 2, INK) +
  box(-13, -42, 23, 20, mix(wood, '#ffffff', 0.2), 2, INK);

const lighthouse = (): Art =>
  path('M4 -94 L-62 -112 V-78Z', WARM, 'opacity=".3"') +
  path('M-19 0 L-12 -82 H12 L19 0Z', PAPER, INK) +
  path('M-17.500 -18 L-15.800 -38 H15.800 L17.500 -18Z M-14.300 -56 L-12.600 -74 H12.600 L14.300 -56Z', RED) +
  box(-10, -100, 20, 18, WARM, 2, INK) +
  path('M-15 -99 L0 -116 L15 -99Z', RED, INK);

const crane = (): Art =>
  line('M0 0 V-84 M-16 -84 H52 M0 -102 L-16 -84 M0 -102 L52 -84 M0 -84 V-102', GOLD, 5) +
  line('M42 -84 V-52', GREY, 2.5) +
  box(32, -52, 20, 16, BLUE, 2, INK);

/** A little harbour brings its own bit of water, so it can stand anywhere. */
export const harbour = (look: Planting, step: number): Standing => {
  const rx = pick([54, 78, 90, 100, 104], step);
  const water = place(
    0,
    -12,
    1,
    patch(rx, 27, 30, look.water, `stroke="${look.rim}" stroke-width="9"`) +
      line(`M${-rx * 0.6} 10 q8 -6 16 0 t16 0 M${rx * 0.2} 14 q8 -6 16 0 t16 0`, mix(look.water, '#ffffff', 0.4), 3),
  );
  const pieces = [
    { y: -999, art: water },
    piece(step > 0 ? -24 : 0, -12, 1, jetty(look, step > 0 ? 70 : 56)),
    step === 0 && piece(22, -14, 0.9, line('M0 0 V-22 M-5 -22 H5', look.darkWood, 5)),
    step > 0 && piece(44, 0, 0.62, boat(RED)),
    step > 1 && piece(-40, -15, 0.8, crates(look)),
    step > 2 && piece(-26, 12, 0.5, boat(GOLD), true),
    step > 2 && piece(6, -34, 0.86, crane()),
    step > 3 && piece(-82, -14, 0.95, lighthouse()),
    step > 3 && piece(84, -14, 0.5, boat(PURPLE), true),
  ];
  return standing(
    pieces.filter((each) => each !== false),
    rx * 2 + 12,
    step > 2 ? 124 : step > 0 ? 66 : 42,
  );
};
