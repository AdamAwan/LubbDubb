import { hatArt } from './crew.js';
import {
  BLUE,
  BRIGHT,
  DARK,
  GOLD,
  GREY,
  INK,
  RED,
  WARM,
  WHITE,
  box,
  circle,
  line,
  path,
  place,
  plate,
  rotate,
} from './rig.js';
import type { Art, Standing } from './types.js';

// → docs/spec/robot-town.md#the-drawings

interface Board {
  x: number;
  y: number;
  width: number;
  height: number;
}

const WOOD = '#4b3628';
const ROOF = '#b9795f';
const WALL = '#e3d3bd';

const flag = (top: number): Art =>
  line(`M0 ${String(top + 38)} V${String(top)}`, GREY, 5) +
  `<g class="tw-sway tw-from-left">${path(`M2 ${String(top + 2)} q22 -10 38 2 q-4 12 0 22 q-20 -10 -38 0Z`, RED, INK)}</g>`;

const pinboard = ({ x, y, width, height }: Board): Art =>
  box(x - 5, y - 5, width + 10, height + 10, '#7a5a42', 4, `stroke="${WOOD}" stroke-width="5"`);

const door = (x: number, width: number, height: number): Art =>
  path(`M${String(x - width / 2)} 0 V${String(-height)} q${String(width / 2)} -14 ${String(width)} 0 V0Z`, WOOD, INK) +
  circle(x + width / 2 - 8, -height / 2, 2.5, GOLD);

const sign = (y: number): Art => plate(0, y, 'TOWN HALL', WOOD, '#f6e7c9', 17);

const window_ = (x: number, y: number): Art =>
  box(x - 12, y, 24, 28, WARM, 3, `stroke="${WOOD}" stroke-width="4"`) +
  line(`M${String(x)} ${String(y + 2)} v24 M${String(x - 10)} ${String(y + 14)} h20`, WOOD, 2.5);

type Hall = Standing & { board: Board };

function hut(): Hall {
  const board = { x: -98, y: -84, width: 126, height: 50 };
  const art =
    flag(-250) +
    path('M-120 0 Q-126 -70 -116 -132 H116 Q126 -70 120 0Z', '#c9a780', INK) +
    path('M-142 -124 Q-50 -150 0 -212 Q50 -150 142 -124 Q0 -142 -142 -124Z', '#8a5a44', INK) +
    pinboard(board) +
    door(76, 46, 62) +
    sign(-112);
  return { art, width: 290, height: 254, board };
}

function hall(): Hall {
  const board = { x: -128, y: -98, width: 256, height: 56 };
  const art =
    flag(-292) +
    path('M-142 2 Q-152 -84 -134 -158 Q0 -182 134 -158 Q152 -84 142 2Z', WALL, INK) +
    path('M-172 -152 Q-62 -182 0 -256 Q62 -182 172 -152 Q0 -174 -172 -152Z', ROOF, INK) +
    pinboard(board) +
    window_(-112, -146) +
    window_(112, -146) +
    door(0, 48, 24) +
    sign(-128);
  return { art, width: 350, height: 296, board };
}

function grandHall(): Hall {
  const board = { x: -142, y: -101, width: 284, height: 58 };
  const art =
    flag(-346) +
    path('M-160 2 Q-172 -90 -152 -164 Q0 -186 152 -164 Q172 -90 160 2Z', WALL, INK) +
    path('M-190 -158 Q-70 -190 0 -270 Q70 -190 190 -158 Q0 -184 -190 -158Z', ROOF, INK) +
    path('M-26 -176 V-244 Q0 -258 26 -244 V-176Z', '#f3e8d6', INK) +
    path('M-36 -240 Q-4 -270 0 -308 Q4 -270 36 -240 Q0 -256 -36 -240Z', ROOF, INK) +
    circle(0, -210, 18, '#ffffff', 'stroke="#6b4c3a" stroke-width="5"') +
    line('M0 -210 V-221 M0 -210 L8 -206', DARK, 3.5) +
    pinboard(board) +
    window_(-124, -146) +
    window_(124, -146) +
    door(0, 52, 22) +
    sign(-134);
  return { art, width: 386, height: 350, board };
}

