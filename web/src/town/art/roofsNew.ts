import {
  BLUE,
  DARK,
  GOLD,
  GREEN,
  GREY,
  INK,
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
  path,
  place,
  rotate,
} from './rig.js';
import { SLATE, STEEL, WOOD, ledge, type Roof } from './roofsMore.js';
import type { Art } from './types.js';

// → docs/spec/robot-town.md#the-drawings

const INDIGO = '#46558c';
const AMBER = '#c9962b';

const clapper = (width: number): Art => {
  const stripes = [-44, -20, 4, 28].map((x) => path(`M${x} 0 h12 l-10 15 h-12Z`, PAPER)).join('');
  const bar = box(-54, 0, 108, 15, SLATE, 2, INK) + stripes;
  return (
    ledge(width, STEEL, 8) +
    box(-54, -66, 108, 58, '#59617c', 4, INK) +
    place(0, -66, 1, bar) +
    path('M-12 -42 L16 -28 L-12 -14Z', GOLD, INK) +
    place(-54, -68, 1, rotate(-20, place(54, -15, 1, bar))) +
    circle(-50, -68, 5, GOLD, INK)
  );
};

const camera = (width: number): Art =>
  ledge(width, WOOD, 8) +
  box(-44, -78, 20, 12, RED, 3, INK) +
  path('M-22 -68 L-14 -84 H14 L22 -68Z', STEEL, INK) +
  box(-58, -70, 116, 62, '#5d6680', 10, INK) +
  path('M-56.5 -50 H56.5 V-24 H-56.5Z', PINK) +
  circle(0, -38, 27, WHITE, INK) +
  circle(0, -38, 19, BLUE, INK) +
  circle(0, -38, 9, DARK) +
  circle(-7, -46, 4, PAPER) +
  box(34, -63, 16, 9, WARM, 2, INK);

const WING = path(
  'M0 0 C14 -34 42 -42 58 -36 C54 -30 50 -28 46 -27 C50 -24 46 -18 38 -17 C40 -12 34 -6 26 -7 C20 2 8 6 0 0Z',
  PAPER,
  INK,
);

const envelope = (): Art =>
  place(40, -46, 1, WING) +
  place(-40, -46, 1, WING, true) +
  box(-50, -68, 100, 66, '#fdf3dc', 4, INK) +
  line('M-48 -4 L-12 -36 M48 -4 L12 -36', '#c9b48c', 3) +
  path('M-50 -66 L0 -24 L50 -66Z', '#f3dfb4', INK) +
  path('M0 -14 C-26 -32 -12 -46 0 -35 C12 -46 26 -32 0 -14Z', RED, INK);

const DIAL = Array.from({ length: 8 }, (_, i) => {
  const turn = (i * Math.PI) / 4;
  return circle(Math.cos(turn) * 12, -25 + Math.sin(turn) * 12, 2.8, DARK);
}).join('');

const phone = (): Art =>
  path('M-50 0 C-48 -26 -34 -36 -28 -54 H28 C34 -36 48 -26 50 0Z', RED, INK) +
  box(-20, -64, 8, 14, STEEL, 2, INK) +
  box(12, -64, 8, 14, STEEL, 2, INK) +
  circle(0, -25, 19, WHITE, INK) +
  DIAL +
  circle(0, -25, 4, RED) +
  path('M-62 -50 V-66 C-54 -92 54 -92 62 -66 V-50 H32 V-62 C20 -70 -20 -70 -32 -62 V-50Z', '#e0525a', INK) +
  line('M-70 -84 l-10 -8 M-58 -96 l-6 -11 M70 -84 l10 -8 M58 -96 l6 -11', WARM, 5);

const RING = 'M0 -72 a22 22 0 1 0 -0.1 0Z';

const key = (width: number): Art =>
  path('M-6 -74 H6 V-8 H-6Z M6 -46 H26 V-36 H6Z M6 -28 H32 V-16 H6Z', GOLD, INK) +
  path('M-4.5 -60 H4.5 V-10 H-4.5Z', GOLD) +
  line(RING, DARK, 20) +
  line(RING, GOLD, 14) +
  line('M-16 -106 q6 -8 14 -9', PAPER, 4) +
  box(-13, -78, 26, 9, AMBER, 3, INK) +
  ledge(width, INDIGO, 12);

