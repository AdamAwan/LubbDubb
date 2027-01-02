import { coast, shoreward, type IslandShape } from '../layout.js';
import { BLUE, BRIGHT, INK, ORANGE, PAPER, circle, curve, ellipse, line, noise, path, place, rotate } from './rig.js';
import type { Art } from './types.js';

// → docs/spec/robot-town.md#themes

interface Shape extends IslandShape {
  square: boolean;
}

/** Where the coast grows next. */
export const growthLine = (shape: IslandShape, out = 1.25): Art =>
  path(
    curve(coast(shape, out), true),
    'none',
    `stroke="${PAPER}" stroke-width="4" stroke-dasharray="4 16" stroke-linecap="round" opacity=".75"`,
  );

/** The land drawn again further down, which gives it an edge. */
const edge = (shape: IslandShape, down: number, fill: string, attrs = ''): Art =>
  place(0, down, 1, path(curve(coast(shape), true), fill, attrs));

const BOARDS: readonly { board: string; trace: string }[] = [
  { board: '#3f8f6a', trace: '#7be0ac' },
  { board: '#6d5bb0', trace: '#c5b3ff' },
  { board: '#b0694a', trace: '#ffc79f' },
  { board: '#3d7ba6', trace: '#a6dcff' },
];

/** How far down the coast is at some way across. */
const coastBelow = (shape: IslandShape, x: number): number => {
  let y = 0;
  while (y < shape.ry * 1.3 && shoreward(shape, x, y) < 1) y += 4;
  return y;
};

const jets = (shape: IslandShape, thick: number): Art =>
  [-0.56, 0, 0.56]
    .map((across) => {
      return place(
        across * shape.rx,
        coastBelow(shape, across * shape.rx) + thick * 0.9,
        shape.rx / 430,
        path('M-19 34 Q0 142 19 34Z', ORANGE, 'opacity=".85"') +
          path('M-10 34 Q0 96 10 34Z', '#fff3c4') +
          path('M-36 -40 H36 L23 38 H-23Z', '#4a5162', INK),
      );
    })
    .join('');

const traces = (shape: IslandShape, colour: string): Art =>
  Array.from({ length: 34 }, (_, i) => {
    const at = (salt: number): number => noise(shape.seed * 2.3 + i + salt);
    const [x, y] = [(at(0) - 0.5) * shape.rx * 2, (at(60) - 0.5) * shape.ry * 2];
    const turn = i % 2 ? 1 : -1;
    const run = 26 + at(90) * 62;
    const [endX, endY] = [x + run * 1.7 + 24, y + 24 * turn];
    const inside = shoreward(shape, x, y) < 0.9 && shoreward(shape, endX, endY) < 0.9;
    return inside
      ? line(`M${x.toFixed(1)} ${y.toFixed(1)} h${run.toFixed(1)} l24 ${24 * turn} H${endX.toFixed(1)}`, colour, 4) +
          circle(x, y, 6, 'none', `stroke="${colour}" stroke-width="4"`) +
          circle(endX, endY, 7, colour)
      : '';
  }).join('');

const loosePlates = (shape: IslandShape, colour: string): Art =>
  Array.from({ length: 5 }, (_, i) => {
    const angle = (shape.seed % 2 ? 2.55 : -0.6) + i * 0.27;
    const out = 1.24 + noise(shape.seed + i + 8) * 0.06;
    const [x, y] = [Math.cos(angle) * shape.rx * out, Math.sin(angle) * shape.ry * out + 10];
    return place(
      x,
      y,
      0.85,
      rotate(
        noise(i + shape.seed) * 50 - 25,
        path('M-27 -9 L-11 -19 L25 -11 L20 11 L-18 14Z', colour, INK) + path('M-18 14 L20 11 v8 L-18 22Z', '#39405a'),
      ),
    );
  }).join('');

/** A chip on little rockets, with plates still flying in at the edge. */
export const circuitBack = (shape: Shape): Art => {
  const { board, trace } = shape.square
    ? { board: '#454d68', trace: BLUE }
    : (BOARDS[Math.floor(noise(shape.seed + 2) * BOARDS.length)] ?? { board: '#3f8f6a', trace: '#7be0ac' });
  const thick = shape.rx * 0.11;
  return (
    growthLine(shape) +
    jets(shape, thick) +
    edge(shape, thick, '#1b1f2c') +
    [0.8, 0.6, 0.45].map((part) => edge(shape, thick * part, '#39405a')).join('') +
    [0.3, 0.15].map((part) => edge(shape, thick * part, '#8d96b0')).join('') +
    edge(shape, 0, board, 'stroke="#c9d0e0" stroke-width="7"') +
    `<g opacity=".45">${traces(shape, trace)}</g>` +
    loosePlates(shape, board)
  );
};

