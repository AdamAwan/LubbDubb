import {
  choose,
  cloud,
  danglingLegs,
  duck,
  heading,
  lettering,
  rays,
  robotAt,
  scoreboard,
  shade,
  sky,
  stars,
  troupe,
} from './cardScenes.js';
import type { DrawFront, Inks, Spot } from './cardScenes.js';
import { BLUE, BROWN, DARK, GOLD, GREEN, GREY, INK, ORANGE, PAPER, RED, WHITE } from './rig.js';
import { box, circle, ellipse, line, mix, noise, path, place, rotate } from './rig.js';
import type { Art } from './types.js';

// → docs/spec/robot-town.md#postcards

const SPACE: readonly [Inks, ...Inks[]] = [
  { sky: ['#151a45', '#3a2f73', '#a8497c'], land: '#e59a6b', title: GOLD, edge: DARK },
  { sky: ['#0d2b45', '#1d5a72', '#48a89a'], land: '#f08a7c', title: '#ffe08a', edge: '#0a1c2e' },
  { sky: ['#3a1242', '#8a2a55', '#f0744f'], land: '#6fb7c9', title: '#ffe9b8', edge: '#2a0c33' },
  { sky: ['#101820', '#26365e', '#5b62b5'], land: '#f2c14e', title: '#ff9f8a', edge: DARK },
];

const planet = (x: number, y: number, colour: string): Art => {
  const dark = mix(colour, DARK, 0.25);
  const ring = (half: string): Art => line(half, GOLD, 15) + line(half, mix(GOLD, PAPER, 0.5), 5);
  return place(
    x,
    y,
    1,
    rotate(
      -16,
      ring('M-150 0 A150 26 0 0 1 150 0') +
        circle(0, 0, 92, colour) +
        path('M-90 -20 Q0 6 90 -20 L92 -2 Q0 26 -92 -2Z', dark) +
        path('M-76 52 Q0 74 76 52 L62 68 Q0 88 -62 68Z', dark) +
        circle(-34, -52, 13, dark) +
        circle(30, -62, 7, dark) +
        ring('M-150 0 A150 26 0 0 0 150 0'),
    ),
  );
};

const FAR_FIN = path('M-32 20 L-66 64 V12 L-32 -26Z', mix(RED, DARK, 0.2), INK);

const rocket = (): Art =>
  path('M-32 62 Q-46 130 -10 148 Q0 224 10 148 Q46 130 32 62Z', ORANGE) +
  path('M-18 62 Q-24 112 -5 124 Q0 168 5 124 Q24 112 18 62Z', GOLD) +
  path('M32 20 L66 64 V12 L32 -26Z', RED, INK) +
  path('M-36 62 V-58 Q0 -160 36 -58 V62Z', WHITE, INK) +
  path('M-31 -78 Q0 -150 31 -78Z', RED) +
  path('M-36 30 H36 V44 H-36Z', BLUE) +
  box(-20, 58, 40, 12, GREY, 3, INK) +
  circle(0, -34, 16, BLUE, INK) +
  line('M-8 -38 q3 -8 10 -7', PAPER, 4);

