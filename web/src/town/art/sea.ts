import type { ThemeId } from '../../types.js';
import type { MapIsland } from '../layout.js';
import { boat, duck, pick } from './planting.js';
import {
  BLUE,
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
  circle,
  ellipse,
  line,
  noise,
  path,
  place,
  rotate,
} from './rig.js';
import type { Art } from './types.js';

// → docs/spec/robot-town.md#islands

/** Something on the water or in the sky, with its own (0, 0) at its middle. */
export interface Afloat {
  kind: 'ripple' | 'boat' | 'cloud' | 'fish' | 'bubble' | 'flyer';
  x: number;
  y: number;
  scale: number;
  flip: boolean;
  art: Art;
}

interface Sea {
  /** What never moves, drawn first. */
  still: Art;
  /** What may, back to front. */
  afloat: readonly Afloat[];
}

interface Scene {
  width: number;
  height: number;
  islands: readonly MapIsland[];
}

const SKIES: Readonly<Record<ThemeId, readonly (readonly [number, string])[]>> = {
  seaside: [
    [0, '#57b0cc'],
    [0.5, '#4a9ec2'],
    [1, '#3a88b2'],
  ],
  circuit: [
    [0, '#171a3e'],
    [0.6, '#47407f'],
    [1, '#8f5f8f'],
  ],
  giants: [
    [0, '#2a2f6b'],
    [0.22, '#c4708c'],
    [0.3, '#ffbf8f'],
    [0.3, '#4b8fb5'],
    [1, '#275f8f'],
  ],
  moon: [
    [0, '#0f1230'],
    [1, '#2c2f66'],
  ],
  undersea: [
    [0, '#2f8fb0'],
    [0.5, '#1c5f8c'],
    [1, '#0f3560'],
  ],
  sweets: [
    [0, '#ffc3d8'],
    [0.5, '#ffd6e8'],
    [1, '#ffe9c7'],
  ],
};

const backdrop = ({ width, height }: Scene, theme: ThemeId): Art => {
  const id = `town-sea-${theme}-${String(Math.round(width))}-${String(Math.round(height))}`;
  const stops = SKIES[theme].map(([at, colour]) => `<stop offset="${at}" stop-color="${colour}"/>`).join('');
  return (
    `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient></defs>` +
    `<rect width="${width}" height="${height}" fill="url(#${id})"/>`
  );
};

const amount = ({ width, height }: Scene, each: number, least: number): number =>
  Math.max(least, Math.round((width * height) / each));

const isOpenSea = ({ islands }: Scene, x: number, y: number, margin: number): boolean =>
  islands.every(
    (island) =>
      Math.hypot((x - island.x) / (island.rx * 1.28 + margin), (y - island.y) / (island.ry * 1.28 + margin)) > 1 &&
      !(
        Math.abs(x - island.x) < island.rx + margin &&
        y > island.y - island.ry - 150 &&
        y < island.y + island.ry + island.rx * 0.5 + margin
      ),
  );

/** Places on open water, well apart from each other. */
const moorings = (
  scene: Scene,
  count: number,
  [top, bottom]: readonly [number, number],
  salt: number,
): { x: number; y: number }[] => {
  const found: { x: number; y: number }[] = [];
  for (let i = 0; i < 200 && found.length < count; i++) {
    const x = 70 + noise(i * 3.1 + salt) * (scene.width - 140);
    const y = scene.height * (top + noise(i * 5.3 + salt + 40) * (bottom - top));
    const apart = found.every((other) => Math.hypot(other.x - x, other.y - y) > 260);
    if (apart && isOpenSea(scene, x, y, 60)) found.push({ x, y });
  }
  return found;
};

const ripples = (scene: Scene, colour: string, from = 0): Afloat[] =>
  Array.from({ length: amount(scene, 54_000, 12) }, (_, i) => {
    const y = scene.height * (from + noise(i + 30) * (1 - from) * 0.98) + 8;
    const x = noise(i + 4) * scene.width - 20;
    return { kind: 'ripple', x, y, scale: 1, flip: false, art: line('M0 0 q12 -9 24 0 t24 0', colour, 4) };
  });

const stars = (scene: Scene, depth: number): Art =>
  Array.from({ length: amount(scene, 22_000, 40) }, (_, i) =>
    circle(
      noise(i + 3) * scene.width,
      noise(i + 77) * scene.height * depth,
      1 + noise(i) * 1.9,
      PAPER,
      `opacity="${(0.3 + noise(i + 5) * 0.6).toFixed(2)}"`,
    ),
  ).join('');

const cloud = (colour: string, opacity: number): Art =>
  path(
    'M-90 20 a34 34 0 0 1 10 -66 a50 50 0 0 1 92 -14 a40 40 0 0 1 66 40 a24 24 0 0 1 -4 40Z',
    colour,
    `opacity="${opacity}"`,
  );

const clouds = (
  scene: Scene,
  colour: string,
  opacity: number,
  where: readonly [number, number],
  scale: number,
): Afloat[] =>
  moorings(scene, amount(scene, 900_000, 2), where, 11).map(({ x, y }, i) => ({
    kind: 'cloud',
    x,
    y,
    scale: scale * (0.7 + noise(i + 9) * 0.5),
    flip: false,
    art: cloud(colour, opacity),
  }));

