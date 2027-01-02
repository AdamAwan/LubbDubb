import type { KeeperMood } from '../../types.js';
import { coast, type IslandShape, type MapIsland } from '../layout.js';
import { growthLine } from './groundThemes.js';
import {
  DARK,
  GOLD,
  GREY,
  INK,
  PAPER,
  RED,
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

// → docs/spec/robot-town.md#themes

const COLOURS: readonly string[] = ['#4fae80', '#8a78d6', '#e0875c', '#4f9bd0', '#c9a24a'];
const SQUARE_COLOUR = '#e9646a';

/** The size every measure of the head is written in. */
const SIZE = 407;
const HALF_HEAD = 296;
const CHIN = 136;

type Mood = KeeperMood | 'content';

const stroke = (d: string, width = 15): Art => line(d, DARK, width);

const openEye = (x: number, lookX: number, lookY: number): Art =>
  circle(x, 0, 33, DARK) +
  circle(x + lookX, lookY, 11, PAPER) +
  circle(x - lookX * 0.9 - 4, 13, 5, PAPER, 'opacity=".55"');

const EYES: Readonly<Record<Exclude<Mood, 'away'>, Art>> = {
  awake: openEye(-124, 9, -11) + openEye(124, 9, -11),
  asking: openEye(-124, 2, -14) + openEye(124, 2, -14) + stroke('M88 -42 Q124 -62 160 -45', 11),
  asleep: stroke('M-158 0 q34 28 68 0') + stroke('M90 0 q34 28 68 0'),
  content: stroke('M-158 12 q34 -46 68 0') + stroke('M90 12 q34 -46 68 0'),
};

const MOUTHS: Readonly<Record<Exclude<Mood, 'away'>, Art>> = {
  awake: stroke('M-34 42 q34 34 68 0', 13),
  asking: ellipse(0, 54, 14, 11, DARK),
  asleep: stroke('M-20 50 q20 14 40 0', 11),
  content: stroke('M-34 42 q34 34 68 0', 13),
};

const face = (mood: Exclude<Mood, 'away'>): Art =>
  EYES[mood] + MOUTHS[mood] + [-190, 190].map((x) => ellipse(x, 44, 25, 14, RED, 'opacity=".28"')).join('');

/** A head with nobody in: plates and rivets, and no face to read anything from. */
const hull = (): Art =>
  line('M-98 -60 V84 M98 -60 V84 M-280 30 H280', '#8a91a3', 5) +
  [-262, -116, -80, 80, 116, 262].flatMap((x) => [8, 52].map((y) => circle(x, y, 5, '#8a91a3'))).join('');

const question = (): Art =>
  path(
    'M-40 -34 a40 36 0 1 1 16 46 L-46 22 L-38 0 A40 36 0 0 1 -40 -34Z',
    PAPER,
    `stroke="${DARK}" stroke-width="6" stroke-linejoin="round"`,
  ) +
  line('M-14 -32 q2 -17 17 -16 q17 2 15 17 q-3 11 -16 14 v8', DARK, 8) +
  circle(2, 6, 5.5, DARK);

const snores = (): Art =>
  line('M0 0 h22 l-22 26 h22', PAPER, 7) + place(36, -34, 0.72, line('M0 0 h22 l-22 26 h22', PAPER, 8));

const waves = (from: number, count: number): string => `M${from} 0 q24 -18 48 0${' t48 0'.repeat(count)}`;

const head = (mood: Mood, colour: string, brim: number): Art => {
  const skin = mood === 'away' ? '#b4bac8' : WHITE;
  const outline = `stroke="${DARK}" stroke-width="7"`;
  const ear = (x: number): Art =>
    box(
      x,
      -60,
      60,
      112,
      mood === 'away' ? mix(colour, '#8a91a3', 0.5) : colour,
      12,
      `stroke="${DARK}" stroke-width="6"`,
    );
  const waterline = `q-24 18 -49.333 0${' t-49.333 0'.repeat(11)}`;
  return (
    ear(-HALF_HEAD - 44) +
    ear(HALF_HEAD - 16) +
    path(`M${-HALF_HEAD} ${CHIN - 46} V${-brim} H${HALF_HEAD} V${CHIN - 46} ${waterline}Z`, skin) +
    path(`M${-HALF_HEAD} ${CHIN - 46} V${-brim} M${HALF_HEAD} ${-brim} V${CHIN - 46}`, 'none', outline) +
    (mood === 'away' ? hull() : face(mood)) +
    place(0, CHIN - 46, 1, line(waves(-HALF_HEAD - 64, 14), '#c9f0f5', 7))
  );
};

const brimBottom = (shape: IslandShape): number =>
  Math.max(...coast(shape).map(([x, y]) => (Math.abs(x) < shape.rx * 0.62 ? y : 0)));

const eyeLine = (shape: IslandShape): number => brimBottom(shape) + (shape.rx / SIZE) * (34 + 50);

/** What a giant says for itself, over any arm that reaches across it. */
export const giantFront = (shape: IslandShape & { keeper: KeeperMood | null }): Art => {
  const beside =
    shape.keeper === 'asking'
      ? place(88, 26, 1.1, question())
      : shape.keeper === 'asleep'
        ? place(62, 10, 1, snores())
        : '';
  const scale = shape.rx / SIZE;
  return beside === '' ? '' : place(HALF_HEAD * scale, eyeLine(shape), scale, beside);
};

/** The island worn as a hat by a giant standing in the sea. */
export const giantBack = (shape: IslandShape & { square: boolean; keeper: KeeperMood | null }): Art => {
  const { seed, rx, ry, square, keeper } = shape;
  const colour = square ? SQUARE_COLOUR : (COLOURS[Math.floor(noise(seed + 2) * COLOURS.length)] ?? SQUARE_COLOUR);
  const scale = rx / SIZE;
  const thick = 34 * scale;
  const land = curve(coast(shape), true);
  const eyes = eyeLine(shape);
  const freckles = Array.from({ length: 9 }, (_, i) =>
    circle(
      (noise(seed * 7 + i) - 0.5) * rx * 1.4,
      (noise(seed * 5 + i + 9) - 0.5) * ry * 1.2,
      5,
      DARK,
      'opacity=".16"',
    ),
  );
  return (
    growthLine(shape, 1.18) +
    place(0, eyes, scale, head(keeper ?? 'content', colour, (eyes - ry * 0.3) / scale)) +
    [1, 0.85].map((part) => place(0, thick * part, 1, path(land, DARK))).join('') +
    [0.72, 0.5, 0.25].map((part) => place(0, thick * part, 1, path(land, mix(colour, '#20243a', 0.35)))).join('') +
    path(
      land,
      mix(colour, square ? '#ffd0c0' : '#7fd09a', 0.22),
      `stroke="${mix(colour, '#ffffff', 0.4)}" stroke-width="5"`,
    ) +
    freckles.join('')
  );
};

/** Two giants holding hands: from an ear of the higher one, round the brim of the lower one, to its ear. */
export const giantArms = (one: MapIsland, other: MapIsland): Art => {
  const [upper, lower] = one.y <= other.y ? [one, other] : [other, one];
  const reach = (island: MapIsland): number => (island.rx / SIZE) * (HALF_HEAD + 30);
  const earY = (island: MapIsland): number => island.y + island.ry + (island.rx / SIZE) * 84;
  const apart = Math.abs(upper.x - lower.x) > (upper.rx + lower.rx) * 0.7;
  const lowerSide = Math.sign(upper.x - lower.x) || 1;
  const upperSide = apart ? -lowerSide : lowerSide;
  const start: Point = [upper.x + upperSide * reach(upper), earY(upper)];
  const end: Point = [lower.x + lowerSide * reach(lower), earY(lower)];
  const brim = lower.x + lowerSide * (lower.rx * 1.14 + 40);
  const middle: Point = [
    apart ? brim : lowerSide * Math.max(lowerSide * brim, lowerSide * start[0] + 40),
    Math.max(start[1] + 30, lower.y + lower.ry * 0.25),
  ];
  const way = curve([start, middle, end]);
  const shoulder = ([x, y]: Point): Art => circle(x, y, 28, '#7d8598', INK);
  const hands = circle(-17, 0, 29, GOLD, INK) + circle(17, 0, 29, RED, INK);
  return (
    path(way, 'none', `stroke="${DARK}" stroke-width="44"`) +
    path(way, 'none', `stroke="${GREY}" stroke-width="32"`) +
    path(way, 'none', 'stroke="#7d8598" stroke-width="32" stroke-dasharray="4 22"') +
    shoulder(start) +
    shoulder(end) +
    place(middle[0], middle[1], 1, hands)
  );
};