const crater = (x: number, y: number, r: number): Art =>
  ellipse(x, y, r, r * 0.34, '#b4b8ca') +
  path(
    `M${(x - r).toFixed(1)} ${y.toFixed(1)} a${r.toFixed(1)} ${(r * 0.34).toFixed(1)} 0 0 1 ${(r * 2).toFixed(1)} 0`,
    'none',
    'stroke="#8f94ab" stroke-width="5"',
  );

export const moonBack = (shape: Shape): Art => {
  const craters = Array.from({ length: shape.square ? 4 : 7 }, (_, i) => {
    const angle = i * 2.39996 + shape.seed;
    const out = 0.3 + 0.52 * noise(shape.seed + i * 5);
    const r = (0.045 + noise(shape.seed + i) * 0.075) * shape.rx;
    return crater(Math.cos(angle) * shape.rx * out, Math.sin(angle) * shape.ry * out, r);
  });
  const thick = shape.rx * 0.1;
  return (
    growthLine(shape) +
    [1, 0.66, 0.33].map((part) => edge(shape, thick * part, '#8a8fa8')).join('') +
    edge(shape, 0, '#d5d8e4') +
    craters.join('')
  );
};

const weed = (height: number): Art =>
  line(`M0 0 q-12 ${-height / 6} 0 ${-height / 3} t0 ${-height / 3} t0 ${-height / 3}`, '#4fc08a', 8);

const weeds = (shape: Shape, angles: readonly number[]): Art =>
  angles
    .map((angle, i) => {
      const out = 0.98 / shoreward(shape, Math.cos(angle) * shape.rx, Math.sin(angle) * shape.ry);
      return place(
        Math.cos(angle) * shape.rx * out,
        Math.sin(angle) * shape.ry * out,
        0.8,
        weed(70 + noise(shape.seed + i) * 50),
        i % 2 === 1,
      );
    })
    .join('');

export const underseaBack = (shape: Shape): Art => {
  const thick = shape.rx * 0.1;
  const ripples = Array.from({ length: 9 }, (_, i) => {
    const [x, y] = [
      Math.cos(i * 2.4 + shape.seed) * shape.rx * 0.62 - 24,
      Math.sin(i * 2.4 + shape.seed) * shape.ry * (0.25 + (i % 3) * 0.24),
    ];
    return line(`M${x.toFixed(1)} ${y.toFixed(1)} q12 -6 24 0 t24 0`, '#d9bd80', 4);
  });
  return (
    growthLine(shape) +
    [1, 0.66, 0.33].map((part) => edge(shape, thick * part, '#a98f5f')).join('') +
    edge(shape, 0, '#ecd59c') +
    ripples.join('') +
    weeds(shape, [3.5, 3.72, 5.75, 6.02])
  );
};

/** Bubbles going up in front of everything. */
export const underseaFront = (shape: Shape): Art =>
  Array.from({ length: 12 }, (_, i) =>
    circle(
      (noise(shape.seed + i * 3) - 0.5) * shape.rx * 2,
      (noise(shape.seed + i * 7) - 0.75) * shape.ry * 2,
      4 + noise(i) * 6,
      PAPER,
      `fill-opacity=".12" stroke="${PAPER}" stroke-width="2" opacity=".7"`,
    ),
  ).join('');

export const sweetsBack = (shape: Shape): Art => {
  const thick = shape.rx * 0.12;
  const sprinkles = Array.from({ length: 52 }, (_, i) => {
    const angle = i * 2.39996;
    const out = Math.sqrt((i + 0.5) / 52) * 0.9;
    const reach = out / shoreward(shape, Math.cos(angle) * shape.rx, Math.sin(angle) * shape.ry);
    const [x, y] = [Math.cos(angle) * shape.rx * reach, Math.sin(angle) * shape.ry * reach];
    return place(x, y, 1, rotate(i * 50, line('M-4 0 h8', BRIGHT[i % BRIGHT.length] ?? PAPER, 5)));
  });
  return (
    growthLine(shape) +
    [1, 0.8].map((part) => edge(shape, thick * part, '#8a5638')).join('') +
    [0.56, 0.3].map((part) => edge(shape, thick * part, '#f7e3c0')).join('') +
    edge(shape, 0, '#f58fb2') +
    edge(shape, -2, 'none', 'stroke="#ffc3d8" stroke-width="5"') +
    sprinkles.join('')
  );
};