const SAILS: readonly string[] = [RED, GOLD, GREEN, PINK, BLUE];

const boats = (scene: Scene, top: number): Afloat[] =>
  moorings(scene, Math.min(8, amount(scene, 480_000, 2)), [top, 0.94], 23).map(({ x, y }, i) =>
    i === 2
      ? { kind: 'boat', x, y, scale: 0.62, flip: false, art: duck() }
      : { kind: 'boat', x, y, scale: 0.66 + noise(i) * 0.26, flip: i % 2 === 1, art: boat(pick(SAILS, i)) },
  );

const fish = (colour: string): Art =>
  path('M-20 0 L-40 -14 V14Z', colour, INK) + ellipse(0, 0, 25, 16, colour, INK) + circle(10, -4, 4, DARK);

const shoal = (scene: Scene): Afloat[] =>
  moorings(scene, Math.min(12, amount(scene, 200_000, 4)), [0.05, 0.92], 31).map(({ x, y }, i) => ({
    kind: 'fish',
    x,
    y,
    scale: 0.85 + noise(i) * 0.4,
    flip: i % 2 === 1,
    art: fish(pick([GOLD, ORANGE, PINK, BLUE, PURPLE], i)),
  }));

const sunbeams = ({ width, height }: Scene): Art =>
  [0.16, 0.44, 0.73]
    .map((at) => {
      const x = at * width;
      return path(
        `M${x} 0 L${x - width * 0.1} ${height} H${x + width * 0.09} L${x + width * 0.09} 0Z`,
        PAPER,
        'opacity=".07"',
      );
    })
    .join('');

const BUBBLE = circle(0, 0, 8, PAPER, `fill-opacity=".12" stroke="${PAPER}" stroke-width="2" opacity=".6"`);

const bubbles = (scene: Scene): Afloat[] =>
  Array.from({ length: amount(scene, 30_000, 18) }, (_, i) => ({
    kind: 'bubble',
    x: noise(i + 9) * scene.width,
    y: noise(i + 44) * scene.height,
    scale: 0.5 + noise(i),
    flip: false,
    art: BUBBLE,
  }));

const sunset = ({ width, height }: Scene): Art => {
  const [x, y, r] = [width / 2, height * 0.3, Math.min(120, height * 0.13)];
  const shine = [0, 1, 2, 3, 4].map((i) =>
    line(`M${x - r * 0.75 + i * r * 0.13} ${y + 16 + i * r * 0.16} h${r * (1.5 - i * 0.26)}`, '#ffe3a8', 6),
  );
  return path(`M${x - r} ${y} a${r} ${r} 0 0 1 ${r * 2} 0Z`, '#fff0b8') + shine.join('');
};

const earth = (): Art =>
  circle(0, 0, 52, '#5f9bc9') + path('M-35 -19 q22 -18 40 0 q-4 20 -28 18Z M2 17 q24 -14 40 4 q-14 24 -32 18Z', GREEN);

const flyingDuck = (): Art => rotate(-8, duck() + line('M14 -116 v-20 M-20 -136 h68', GREY, 6));

const inTheSky = (scene: Scene): { x: number; y: number }[] => moorings(scene, 1, [0.1, 0.3], 51);

const SEAS: Readonly<Record<ThemeId, (scene: Scene) => Sea>> = {
  seaside: (scene) => ({
    still: '',
    afloat: [...ripples(scene, '#9fdbe8'), ...boats(scene, 0.4), ...clouds(scene, PAPER, 0.88, [0.05, 0.3], 0.8)],
  }),
  circuit: (scene) => ({
    still: stars(scene, 0.75),
    afloat: [
      ...clouds(scene, '#c9b8e8', 0.22, [0.4, 0.95], 1.4),
      ...inTheSky(scene).map((at): Afloat => ({ kind: 'flyer', ...at, scale: 0.6, flip: false, art: flyingDuck() })),
    ],
  }),
  giants: (scene) => ({ still: sunset(scene), afloat: [...ripples(scene, '#86c3da', 0.32), ...boats(scene, 0.4)] }),
  moon: (scene) => ({
    still:
      stars(scene, 1) +
      inTheSky(scene)
        .map(({ x, y }) => place(x, y, 1.1, earth()))
        .join(''),
    afloat: [],
  }),
  undersea: (scene) => ({ still: sunbeams(scene), afloat: [...bubbles(scene), ...shoal(scene)] }),
  sweets: (scene) => ({ still: '', afloat: clouds(scene, PAPER, 1, [0.06, 0.9], 0.8) }),
};

/** What lies behind the islands. Given them, its boats and clouds keep to the open water. */
export const seaParts = (width: number, height: number, theme: ThemeId, islands: readonly MapIsland[] = []): Sea => {
  const scene = { width, height, islands };
  const { still, afloat } = SEAS[theme](scene);
  return { still: backdrop(scene, theme) + still, afloat };
};

/** The same sea as one still drawing. */
export const seaArt = (...of: Parameters<typeof seaParts>): Art => {
  const { still, afloat } = seaParts(...of);
  return still + afloat.map(({ x, y, scale, art, flip }) => place(x, y, scale, art, flip)).join('');
};
