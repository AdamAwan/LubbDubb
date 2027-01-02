import type { OutfitId, Trade } from '../../types.js';
import { CAPTAIN, wearOf } from './outfits.js';
import {
  BLUE,
  BROWN,
  DARK,
  GOLD,
  GREEN,
  GREY,
  INK,
  RED,
  WHITE,
  box,
  circle,
  line,
  path,
  place,
  rotate,
} from './rig.js';
import type { Point } from './rig.js';
import type { Art, Dressed, Pose, Standing } from './types.js';

// → docs/spec/robot-town.md#the-drawings
// The robot's own box is the goal line's: 60 is the middle and 168 the ground (see goalLineMascot.tsx).

/** What `hatArt` is drawn inside, in the goal line mascot's own coordinates. */
export const HAT_BOX = { x: -14, y: -30, width: 148, height: 132 } as const;

export const hatArt = (outfit: OutfitId): Art => wearOf(outfit).hat;

const moving = (name: string, art: Art): Art => `<g class="${name}">${art}</g>`;

const limb = (from: Point, to: Point, sag: Point): Art =>
  line(
    `M${String(from[0])} ${String(from[1])} Q${String((from[0] + to[0]) / 2 + sag[0])} ${String((from[1] + to[1]) / 2 + sag[1])} ${String(to[0])} ${String(to[1])}`,
    GREY,
    9,
  );

const mitt = ([x, y]: Point): Art => circle(x, y, 8.5, RED);

const boot = (x: number, y: number, left = false): Art =>
  place(x, y, 1, path('M-8 -13 h14 v4 q13 1 13 13 h-27Z', RED, INK), left);

/** Each is drawn with the hand that holds it at (0, 0). */
const TOOLS: Readonly<Record<Trade, Art>> = {
  planner: place(
    13,
    -14,
    1,
    rotate(
      -52,
      path('M-52 0 L-36 -8 V8Z', '#f3dcb4', INK) +
        path('M-52 0 L-46 -3 V3Z', DARK) +
        path('M-36 -8 H12 V8 H-36Z', GOLD, INK) +
        line('M-34 0 H10', '#c9962b', 3) +
        box(12, -8, 10, 16, RED, 3, INK),
    ),
  ),
  builder: place(
    2,
    -18,
    1,
    rotate(24, path('M-6 20 V-26 q-13 -7 -10 -25 l9 10 h14 l9 -10 q3 18 -10 25 V20Z', GREY, INK)),
  ),
  reviewer:
    line('M0 6 L9 -18', DARK, 13) +
    line('M0 6 L9 -18', BROWN, 8) +
    circle(13, -40, 22, BLUE, `fill-opacity=".35" stroke="${DARK}" stroke-width="10"`) +
    circle(13, -40, 22, 'none', `stroke="${GREY}" stroke-width="5"`) +
    line('M2 -44 q2 -9 11 -10', '#ffffff', 4),
  tester:
    path(
      'M-9 -51 h18 v24 l18 38 h-54 l18 -38Z',
      '#33405a',
      `stroke="${DARK}" stroke-width="10" stroke-linejoin="round"`,
    ) +
    path(
      'M-9 -51 h18 v24 l18 38 h-54 l18 -38Z',
      '#33405a',
      `stroke="${GREY}" stroke-width="5" stroke-linejoin="round"`,
    ) +
    path('M-17 -7 h34 l8 16 h-50Z', GREEN),
  investigator: rotate(-8, box(-14, -6, 34, 13, '#4a5162', 4, INK) + path('M18 -6 L32 -13 V15 L18 7Z', GOLD, INK)),
};

const BEAM = rotate(-8, path('M33 -13 L56 -27 V31 L33 15Z', '#fff3b0', 'opacity=".5"'));

interface Body {
  /** Where each hand is. */
  left: Point;
  right: Point;
  eyes: 'open' | 'happy' | 'shut' | 'down';
  grin: boolean;
  /** Degrees the head leans. */
  lean: number;
  legs: 'stand' | 'walk' | 'sit';
}

