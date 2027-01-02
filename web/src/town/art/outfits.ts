import type { OutfitId } from '../../types.js';
import { BLUE, BROWN, DARK, GOLD, GREEN, GREY, INK, ORANGE, PINK, RED, WHITE, box, circle, line, path } from './rig.js';
import type { Art } from './types.js';

// → docs/spec/robot-town.md#the-drawings
// Drawn in the robot's own box: 60 is the middle, the head is x 20 y 34 w 80 h 62, and 172 is the ground.

interface Wear {
  hat: Art;
  clothes: Art;
}

const AERIAL = line('M60 32 V22', WHITE, 6) + circle(60, 17, 7.5, RED);

const dome = (shell: string): Art =>
  path('M14 42 C14 0 106 0 106 42Z', shell, INK) + box(5, 36, 112, 12, shell, 6, INK);

const WIG: readonly (readonly [number, number])[] = [
  [14, 88],
  [106, 88],
  [11, 72],
  [109, 72],
  [12, 56],
  [108, 56],
  [18, 40],
  [102, 40],
  [32, 26],
  [88, 26],
  [50, 19],
  [70, 19],
  [40, 36],
  [60, 33],
  [80, 36],
];

const HATS: Readonly<Record<OutfitId, Art>> = {
  'hard-hat':
    path('M14 42 C14 0 106 0 106 42Z', GOLD, INK) +
    path('M50 42 V10 q10 -5 20 0 V42Z', '#c9962b') +
    box(5, 36, 112, 12, GOLD, 6, INK),
  miner:
    dome('#e08a3c') +
    path('M44 36 V12 q16 -8 32 0 V36Z', '#b9682a') +
    circle(60, 21, 13, GREY, INK) +
    circle(60, 21, 8, '#fff6cf'),
  'traffic-cone':
    path('M34 42 L53 -26 h14 L86 42Z', ORANGE, INK) +
    path('M47 0 H73 L78 19 H42Z', '#ffffff') +
    box(12, 36, 96, 12, ORANGE, 5, INK),
  welder:
    path('M16 42 C12 -14 108 -14 104 42Z', '#565d6b', INK) +
    box(34, 4, 52, 19, '#1f5a45', 5, 'stroke="#2c313b" stroke-width="4"') +
    line('M41 10 h13', GREEN, 3) +
    circle(14, 42, 7, GREY, INK) +
    circle(106, 42, 7, GREY, INK),
  artist: `<g transform="rotate(-8 60 36)">${
    line('M50 6 q0 -8 7 -10', PINK, 6) + path('M14 41 C-8 30 6 6 48 5 C96 2 122 22 106 39Z', PINK, INK)
  }</g>`,
  'paper-boat':
    path('M22 40 L60 -12 L98 40Z', '#ffffff', INK) +
    line('M60 -9 V34', '#c9ccd4', 3) +
    path('M-2 30 Q60 42 122 30 L104 50 H16Z', '#eef0f4', INK) +
    line('M34 43 h30 M72 42 h16', BLUE, 3),
  professor:
    path('M24 44 V24 H96 V44Z', '#33406a', INK) +
    path('M60 0 L124 20 L60 40 L-4 20Z', '#46558c', INK) +
    line('M60 20 L106 26 V48', GOLD, 4) +
    path('M101 46 h10 l2 14 h-14Z', GOLD),
  explorer:
    path('M18 40 C18 -2 102 -2 102 40Z', '#dcc79a', INK) +
    line('M60 11 V30', '#b79f6c', 4) +
    circle(60, 8, 6, '#b79f6c') +
    path('M-4 50 Q10 30 60 30 T124 50 Q60 38 -4 50Z', '#cdb682', INK),
  bookworm:
    AERIAL +
    `<g fill="#dfe9ff" fill-opacity=".28" stroke="#3a4152" stroke-width="5"><path d="M57 60 q3 -4 6 0" fill="none"/><circle cx="44" cy="62" r="14"/><circle cx="76" cy="62" r="14"/></g>`,
  accountant: path('M16 40 C18 14 102 14 104 40Z', '#3f7f62', INK) + path('M8 38 H112 L122 50 H-2Z', GREEN, INK),
  judge: WIG.map(([x, y]) => circle(x, y, 11, '#f4f1e6', 'stroke="#b9b39c" stroke-width="3"')).join(''),
  magician:
    path('M28 38 L24 -24 H96 L92 38Z', '#3a3550', INK) +
    path('M26.8 20 H93.2 L92.2 34 H27.8Z', RED) +
    box(4, 34, 112, 11, '#3a3550', 5.5, INK),
  'lab-goggles':
    AERIAL +
    path(
      'M30 48 H90 V66 Q90 76 80 76 H72 L60 68 L48 76 H40 Q30 76 30 66Z',
      BLUE,
      'fill-opacity=".35" stroke="#5c78ab" stroke-width="6"',
    ),
  'crash-test':
    path('M8 72 C2 -14 118 -14 112 72 L100 74 V44 H20 V74Z', BLUE, INK) + path('M50 2 q10 -2 20 0 V42 H50Z', '#ffffff'),
  'mad-scientist': path(
    'M12 66 L-8 58 L8 46 L-12 30 L12 28 L4 4 L28 14 L34 -14 L52 8 L66 -18 L76 8 L98 -10 L96 14 L120 8 L110 28 L132 34 L112 46 L126 60 L108 66 L102 40 Q60 26 18 40Z',
    '#eef0f4',
    INK,
  ),
  'shower-cap':
    path('M10 42 C-6 -12 126 -12 110 42Z', '#f3a6c0', INK) +
    [34, 86].map((x) => circle(x, 20, 5, '#ffffff')).join('') +
    circle(60, 12, 5, '#ffffff') +
    [48, 74].map((x) => circle(x, 30, 4, '#ffffff')).join('') +
    path('M8 42 q7 -9 13 0 t13 0 t13 0 t13 0 t13 0 t13 0 t13 0 t13 0 v8 H8Z', '#ffffff', INK),
  detective:
    path('M52 12 Q42 -4 58 3 Q62 -6 64 3 Q78 -4 68 12Z', '#86653f', INK) +
    path('M16 42 C16 2 104 2 104 42Z', '#a5825a', INK) +
    line('M40 39 V16 M60 39 V14 M80 39 V16 M24 27 H96', '#86653f', 3) +
    path('M22 35 L-6 50 L24 48Z M98 35 L126 50 L96 48Z', '#86653f', INK),
  'film-noir':
    path('M26 38 C22 -6 46 -4 60 4 C74 -4 98 -6 94 38Z', '#6f7485', INK) +
    path('M27 23 H93 L94 38 H26Z', '#2c3040') +
    path('M-4 36 Q60 50 124 36 Q112 52 60 50 Q8 52 -4 36Z', '#6f7485', INK),
  fisher:
    path('M20 40 C20 -4 100 -4 100 40Z', GOLD, INK) +
    line('M60 9 V34 M38 16 Q32 26 32 36 M82 16 Q88 26 88 36', '#c9962b', 3) +
    path('M-10 66 Q2 34 30 34 H98 Q114 34 120 48 Q70 40 22 44 Q8 50 -10 66Z', GOLD, INK),
  'night-owl':
    path('M14 46 C12 0 24 2 22 -14 L42 4 H78 L98 -14 C96 2 108 0 106 46Z', '#8a6a4e', INK) +
    [44, 76].map((x) => circle(x, 22, 12, '#f4e6c6') + circle(x, 22, 5.5, DARK)).join('') +
    path('M54 30 h12 l-6 10Z', GOLD),
};

