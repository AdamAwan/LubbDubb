import {
  DARK,
  GOLD,
  INK,
  PAPER,
  UNLIT,
  WARM,
  circle,
  line,
  mix,
  noise,
  path,
  place,
  rotate,
  type Point,
} from './rig.js';
import type { Art, BuildingLook, FloorLook } from './types.js';

// → docs/spec/robot-town.md#the-drawings

/** What the roof, the crane and the site fence need to know about what they stand on. */
export interface Body {
  art: Art;
  /** The middle of the roof line, its tilt in degrees and its length. */
  x: number;
  y: number;
  tilt: number;
  top: number;
  /** Where the finished floors stop. */
  builtY: number;
  /** How far it reaches from the middle, without and with what leans on it. */
  half: number;
  reach: number;
  colour: string;
  /** The side with room for a crane. */
  free: 1 | -1;
}

const COLOURS: readonly string[] = [
  '#7fa3c9',
  '#d6b36a',
  '#d98470',
  '#a98bc4',
  '#79b3b0',
  '#8bb79a',
  '#6f6aa8',
  '#d9a07a',
  '#c97f9b',
  '#9ba3b8',
  '#b98d6c',
  '#8fae6b',
  '#e0b64e',
  '#7c86c9',
  '#c46f63',
  '#6fa7b8',
  '#8a73b5',
  '#d9c9a4',
  '#6fae8c',
];
const SHADE = '#1e1e38';
const TIMBER = '#5b4030';
const CURTAIN = '#d9485f';
const FOLD = '#8f2440';

/** One of a list, always the same one for the same seed. */
export const pick = <T>(list: readonly T[], seed: number, salt: number): T =>
  list[Math.floor(noise(seed * 1.37 + salt * 7.1) * list.length) % list.length] as T;

export const colourOf = (seed: number): string => pick(COLOURS, seed, 3);

/** Past seven floors each is lower, so the whole never gets taller. */
export const floorHeight = (floors: number, full: number): number => (floors > 7 ? (full * 7) / floors : full);

export const isPlanned = (floor: FloorLook): boolean => floor.light === 'planned';

export const busiest = (floors: readonly FloorLook[]): number => Math.max(1, ...floors.map((floor) => floor.windows));

const PROFILES: readonly ((q: number) => number)[] = [
  (q) => 1.1 - 0.3 * q,
  (q) => 0.9 + 0.24 * Math.sin(Math.PI * q),
  (q) => 0.84 + 0.28 * q,
  (q) => 1.08 - 0.22 * Math.sin(Math.PI * Math.min(1, q * 1.1)),
  (q) => 1.18 - 0.34 * Math.sqrt(q),
  (q) => 1.02 - 0.06 * q,
];

type Wall = 'brick' | 'plank' | 'timber' | 'stripe';
type Pane = 'square' | 'round' | 'arch' | 'shutter';

interface House {
  seed: number;
  total: number;
  built: number;
  high: number;
  width: number;
  wall: Wall;
  pane: Pane;
  colour: string;
  dark: string;
  light: string;
  side: 1 | -1;
  tilt: number;
  middle: (q: number) => number;
  /** A point on the left (-1) or right (1) wall, `q` of the way up. */
  edge: (side: number, q: number) => Point;
}

const houseOf = (look: BuildingLook): House => {
  const { seed, floors } = look;
  const total = Math.max(1, floors.length);
  const high = floorHeight(total, 48);
  const width = 112 + noise(seed + 31) * 32 + Math.max(0, busiest(floors) - 5) * 9;
  const profile = pick(PROFILES, seed, 1);
  const lean = (noise(seed + 11) - 0.5) * 34;
  const tilt = lean * 0.2 + (noise(seed + 21) - 0.5) * 5;
  const slope = Math.tan((tilt * Math.PI) / 180);
  const colour = colourOf(seed);
  const middle = (q: number): number => lean * q * q;
  return {
    seed,
    total,
    built: floors.filter((floor) => !isPlanned(floor)).length,
    high,
    width,
    wall: pick<Wall>(['brick', 'plank', 'timber', 'stripe'], seed, 5),
    pane: pick<Pane>(['square', 'round', 'arch', 'shutter'], seed, 8),
    colour,
    dark: mix(colour, SHADE, 0.38),
    light: mix(colour, PAPER, 0.22),
    side: noise(seed + 2) > 0.5 ? 1 : -1,
    tilt,
    middle,
    edge: (side, q) => {
      const out = (side * width * profile(q)) / 2;
      return [middle(q) + out, -high * total * q + out * slope * q * q];
    },
  };
};

