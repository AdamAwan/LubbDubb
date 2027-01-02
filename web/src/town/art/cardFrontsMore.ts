import {
  choose,
  cloud,
  confetti,
  danglingLegs,
  duck,
  heading,
  lettering,
  rays,
  robotAt,
  scoreboard,
  sky,
  stars,
  troupe,
} from './cardScenes.js';
import type { DrawFront, Inks, Spot } from './cardScenes.js';
import { BLUE, BRIGHT, DARK, GOLD, GREEN, GREY, INK, ORANGE, PAPER, RED, WARM, WHITE } from './rig.js';
import { box, circle, ellipse, line, mix, noise, path, place, rotate } from './rig.js';
import type { Art } from './types.js';

// → docs/spec/robot-town.md#postcards

const FETE: readonly [Inks, ...Inks[]] = [
  { sky: ['#4bb3cf', '#bfe6dc', '#fff0c4'], land: '#e8a33d', title: PAPER, edge: '#a3324a' },
  { sky: ['#ff9a6b', '#ffcf8f', '#fff0c8'], land: '#4f9f8c', title: '#fff3c4', edge: '#8a2f4a' },
  { sky: ['#8f7fe0', '#d5b8f0', '#ffe6ea'], land: '#d9607e', title: PAPER, edge: '#41307e' },
  { sky: ['#58b98a', '#c5ebb0', '#fff6cf'], land: '#5b7fc7', title: PAPER, edge: '#1f5a45' },
];

const bunting = (y: number, sag: number): Art => {
  const flags = Array.from({ length: 12 }, (_, i) => {
    const x = 18 + i * 40;
    const drop = y + sag * (1 - ((x - 240) / 240) ** 2);
    return path(`M${String(x - 13)} ${drop.toFixed(1)} h26 l-13 25Z`, BRIGHT[i % BRIGHT.length] ?? RED, INK);
  }).join('');
  return line(`M0 ${String(y)} Q240 ${String(y + sag * 2)} 480 ${String(y)}`, DARK, 4) + flags;
};

const newBuilding = (colour: string): Art => {
  const pane = (x: number, y: number): Art =>
    box(x, y, 34, 36, WARM, 4, INK) +
    line(`M${String(x + 17)} ${String(y + 2)} v32 M${String(x + 2)} ${String(y + 18)} h30`, DARK, 3);
  const stripes = Array.from({ length: 8 }, (_, i) =>
    path(`M${String(-112 + i * 28)} -74 h28 v20 a14 12 0 0 1 -28 0Z`, i % 2 === 0 ? RED : PAPER, INK),
  ).join('');
  return (
    box(-100, -196, 200, 196, colour, 6, INK) +
    box(-108, -206, 216, 18, mix(colour, DARK, 0.3), 5, INK) +
    [-82, -17, 48].map((x) => pane(x, -172) + pane(x, -122)).join('') +
    box(-30, -62, 60, 62, '#4b3628', 4, INK) +
    line('M0 -60 V0', DARK, 3) +
    circle(-7, -28, 3, GOLD) +
    circle(7, -28, 3, GOLD) +
    stripes
  );
};

const SCISSORS =
  path('M-6 -4 L118 -48 Q126 -34 112 -26 L6 10Z', WHITE, INK) +
  path('M-6 4 L122 14 Q122 30 108 30 L-2 16Z', GREY, INK) +
  circle(4, 4, 6, DARK) +
  line('M-8 0 L-26 -12 M-8 8 L-28 18', RED, 11) +
  ellipse(-42, -24, 20, 15, 'none', `stroke="${DARK}" stroke-width="15" transform="rotate(24 -42 -24)"`) +
  ellipse(-42, -24, 20, 15, 'none', `stroke="${RED}" stroke-width="9" transform="rotate(24 -42 -24)"`) +
  ellipse(-46, 28, 20, 15, 'none', `stroke="${DARK}" stroke-width="15" transform="rotate(-20 -46 28)"`) +
  ellipse(-46, 28, 20, 15, 'none', `stroke="${RED}" stroke-width="9" transform="rotate(-20 -46 28)"`);

