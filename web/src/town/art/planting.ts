import type { ThemeId } from '../../types.js';
import {
  BLUE,
  BRIGHT,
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
  box,
  circle,
  curve,
  ellipse,
  line,
  mix,
  noise,
  path,
  place,
  rotate,
} from './rig.js';
import type { Art, Standing } from './types.js';

// → docs/spec/robot-town.md#small-things

/** What a theme changes about the small things: colours, and how a tree and a flower are drawn. */
export interface Planting {
  theme: ThemeId;
  leaves: readonly string[];
  trunk: string;
  stem: string;
  soil: string;
  grass: string;
  water: string;
  rim: string;
  wood: string;
  darkWood: string;
  pole: string;
  cloth: string;
}

const SEASIDE: Planting = {
  theme: 'seaside',
  leaves: ['#54a068', '#3f8a5f', '#62ad6c'],
  trunk: '#6b4c3a',
  stem: '#5fa37c',
  soil: '#7a5a42',
  grass: '#4f8f5f',
  water: '#5f9bc9',
  rim: '#7fae86',
  wood: '#a77b4a',
  darkWood: '#7a5a42',
  pole: '#2c3044',
  cloth: RED,
};

const ROBOTS: Partial<Planting> = {
  leaves: ['#4fb98a', GREEN, '#8fe3b4'],
  trunk: GREY,
  stem: '#8fe3b4',
  soil: '#2f3550',
  grass: '#39405a',
  water: '#23283a',
  rim: '#6b7390',
  wood: '#8d96b0',
  darkWood: '#4a5162',
  pole: '#4a5162',
};

const PLANTINGS: Readonly<Record<ThemeId, Planting>> = {
  seaside: SEASIDE,
  circuit: { ...SEASIDE, ...ROBOTS, theme: 'circuit' },
  giants: { ...SEASIDE, ...ROBOTS, theme: 'giants' },
  moon: {
    ...SEASIDE,
    theme: 'moon',
    leaves: ['#6fc79a', '#4f9f86', '#8fd9b0'],
    soil: '#7b8098',
    grass: '#a4a9be',
    water: '#4f86c9',
    rim: '#9ba0b8',
    wood: '#c3c8d8',
    darkWood: '#7b8098',
    pole: '#5b6078',
    cloth: BLUE,
  },
  undersea: {
    ...SEASIDE,
    theme: 'undersea',
    leaves: [PINK, ORANGE, PURPLE, RED],
    trunk: '#b0785a',
    stem: '#4fc08a',
    soil: '#b8945c',
    grass: '#4f9f86',
    water: '#256a94',
    rim: '#c9a86a',
    wood: '#9a7a5a',
    darkWood: '#6b5340',
    cloth: '#3fb6c4',
  },
  sweets: {
    ...SEASIDE,
    theme: 'sweets',
    leaves: [RED, GREEN, BLUE, PURPLE],
    trunk: PAPER,
    stem: '#7fcf9a',
    soil: '#8a5638',
    grass: '#b0704a',
    water: '#6b4030',
    rim: '#f7e3c0',
    wood: '#e8b27a',
    darkWood: '#a8663f',
    pole: '#a8663f',
    cloth: '#f06f9c',
  },
};

export const planting = (theme: ThemeId): Planting => PLANTINGS[theme];

export const pick = <T>(list: readonly [T, ...T[]] | readonly T[], i: number): T => list[i % list.length] as T;

export interface Piece {
  y: number;
  art: Art;
}

/** One thing among several, drawn in order of how far forward it stands. */
export const piece = (x: number, y: number, scale: number, art: Art, flip = false): Piece => ({
  y,
  art: place(x, y, scale, art, flip),
});

export const standing = (pieces: readonly Piece[], width: number, height: number): Standing => ({
  art: [...pieces]
    .sort((one, other) => one.y - other.y)
    .map((each) => each.art)
    .join(''),
  width,
  height,
});

const leafTree = (colour: string, trunk: string): Art =>
  box(-5, -34, 10, 34, trunk) +
  circle(0, -58, 30, colour) +
  circle(-18, -42, 20, colour) +
  circle(19, -42, 20, mix(colour, '#22223c', 0.2));

const coilTree = (colour: string): Art =>
  line(`M0 0${' q-16 -5 0 -9 q16 -4 0 -4'.repeat(5)}`, GREY, 5) +
  circle(0, -88, 27, colour, INK) +
  line('M-15 -98 q5 -10 15 -11', PAPER, 5, 'opacity=".7"') +
  circle(0, -118, 5, RED, INK);

const coral = (colour: string): Art =>
  line('M0 0 V-44 M0 -16 L-20 -34 V-52 M0 -24 L18 -42 V-62 M0 -40 V-76', mix(colour, DARK, 0.25), 15) +
  line('M0 0 V-44 M0 -16 L-20 -34 V-52 M0 -24 L18 -42 V-62 M0 -40 V-76', colour, 10);