/** It grows with the town. `board` is where its postcards hang, in the hall's own coordinates. */
export const townHallArt = (goals: number): Hall => (goals < 10 ? hut() : goals < 60 ? hall() : grandHall());

const stand = (x: number, hat: Art): Art =>
  line(`M${String(x)} -26 V-54`, '#5d4673', 4) + place(x - 60 * 0.3, -66, 0.3, hat);

export function tailorArt(): Standing {
  const dark = '#5d4673';
  const scallops = Array.from({ length: 8 }, (_, i) =>
    path(
      `M${String(-116 + i * 29)} -134 h29 v22 a14.5 12 0 0 1 -29 0Z`,
      i % 2 === 1 ? '#ffffff' : RED,
      `stroke="${DARK}" stroke-width="2"`,
    ),
  ).join('');
  const art =
    box(-110, -172, 220, 172, '#8f6fa8', 3, INK) +
    box(-120, -186, 240, 16, dark, 3, INK) +
    box(-94, -96, 118, 74, WARM, 4, `stroke="${dark}" stroke-width="5"`) +
    stand(-69, hatArt('traffic-cone')) +
    stand(-35, hatArt('magician')) +
    stand(-1, hatArt('miner')) +
    path('M44 0 v-82 q0 -12 12 -12 h26 q12 0 12 12 V0Z', dark, INK) +
    circle(54, -40, 4, GOLD) +
    scallops +
    plate(0, -152, 'TAILOR', dark, '#ffffff', 20);
  return { art, width: 244, height: 190 };
}

const capsule = (x: number, y: number, colour: string, turn: number): Art =>
  place(x, y, 1, rotate(turn, circle(0, 0, 9.5, '#ffffff', INK) + path('M-9.5 0 a9.5 9.5 0 0 1 19 0Z', colour, INK)));

const ROWS: readonly { count: number; gap: number }[] = [
  { count: 4, gap: 19 },
  { count: 5, gap: 20 },
  { count: 6, gap: 19 },
  { count: 5, gap: 20 },
  { count: 3, gap: 21 },
];

const capsules = (): Art =>
  ROWS.flatMap(({ count, gap }, row) =>
    Array.from({ length: count }, (_, j) => {
      const i = ROWS.slice(0, row).reduce((sum, above) => sum + above.count, 0) + j;
      return capsule((j - (count - 1) / 2) * gap, -113 - row * 18, BRIGHT[(i * 3) % BRIGHT.length] ?? RED, i * 47);
    }),
  ).join('');

/** `crank` turns its handle. */
export function toyMachineArt(opts: { crank?: boolean } = {}): Standing {
  const handle = box(-5, -25, 10, 50, WHITE, 5, INK);
  const art =
    path('M-62 0 L-54 -92 H54 L62 0Z', RED, INK) +
    circle(0, -160, 66, '#2f3550') +
    capsules() +
    circle(0, -160, 66, BLUE, `fill-opacity=".14" stroke="${DARK}" stroke-width="10"`) +
    circle(0, -160, 66, 'none', `stroke="${WHITE}" stroke-width="5"`) +
    line('M-44 -186 q12 -24 32 -28', '#ffffff', 6, 'opacity=".7"') +
    box(-66, -104, 132, 16, '#c94d4d', 6, INK) +
    path('M-26 -222 h52 l-8 -16 h-36Z', RED, INK) +
    place(
      -27,
      -44,
      1,
      circle(0, 0, 17, GREY, INK) +
        (opts.crank === true ? `<g class="tw-spin" transform="rotate(60)">${handle}</g>` : handle),
    ) +
    box(8, -52, 38, 38, '#5b2230', 8, INK) +
    plate(27, -74, 'TOYS', '#ffffff', DARK, 13);
  return { art, width: 142, height: 242 };
}