const point = ([x, y]: Point): string => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** The outline of the walls between two heights. */
const outline = (house: House, from: number, to: number): string => {
  const steps = Array.from({ length: 13 }, (_, i) => from + ((to - from) * i) / 12);
  const up = steps.map((q) => point(house.edge(-1, q)));
  const down = steps.reverse().map((q) => point(house.edge(1, q)));
  return `M${[...up, ...down].join(' L')}Z`;
};

const across = (house: House, q: number, sag: number): string => {
  const [left, right] = [-1, 1].map((side) => {
    const [x, y] = house.edge(side, q);
    return [x - side * 3, y] as const;
  }) as [Point, Point];
  return `M${point(left)} Q${point([(left[0] + right[0]) / 2, (left[1] + right[1]) / 2 + sag])} ${point(right)}`;
};

const sheen = (house: House, top: number): Art => {
  const steps = Array.from({ length: 11 }, (_, i) => (top * i) / 10);
  const outer = steps.map((q) => point(house.edge(-house.side, q)));
  const inner = steps.reverse().map((q) => {
    const [x, y] = house.edge(-house.side, q);
    return point([x + house.side * house.width * (0.05 + 0.2 * Math.sin(Math.PI * Math.min(1, q + 0.1))), y]);
  });
  return path(`M${[...outer, ...inner].join(' L')}Z`, house.light, 'opacity="0.35"');
};

const bricks = (house: House): Art =>
  Array.from({ length: house.built * 4 }, (_, i) => {
    const q = ((0.06 + noise(house.seed * 5 + i + 3) * 0.88) * house.built) / house.total;
    const [left, y] = house.edge(-1, q);
    const room = house.edge(1, q)[0] - left - 31;
    return path(
      `M${point([left + 8 + noise(house.seed * 9 + i) * room, y])} h15 v6 h-15Z`,
      house.dark,
      'opacity="0.28"',
    );
  }).join('');

const surface = (house: House): Art => {
  if (house.wall === 'brick') return bricks(house);
  if (house.wall === 'plank')
    return Array.from({ length: house.built * 3 - 1 }, (_, i) =>
      line(across(house, (i + 1) / 3 / house.total, 3 - noise(i + house.seed) * 6), house.dark, 1.6, 'opacity="0.45"'),
    ).join('');
  if (house.wall === 'stripe')
    return Array.from({ length: house.built }, (_, f) => {
      const [low, top] = [(f + 0.04) / house.total, (f + 0.25) / house.total];
      return path(outline(house, low, top), house.light, 'opacity="0.6"');
    }).join('');
  return '';
};

const storeys = (house: House): Art =>
  Array.from({ length: Math.max(0, house.built - 1) }, (_, i) => {
    const q = (i + 1) / house.total;
    const sag = 4 + (noise(i + house.seed) - 0.5) * 6;
    if (house.wall !== 'timber') return line(across(house, q, sag), house.dark, 3.5, 'opacity="0.55"');
    const brace = (side: number): string => {
      const [foot, head] = [house.edge(side, q), house.edge(side, (i + 2) / house.total)];
      return `M${point([foot[0] - side * 4, foot[1]])} L${point([head[0] - side * 17, head[1]])}`;
    };
    return line(`${brace(-1)} ${brace(1)}`, TIMBER, 5) + line(across(house, q, sag), TIMBER, 6);
  }).join('');