const shield = (width: number): Art =>
  ledge(width, STEEL, 10) +
  path('M-26 -8 L-16 -26 H16 L26 -8Z', WOOD, INK) +
  path(
    'M0 -102 C14 -92 30 -88 46 -88 V-56 C46 -34 22 -20 0 -10 C-22 -20 -46 -34 -46 -56 V-88 C-30 -88 -14 -92 0 -102Z',
    BLUE,
    INK,
  ) +
  path('M0 -92 C12 -84 24 -81 37 -80 V-56 C37 -40 18 -29 0 -20Z', '#5b86d6') +
  line('M-19 -58 L-5 -43 L21 -73', DARK, 15) +
  line('M-19 -58 L-5 -43 L21 -73', PAPER, 9);

const BARS = [
  [-50, 24, RED],
  [-24, 42, GOLD],
  [2, 34, BLUE],
  [28, 64, GREEN],
] as const;

const chart = (width: number): Art =>
  BARS.map(([x, tall, colour]) => box(x, -8 - tall, 22, tall + 2, colour, 2, INK)).join('') +
  ledge(width, SLATE, 8) +
  line('M-42 -50 L-14 -72 L12 -62 L40 -96', DARK, 12) +
  path('M24 -96 L52 -108 L51 -78Z', WHITE, INK) +
  line('M-42 -50 L-14 -72 L12 -62 L38 -93', WHITE, 6);

const paint = (width: number): Art => {
  const half = width / 2 + 4;
  const spill = `M${-half} 0 V-8 H${half} V-1 q-6 6 -12 0 q-8 -4 -14 0 v3 q-6 6 -12 0 v-3 q-10 -4 -20 0 q-8 6 -16 0 H${-half + 30} v4 q-7 6 -14 0 v-4 q-8 6 -16 1Z`;
  return (
    line('M30 -58 L58 -100', WOOD, 9) +
    place(30, -58, 1, rotate(34, box(-9, -12, 18, 14, GREY, 2, INK) + path('M-9 2 H9 L6 22 Q0 14 -6 22Z', PINK, INK))) +
    path(spill, PINK, INK) +
    line('M-36 -56 C-34 -98 34 -98 36 -56', GREY, 4) +
    path('M-36 -58 L-31 -8 H31 L36 -58Z', WHITE, INK) +
    path('M-33 -36 H33 L31 -18 H-31Z', BLUE) +
    path('M-37 -58 V-50 q6 8 12 0 v18 q6 8 12 0 v-16 q8 -8 14 0 v6 q7 8 14 0 v-8 q11 8 22 0 V-58Z', PINK, INK) +
    ellipse(0, -58, 37, 9, PINK, INK) +
    ellipse(-6, -59, 18, 3.5, '#f08fab')
  );
};

const HAMMER = line('M0 -84 V-98', DARK, 5) + box(-9, -106, 18, 10, GREY, 3, INK);
const BELL = path('M-20 0 C-20 -26 20 -26 20 0Z', GOLD, INK);

const clock = (): Art =>
  line('M-24 -18 L-34 -3 M24 -18 L34 -3', DARK, 11) +
  HAMMER +
  place(-27, -78, 1, rotate(-38, BELL)) +
  place(27, -78, 1, rotate(38, BELL)) +
  circle(0, -45, 41, RED, INK) +
  circle(0, -45, 31, PAPER, INK) +
  line('M0 -71 V-67 M0 -23 V-19 M-26 -45 H-22 M22 -45 H26', DARK, 4) +
  line('M0 -45 V-63 M0 -45 L13 -37', DARK, 5) +
  circle(0, -45, 4, RED);