const RIBBON =
  path('M0 238 Q240 262 480 236 V258 Q240 284 0 260Z', RED, INK) +
  line('M10 247 Q240 271 470 246', mix(RED, PAPER, 0.5), 4) +
  place(
    350,
    258,
    1,
    path('M0 4 L-22 50 L-8 46 L0 58 L8 14Z M0 4 L26 48 L12 46 L4 58 L-6 14Z', mix(RED, DARK, 0.2), INK) +
      path('M0 0 Q-46 -34 -50 0 Q-46 30 0 4Z M0 0 Q46 -34 50 0 Q46 30 0 4Z', RED, INK) +
      circle(0, 2, 11, GOLD, INK),
  );

export const grandOpening: DrawFront = (scene) => {
  const inks = choose(scene.seed, FETE);
  return (
    sky(inks.sky) +
    rays(300, 200, PAPER, 0.3) +
    cloud(60, 118, 0.7, PAPER) +
    path('M0 268 Q240 244 480 268 V330 H0Z', '#8fbf7f') +
    path('M206 262 H396 L452 330 H150Z', '#f0dcae') +
    place(300, 266, 0.96, newBuilding(inks.land)) +
    bunting(78, 10) +
    robotAt(scene, 2, { x: 440, y: 282, scale: 0.62, pose: 'cheer' }) +
    robotAt(scene, 1, { x: scene.crew.length > 2 ? 372 : 408, y: 304, scale: 0.84, pose: 'cheer' }) +
    (scene.crew.length === 1 ? duck(420, 290, 0.6, true) : '') +
    robotAt(scene, 0, { x: 92, y: 306, scale: 1.02, pose: 'cheer', flip: true }) +
    RIBBON +
    rotate(16, place(200, 212, 0.94, SCISSORS), 200, 212) +
    circle(145, 206, 9, RED) +
    confetti(scene.seed, 46, BRIGHT) +
    heading(240, 60, 'GRAND OPENING', { size: 54, fill: inks.title, edge: inks.edge, arch: 7 })
  );
};

const HAUNT: readonly [Inks, ...Inks[]] = [
  { sky: ['#1b1d45', '#4a3a86', '#c987b8'], land: '#1a1733', title: '#c9f7df', edge: '#14122b' },
  { sky: ['#0f2f38', '#28706c', '#bfe08a'], land: '#0c2229', title: '#ffe9a8', edge: '#08191f' },
  { sky: ['#3a1638', '#99405a', '#ffb37a'], land: '#28102a', title: PAPER, edge: '#28102a' },
  { sky: ['#20242e', '#55627e', '#dfe3ea'], land: '#171a22', title: '#ffb9d0', edge: '#171a22' },
];

const SPOOK =
  path(
    'M-50 -86 C-54 -156 54 -156 50 -86 V-14 q-4 26 -17 8 q-10 -16 -20 2 q-12 22 -24 0 q-10 -18 -20 0 q-12 20 -19 -10Z',
    '#eafff6',
    `opacity=".94" ${INK}`,
  ) +
  line('M0 -140 V-156', PAPER, 6) +
  circle(0, -162, 8, GREEN, INK) +
  ellipse(-18, -96, 8, 11, DARK) +
  ellipse(18, -96, 8, 11, DARK) +
  circle(-15, -100, 3, PAPER) +
  circle(21, -100, 3, PAPER) +
  path('M-11 -74 H11 Q10 -60 0 -60 T-11 -74Z', DARK) +
  ellipse(-32, -80, 8, 5, '#ffb9d0') +
  ellipse(32, -80, 8, 5, '#ffb9d0') +
  line('M-28 -34 H-10 L-4 -46 L4 -22 L10 -34 H28', GREEN, 5) +
  path('M-46 -66 Q-76 -60 -84 -84 Q-66 -92 -46 -84Z', '#eafff6', INK);