const SHAPES: Readonly<Record<Pane, { d: string; bars: string; folds: string; wide: number }>> = {
  square: {
    d: 'M-11 0 H11 V24 H-11Z',
    bars: 'M0 0 V24 M-11 12 H11',
    folds: 'M-6 4 V22 M0 2 V23 M6 4 V22',
    wide: 25,
  },
  round: {
    d: 'M-12 12 a12 12 0 1 0 24 0 a12 12 0 1 0 -24 0Z',
    bars: 'M0 0 V24 M-12 12 H12',
    folds: 'M-6 5 V20 M0 2 V22 M6 5 V20',
    wide: 27,
  },
  arch: {
    d: 'M-10 26 V11 a10 12 0 0 1 20 0 V26Z',
    bars: 'M0 0 V26',
    folds: 'M-5 6 V24 M0 2 V25 M5 6 V24',
    wide: 23,
  },
  shutter: {
    d: 'M-8 0 H8 V25 H-8Z',
    bars: 'M-8 12 H8',
    folds: 'M-4 4 V23 M0 2 V24 M4 4 V23',
    wide: 35,
  },
};

const windowArt = (pane: Pane, light: FloorLook['light'], frame: string): Art => {
  const shape = SHAPES[pane];
  const rim = `stroke="${frame}" stroke-width="3"`;
  const shutters = pane === 'shutter' ? path('M-16 0 h7 v25 h-7Z M9 0 h7 v25 h-7Z', frame) : '';
  if (light === 'curtains')
    return shutters + path(shape.d, CURTAIN, rim) + line(shape.folds, FOLD, 1.8) + line('M-11 1 H11', GOLD, 3.5);
  const glass = path(shape.d, light === 'lit' ? WARM : UNLIT, rim) + line(shape.bars, frame, 2);
  return shutters + glass + (light === 'dark' ? line('M-5 9 L-1 5', '#7c86ad', 2) : '');
};

interface Row {
  x: number;
  y: number;
  scale: number;
}

/** Where a floor's windows go: one row, or two when that leaves them bigger. */
const windowRows = (count: number, room: number, wide: number): Row[] => {
  const single = Math.min(1, room / count / (wide + 2));
  const double = Math.min(0.72, room / Math.ceil(count / 2) / (wide + 2));
  const rows = single >= double ? [count] : [Math.ceil(count / 2), Math.floor(count / 2)];
  const scale = Math.max(single, double);
  return rows.flatMap((length, row) => {
    const step = Math.min((wide + 12) * scale, room / length);
    const y = rows.length === 1 ? -24 - 13 * scale : -44 + row * 21;
    return Array.from({ length }, (_, i) => ({ x: (i - (length - 1) / 2) * step, y, scale }));
  });
};

const door = (house: House, x: number): Art =>
  path(`M${x - 14} 0 v-21 q0 -16 14 -16 t14 16 v21Z`, house.dark, INK) +
  circle(x + 7, -14, 2.5, GOLD) +
  line(`M${x - 19} 2 h38`, '#c9bdb2', 5);

const floorArt = (house: House, floor: FloorLook, level: number): Art => {
  const size = house.high / 48;
  const q = (level + 0.5) / house.total;
  const [left, right] = [house.edge(-1, q), house.edge(1, q)];
  const centre = (left[0] + right[0]) / 2;
  const ground = level === 0;
  const room = (right[0] - left[0] - 20) / size - (ground ? 40 : 0);
  const shift = ground ? house.side * 20 : 0;
  const panes = windowRows(floor.windows, room, SHAPES[house.pane].wide).map((spot, i) => {
    const turn = (noise(house.seed + i + level * 3) - 0.5) * 8;
    const drop = (noise(house.seed + level * 5 + i * 2) - 0.5) * 5 * spot.scale;
    const art = place(spot.x + shift, spot.y + drop, spot.scale, windowArt(house.pane, floor.light, house.dark));
    return `<g data-window="${floor.light}">${rotate(turn, art, spot.x + shift, spot.y + 12 * spot.scale)}</g>`;
  });
  const entrance = ground ? door(house, -house.side * (room / 2 + 2)) : '';
  const slope = house.tilt * q * q;
  return place(centre, -house.high * level, size, rotate(slope, entrance + panes.join(''), 0, -24));
};