const globe = (): Art =>
  path('M-34 0 Q-30 -12 -8 -14 H8 Q30 -12 34 0Z', WOOD, INK) +
  line('M0 -14 V-22', WOOD, 9) +
  line('M-24 -102 A48 48 0 1 0 34 -26', DARK, 10) +
  line('M-24 -102 A48 48 0 1 0 34 -26', GOLD, 5) +
  circle(2, -64, 36, '#5fa8e0', INK) +
  path('M-26 -80 C-16 -96 2 -98 6 -90 C8 -82 -4 -80 -4 -72 C-6 -62 -18 -62 -20 -68 C-24 -70 -28 -74 -26 -80Z', GREEN) +
  path('M12 -74 C20 -80 32 -76 34 -66 C34 -54 26 -42 18 -42 C10 -48 16 -56 10 -62 C8 -66 8 -70 12 -74Z', GREEN) +
  path('M-16 -52 C-8 -56 0 -50 -2 -44 C-4 -36 -12 -36 -16 -40Z', GREEN) +
  line('M-22 -84 q8 -9 18 -11', PAPER, 4);

const speech = (): Art =>
  path('M12 -70 H56 a10 10 0 0 1 10 10 V-34 a10 10 0 0 1 -10 10 H52 L46 -2 L32 -24 H12Z', GREEN, INK) +
  path(
    'M-50 -98 H22 a14 14 0 0 1 14 14 V-50 a14 14 0 0 1 -14 14 H-14 L-32 -2 L-36 -36 H-50 a14 14 0 0 1 -14 -14 V-84 a14 14 0 0 1 14 -14Z',
    PAPER,
    INK,
  ) +
  circle(-36, -67, 6.5, RED) +
  circle(-14, -67, 6.5, GOLD) +
  circle(8, -67, 6.5, BLUE);

const CABLE = 'M-46 -8 C-60 -44 -22 -44 -26 -20 C-28 0 2 2 2 -38';

const plug = (width: number): Art =>
  line(CABLE, DARK, 13) +
  line(CABLE, STEEL, 7) +
  ledge(width, SLATE, 9) +
  box(-16, -104, 9, 26, GREY, 2, INK) +
  box(11, -104, 9, 26, GREY, 2, INK) +
  path('M-28 -80 H32 V-58 Q32 -36 12 -36 H-8 Q-28 -36 -28 -58Z', GREEN, INK) +
  circle(-9, -62, 4, DARK) +
  circle(13, -62, 4, DARK) +
  line('M-4 -52 q6 6 12 0', DARK, 3) +
  path('M48 -106 L34 -84 H44 L38 -66 L58 -90 H48Z', GOLD, INK);

const wheel = (radius: number, teeth: number, colour: string, hole: string): Art => {
  const points = Array.from({ length: teeth * 4 }, (_, i) => {
    const turn = ((i - 0.5) * Math.PI) / (teeth * 2);
    const out = i % 4 < 2 ? radius : radius * 0.76;
    return `${(Math.cos(turn) * out).toFixed(1)} ${(Math.sin(turn) * out).toFixed(1)}`;
  });
  return path(`M${points.join(' L')}Z`, colour, INK) + circle(0, 0, radius * 0.34, hole, INK);
};

const gear = (width: number): Art =>
  place(-16, -52, 1, wheel(44, 9, '#b9c0d0', INDIGO)) +
  place(37, -32, 1, rotate(12, wheel(25, 7, GOLD, INDIGO))) +
  ledge(width, STEEL, 10);

const map = (): Art =>
  path('M-64 -58 L-22 -70 V-10 L-64 0Z', '#a9d68a', INK) +
  path('M-22 -70 L22 -58 V0 L-22 -10Z', '#f3dfb4', INK) +
  path('M22 -58 L64 -70 V-10 L22 0Z', '#8fc8e8', INK) +
  line('M-54 -16 Q-40 -40 -24 -30 T4 -26', DARK, 4, 'stroke-dasharray="1 9"') +
  ellipse(18, -24, 9, 3.5, DARK, 'opacity="0.35"') +
  path('M18 -24 C10 -50 -8 -62 -8 -82 A26 26 0 0 1 44 -82 C44 -62 26 -50 18 -24Z', RED, INK) +
  circle(18, -82, 10, PAPER, INK);

const HANDLE = 'M-32 -86 C-66 -88 -58 -46 -22 -50';