export const fullSpeed: DrawFront = (scene) => {
  const inks = choose(scene.seed, SPACE);
  const smoke = [0, 1, 2, 3, 4, 5]
    .map((i) =>
      circle(132 - i * 25, 262 + i * 11 + (i % 2) * 12, 15 + i * 6, mix(inks.title, PAPER, 0.6), 'opacity=".85"'),
    )
    .join('');
  const rock = (x: number, y: number): Art =>
    path(`M${String(x - 34)} ${String(y)} q4 -14 30 -12 q34 -2 36 12 q-2 24 -30 24 q-32 0 -36 -24Z`, '#8d86a8', INK);
  const second = scene.crew.length > 1 ? line('M178 244 Q120 250 100 166', GOLD, 4) + rock(78, 222) : '';
  return (
    sky(inks.sky) +
    rays(300, 180, PAPER, 0.06) +
    stars(scene.seed, 64) +
    planet(410, 256, inks.land) +
    smoke +
    second +
    robotAt(scene, 1, { x: 76, y: 220, scale: 0.6, pose: 'cheer', flip: true, tilt: -12 }) +
    robotAt(scene, 2, { x: 412, y: 170, scale: 0.42, pose: 'cheer', tilt: 4 }) +
    place(238, 228, 1.12, rotate(66, FAR_FIN)) +
    robotAt(scene, 0, { x: 222, y: 244, scale: 0.94, pose: 'cheer', tilt: -6 }) +
    place(238, 228, 1.12, rotate(66, rocket())) +
    rotate(-10, danglingLegs(220, 216, 0.94), 220, 216) +
    line('M20 128 l58 -22 M14 158 l34 -13 M330 112 l44 -17', PAPER, 5, 'opacity=".7"') +
    heading(240, 60, 'FULL SPEED AHEAD', { size: 47, fill: inks.title, edge: inks.edge, arch: 10 })
  );
};

const STORM: readonly [Inks, ...Inks[]] = [
  { sky: ['#232b47', '#3c4d70', '#7f93ab'], land: '#2f6591', title: '#dcebff', edge: '#14223a' },
  { sky: ['#1d3538', '#356262', '#93b5a0'], land: '#1f7a78', title: '#ffe9a8', edge: '#0f2c2e' },
  { sky: ['#35244a', '#64497d', '#b690ae'], land: '#45528f', title: '#ffd9e2', edge: '#231638' },
  { sky: ['#2a2a33', '#5a5560', '#c7a48c'], land: '#3a5c78', title: '#ffc9a0', edge: '#1b1b24' },
];

const sea = (y: number, colour: string, shift: number): Art =>
  path(
    `M${String(-60 + shift)} ${String(y)} ${'q15 -26 38 -18 q-14 2 -10 12 q10 10 32 6 '.repeat(10)} V330 H-60Z`,
    colour,
    `stroke="${mix(colour, PAPER, 0.45)}" stroke-width="4" stroke-linejoin="round"`,
  );

const umbrella = (x: number, y: number, second: string): Art =>
  place(
    x,
    y,
    1,
    line('M0 122 V-56', '#4b3628', 7) +
      path(
        'M-122 2 C-116 -84 116 -84 122 2 Q101 -14 81 2 Q61 -14 41 2 Q20 -14 0 2 Q-20 -14 -41 2 Q-61 -14 -81 2 Q-101 -14 -122 2Z',
        RED,
        INK,
      ) +
      path('M0 -62 Q-50 -48 -41 2 Q-20 -14 0 2 Q20 -14 41 2 Q50 -48 0 -62Z', second, INK) +
      circle(0, -64, 5, DARK),
  );

const bolt = (x: number, y: number, scale: number): Art =>
  place(x, y, scale, path('M0 0 L-38 72 H-9 L-32 142 L34 50 H3 L28 0Z', GOLD, INK));

const BOAT: Readonly<Record<number, readonly Spot[]>> = {
  1: [{ x: 196, y: 242, scale: 0.9, tilt: -3 }],
  2: [
    { x: 172, y: 236, scale: 0.8 },
    { x: 290, y: 236, scale: 0.8, flip: true },
  ],
  3: [
    { x: 146, y: 236, scale: 0.7 },
    { x: 316, y: 236, scale: 0.7, flip: true },
    { x: 232, y: 240, scale: 0.66 },
  ],
};

