import type { RoofId } from '../../types.js';
import {
  BLUE,
  BROWN,
  DARK,
  GOLD,
  GREEN,
  INK,
  ORANGE,
  PAPER,
  PINK,
  PURPLE,
  RED,
  WHITE,
  box,
  circle,
  line,
  path,
  place,
} from './rig.js';
import { MORE_ROOFS, SLATE, STEEL, WOOD, ledge, type Roof } from './roofsMore.js';
import { NEW_ROOFS } from './roofsNew.js';
import type { Art, Standing } from './types.js';

// → docs/spec/robot-town.md#the-drawings

const telescope = (width: number): Art => {
  const half = width * 0.46;
  return (
    path('M2 -46 L62 -104 L82 -84 L24 -26Z', STEEL, INK) +
    path('M56 -106 L64 -113 L91 -86 L83 -78Z', BLUE, INK) +
    path(`M${-half} 0 C${-half} -84 ${half} -84 ${half} 0Z`, '#7f8fd0', INK) +
    path('M-14 -63 Q2 -65 16 -60 L28 0 H-10Z', SLATE) +
    path('M4 -48 L28 -71 L48 -51 L24 -26Z', STEEL, INK)
  );
};

const basket = (): Art =>
  circle(-13, -28, 9, RED, INK) +
  box(-3, -46, 11, 26, GREEN, 4, INK) +
  circle(17, -28, 9, ORANGE, INK) +
  path('M-32 -26 H32 L25 0 H-25Z', BROWN, INK) +
  line('M-16 -18 L-13 -7 M0 -18 V-7 M16 -18 L13 -7', '#6f4d2c', 4) +
  line('M-26 -28 C-24 -66 24 -66 26 -28', '#6f4d2c', 5);

const awning = (width: number): Art => {
  const [top, foot] = [width / 2 - 8, width / 2 + 12];
  const strips = Array.from({ length: 7 }, (_, i) => {
    const [a, b] = [-top + (i * top * 2) / 7, -foot + (i * foot * 2) / 7];
    const [wide, low] = [(top * 2) / 7, (foot * 2) / 7];
    const cloth = `M${a} -42 h${wide} L${b + low} -6 a${low / 2} 11 0 0 1 ${-low} 0Z`;
    return path(cloth, i % 2 ? PAPER : RED, INK);
  }).join('');
  return place(0, -42, 1, basket()) + strips;
};

const bow = (width: number): Art =>
  ledge(width, PINK, 20) +
  path('M-11 0 v-20 h22 v20Z', GOLD, INK) +
  path('M0 -20 C-64 -74 -66 -10 0 -20 C64 -74 66 -10 0 -20Z', GOLD, INK) +
  circle(0, -24, 9, GOLD, INK);

const star = (width: number): Art =>
  path(`M${-width / 2 - 6} 0 L0 -30 L${width / 2 + 6} 0Z`, '#46558c', INK) +
  path('M0 -106 L11 -80 L39 -78 L17 -60 L25 -32 L0 -48 L-25 -32 L-17 -60 L-39 -78 L-11 -80Z', GOLD, INK);

const crystalBall = (): Art =>
  path('M-44 0 L-30 -18 H30 L44 0Z', WOOD, INK) +
  circle(0, -54, 39, PURPLE, INK) +
  line('M-22 -64 q8 -20 26 -20', PAPER, 6) +
  path('M6 -40 l4 -10 l4 10 l10 4 l-10 4 l-4 10 l-4 -10 l-10 -4Z', PAPER);

const bell = (): Art =>
  line('M-38 -4 V-88 H38 V-4', DARK, 14) +
  line('M-38 -4 V-88 H38 V-4', WOOD, 9) +
  circle(0, -14, 7, GOLD, INK) +
  path('M-28 -18 C-22 -30 -24 -76 0 -76 C24 -76 22 -30 28 -18Z', GOLD, INK);

const teacup = (): Art =>
  line('M44 -46 q30 0 22 20 q-6 14 -28 10', DARK, 14) +
  line('M44 -46 q30 0 22 20 q-6 14 -28 10', WHITE, 8) +
  path('M-50 -58 H50 C50 -16 28 0 0 0 C-28 0 -50 -16 -50 -58Z', WHITE, INK) +
  path('M-48 -43 H48 L46 -36 H-46Z', RED) +
  line('M-16 -70 q-10 -12 0 -22 t0 -22 M14 -70 q-10 -12 0 -22 t0 -22', '#ffffff99', 5);

const headphones = (width: number): Art => {
  const out = width / 2 - 6;
  const band = `M${-out} -24 C${-out} -112 ${out} -112 ${out} -24`;
  const cup = (x: number): Art => box(x - 14, -38, 28, 46, RED, 9, INK) + box(x - 7, -28, 14, 26, '#c94a55', 6);
  return line(band, DARK, 17) + line(band, BLUE, 10) + cup(-out) + cup(out);
};

const hourglass = (): Art =>
  path(
    'M-28 -94 H28 C28 -66 8 -60 6 -52 C8 -44 28 -38 28 -10 H-28 C-28 -38 -8 -44 -6 -52 C-8 -60 -28 -66 -28 -94Z',
    '#bfe3ff',
    INK,
  ) +
  path('M-21 -11 Q0 -42 21 -11Z M-20 -80 H20 C14 -66 4 -62 0 -54 C-4 -62 -14 -66 -20 -80Z', '#e0a92e') +
  box(-38, -10, 76, 10, WOOD, 3, INK) +
  box(-38, -104, 76, 10, WOOD, 3, INK);

const crown = (): Art =>
  path('M-54 0 L-62 -62 L-30 -34 L0 -76 L30 -34 L62 -62 L54 0Z', GOLD, INK) +
  circle(0, -78, 8, RED, INK) +
  circle(-62, -64, 7, BLUE, INK) +
  circle(62, -64, 7, BLUE, INK) +
  line('M-48 -12 H48', RED, 7);

const balloon = (): Art =>
  line('M-15 -18 L-34 -60 M15 -18 L34 -60', WOOD, 3) +
  path('M0 -44 C-64 -76 -50 -146 0 -146 C50 -146 64 -76 0 -44Z', RED, INK) +
  path('M0 -46 C-24 -76 -20 -144 0 -144 C20 -144 24 -76 0 -46Z', PAPER) +
  box(-17, -22, 34, 22, BROWN, 4, INK);

const ROOFS: Readonly<Record<RoofId, Roof>> = {
  telescope: { height: 114, draw: telescope },
  awning: { height: 100, draw: awning },
  bow: { height: 52, draw: bow },
  star: { height: 108, draw: star },
  'crystal-ball': { height: 95, draw: crystalBall },
  bell: { height: 96, draw: bell },
  teacup: { height: 118, draw: teacup },
  headphones: { height: 98, draw: headphones },
  hourglass: { height: 106, draw: hourglass },
  crown: { height: 88, draw: crown },
  balloon: { height: 148, draw: balloon },
  ...MORE_ROOFS,
  ...NEW_ROOFS,
};

/** The middle of the roof line is (0, 0), and the roof goes up from it. */
export const roofArt = (id: RoofId, width: number): Art => ROOFS[id].draw(width);

export const roofHeight = (id: RoofId): number => ROOFS[id].height;

/** One roof on a slice of wall, for choosing between them. */
export const roofIcon = (id: RoofId): Standing => ({
  art: box(-60, -18, 120, 18, '#8f97ad', 3, INK) + place(0, -18, 1, roofArt(id, 120)),
  width: 196,
  height: ROOFS[id].height + 20,
});
