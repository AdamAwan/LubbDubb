import type { Art } from './types.js';

// → docs/spec/robot-town.md#the-drawings

export const RED = '#ff6b6b';
export const WHITE = '#e9eaee';
export const DARK = '#16181d';
export const GREY = '#a3a9b6';
export const GOLD = '#f2c14e';
export const GREEN = '#5fd39a';
export const ORANGE = '#ff9466';
export const BLUE = '#8ab4ff';
export const PINK = '#d9607e';
export const BROWN = '#a77b4a';
export const PURPLE = '#c39bff';
/** A lit window. */
export const WARM = '#ffd98a';
/** A window with no light in it. */
export const UNLIT = '#35395a';
export const PAPER = '#ffffff';

/** The bright ones, for anything that comes in several colours. */
export const BRIGHT: readonly string[] = [RED, BLUE, GOLD, GREEN, PINK, ORANGE, PURPLE];

/** The outline everything wears. */
export const INK = `stroke="${DARK}" stroke-width="3" stroke-linejoin="round"`;

export type Point = readonly [number, number];

const n = (value: number): string => String(Math.round(value * 100) / 100);

/** `attrs` is any further attributes, such as `INK`. */
export const box = (x: number, y: number, width: number, height: number, fill: string, radius = 0, attrs = ''): Art =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" rx="${n(radius)}" fill="${fill}" ${attrs}/>`;

export const path = (d: string, fill: string, attrs = ''): Art => `<path d="${d}" fill="${fill}" ${attrs}/>`;

/** A stroke with round ends and no fill. */
export const line = (d: string, colour: string, width: number, attrs = ''): Art =>
  `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round" ${attrs}/>`;

export const circle = (x: number, y: number, radius: number, fill: string, attrs = ''): Art =>
  `<circle cx="${n(x)}" cy="${n(y)}" r="${n(radius)}" fill="${fill}" ${attrs}/>`;

export const ellipse = (x: number, y: number, rx: number, ry: number, fill: string, attrs = ''): Art =>
  `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}" ${attrs}/>`;

/** Puts art's own (0, 0) at a point. `flip` turns it to face the other way. */
export const place = (x: number, y: number, scale: number, art: Art, flip = false): Art =>
  `<g transform="translate(${n(x)} ${n(y)}) scale(${String(flip ? -scale : scale)} ${String(scale)})">${art}</g>`;

/** Turns art by degrees, about (x, y). */
export const rotate = (degrees: number, art: Art, x = 0, y = 0): Art =>
  `<g transform="rotate(${n(degrees)} ${n(x)} ${n(y)})">${art}</g>`;

/** A number from 0 to 1 that is always the same for the same seed. */
export const noise = (seed: number): number => Math.abs((Math.sin(seed * 12.9898) * 43758.5453) % 1);

const channels = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** `t` of the way from one `#rrggbb` to another, as `#rrggbb`. */
export const mix = (from: string, to: string, t: number): string => {
  const end = channels(to);
  return `#${channels(from)
    .map((value, i) => Math.round(value + ((end[i] ?? value) - value) * t))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
};

/** Smooth path data through every point; `close` joins the last to the first. */
export const curve = (points: readonly Point[], close = false): string => {
  const count = points.length;
  const at = (i: number): Point => points[close ? (i + count) % count : Math.max(0, Math.min(count - 1, i))] ?? [0, 0];
  const start = at(0);
  let d = `M${n(start[0])} ${n(start[1])}`;
  for (let i = 0; i < (close ? count : count - 1); i++) {
    const [before, from, to, after] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += ` C${n(from[0] + (to[0] - before[0]) / 6)} ${n(from[1] + (to[1] - before[1]) / 6)}`;
    d += ` ${n(to[0] - (after[0] - from[0]) / 6)} ${n(to[1] - (after[1] - from[1]) / 6)} ${n(to[0])} ${n(to[1])}`;
  }
  return close ? `${d}Z` : d;
};

export interface Spread {
  x: number;
  y: number;
  /** Half the width and half the height of the ellipse. */
  rx: number;
  ry: number;
}

/** Things spread over an ellipse, never in rows, each with the y it stands at, for drawing back to front. */
export const scatter = (
  count: number,
  { x, y, rx, ry }: Spread,
  seed: number,
  draw: (x: number, y: number, i: number) => Art,
): { y: number; art: Art }[] =>
  Array.from({ length: count }, (_, i) => {
    const angle = i * 2.39996 + seed;
    const out = Math.sqrt((i + 0.6) / count);
    const px = x + Math.cos(angle) * rx * out + (noise(i + seed + 40) - 0.5) * rx * 0.16;
    const py = y + Math.sin(angle) * ry * out + (noise(i + seed) - 0.5) * ry * 0.18;
    return { y: py, art: draw(px, py, i) };
  });

/** A name plate centred on (x, y), which its words always fit. */
export const plate = (x: number, y: number, words: string, back: string, ink: string, size = 15): Art => {
  const across = words.length * size * 0.68;
  return (
    box(x - across / 2 - 9, y - size * 0.8, across + 18, size * 1.6, back, 5) +
    `<text x="${n(x)}" y="${n(y + size * 0.36)}" font-size="${n(size)}" font-weight="700" text-anchor="middle" textLength="${n(across)}" lengthAdjust="spacingAndGlyphs" fill="${ink}">${words}</text>`
  );
};