export const wishDry: DrawFront = (scene) => {
  const inks = choose(scene.seed, STORM);
  const rain = Array.from({ length: 62 }, (_, i) => {
    const [x, y] = [noise(scene.seed + i + 3) * 500, 40 + noise(scene.seed + i + 70) * 240];
    return `M${x.toFixed(0)} ${y.toFixed(0)}l-10 26`;
  }).join('');
  const murk = mix(inks.sky[0] ?? DARK, PAPER, 0.16);
  return (
    sky(inks.sky) +
    [60, 168, 286, 404]
      .map((x, i) => cloud(x, 42 + (i % 2) * 14, 1.5, i % 2 === 0 ? murk : mix(murk, PAPER, 0.12)))
      .join('') +
    bolt(418, 66, 1.05) +
    bolt(52, 74, 0.62) +
    line(rain, '#cfe2ff', 3.5, 'opacity=".6"') +
    sea(232, mix(inks.land, PAPER, 0.18), 0) +
    duck(66, 244, 0.5) +
    rotate(
      -5,
      umbrella(230, 92, PAPER) +
        troupe(scene, BOAT[scene.crew.length] ?? []) +
        path('M96 198 H366 Q352 274 310 276 H154 Q112 274 96 198Z', '#b9855a', INK) +
        line('M104 214 H359', '#8a6040', 6) +
        lettering(232, 244, 'S.S. RETRY', 20, '#fff3d8'),
      230,
      250,
    ) +
    sea(268, inks.land, -22) +
    sea(296, mix(inks.land, DARK, 0.3), -6) +
    scoreboard(426, 232, scene.score, '×') +
    heading(240, 298, 'WISH YOU WERE DRY', { size: 45, fill: inks.title, edge: inks.edge })
  );
};

const PEAKS: readonly [Inks, ...Inks[]] = [
  { sky: ['#4aa6cb', '#a6d9dc', '#ffe3b8'], land: '#5f6b93', title: PAPER, edge: '#3a4670' },
  { sky: ['#f2785c', '#ffb37a', '#ffe6ae'], land: '#7d4b6e', title: '#fff1cf', edge: '#5a2f52' },
  { sky: ['#2c3f7a', '#7d6fb0', '#f5b3b0'], land: '#3e5d78', title: '#ffe08a', edge: '#1f2c55' },
  { sky: ['#3fa58e', '#a5d9a8', '#fdf0b6'], land: '#55704f', title: PAPER, edge: '#2c4a38' },
];

const WAY: readonly (readonly [number, number])[] = [
  [34, 268],
  [72, 252],
  [124, 256],
  [170, 226],
  [226, 224],
  [262, 170],
  [312, 166],
  [340, 120],
  [384, 116],
];

const NUMBER_WORDS = ['', '', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'] as const;

/** One numbered stone along the way for each part. */
const milestones = (count: number): Art =>
  Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const at = t * 7;
    const from = WAY[Math.floor(at)] ?? [0, 0];
    const to = WAY[Math.floor(at) + 1] ?? from;
    const x = from[0] + (to[0] - from[0]) * (at % 1);
    const y = from[1] + (to[1] - from[1]) * (at % 1) + 25;
    return circle(x, y, 11.5, PAPER, INK) + lettering(x, y + 6, String(i + 1), 16, DARK);
  }).join('');

const goat = (x: number, y: number): Art =>
  place(
    x,
    y,
    1,
    line('M-14 -12 V0 M-7 -12 V0 M8 -12 V0 M14 -12 V0', DARK, 4) +
      path('M-20 -26 Q0 -32 16 -28 L24 -44 L36 -36 L26 -22 Q20 -8 12 -10 H-14 Q-22 -12 -20 -26Z', PAPER, INK) +
      line('M25 -44 Q16 -54 8 -50 M30 -44 Q24 -58 14 -58', BROWN, 4) +
      circle(28, -38, 2, DARK) +
      line('M32 -32 v8', GREY, 3),
  );

