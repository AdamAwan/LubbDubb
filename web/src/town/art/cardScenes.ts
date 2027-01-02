import { robotArt } from './crew.js';
import {
  DARK,
  GOLD,
  GREY,
  INK,
  PAPER,
  RED,
  box,
  circle,
  ellipse,
  line,
  mix,
  noise,
  path,
  place,
  rotate,
} from './rig.js';
import type { Art, Dressed, Pose } from './types.js';

// → docs/spec/robot-town.md#postcards

/** What a front may draw from. `score` has already been checked: digits, dashes and spaces. */
export interface Scene {
  crew: readonly Dressed[];
  score: string | null;
  seed: number;
}

export type DrawFront = (scene: Scene) => Art;

/** One colourway: the sky from top to bottom, then the ground, then the heading and its edge. */
export interface Inks {
  sky: readonly string[];
  land: string;
  title: string;
  edge: string;
}

export const WIDE = 480;
export const TALL = 320;

export const choose = <T>(seed: number, from: readonly [T, ...T[]]): T =>
  from[Math.abs(Math.trunc(seed)) % from.length] ?? from[0];

const along = (stops: readonly string[], t: number): string => {
  const at = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(at));
  const from = stops[Math.max(0, i)] ?? DARK;
  return mix(from, stops[i + 1] ?? from, at - i);
};

const BANDS = 11;

/** A sky in printed bands, which is how a poster shades and needs no gradient or its id. */
export const sky = (stops: readonly string[], swell = 18): Art =>
  Array.from({ length: BANDS }, (_, i) => {
    const y = (i * TALL) / BANDS;
    const colour = along(stops, i / (BANDS - 1));
    return i === 0
      ? box(0, 0, WIDE, TALL, colour)
      : path(`M0 ${String(Math.round(y))} q120 ${String(-swell)} 240 0 t240 0 V${String(TALL)} H0Z`, colour);
  }).join('');

const sparkle = (x: number, y: number, r: number): Art =>
  place(x, y, r, path('M0 -5 Q.6 -.6 5 0 Q.6 .6 0 5 Q-.6 .6 -5 0 Q-.6 -.6 0 -5Z', PAPER));

export const stars = (seed: number, count: number, depth = TALL): Art =>
  Array.from({ length: count }, (_, i) => {
    const [x, y] = [noise(seed + i + 1) * WIDE, noise(seed + i + 50) * depth];
    return i % 7 === 0
      ? sparkle(x, y, 1.2 + noise(i + seed))
      : circle(x, y, 1 + noise(i + 9) * 1.8, PAPER, `opacity="${(0.4 + noise(i) * 0.6).toFixed(2)}"`);
  }).join('');

export const rays = (x: number, y: number, colour: string, opacity = 1, count = 14): Art => {
  const tip = (turn: number): string =>
    `${(x + Math.cos(turn) * 700).toFixed(1)} ${(y + Math.sin(turn) * 700).toFixed(1)}`;
  const wedge = (i: number): string => {
    const from = (i / count) * Math.PI * 2;
    return `M${String(x)} ${String(y)}L${tip(from)}L${tip(from + Math.PI / count)}Z`;
  };
  return path(Array.from({ length: count }, (_, i) => wedge(i)).join(''), colour, `opacity="${String(opacity)}"`);
};

export const cloud = (x: number, y: number, scale: number, colour: string): Art =>
  place(
    x,
    y,
    scale,
    path('M-60 18 a20 20 0 0 1 8 -38 a30 30 0 0 1 54 -12 a24 24 0 0 1 42 14 a19 19 0 0 1 14 36Z', colour),
  );

/** Tickertape over the whole card. */
export const confetti = (seed: number, count: number, colours: readonly string[], depth = TALL): Art =>
  Array.from({ length: count }, (_, i) => {
    const [x, y] = [noise(seed + i * 3) * WIDE, noise(seed + i * 7 + 2) * depth];
    const colour = colours[i % colours.length] ?? RED;
    return rotate(noise(i + seed) * 180, box(x - 5, y - 3, 10, 6, colour, 1), x, y);
  }).join('');

interface Lettering {
  size: number;
  fill: string;
  edge: string;
  tilt?: number;
  anchor?: 'start' | 'middle' | 'end';
  /** How far the ends hang below the middle; negative for a smile. */
  arch?: number;
}