const grave = (x: number, y: number, words: string): Art =>
  place(
    x,
    y,
    1,
    path('M-30 0 V-46 Q-30 -76 0 -76 Q30 -76 30 -46 V0Z', '#a3a9b6', INK) +
      path('M-30 0 V-46 Q-30 -60 -22 -68 V0Z', '#858b9a') +
      lettering(2, -34, words, 19, DARK) +
      path('M-40 4 q6 -20 12 -2 q6 -18 10 0 M18 2 q8 -18 12 0 q6 -14 12 4Z', '#3f7a5f', INK),
  );

const hauntedHouse = (colour: string): Art =>
  path('M-50 0 V-70 L-64 -66 L-30 -112 L-8 -80 V-128 L14 -166 L36 -128 V-64 H56 V0Z', colour) +
  box(6, -122, 15, 22, WARM, 7) +
  box(-34, -66, 16, 22, WARM, 7) +
  box(26, -44, 16, 22, WARM, 7) +
  path('M-8 0 V-26 Q2 -40 12 -26 V0Z', WARM);

const bat = (x: number, y: number, scale: number, colour: string): Art =>
  place(
    x,
    y,
    scale,
    path(
      'M0 0 Q-14 -20 -34 -8 Q-26 -4 -26 6 Q-14 0 -6 10 L0 6 L6 10 Q14 0 26 6 Q26 -4 34 -8 Q14 -20 0 0Z M-5 0 L-6 -8 L0 -4 L6 -8 L5 0Z',
      colour,
    ),
  );

export const ghost: DrawFront = (scene) => {
  const inks = choose(scene.seed, HAUNT);
  const dark = mix(inks.land, inks.sky[1] ?? DARK, 0.35);
  return (
    sky(inks.sky) +
    stars(scene.seed, 26, 170) +
    circle(330, 138, 92, '#fff6cf', 'opacity=".2"') +
    circle(330, 138, 74, '#fff6cf') +
    circle(304, 116, 11, '#ecdca0') +
    circle(366, 160, 15, '#ecdca0') +
    path('M0 262 Q90 196 190 246 T480 232 V330 H0Z', dark) +
    place(428, 244, 0.94, hauntedHouse(inks.land)) +
    [bat(64, 116, 0.9, inks.land), bat(222, 100, 0.6, inks.land), bat(420, 84, 0.7, inks.land)].join('') +
    path('M0 284 Q240 256 480 284 V330 H0Z', inks.land) +
    grave(214, 286, 'BRB') +
    robotAt(scene, 2, { x: 164, y: 292, scale: 0.6 }) +
    robotAt(scene, 1, { x: 416, y: 306, scale: 0.74, pose: 'cheer' }) +
    line('M262 300 q18 -12 34 0 t34 0 t34 0', '#eafff6', 6, 'opacity=".45"') +
    place(314, 284, 1.12, SPOOK) +
    robotAt(scene, 0, { x: 92, y: 306, scale: 1.04, pose: 'cheer', flip: true }) +
    rotate(
      -12,
      box(138, 183, 86, 15, GOLD, 7, INK) + box(138, 183, 20, 15, RED, 7, INK) + box(204, 183, 20, 15, RED, 7, INK),
      180,
      190,
    ) +
    circle(146, 203, 9, RED) +
    circle(220, 186, 9, '#eafff6', INK) +
    line('M168 164 l-5 -14 M184 160 V144 M200 160 l7 -13', GOLD, 4) +
    heading(240, 60, 'THE SHOW GOES ON', { size: 46, fill: inks.title, edge: inks.edge, arch: 9 })
  );
};

const QUIZ: readonly [Inks, ...Inks[]] = [
  { sky: ['#5b2a86', '#8b46b8'], land: '#2b1445', title: GOLD, edge: '#2b1445' },
  { sky: ['#1f5f8f', '#3d93c9'], land: '#0f2c4a', title: '#ffe08a', edge: '#0f2c4a' },
  { sky: ['#c2414f', '#ee7566'], land: '#561726', title: '#ffe9a8', edge: '#561726' },
  { sky: ['#1f7a66', '#40b08f'], land: '#0e3830', title: '#ffd98a', edge: '#0e3830' },
];