const trophy = (): Art =>
  box(-32, -16, 64, 16, WOOD, 3, INK) +
  line(HANDLE, DARK, 13) +
  line(HANDLE, GOLD, 7) +
  place(0, 0, 1, line(HANDLE, DARK, 13) + line(HANDLE, GOLD, 7), true) +
  path('M-18 -16 Q-6 -24 -6 -40 H6 Q6 -24 18 -16Z', AMBER, INK) +
  path('M-37 -98 H37 C37 -58 22 -36 0 -36 C-22 -36 -37 -58 -37 -98Z', GOLD, INK) +
  path('M0 -90 L5 -78 L18 -77 L8 -69 L11 -56 L0 -63 L-11 -56 L-8 -69 L-18 -77 L-5 -78Z', PAPER, INK) +
  ellipse(0, -98, 37, 6, '#ffe08a', INK);

const RAINBOW = [RED, GOLD, GREEN, BLUE, PURPLE] as const;

const cloud = (): Art =>
  RAINBOW.map((colour, i) =>
    line(`M${-52 + i * 8} -30 a${52 - i * 8} ${56 - i * 8} 0 0 1 ${104 - i * 16} 0`, colour, 9),
  ).join('') +
  path('M-50 0 C-78 0 -80 -34 -52 -36 C-52 -60 -20 -68 -8 -50 C8 -70 44 -62 44 -38 C76 -42 80 0 50 0Z', PAPER, INK) +
  circle(-16, -26, 4.5, DARK) +
  circle(16, -26, 4.5, DARK) +
  line('M-7 -18 q7 8 14 0', DARK, 4) +
  ellipse(-27, -17, 6, 4, RED, 'opacity="0.4"') +
  ellipse(27, -17, 6, 4, RED, 'opacity="0.4"');

const robot = (width: number): Art =>
  line('M50 -6 Q68 -30 60 -56', GREY, 9) +
  circle(60, -60, 11, RED, INK) +
  line('M0 -84 V-100', WHITE, 6) +
  circle(0, -104, 8, RED, INK) +
  box(-54, -62, 14, 26, RED, 2, INK) +
  box(40, -62, 14, 26, RED, 2, INK) +
  path('M-44 -2 V-64 a22 22 0 0 1 22 -22 H22 a22 22 0 0 1 22 22 V-2Z', WHITE, INK) +
  circle(-18, -50, 9, DARK) +
  circle(18, -50, 9, DARK) +
  circle(-15, -53, 3, PAPER) +
  circle(21, -53, 3, PAPER) +
  path('M-12 -34 H12 q-2 14 -12 14 t-12 -14Z', DARK) +
  ledge(width, STEEL, 10) +
  box(-36, -18, 18, 14, RED, 7, INK);

const STUB = 'M-56 -22 H56 V-8 a9 9 0 0 0 0 18 V24 H-56 V10 a9 9 0 0 0 0 -18Z';

const ticket = (width: number): Art =>
  ledge(width, SLATE, 9) +
  place(6, -44, 1, rotate(16, path(STUB, PINK, INK))) +
  place(
    0,
    -46,
    1,
    rotate(
      -12,
      path(STUB, GOLD, INK) +
        line('M26 -17 V20', DARK, 3, 'stroke-dasharray="1 8"') +
        path('M-14 -15 L-9 -4 L3 -3 L-6 5 L-3 17 L-14 10 L-25 17 L-22 5 L-31 -3 L-19 -4Z', PAPER, INK),
    ),
  );

export const NEW_ROOFS = {
  clapper: { height: 122, draw: clapper },
  camera: { height: 86, draw: camera },
  envelope: { height: 88, draw: envelope },
  phone: { height: 110, draw: phone },
  key: { height: 128, draw: key },
  shield: { height: 104, draw: shield },
  chart: { height: 110, draw: chart },
  paint: { height: 106, draw: paint },
  clock: { height: 108, draw: clock },
  globe: { height: 114, draw: globe },
  speech: { height: 100, draw: speech },
  plug: { height: 108, draw: plug },
  gear: { height: 98, draw: gear },
  map: { height: 110, draw: map },
  trophy: { height: 106, draw: trophy },
  cloud: { height: 92, draw: cloud },
  robot: { height: 114, draw: robot },
  ticket: { height: 84, draw: ticket },
} satisfies Record<string, Roof>;