const annex = (house: House): Art => {
  const { side, light, dark } = house;
  const scale = Math.min(1, (house.high * house.built + 24) / 100);
  const [x] = house.edge(side, 0);
  const shed =
    path('M-27 2 V-38 Q0 -46 27 -38 V2Z', light, INK) +
    path('M-36 -36 Q-4 -58 0 -76 Q6 -56 36 -36 Q0 -46 -36 -36Z', dark, INK) +
    path('M-9 1 V-20 a9 10 0 0 1 18 0 V1Z', dark) +
    line('M0 -28 V0', light, 2);
  return place(x + side * 16 * scale, 0, scale, shed);
};

const ivy = (house: House): Art => {
  const count = Math.round((house.high * house.built * 0.7) / 11);
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = house.edge(-house.side, Math.min(0.95, (4 + i * 11) / (house.high * house.total)));
    const fat = 8 - (i * 4) / count + noise(house.seed + i + 7) * 3;
    return circle(x + (noise(house.seed + i) - 0.5) * 9, y, fat, i % 2 ? '#4f8f5f' : '#3f7a55');
  }).join('');
};

/** Poles and planks round one floor, whose walls are at `left` and `right`. */
export const scaffold = (left: number, right: number, low: number, high: number): Art => {
  const [a, b] = [left - 11, right + 11];
  const poles = `M${a} ${low + 3} V${high - 8} M${b} ${low + 3} V${high - 8}`;
  const braces = `M${a} ${low} L${left + 7} ${high} M${b} ${low} L${right - 7} ${high}`;
  const planks = `M${a - 8} ${low} H${b + 8} M${a - 8} ${high} H${b + 8}`;
  return (
    `<g data-scaffold="">` +
    line(braces, '#8a6a3c', 3) +
    line(`${poles} ${planks}`, DARK, 9) +
    line(poles, '#c9a36a', 5) +
    line(planks, '#e0bd83', 5) +
    '</g>'
  );
};

/** The dashed outline of what is still to come. */
export const DASHED = 'stroke="#ffffff" stroke-opacity="0.75" stroke-width="3" stroke-dasharray="9 8"';

const outlines = (house: House): Art =>
  Array.from({ length: house.total - house.built }, (_, i) => {
    const level = house.built + i;
    return path(
      outline(house, level / house.total, (level + 1) / house.total),
      '#ffffff',
      `fill-opacity="0.08" ${DASHED} data-planned=""`,
    );
  }).join('');

const scaffolds = (house: House, floors: readonly FloorLook[]): Art =>
  floors
    .map((floor, level) => {
      if (!floor.scaffold) return '';
      const [low, high] = [level / house.total, (level + 1) / house.total];
      const left = Math.min(house.edge(-1, low)[0], house.edge(-1, high)[0]);
      const right = Math.max(house.edge(1, low)[0], house.edge(1, high)[0]);
      return scaffold(left, right, -house.high * level - 2, -house.high * (level + 1) + 3);
    })
    .join('');

/** `look.floors` holds the finished floors first. */
export const wallsBody = (look: BuildingLook): Body => {
  const house = houseOf(look);
  const finished = look.floors.slice(0, house.built);
  const q = house.built / house.total;
  const shed = house.built > 0 && noise(house.seed + 4) > 0.36;
  const half = Math.max(...[0, 0.25, 0.5, 0.75, 1].flatMap((at) => [-house.edge(-1, at)[0], house.edge(1, at)[0]]));
  const walls = outline(house, 0, q);
  const solid = house.built
    ? path(walls, house.colour) + sheen(house, q) + surface(house) + storeys(house) + path(walls, 'none', INK)
    : '';
  return {
    art:
      outlines(house) +
      (shed ? annex(house) : '') +
      solid +
      finished.map((floor, level) => floorArt(house, floor, level)).join('') +
      (house.built && noise(house.seed + 6) > 0.7 ? ivy(house) : '') +
      scaffolds(house, finished),
    x: house.middle(1),
    y: -house.high * house.total,
    tilt: house.tilt,
    top: house.edge(1, 1)[0] - house.edge(-1, 1)[0],
    builtY: -house.high * house.built,
    half,
    reach: shed ? Math.max(half, Math.abs(house.edge(house.side, 0)[0]) + 54) : half,
    colour: house.colour,
    free: house.side === 1 ? -1 : 1,
  };
};