const podium = (x: number, colour: string): Art =>
  place(
    x,
    312,
    1,
    path('M-48 -62 H48 L40 4 H-40Z', colour, INK) +
      box(-54, -72, 108, 14, PAPER, 5, INK) +
      circle(0, -30, 21, PAPER, INK) +
      lettering(0, -19, '?', 31, colour) +
      path('M18 -72 a13 11 0 0 1 26 0Z', RED, INK),
  );

const PODIUMS: Readonly<Record<number, readonly number[]>> = {
  1: [240],
  2: [150, 330],
  3: [240, 96, 384],
};

const BOARD_AT: Readonly<Record<number, readonly [number, number]>> = { 1: [338, 290], 2: [240, 290], 3: [240, 106] };

export const twentyQuestions: DrawFront = (scene) => {
  const inks = choose(scene.seed, QUIZ);
  const [wall = DARK, beam = DARK] = inks.sky;
  const queries = (
    [
      [48, 150, 84, -18],
      [434, 160, 96, 16],
      [150, 136, 60, 10],
      [334, 126, 56, -12],
      [88, 222, 46, 20],
      [396, 214, 44, -24],
    ] as const
  )
    .map(([x, y, size, tilt], i) =>
      heading(x, y, '?', { size, tilt, fill: BRIGHT[(i + scene.seed) % BRIGHT.length] ?? GOLD, edge: inks.edge }),
    )
    .join('');
  const bulbs = Array.from({ length: 24 }, (_, i) => circle(20 + i * 19.2, 250, 4.5, i % 2 === 0 ? WARM : PAPER)).join(
    '',
  );
  const places = PODIUMS[scene.crew.length] ?? [];
  const poses: readonly Partial<Spot>[] = [
    { pose: 'cheer' },
    { pose: 'work', flip: true },
    { pose: 'stand', flip: true },
  ];
  return (
    box(0, 0, 480, 320, wall) +
    rays(240, 190, beam, 1, 16) +
    queries +
    box(0, 240, 480, 90, inks.land) +
    bulbs +
    path('M0 264 H480 V330 H0Z', mix(inks.land, PAPER, 0.12)) +
    scoreboard(...(BOARD_AT[scene.crew.length] ?? [240, 200]), scene.score) +
    troupe(
      scene,
      places.map((x, i) => ({
        x,
        y: 290,
        scale: places.length > 2 ? 0.88 : 1,
        tilt: i === 0 ? 0 : i === 1 ? 4 : -4,
        ...poses[i],
      })),
    ) +
    places.map((x, i) => podium(x, [RED, BLUE, ORANGE][i] ?? RED)).join('') +
    (scene.crew.length === 1 ? duck(422, 304, 0.6, true) : '') +
    heading(240, 62, 'TWENTY QUESTIONS', { size: 46, fill: inks.title, edge: inks.edge, arch: -7 })
  );
};

const NIGHT: readonly [Inks, ...Inks[]] = [
  { sky: ['#0e1638', '#263a7c', '#6a63b0'], land: '#0b1029', title: '#ffe08a', edge: '#0b1029' },
  { sky: ['#1a0f33', '#56307a', '#d0688f'], land: '#150b28', title: '#ffd3a0', edge: '#150b28' },
  { sky: ['#07262e', '#17606b', '#5fb3a0'], land: '#061c22', title: '#fff0b8', edge: '#061c22' },
  { sky: ['#15161c', '#3a4258', '#8a93ab'], land: '#101217', title: '#ffc36b', edge: '#101217' },
];