export const allParts: DrawFront = (scene) => {
  const inks = choose(scene.seed, PEAKS);
  const counted = Number(scene.score?.split(' ')[0] ?? 0);
  const parts = counted > 10 ? 0 : counted;
  const far = mix(inks.land, inks.sky[1] ?? PAPER, 0.5);
  const count = NUMBER_WORDS[parts];
  const ridge = WAY.map(([x, y]) => `L${String(x)} ${String(y)}`).join('');
  return (
    sky(inks.sky) +
    rays(300, 92, PAPER, 0.16) +
    circle(262, 74, 32, '#fff6cf') +
    path('M-10 320 L96 156 L176 250 L320 40 L500 260 V320Z', far) +
    path('M320 40 L283 94 L300 88 L318 108 L338 86 L362 92Z', PAPER) +
    cloud(70, 150, 0.6, PAPER) +
    cloud(206, 128, 0.42, PAPER) +
    path(
      `M-10 330 L-10 284 ${ridge} L426 116 L490 224 V330Z`,
      inks.land,
      `stroke="${inks.edge}" stroke-width="5" stroke-linejoin="round"`,
    ) +
    path('M392 118 L426 118 L490 226 V330 H440Z', mix(inks.land, DARK, 0.22)) +
    line(`M${scene.crew.length > 2 ? '92 220 Q150 226 ' : ''}204 190 Q300 180 374 72`, GOLD, 5) +
    line('M418 114 V30', '#4b3628', 6) +
    path('M420 30 q22 -12 42 2 v30 q-20 -12 -42 0Z', RED, INK) +
    milestones(parts) +
    goat(432, 188) +
    robotAt(scene, 2, { x: 94, y: 256, scale: 0.6, tilt: -8 }) +
    robotAt(scene, 1, { x: 202, y: 225, scale: 0.64, tilt: -8 }) +
    (scene.crew.length === 1 ? duck(204, 225, 0.5) : '') +
    robotAt(scene, 0, { x: 372, y: 118, scale: 0.6, pose: 'cheer' }) +
    heading(26, 62, count === undefined || count === '' ? 'ALL THE' : `ALL ${count}`, {
      size: 48,
      fill: inks.title,
      edge: inks.edge,
      anchor: 'start',
      tilt: -3,
    }) +
    heading(28, 110, 'PARTS!', { size: 54, fill: GOLD, edge: inks.edge, anchor: 'start', tilt: -3 })
  );
};

const COURT: readonly [Inks, ...Inks[]] = [
  { sky: ['#2a8472', '#3fae95'], land: '#c8674f', title: GOLD, edge: DARK },
  { sky: ['#3a4fa0', '#6d86d8'], land: '#3f9a74', title: '#ffe9a8', edge: '#182255' },
  { sky: ['#e0684f', '#f7a072'], land: '#3d6fb0', title: PAPER, edge: '#6b2423' },
  { sky: ['#6a3f86', '#b06fb5'], land: '#c9744a', title: '#ffe08a', edge: '#33194a' },
];

const racket = (colour: string, turn: number): Art =>
  rotate(
    turn,
    line('M0 10 V-24', DARK, 14) +
      line('M0 10 V-24', BROWN, 9) +
      ellipse(0, -54, 25, 31, PAPER, `fill-opacity=".45" stroke="${DARK}" stroke-width="12"`) +
      line('M-14 -76 V-32 M0 -82 V-26 M14 -76 V-32 M-22 -66 H22 M-23 -52 H23 M-20 -38 H20', PAPER, 2) +
      ellipse(0, -54, 25, 31, 'none', `stroke="${colour}" stroke-width="7"`),
  );

/** Who a robot plays when nobody else was there. */
const ballMachine = (x: number, y: number): Art =>
  shade(x, y, 50) +
  place(
    x,
    y,
    1,
    circle(-26, -12, 12, DARK) +
      circle(26, -12, 12, DARK) +
      box(-42, -92, 84, 78, BLUE, 12, INK) +
      path('M-36 -92 L-50 -128 H50 L36 -92Z', GREY, INK) +
      [-30, -10, 10, 30].map((dx) => circle(dx, -130, 11, '#d9ee5a', INK)).join('') +
      path('M-40 -76 L-72 -88 V-46 L-40 -56Z', DARK) +
      circle(-6, -66, 8, PAPER) +
      circle(20, -66, 8, PAPER) +
      circle(-9, -66, 4, DARK) +
      circle(17, -66, 4, DARK) +
      line('M-6 -38 H22', DARK, 5),
  );