const BODIES: Readonly<Record<Pose, Body>> = {
  stand: { left: [36, 134], right: [106, 100], eyes: 'open', grin: false, lean: 0, legs: 'stand' },
  walk: { left: [28, 126], right: [106, 100], eyes: 'open', grin: false, lean: 0, legs: 'walk' },
  cheer: { left: [8, 74], right: [110, 72], eyes: 'happy', grin: true, lean: 0, legs: 'stand' },
  sleep: { left: [40, 134], right: [108, 124], eyes: 'shut', grin: false, lean: -9, legs: 'sit' },
  work: { left: [36, 134], right: [110, 96], eyes: 'open', grin: false, lean: 0, legs: 'stand' },
};

const WORK: Readonly<Record<Trade, Partial<Body>>> = {
  planner: { left: [22, 132], right: [51, 128], eyes: 'down', lean: -4 },
  builder: { right: [106, 92], eyes: 'down' },
  reviewer: { right: [66, 102], lean: 4 },
  tester: { right: [114, 90], eyes: 'happy' },
  investigator: { right: [90, 114] },
};

/** A flask is wide, so it is held clear of the face. */
const FLASK: Readonly<Partial<Record<Pose, Partial<Body>>>> = {
  stand: { right: [108, 116] },
  walk: { right: [108, 116] },
  cheer: { right: [117, 64] },
};

const eye = (x: number, eyes: Body['eyes']): Art => {
  if (eyes === 'shut') return line(`M${String(x - 9)} 62 q9 8 18 0`, DARK, 5);
  if (eyes === 'happy') return line(`M${String(x - 9)} 66 q9 -12 18 0`, DARK, 5);
  const down = eyes === 'down';
  return circle(x, down ? 66 : 62, 8.5, DARK) + circle(down ? x - 3 : x + 3, down ? 69 : 59, 2.8, WHITE);
};

const headOf = (hat: Art, { eyes, grin }: Pick<Body, 'eyes' | 'grin'>): Art => {
  const both = eye(44, eyes) + eye(76, eyes);
  return (
    path('M11 52 h12 v22 h-12Z M97 52 h12 v22 h-12Z', RED) +
    box(20, 34, 80, 62, WHITE, 19, INK) +
    (eyes === 'open' ? moving('tw-blink', both) : both) +
    (grin ? path('M49 77 h22 q-2 13 -11 13 t-11 -13Z', DARK, INK) : line('M51 80 q9 9 18 0', DARK, 5)) +
    hat
  );
};

const torso = (clothes: Art): Art =>
  box(38, 92, 44, 50, WHITE, 14, INK) +
  clothes +
  box(42, 104, 36, 31, DARK, 7) +
  line('M47 120 H53 L57 111 L62 129 L66 120 H74', '#8c4247', 4.5) +
  line('M47 120 H53 L57 111 L62 129', RED, 4.5);

const STEP = 20;

const legsOf = (legs: Body['legs']): Art => {
  if (legs === 'sit')
    return (
      limb([50, 138], [28, 150], [0, -4]) + limb([70, 138], [92, 150], [0, -4]) + boot(26, 152, true) + boot(94, 152)
    );
  if (legs === 'walk')
    return (
      [
        ['l', 54, STEP],
        ['r', 66, -STEP],
      ] as const
    )
      .map(
        ([side, x, turn]) =>
          `<g transform="translate(${String(x)} 138)"><g class="tw-walk-${side}" transform="rotate(${String(turn)})">${limb([0, 0], [0, 22], [0, 0])}${boot(2, 31)}</g></g>`,
      )
      .join('');
  return limb([51, 138], [51, 160], [0, 0]) + limb([69, 138], [69, 160], [0, 0]) + boot(48, 168, true) + boot(72, 168);
};

const CLIPBOARD = place(
  38,
  130,
  1,
  rotate(
    -8,
    box(-24, -28, 48, 52, BROWN, 4, INK) +
      box(-19, -21, 38, 40, '#ffffff') +
      line('M-13 -12 h24 M-13 -2 h14', BLUE, 4) +
      box(-9, -33, 18, 9, GREY, 3, INK),
  ),
);

/** In the jaws of the spanner. */
const NUT = place(20, -61, 1, path('M-10 -5 L0 -11 L10 -5 V6 L0 12 L-10 6Z', GOLD, INK) + circle(0, 0, 3.5, DARK));