const towers = (seed: number, colour: string, base: number, tall: number): Art =>
  Array.from({ length: 11 }, (_, i) => {
    const x = i * 46 - 8;
    const height = tall * (0.45 + noise(seed + i * 5) * 0.55);
    const lights = Array.from({ length: 15 }, (_, j) =>
      noise(seed + i * 17 + j) > 0.55
        ? box(x + 7 + (j % 3) * 11, base - height + 10 + Math.floor(j / 3) * 15, 6, 8, WARM)
        : '',
    ).join('');
    return (
      box(x, base - height, 42, height + 90, colour) +
      (i % 3 === 0 ? line(`M${String(x + 21)} ${(base - height).toFixed(1)} v-16`, colour, 4) : '') +
      lights
    );
  }).join('');

const sleepyMoon = (x: number, y: number): Art =>
  circle(x, y, 64, '#fff3c4', 'opacity=".18"') +
  circle(x, y, 51, '#fff3c4', INK) +
  circle(x + 24, y + 24, 7, '#ecd996') +
  line(`M${String(x - 24)} ${String(y - 2)} q8 8 16 0 M${String(x + 6)} ${String(y - 2)} q8 8 16 0`, DARK, 4) +
  circle(x - 1, y + 20, 6, DARK) +
  path(
    `M${String(x - 45)} ${String(y - 24)} Q${String(x - 10)} ${String(y - 92)} ${String(x + 66)} ${String(y - 32)} Q${String(x + 28)} ${String(y - 52)} ${String(x + 38)} ${String(y - 32)} Q${String(x - 4)} ${String(y - 50)} ${String(x - 45)} ${String(y - 24)}Z`,
    BLUE,
    INK,
  ) +
  circle(x + 68, y - 28, 9, PAPER, INK);

const mug = (x: number, y: number): Art =>
  place(
    x,
    y,
    1,
    line('M12 -18 q14 0 11 9 q-2 7 -12 5', PAPER, 4) +
      path('M-13 -24 H13 V-4 Q12 0 6 0 H-6 Q-12 0 -13 -4Z', RED, INK) +
      line('M-5 -34 q-6 -7 0 -14 t0 -14 M6 -34 q-6 -7 0 -14', PAPER, 3.5, 'opacity=".7"'),
  );

const BEAM_SEATS: Readonly<Record<number, readonly number[]>> = { 1: [214], 2: [156, 290], 3: [216, 108, 324] };

export const nightShift: DrawFront = (scene) => {
  const inks = choose(scene.seed, NIGHT);
  const seats = BEAM_SEATS[scene.crew.length] ?? [];
  const scale = seats.length > 2 ? 0.84 : 0.94;
  const poses: readonly Partial<Spot>[] = [{ pose: 'cheer' }, { pose: 'work' }, { pose: 'stand', tilt: -5 }];
  return (
    sky(inks.sky) +
    stars(scene.seed, 54, 230) +
    sleepyMoon(390, 132) +
    towers(scene.seed, mix(inks.land, inks.sky[1] ?? DARK, 0.5), 262, 130) +
    towers(scene.seed + 3, inks.land, 312, 66) +
    line('M60 232 L220 84 L388 232', GREY, 3.5) +
    troupe(
      scene,
      seats.map((x, i) => ({ x, y: 228 + 36 * scale, scale, ...poses[i] })),
    ) +
    box(22, 228, 420, 36, ORANGE, 3, INK) +
    box(22, 228, 420, 9, mix(ORANGE, PAPER, 0.35), 3) +
    line(
      'M44 250 L72 240 L100 256 L128 240 L156 256 L184 240 L212 256 L240 240 L268 256 L296 240 L324 256 L352 240 L380 256 L408 240 L426 250',
      mix(ORANGE, DARK, 0.35),
      4,
    ) +
    seats.map((x) => danglingLegs(x, 242, scale)).join('') +
    mug(seats.length > 2 ? 400 : 390, 227) +
    duck(seats.length > 1 ? 48 : 92, 228, 0.34) +
    heading(236, 58, 'THE NIGHT SHIFT', { size: 52, fill: inks.title, edge: inks.edge })
  );
};