const arched = (words: string, arch: number): string => {
  const middle = (words.length - 1) / 2;
  const fall = (i: number): number => arch * ((i - middle) / middle) ** 2;
  const letters = [...words].map((_, i) => i);
  const dy = letters.map((i) => (i === 0 ? fall(0) : fall(i) - fall(i - 1)).toFixed(1));
  const turn = letters.map((i) => ((arch * 0.32 * (i - middle)) / middle).toFixed(1));
  return ` dy="${dy.join(' ')}" rotate="${turn.join(' ')}"`;
};

/** A heading in poster lettering. Every caller passes its own fixed words, never anything it was given. */
export const heading = (x: number, y: number, words: string, look: Lettering): Art => {
  const { size, fill, edge, tilt = 0, anchor = 'middle', arch = 0 } = look;
  const bend = arch === 0 ? '' : arched(words, arch);
  const layer = (dx: number, dy: number, colour: string, width: number): Art =>
    `<text x="${String(x + dx)}" y="${String(y + dy)}"${bend} text-anchor="${anchor}" font-family="'Town Poster', Impact, sans-serif" font-size="${String(size)}" letter-spacing="1" fill="${colour}" stroke="${edge}" stroke-width="${String(width)}" stroke-linejoin="round" paint-order="stroke">${words}</text>`;
  return rotate(tilt, layer(size * 0.07, size * 0.12, edge, 11) + layer(0, 0, fill, 10), x, y);
};

/** A small sign's words, in the same lettering with no edge. */
export const lettering = (x: number, y: number, words: string, size: number, fill: string): Art =>
  `<text x="${String(x)}" y="${String(y)}" text-anchor="middle" font-family="'Town Poster', Impact, sans-serif" font-size="${String(size)}" letter-spacing=".6" fill="${fill}">${words}</text>`;

/** The card's one fact, on a board. Nothing at all where the card has none. */
export const scoreboard = (x: number, y: number, score: string | null, before = ''): Art => {
  if (score === null) return '';
  const words = `${before}${score}`;
  const width = 30 + words.length * 13;
  return (
    box(x - width / 2, y - 21, width, 40, DARK, 8, `stroke="${PAPER}" stroke-width="3"`) +
    lettering(x, y + 9, words, 27, GOLD)
  );
};

export interface Spot {
  x: number;
  y: number;
  scale: number;
  pose?: Pose;
  flip?: boolean;
  tilt?: number;
  /** Held in the free hand, which only `cheer` lifts. Its grip is at (0, 0). */
  holds?: Art;
}

const still = (art: Art): Art => art.replace(/ class="[^"]*"/g, '');

const robot = (who: Dressed, { x, y, scale, pose = 'stand', flip = false, tilt = 0, holds }: Spot): Art => {
  const held = holds === undefined ? '' : place(-52, -98, 1, holds + circle(0, 0, 8.5, RED));
  return place(x, y, 1, rotate(tilt, place(0, 0, scale, still(robotArt(who, pose).art) + held, flip)));
};

/** The robot at `i`, if that many were there. */
export const robotAt = ({ crew }: Scene, i: number, spot: Spot): Art => {
  const who = crew[i];
  return who === undefined ? '' : robot(who, spot);
};

/** Everyone who was there, the last one furthest back. */
export const troupe = (scene: Scene, spots: readonly Spot[]): Art =>
  spots
    .map((spot, i) => robotAt(scene, i, spot))
    .reverse()
    .join('');

/** Legs hanging over the edge of something that hides a robot's own. (0, 0) is where it sits. */
export const danglingLegs = (x: number, y: number, scale: number): Art =>
  place(
    x,
    y,
    scale,
    [-11, 11]
      .map(
        (dx, i) =>
          line(`M${String(dx)} 0 Q${String(dx + 4)} 14 ${String(dx)} 24`, GREY, 9) +
          place(dx, 38, 1, path('M-8 -13 h14 v4 q13 1 13 13 h-27Z', RED, INK), i === 0),
      )
      .join(''),
  );

export const duck = (x: number, y: number, scale: number, flip = false): Art =>
  place(
    x,
    y,
    scale,
    path(
      'M-44 -40 Q-34 -26 -14 -32 Q-10 -40 -12 -52 Q-14 -84 16 -84 Q44 -82 40 -52 Q56 -34 42 -12 Q32 0 0 0 Q-44 0 -44 -40Z',
      '#ffd84d',
      INK,
    ) +
      path('M38 -66 L64 -60 L38 -50Z', '#ff9466', INK) +
      circle(24, -64, 5, DARK) +
      line('M-16 -20 Q2 -8 16 -24', '#c9962b', 5),
    flip,
  );

/** A flat shadow, so that nobody floats. */
export const shade = (x: number, y: number, rx: number): Art => ellipse(x, y, rx, rx * 0.16, DARK, 'opacity=".25"');