const coat = (cloth: string, collar: string): Art =>
  path('M40 93 Q34 120 29 158 L48 160 L50 138 H42 V104Z M80 93 Q86 120 91 158 L72 160 L70 138 H78 V104Z', cloth, INK) +
  path('M40 92 H80 L74 103 H46Z', collar);

const VEST =
  path('M38 104 Q38 92 50 92 H70 Q82 92 82 104Z M39 135 H81 Q80 142 70 142 H50 Q40 142 39 135Z', ORANGE) +
  line('M46 94 V103 M74 94 V103 M43 138.5 H77', '#fff3a8', 4);

const SCARF =
  path('M34 92 Q60 106 86 92 V102 Q60 114 34 102Z', PINK, INK) + path('M38 102 L32 136 H46 L50 106Z', PINK, INK);

const BOW = path('M60 97 L46 90 V104Z M60 97 L74 90 V104Z', RED, INK) + circle(60, 97, 4, RED);

const GOWN = coat('#3b4878', '#54639c');
const LAB_COAT = coat('#f7f8fb', '#dfe3ea');

const SATCHEL =
  line('M44 94 L84 136', '#86653f', 5) + box(74, 130, 26, 22, '#a5825a', 4, INK) + line('M79 139 H95', BROWN, 3);

const CLOTHES: Readonly<Record<OutfitId, Art>> = {
  'hard-hat': VEST,
  miner:
    path('M39 134 H81 V150 H64 V146 H56 V150 H39Z', '#5b7fc7', INK) + line('M46 95 V104 M74 95 V104', '#5b7fc7', 6),
  'traffic-cone': VEST,
  welder: path('M42 134 H78 L84 158 H36Z', '#8a6446', INK) + line('M47 95 V104 M73 95 V104', '#8a6446', 5),
  artist: SCARF,
  'paper-boat': line('M43 95 Q40 120 46 148 M77 95 Q80 116 74 138', GOLD, 6),
  professor: GOWN,
  explorer: SATCHEL,
  bookworm: BOW,
  accountant: BOW,
  judge: coat('#5a2f3d', '#8a3b4e'),
  magician: BOW,
  'lab-goggles': LAB_COAT,
  'crash-test': VEST,
  'mad-scientist': LAB_COAT,
  'shower-cap': SCARF,
  detective: SATCHEL,
  'film-noir': coat('#b9955f', '#9c7a48'),
  fisher: coat(GOLD, '#c9962b'),
  'night-owl': SCARF,
};

export const wearOf = (outfit: OutfitId): Wear => ({ hat: HATS[outfit], clothes: CLOTHES[outfit] });

/** A module keeper's. */
export const CAPTAIN: Wear = {
  hat:
    path('M20 38 C8 0 112 0 100 38Z', '#ffffff', INK) +
    path('M18 30 H102 V42 H18Z', '#33406a') +
    path('M14 42 Q60 34 110 42 Q92 58 60 56 Q30 58 14 42Z', '#1e2740', INK) +
    circle(60, 24, 8, GOLD),
  clothes: GOWN,
};