const lollipop = (colour: string): Art =>
  line('M0 0 V-52', PAPER, 7) +
  circle(0, -66, 25, colour, INK) +
  line('M-13 -66 a13 13 0 1 1 13 13 a8 8 0 1 1 0 -15', PAPER, 5);

const glassTree = (colour: string, trunk: string): Art =>
  ellipse(0, 0, 32, 8, '#8f94ab') +
  place(0, 0, 0.82, leafTree(colour, trunk)) +
  path('M-32 0 V-44 A32 34 0 0 1 32 -44 V0 A32 8 0 0 1 -32 0Z', '#bfe3ff', 'fill-opacity=".26"') +
  line('M-32 0 V-44 A32 34 0 0 1 32 -44 V0', PAPER, 2.5, 'opacity=".8"') +
  line('M-22 -50 q4 -14 15 -18', PAPER, 4, 'opacity=".8"');

/** A tree, or what a theme has instead of one. About 90 tall. */
export const tree = ({ theme, leaves, trunk }: Planting, i: number): Art => {
  const colour = pick(leaves, i);
  if (theme === 'circuit' || theme === 'giants') return place(0, 0, 0.82, coilTree(colour));
  if (theme === 'undersea') return coral(colour);
  if (theme === 'sweets') return lollipop(colour);
  if (theme === 'moon') return glassTree(colour, trunk);
  return leafTree(colour, trunk);
};

const COG_TEETH = [0, 45, 90, 135, 180, 225, 270, 315];

const flowerHead = (theme: ThemeId, colour: string, size: number): Art => {
  if (theme === 'circuit' || theme === 'giants') {
    return (
      COG_TEETH.map((turn) => rotate(turn, box(-2, -size - 2, 4, 5, colour, 1))).join('') +
      circle(0, 0, size, colour) +
      circle(0, 0, size * 0.42, DARK)
    );
  }
  if (theme === 'undersea') {
    return line(`M0 4 L${-size - 2} -5 M0 4 L-3 -9 M0 4 L3 -9 M0 4 L${size + 2} -5`, colour, 4);
  }
  if (theme === 'sweets') {
    return circle(0, 0, size + 1, colour) + line('M-3 0 a3 3 0 1 1 3 3', PAPER, 2);
  }
  return (
    [0, 72, 144, 216, 288].map((turn) => rotate(turn, circle(0, -size * 0.62, size * 0.58, colour))).join('') +
    circle(0, 0, size * 0.42, colour === GOLD ? PAPER : '#fff3c4')
  );
};

/** One flower, about 26 tall. */
export const flower = ({ theme, stem }: Planting, i: number): Art =>
  line('M0 0 V-16', stem, 3) + place(0, -20, 1, flowerHead(theme, pick(BRIGHT, i * 3 + 1), 6 + noise(i) * 1.6));

export const duck = (): Art =>
  path(
    'M-64 -40 Q-84 -64 -60 -62 Q-20 -58 6 -58 C-14 -116 66 -122 62 -74 Q60 -58 52 -50 Q64 -2 10 0 H-20 Q-58 0 -64 -40Z',
    '#ffd84d',
    `stroke="${DARK}" stroke-width="5"`,
  ) +
  path('M58 -84 q32 2 30 12 q-14 10 -32 2Z', ORANGE, INK) +
  circle(38, -86, 6, DARK) +
  circle(40, -88, 2, PAPER) +
  line('M-34 -40 q22 26 44 2', '#d9a92c', 5);

export const boat = (colour: string): Art =>
  line('M0 -16 V-92', '#5b4030', 5) +
  path('M5 -88 L46 -24 H5Z', PAPER, INK) +
  path('M-5 -74 L-32 -24 H-5Z', colour, INK) +
  path('M-52 -18 H56 Q46 10 30 10 H-30 Q-46 10 -52 -18Z', colour, INK);

/** A patch of ground with no straight edge, `rx` to each side. */
export const patch = (rx: number, ry: number, seed: number, fill: string, attrs = ''): Art =>
  path(
    curve(
      Array.from({ length: 9 }, (_, i) => {
        const angle = (i / 9) * Math.PI * 2;
        const out = 0.9 + noise(seed + i) * 0.22;
        return [Math.cos(angle) * rx * out, Math.sin(angle) * ry * out];
      }),
      true,
    ),
    fill,
    attrs,
  );

/** Flags on a string from one point to another. */
export const bunting = (x1: number, y1: number, x2: number, y2: number, sag: number): Art => {
  const flags = Math.max(3, Math.round(Math.abs(x2 - x1) / 17));
  const along = (t: number): [number, number] => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t + sag * 4 * t * (1 - t)];
  return (
    line(`M${x1} ${y1} Q${(x1 + x2) / 2} ${(y1 + y2) / 2 + sag * 2} ${x2} ${y2}`, PAPER, 2) +
    Array.from({ length: flags }, (_, i) => {
      const [x, y] = along((i + 0.5) / flags);
      return place(x, y, 1, path('M-6 0 H6 L0 12Z', pick(BRIGHT, i)));
    }).join('')
  );
};