const BUBBLES = [
  [-4, -62, 4],
  [6, -74, 5.5],
  [-3, -88, 3.5],
]
  .map(([x = 0, y = 0, r = 0]) => circle(x, y, r, GREEN, 'stroke="#33405a" stroke-width="2"'))
  .join('');

/** Under the tool, and over it, while it works. */
const WORKING: Readonly<Record<Trade, { under: Art; over: Art; tool: string }>> = {
  planner: { under: CLIPBOARD, over: '', tool: 'tw-bob' },
  builder: { under: '', over: NUT, tool: 'tw-wave' },
  reviewer: { under: '', over: '', tool: 'tw-bob' },
  tester: { under: '', over: moving('tw-bob', BUBBLES), tool: '' },
  investigator: { under: '', over: BEAM, tool: '' },
};

const ZS = 'M121 10 h12 l-12 14 h12 M136 -12 h8 l-8 10 h8';

const SNORES = moving('tw-bob', line(ZS, DARK, 9) + line(ZS, WHITE, 4));

const toolIn = (trade: Trade, pose: Pose, [x, y]: Point): { under: Art; held: Art } => {
  const tool = `<g data-tool="${trade}">${TOOLS[trade]}</g>`;
  if (pose !== 'work') return { under: '', held: place(x, y, 1, tool) };
  const working = WORKING[trade];
  const held = (working.tool === '' ? tool : moving(working.tool, tool)) + working.over;
  return { under: working.under, held: place(x, y, 1, held) };
};

interface Figure {
  body: Body;
  hat: Art;
  clothes: Art;
  /** Drawn over the body, and under the left hand. */
  front: Art;
  /** What the right hand holds, and the arm that holds it. */
  arm: Art;
}

const rightArm = (hand: Point, sag: Point = [10, 8]): Art => limb([79, 105], hand, sag) + mitt(hand);

function crewFigure({ trade, outfit }: Dressed, pose: Pose): Figure {
  const body: Body = { ...BODIES[pose], ...(pose === 'work' ? WORK[trade] : trade === 'tester' ? FLASK[pose] : {}) };
  const { under, held } = toolIn(trade, pose, body.right);
  return { body, ...wearOf(outfit), front: under, arm: held + rightArm(body.right) };
}

function captainFigure(pose: Pose): Figure {
  const asleep = pose === 'sleep';
  const body: Body = { ...BODIES[pose], grin: !asleep };
  const arm = asleep ? rightArm([80, 134], [20, 4]) : moving('tw-wave tw-from-left', rightArm([112, 78]));
  return { body, ...CAPTAIN, front: '', arm };
}

/** Shortened, so a long coat does not go through the ground. */
const seated = (clothes: Art): Art => `<g transform="translate(0 92) scale(1 .86) translate(0 -92)">${clothes}</g>`;

const draw = ({ body, hat, clothes, front, arm }: Figure): Art =>
  legsOf(body.legs) +
  limb([42, 105], body.left, body.left[1] < 105 ? [-6, 10] : [-12, 6]) +
  torso(body.legs === 'sit' ? seated(clothes) : clothes) +
  moving('tw-bob', rotate(body.lean, headOf(hat, body), 60, 95)) +
  front +
  mitt(body.left) +
  arm +
  (body.eyes === 'shut' ? SNORES : '');

/** `captain` is a module's keeper: the hat and gown, and nothing in its hands. */
export function robotArt(who: Dressed, pose: Pose, opts: { flip?: boolean; captain?: boolean } = {}): Standing {
  const figure = opts.captain === true ? captainFigure(pose) : crewFigure(who, pose);
  const ground = figure.body.legs === 'sit' ? 152 : 168;
  const art = `<g transform="translate(-60 ${String(-ground)})">${draw(figure)}</g>`;
  return { art: opts.flip === true ? place(0, 0, 1, art, true) : art, width: 180, height: 204 };
}

/** The hat and head alone, resting on its chin, for where a whole robot would be too small to read. */
export const headArt = (who: Dressed): Standing => ({
  art: `<g transform="translate(-60 -98)">${headOf(wearOf(who.outfit).hat, { eyes: 'open', grin: false })}</g>`,
  width: 148,
  height: 128,
});