const sheet = (x: number, y: number): Art =>
  place(
    x,
    y,
    1.15,
    rotate(
      14,
      box(-22, -28, 44, 56, PAPER, 4, INK) + line('M-12 -14 h24 M-12 0 h16', GREEN, 5) + line('M-12 14 h20', RED, 5),
    ),
  );

export const match: DrawFront = (scene) => {
  const inks = choose(scene.seed, COURT);
  const [far = DARK, near = DARK] = inks.sky;
  const chair =
    scene.crew.length > 2
      ? line('M214 262 L226 150 M266 262 L254 150 M220 210 H260 M217 236 H263', '#4b3628', 6) +
        box(212, 146, 56, 10, BROWN, 3, INK)
      : '';
  return (
    box(0, 0, 480, 320, far) +
    rays(240, 168, near) +
    path('M28 330 L128 186 H352 L452 330Z', inks.land, `stroke="${PAPER}" stroke-width="6"`) +
    line('M76 262 H404', PAPER, 4) +
    path('M112 222 V180 Q240 194 368 180 V222 Q240 236 112 222Z', PAPER, 'opacity=".35"') +
    line('M112 180 Q240 194 368 180', PAPER, 7) +
    line('M112 232 V174 M368 232 V174', DARK, 7) +
    robotAt(scene, 2, { x: 240, y: 158, scale: 0.42 }) +
    chair +
    line('M152 172 Q236 50 330 164', PAPER, 5, 'stroke-dasharray="1 12"') +
    sheet(scene.crew.length > 2 ? 318 : 240, scene.crew.length > 2 ? 116 : 122) +
    shade(98, 302, 46) +
    robotAt(scene, 0, { x: 98, y: 300, scale: 0.96, pose: 'cheer', flip: true, tilt: 4, holds: racket(RED, -28) }) +
    (scene.crew.length < 2 ? ballMachine(394, 300) : shade(382, 302, 46)) +
    robotAt(scene, 1, { x: 382, y: 300, scale: 0.96, pose: 'cheer', tilt: -4, holds: racket(BLUE, -28) }) +
    scoreboard(240, 284, scene.score) +
    heading(240, 54, 'GAME, SET, MERGE', { size: 47, fill: inks.title, edge: inks.edge, tilt: -1.5 })
  );
};

const BEACH: readonly [Inks, ...Inks[]] = [
  { sky: ['#ff7f5e', '#ffb37a', '#ffe09a'], land: '#3d93a8', title: PAPER, edge: '#a8432f' },
  { sky: ['#3cb4c6', '#9fe0d3', '#fff0c0'], land: '#1f7f9c', title: '#fff3c4', edge: '#125a70' },
  { sky: ['#7a3f8c', '#e0688a', '#ffc08a'], land: '#4a5fa5', title: '#ffe08a', edge: '#48205c' },
  { sky: ['#f4a623', '#ffcf70', '#fff2cc'], land: '#2f9c8a', title: PAPER, edge: '#a3540e' },
];

const palm = (x: number, y: number): Art =>
  place(
    x,
    y,
    1,
    line('M0 0 Q-20 -90 8 -176', '#8a6040', 15) +
      line('M-9 -40 l14 -4 M-10 -72 l14 -2 M-7 -104 l14 0 M-2 -136 l14 3', '#6b4a30', 4) +
      [
        [-88, 26],
        [-76, -24],
        [-10, -54],
        [66, -24],
        [64, 36],
      ]
        .map(([dx = 0, dy = 0]) =>
          path(
            `M8 -178 Q${String(dx * 0.5)} ${String(-206 + dy)} ${String(dx)} ${String(-172 + dy)} Q${String(dx * 0.4)} ${String(-184 + dy * 0.6)} 8 -168Z`,
            '#3f8a63',
            INK,
          ),
        )
        .join('') +
      circle(0, -166, 8, '#6b4a30', INK) +
      circle(15, -164, 8, '#6b4a30', INK),
  );