const RAIL: readonly [Inks, ...Inks[]] = [
  { sky: ['#ef7a52', '#ffb870', '#ffe7a8'], land: '#2c5d7a', title: PAPER, edge: '#7d2c22' },
  { sky: ['#3a9fc4', '#9ed8dc', '#fdf1c9'], land: '#b8403f', title: '#fff3c4', edge: '#1c4560' },
  { sky: ['#5f4aa0', '#c276b0', '#ffc9a0'], land: '#1f7a66', title: '#ffe9a8', edge: '#33225f' },
  { sky: ['#e0a02f', '#f7cf70', '#fff4cf'], land: '#4a3f8c', title: PAPER, edge: '#7a4a0c' },
];

const engine = (colour: string): Art => {
  const light = mix(colour, PAPER, 0.3);
  return (
    path('M-330 -16 V-118 H64 Q150 -112 176 -34 Q178 -14 160 -12 H-330Z', colour, INK) +
    path('M-330 -52 H168 Q176 -40 176 -30 H-330Z', GOLD) +
    path('M64 -118 Q150 -112 172 -48 H110 Q104 -96 64 -118Z', light, INK) +
    path('M84 -106 Q134 -98 150 -64 H116 Q112 -90 84 -106Z', '#26364e', INK) +
    line('M-330 -24 H166', PAPER, 4) +
    path('M110 -12 H182 L198 10 H104Z', GREY, INK) +
    circle(165, -34, 10, '#fff3b0', INK) +
    [-292, -236, -150, -94, 10, 66].map((x) => circle(x, 2, 17, DARK) + circle(x, 2, 8, GREY)).join('')
  );
};

export const express: DrawFront = (scene) => {
  const inks = choose(scene.seed, RAIL);
  const porthole = (x: number, i: number): Art =>
    scene.crew[i] === undefined ? box(x - 34, 142, 68, 46, WARM, 10, INK) : box(x - 43, 126, 86, 66, WARM, 12, INK);
  const far = mix(inks.land, inks.sky[1] ?? PAPER, 0.55);
  const spots: readonly Spot[] = [
    { x: 232, y: 246, scale: 0.84, pose: 'cheer' },
    { x: 138, y: 246, scale: 0.8, pose: 'cheer', flip: true },
    { x: 48, y: 246, scale: 0.8 },
  ];
  return (
    sky(inks.sky) +
    circle(372, 150, 50, '#fff6d6') +
    rays(372, 150, PAPER, 0.3) +
    path('M0 226 L70 150 L128 204 L214 126 L300 216 L380 176 L480 232 V330 H0Z', far) +
    path('M214 126 L194 146 L208 148 L218 160 L240 153Z', PAPER) +
    cloud(206, 102, 0.7, PAPER) +
    cloud(96, 124, 0.9, PAPER) +
    path('M0 246 Q240 224 480 250 V330 H0Z', mix('#7fae6b', inks.land, 0.25)) +
    path('M0 284 H480 V330 H0Z', '#6b4f3c') +
    line('M0 288 H480', GREY, 7) +
    Array.from({ length: 14 }, (_, i) => box(i * 36 - 6, 293, 20, 8, '#4b3628', 2)).join('') +
    place(266, 268, 1, engine(inks.land)) +
    spots.map((spot, i) => porthole(spot.x, i)).join('') +
    troupe(scene, spots) +
    path('M0 190 H296 V252 H0Z', inks.land) +
    path('M0 216 H296 V238 H0Z', GOLD) +
    line('M0 190 H296 M0 252 H296', DARK, 4) +
    line('M0 244 H296', PAPER, 4) +
    line('M0 102 H74 M14 120 H52 M330 262 h44 M0 276 H120 M160 276 H206', PAPER, 5, 'opacity=".8"') +
    duck(464, 288, 0.4, true) +
    heading(240, 60, 'SAME-DAY EXPRESS', { size: 47, fill: inks.title, edge: inks.edge, tilt: -2 })
  );
};
