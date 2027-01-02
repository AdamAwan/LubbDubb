import { type Body, DASHED, busiest, colourOf, floorHeight, isPlanned, scaffold } from './buildingWalls.js';
import { DARK, GREY, INK, PAPER, RED, WARM, box, circle, line, mix, noise, path, place, rotate } from './rig.js';
import type { Art, BuildingLook, FloorLook } from './types.js';

// → docs/spec/robot-town.md#the-drawings

const TALL = 54;
const LEGS = 26;
const SCREEN = '#171a24';
const STEEL = '#4a5162';
const OFF = '#454c68';
const LASH = '#d9d0ee';

interface Head {
  x: number;
  y: number;
  width: number;
  tilt: number;
  size: number;
}

interface Paint {
  seed: number;
  main: string;
  dark: string;
  light: string;
}

const headsOf = ({ seed, floors }: BuildingLook): Head[] => {
  const size = floorHeight(floors.length, TALL) / TALL;
  const wide = 112 + noise(seed + 31) * 32 + Math.max(0, busiest(floors) - 5) * 8;
  let x = 0;
  return floors.map((_, level) => {
    x = level ? x * 0.85 + (noise(seed + level * 4) - 0.5) * 14 : 0;
    return {
      x,
      y: -LEGS - TALL * size * (level + 1),
      width: wide * (0.76 + noise(seed * 3 + level) * 0.24) * (1 - 0.02 * level),
      tilt: (noise(seed * 5 + level) - 0.5) * 5,
      size,
    };
  });
};

const ears = (kind: number, half: number, side: number, { light }: Paint): Art => {
  if (kind === 0) return path(`M${-half - 10} 15 h14 v20 h-14Z M${half - 4} 15 h14 v20 h-14Z`, RED, INK);
  if (kind === 1)
    return line(`M${side * half} 30 h${side * 15} V2`, GREY, 6) + circle(side * (half + 15), -2, 6, light, INK);
  return line(`M${-side * half} 12 q${-side * 26} 14 0 30`, STEEL, 8);
};

const eye = (x: number, size: number, light: FloorLook['light'], lid: string, glance: number): Art => {
  const art = {
    lit: circle(0, 0, 7, WARM) + circle(glance, -1, 2.6, SCREEN),
    dark: circle(0, 0, 5.5, 'none', `stroke="${OFF}" stroke-width="3"`),
    curtains: circle(0, 0, 7.5, lid) + line('M-5 2 q5 5 10 0', LASH, 3),
    planned: '',
  }[light];
  return `<g data-window="${light}">${place(x, 22, size, art)}</g>`;
};

const MOUTHS: Readonly<Record<FloorLook['light'], Art>> = {
  lit: line('M-7 33 q7 6 14 0', WARM, 3),
  dark: line('M-5 35 h10', OFF, 3),
  curtains: line('M-4 35 q4 3 8 0', LASH, 3),
  planned: '',
};

const face = (floor: FloorLook, wide: number, radius: number, lid: string, glance: number): Art => {
  const step = Math.min(28, (wide - 10) / floor.windows);
  const eyes = Array.from({ length: floor.windows }, (_, i) =>
    eye((i - (floor.windows - 1) / 2) * step, Math.min(1, step / 17), floor.light, lid, glance),
  );
  return box(-wide / 2, 11, wide, 30, SCREEN, Math.min(radius, 12)) + eyes.join('') + MOUTHS[floor.light];
};

const headArt = (floor: FloorLook, head: Head, level: number, paint: Paint): Art => {
  const { seed, main, dark, light } = paint;
  const width = head.width / head.size;
  const radius = [17, 9, 23][(seed + level) % 3] ?? 17;
  if (isPlanned(floor))
    return place(
      head.x,
      head.y,
      head.size,
      box(-width / 2, 2, width, TALL - 5, '#ffffff', radius, `fill-opacity="0.08" ${DASHED} data-planned=""`),
    );
  const skin = level % 2 ? light : main;
  const rivets = [-1, 1].map((side) => circle(side * (width / 2 - 7), TALL - 12, 2.4, dark)).join('');
  const art =
    (level ? box(-17, TALL - 7, 34, 13, STEEL, 0, INK) : '') +
    rotate(
      head.tilt,
      ears((seed + level) % 3, width / 2, seed % 2 ? 1 : -1, paint) +
        box(-width / 2, 2, width, TALL - 7, skin, radius, INK) +
        line(`M${-width / 2 + 14} 7.500 h${width * 0.3}`, PAPER, 3, 'opacity="0.5"') +
        face(floor, width - 26, radius, mix(main, SCREEN, 0.45), noise(seed + level) * 4 - 2) +
        rivets,
      0,
      27,
    );
  return place(head.x, head.y, head.size, art);
};

const BOOT = path('M-8 -13 h14 v4 q13 1 13 13 h-27Z', RED, INK);

const legs = (): Art =>
  line('M-24 -16 V-30 M24 -16 V-30', DARK, 15) +
  line('M-24 -16 V-30 M24 -16 V-30', GREY, 10) +
  place(26, -5, 1.5, BOOT) +
  place(-26, -5, 1.5, BOOT, true);

/** `look.floors` holds the finished floors first. */
export const robotsBody = (look: BuildingLook): Body => {
  const heads = headsOf(look);
  const main = colourOf(look.seed);
  const paint = { seed: look.seed, main, dark: mix(main, '#1e1e38', 0.45), light: mix(main, PAPER, 0.35) };
  const built = look.floors.filter((floor) => !isPlanned(floor)).length;
  const top = heads.at(-1) ?? { x: 0, y: -LEGS, width: 110, tilt: 0, size: 1 };
  const stack = look.floors.map((floor, level) => {
    const head = heads[level] ?? top;
    const poles = floor.scaffold
      ? scaffold(head.x - head.width / 2 - 6, head.x + head.width / 2 + 6, head.y + TALL * head.size - 1, head.y + 3)
      : '';
    return headArt(floor, head, level, paint) + poles;
  });
  const half = Math.max(55, ...heads.map((head) => Math.abs(head.x) + head.width / 2));
  return {
    art: (built ? legs() : '') + stack.join(''),
    x: top.x,
    y: top.y + 3 * top.size,
    tilt: top.tilt,
    top: top.width,
    builtY: built ? (heads[built - 1]?.y ?? 0) : 0,
    half,
    reach: half + 24,
    colour: main,
    free: look.seed % 2 ? -1 : 1,
  };
};