/** The phone nobody rang, and the crab that answers it. */
const quietPhone = (x: number, y: number): Art =>
  place(
    x,
    y,
    1,
    path('M-26 0 L-18 -24 H18 L26 0Z', RED, INK) +
      circle(0, -11, 8, PAPER, INK) +
      path('M-30 -24 Q0 -44 30 -24 L26 -16 L14 -22 Q0 -29 -14 -22 L-26 -16Z', RED, INK) +
      path('M-15 -38 Q0 -56 15 -38 Q0 -28 -15 -38Z', ORANGE, INK) +
      line('M-6 -48 V-56 M6 -48 V-56 M-15 -42 l-9 -8 M15 -42 l9 -8', DARK, 3) +
      circle(-6, -58, 3.5, DARK) +
      circle(6, -58, 3.5, DARK) +
      path('M-24 -50 a7 7 0 1 1 4 -7 l-5 1Z M24 -50 a7 7 0 1 0 -4 -7 l5 1Z', ORANGE, INK),
  );

const drink = (): Art =>
  path('M-13 -30 H13 L8 6 H-8Z', ORANGE, INK) + line('M4 -30 L13 -52', PAPER, 4) + circle(-11, -30, 8, GOLD, INK);

const LOUNGE =
  line('M-50 0 L24 -46 M-34 -44 L36 0', '#8a6040', 8) +
  line('M-66 -96 L-22 -30 L56 -26', DARK, 25) +
  line('M-66 -96 L-22 -30 L56 -26', BLUE, 19) +
  path('M-60 -87 L-52 -75 M-44 -63 L-36 -51 M-4 -29 H10 M30 -27 H44', 'none', `stroke="${PAPER}" stroke-width="19"`);

export const noQuestions: DrawFront = (scene) => {
  const inks = choose(scene.seed, BEACH);
  const [, , glow = PAPER] = inks.sky;
  const swimmer =
    robotAt(scene, 2, { x: 330, y: 262, scale: 0.5, pose: 'cheer' }) +
    (scene.crew.length > 2
      ? ellipse(330, 242, 40, 12, PAPER, INK) +
        line('M296 240 q8 8 18 9 M346 249 q12 -2 18 -9', RED, 9) +
        box(286, 250, 88, 20, inks.land)
      : '');
  const buried =
    scene.crew.length > 1
      ? robotAt(scene, 1, { x: 268, y: 336, scale: 0.78 }) +
        path('M196 320 Q206 282 246 280 Q270 272 300 282 Q332 288 338 320Z', '#e6bf7c', INK) +
        duck(222, 286, 0.26)
      : duck(292, 300, 0.5);
  return (
    sky(inks.sky) +
    rays(196, 204, PAPER, 0.2) +
    circle(196, 204, 74, glow) +
    circle(196, 204, 62, '#fff6d6') +
    box(0, 206, 480, 70, inks.land) +
    line('M140 218 H252 M152 230 H240 M166 242 H226', '#fff6d6', 5) +
    path('M352 206 L366 176 L384 206Z M362 206 L366 166 V206Z', PAPER) +
    swimmer +
    path('M0 262 Q240 236 480 268 V330 H0Z', '#f2d49b') +
    path('M0 262 Q240 236 480 268 L480 274 Q240 244 0 270Z', PAPER) +
    place(430, 300, 0.9, palm(0, 0)) +
    shade(112, 304, 84) +
    place(112, 306, 1.1, LOUNGE) +
    robotAt(scene, 0, { x: 112, y: 292, scale: 0.92, pose: 'sleep', tilt: -14 }) +
    place(40, 296, 0.9, line('M0 10 V-4', BROWN, 7) + drink()) +
    buried +
    quietPhone(390, 302) +
    heading(240, 58, 'NOT ONE QUESTION', { size: 46, fill: inks.title, edge: inks.edge, arch: 8 })
  );
};
