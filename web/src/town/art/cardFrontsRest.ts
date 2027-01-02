import {
  choose,
  cloud,
  confetti,
  duck,
  heading,
  lettering,
  rays,
  robotAt,
  scoreboard,
  shade,
  sky,
  troupe,
} from './cardScenes.js';
import type { DrawFront, Inks, Scene, Spot } from './cardScenes.js';
import { BLUE, BRIGHT, BROWN, DARK, GOLD, GREEN, GREY, INK, PAPER, RED, WARM } from './rig.js';
import { box, circle, curve, ellipse, line, mix, noise, path, place, rotate } from './rig.js';
import type { Art } from './types.js';

// → docs/spec/robot-town.md#postcards

const DESERT: readonly [Inks, ...Inks[]] = [
  { sky: ['#3f7fb0', '#f3b58a', '#ffe3a8'], land: '#e0985a', title: PAPER, edge: '#7a3a22' },
  { sky: ['#5a2a6e', '#d9607e', '#ffb870'], land: '#b5565a', title: '#ffe9a8', edge: '#3c1a4c' },
  { sky: ['#1f8a8a', '#a8d9b8', '#fdf0b6'], land: '#d9b45f', title: PAPER, edge: '#17504f' },
  { sky: ['#e8633f', '#ff9f5a', '#ffe08a'], land: '#96503f', title: '#fff1cf', edge: '#5c1f18' },
];

const cactus = (x: number, y: number, scale: number): Art =>
  place(
    x,
    y,
    scale,
    line('M0 0 V-74 M0 -26 H-22 V-50 M0 -36 H22 V-62', DARK, 21) +
      line('M0 0 V-74 M0 -26 H-22 V-50 M0 -36 H22 V-62', '#4f9f6c', 15) +
      line('M-3 -8 V-70', '#7fc793', 3) +
      circle(0, -84, 6, '#ff9fb5', INK),
  );

const snail = (shell: string): Art => {
  const dark = mix(shell, DARK, 0.3);
  return (
    path(
      'M-132 0 Q-118 -18 -84 -26 H70 Q104 -30 106 -76 Q108 -104 134 -104 Q162 -102 160 -72 Q156 -6 112 0Z',
      '#f0cf8f',
      INK,
    ) +
    path('M-110 -5 H116 Q140 -14 148 -48 Q150 -2 112 0 H-132Z', '#d9ac66') +
    line('M126 -104 L116 -136 M146 -102 L158 -134', '#d9ac66', 8) +
    circle(115, -140, 11, PAPER, INK) +
    circle(160, -138, 11, PAPER, INK) +
    circle(118, -139, 5, DARK) +
    circle(163, -137, 5, DARK) +
    line('M134 -66 q10 8 20 -2', DARK, 4) +
    ellipse(128, -74, 7, 5, '#f7a58c') +
    circle(-16, -72, 64, shell, INK) +
    line('M-16 -72 q0 -14 14 -12 q20 6 14 28 q-10 26 -38 20 q-34 -12 -26 -48 q14 -36 54 -28 q38 14 34 52', dark, 9)
  );
};

/** Everything they packed. */
const luggage = (x: number, y: number): Art =>
  place(
    x,
    y,
    1,
    box(-34, -30, 64, 32, BROWN, 5, INK) +
      line('M-18 -30 V2 M14 -30 V2', '#6b4a30', 5) +
      box(-26, -56, 48, 26, RED, 5, INK) +
      line('M-8 -56 q6 -10 14 0', DARK, 4) +
      box(-18, -74, 34, 18, BLUE, 4, INK) +
      line('M-30 -62 L26 -84', DARK, 9) +
      line('M-30 -62 L26 -84', GREEN, 5),
  );

export const longHaul: DrawFront = (scene) => {
  const inks = choose(scene.seed, DESERT);
  const sun = inks.sky[2] ?? PAPER;
  return (
    sky(inks.sky) +
    rays(92, 176, sun, 0.35) +
    circle(92, 176, 44, '#fff6d6') +
    path(
      'M0 210 H40 L52 172 H104 L116 210 H300 L312 156 H350 L358 180 H404 L414 210 H480 V330 H0Z',
      mix(inks.land, inks.sky[1] ?? PAPER, 0.45),
    ) +
    path('M0 210 Q240 196 480 212 V330 H0Z', inks.land) +
    path('M196 205 Q330 214 236 236 T470 330 H150 Q130 258 176 232 Q250 214 182 206Z', mix(inks.land, DARK, 0.28)) +
    line('M192 206 Q296 216 212 236 Q160 262 300 330', '#fff6d6', 3, 'stroke-dasharray="8 10"') +
    cactus(42, 268, 0.9) +
    cactus(454, 236, 0.5) +
    place(
      408,
      264,
      1,
      line('M0 4 V-58', '#6b4a30', 8) +
        path('M-46 -94 H34 L54 -70 L34 -46 H-46Z', PAPER, INK) +
        lettering(-3, -74, 'NEARLY', 18, DARK) +
        lettering(-3, -54, 'THERE', 18, RED),
    ) +
    shade(200, 302, 140) +
    luggage(scene.crew.length > 1 ? 106 : 150, scene.crew.length > 1 ? 252 : 196) +
    robotAt(scene, 1, { x: 164, y: 216, scale: 0.66, flip: true }) +
    robotAt(scene, 0, { x: 222, y: 212, scale: 0.74, pose: 'cheer' }) +
    place(210, 300, 1, snail(choose(Math.floor(scene.seed / 4), ['#c9607e', '#5f8fc7', '#5fae8c', '#9a73c9']))) +
    line('M84 288 h-26 M76 300 h-20', PAPER, 4, 'opacity=".7"') +
    robotAt(scene, 2, { x: 48, y: 304, scale: 0.74, pose: 'walk' }) +
    scoreboard(430, 130, scene.score) +
    heading(240, 58, 'THE LONG HAUL', { size: 53, fill: inks.title, edge: inks.edge, arch: 6 })
  );
};

const LINKS: readonly [Inks, ...Inks[]] = [
  { sky: ['#4bb3cf', '#a9e0dc', '#fdf3c4'], land: '#5fae6b', title: PAPER, edge: '#1d5a44' },
  { sky: ['#ff8f6b', '#ffc08a', '#fff0c0'], land: '#4f9a72', title: '#fff3c4', edge: '#7d3324' },
  { sky: ['#5c6fc7', '#a9b8ee', '#ffe6d5'], land: '#3f9a86', title: '#ffe08a', edge: '#242f6e' },
  { sky: ['#e6ad36', '#ffdb80', '#fff6d6'], land: '#7a9f45', title: PAPER, edge: '#735010' },
];

const CLUB = rotate(
  -34,
  line('M0 14 V-70', DARK, 9) +
    line('M0 14 V-70', GREY, 5) +
    path('M-4 -76 H24 Q28 -62 12 -60 H-4Z', DARK, INK) +
    line('M0 12 V-10', RED, 8),
);

export const holeInOne: DrawFront = (scene) => {
  const inks = choose(scene.seed, LINKS);
  const light = mix(inks.land, '#eaf7a0', 0.4);
  const stripes = [0, 1, 2, 3]
    .map((i) =>
      path(
        `M${String(i * 130 - 40)} 330 L${String(150 + i * 66)} 216 H${String(183 + i * 66)} L${String(i * 130 + 25)} 330Z`,
        light,
        'opacity=".45"',
      ),
    )
    .join('');
  return (
    sky(inks.sky) +
    rays(352, 270, PAPER, 0.3) +
    cloud(74, 120, 0.9, PAPER) +
    cloud(430, 112, 0.7, PAPER) +
    path('M0 224 Q60 186 130 216 T300 204 T480 216 V330 H0Z', mix(inks.land, DARK, 0.25)) +
    [22, 58, 448]
      .map((x, i) => box(x - 4, 188, 8, 36, BROWN) + circle(x, 178, 20 + i * 3, mix(inks.land, DARK, 0.38), INK))
      .join('') +
    path('M0 240 Q240 198 480 236 V330 H0Z', inks.land) +
    stripes +
    ellipse(352, 276, 116, 30, light, `stroke="${mix(inks.land, DARK, 0.2)}" stroke-width="4"`) +
    ellipse(190, 250, 36, 9, '#f5e0a8', `stroke="${mix(inks.land, DARK, 0.3)}" stroke-width="3"`) +
    ellipse(352, 276, 25, 8, DARK) +
    line('M352 276 V108', DARK, 8) +
    line('M352 276 V108', PAPER, 4) +
    path('M356 108 Q386 92 424 112 Q400 124 418 148 Q386 138 356 154Z', RED, INK) +
    line('M372 126 l9 10 l18 -18', PAPER, 7) +
    line('M134 214 Q170 88 270 128 T346 262', PAPER, 5, 'stroke-dasharray="1 12"') +
    circle(349, 264, 10, PAPER, INK) +
    line('M320 250 l-14 -10 M330 238 l-8 -14 M382 250 l14 -10 M374 238 l8 -14', GOLD, 5) +
    shade(100, 306, 46) +
    robotAt(scene, 2, { x: 196, y: 306, scale: 0.72, pose: 'cheer' }) +
    robotAt(scene, 1, { x: 414, y: 306, scale: 0.86, pose: 'cheer' }) +
    (scene.crew.length === 1 ? duck(424, 304, 0.6, true) : '') +
    robotAt(scene, 0, { x: 100, y: 304, scale: 1, pose: 'cheer', flip: true, tilt: -4, holds: CLUB }) +
    confetti(scene.seed, 22, BRIGHT, 220) +
    heading(240, 64, 'HOLE IN ONE!', { size: 62, fill: inks.title, edge: inks.edge, arch: 7 })
  );
};

const SPOTLIT: readonly [Inks, ...Inks[]] = [
  { sky: ['#f2b632', '#ffd76b'], land: '#b5402f', title: PAPER, edge: '#7a1f1f' },
  { sky: ['#4aa7c9', '#8fd6e4'], land: '#1f4f7a', title: '#ffe08a', edge: '#12304f' },
  { sky: ['#e8705f', '#ffa78a'], land: '#5f2150', title: '#fff0b8', edge: '#4a1740' },
  { sky: ['#6fb56f', '#aee39a'], land: '#1f5f52', title: PAPER, edge: '#123f36' },
];

/** What the wall says about a very small robot. */
const heroShadow = (colour: string, cape: string, light: string): Art =>
  path('M-44 -122 L44 -122 Q112 -104 176 -126 Q150 -78 172 -30 Q128 -48 96 -8 Q66 -34 40 -6Z', cape) +
  line('M-28 -34 L-44 34 M28 -34 L44 34', colour, 34) +
  path('M-76 46 H-26 V28 Q-64 24 -76 46Z M76 46 H26 V28 Q64 24 76 46Z', colour) +
  line('M-60 -106 L-104 -62 L-44 -34 M60 -106 L104 -62 L44 -34', colour, 25) +
  path('M-74 -122 Q0 -146 74 -122 L42 -22 H-42Z', colour) +
  box(-18, -140, 36, 20, colour) +
  box(-56, -216, 112, 84, colour, 26) +
  box(-70, -190, 16, 32, colour, 4) +
  box(54, -190, 16, 32, colour, 4) +
  line('M0 -214 V-236', colour, 9) +
  circle(0, -240, 11, colour) +
  line('M-34 -82 H-14 L-5 -102 L8 -58 L16 -82 H34', light, 8);

const ant = (x: number, y: number): Art =>
  place(
    x,
    y,
    1,
    line('M-10 -8 L-16 0 M0 -8 V0 M8 -8 L14 0 M18 -16 L24 -26 M14 -17 L14 -28', PAPER, 3) +
      circle(-12, -10, 7, RED, INK) +
      circle(0, -10, 5.5, RED, INK) +
      circle(14, -14, 8, RED, INK) +
      circle(17, -15, 2.5, DARK),
  );

export const smallMighty: DrawFront = (scene) => {
  const inks = choose(scene.seed, SPOTLIT);
  const [wall = GOLD, glow = PAPER] = inks.sky;
  const shadow = mix(inks.land, DARK, 0.25);
  const spots: readonly Spot[] = [
    { x: 240, y: 296, scale: 0.54, pose: 'cheer' },
    { x: 118, y: 302, scale: 0.5, pose: 'cheer' },
    { x: 362, y: 302, scale: 0.5, pose: 'cheer' },
  ];
  const weight =
    line('M-44 0 H44', DARK, 9) +
    line('M-44 0 H44', GREY, 5) +
    [-1, 1]
      .map((side) => box(side * 50 - 9, -24, 18, 48, DARK, 5) + box(side * 64 - 6, -17, 12, 34, RED, 4, INK))
      .join('');
  return (
    box(0, 0, 480, 320, wall) +
    rays(240, 190, glow, 1, 18) +
    circle(240, 180, 128, mix(glow, PAPER, 0.55)) +
    path('M0 262 H480 V330 H0Z', inks.land) +
    line('M0 262 H480', DARK, 5) +
    place(240, 232, 0.72, heroShadow(shadow, mix(shadow, glow, 0.35), mix(glow, PAPER, 0.55))) +
    ellipse(240, 291, 150, 17, mix(inks.land, PAPER, 0.35)) +
    troupe(scene, spots) +
    place(240, 240, 0.8, weight) +
    circle(212, 243, 4.6, RED) +
    circle(268, 243, 4.6, RED) +
    line('M168 216 l-14 -8 M166 236 h-16 M312 216 l14 -8 M314 236 h16', PAPER, 5) +
    (scene.crew.length < 3 ? place(372, 294, 1.5, ant(0, 0)) : '') +
    place(430, 304, 1.5, ant(0, 0)) +
    duck(44, 302, 0.46) +
    heading(240, 58, 'SMALL BUT MIGHTY', { size: 47, fill: inks.title, edge: inks.edge, arch: 7 })
  );
};

const TOWN: readonly [Inks, ...Inks[]] = [
  { sky: ['#3fa9c9', '#a5dfdc', '#fff0c4'], land: '#2f86a3', title: GOLD, edge: '#8a2f3f' },
  { sky: ['#f2745a', '#ffb37a', '#ffe9b0'], land: '#2f7f96', title: '#ffe08a', edge: '#5a234f' },
  { sky: ['#6a56b8', '#c98fce', '#ffd9c0'], land: '#3f6fb0', title: '#fff0b8', edge: '#35256e' },
  { sky: ['#efb03c', '#ffdc86', '#fff7dc'], land: '#2f9488', title: PAPER, edge: '#a33b25' },
];

const cottage = (x: number, y: number, tall: number, colour: string, seed: number): Art => {
  const roof = BRIGHT[Math.floor(noise(seed) * BRIGHT.length)] ?? RED;
  const rows = Math.max(1, Math.floor(tall / 24));
  const panes = Array.from(
    { length: rows },
    (_, i) => box(-13, -tall + 7 + i * 22, 9, 11, WARM, 2) + box(4, -tall + 7 + i * 22, 9, 11, WARM, 2),
  ).join('');
  return place(
    x,
    y,
    1,
    rotate(
      (noise(seed + 4) - 0.5) * 7,
      box(-20, -tall, 40, tall + 6, colour, 3, INK) +
        path(`M-26 ${String(-tall)} L0 ${String(-tall - 28)} L26 ${String(-tall)}Z`, roof, INK) +
        panes,
    ),
  );
};

const TOWN_NAME = [
  ['R', 48],
  ['O', 91],
  ['B', 134],
  ['O', 177],
  ['T', 217],
  ['T', 276],
  ['O', 317],
  ['W', 370],
  ['N', 426],
] as const;

/** Each letter of the town's name in its own colour, like the big letters on a seaside card. */
const bigLetters = (
  y: number,
  letters: readonly (readonly [string, number])[],
  size: number,
  edge: string,
  seed: number,
): Art =>
  letters
    .map(([letter, x], i) =>
      heading(x, y + (i % 2 === 0 ? 0 : 5), letter, {
        size,
        edge,
        fill: i % 2 === 0 ? PAPER : (BRIGHT[(i + seed) % BRIGHT.length] ?? GOLD),
        tilt: i % 2 === 0 ? -5 : 5,
      }),
    )
    .join('');

export const greetings: DrawFront = (scene) => {
  const inks = choose(scene.seed, TOWN);
  const walls = ['#e7c27d', '#8fb8d9', '#e59a8a', '#a3cf9a', '#cbb0e0', '#f0e2c0'];
  const homes = [24, 46, 34, 62, 40, 54, 30]
    .map((tall, i) =>
      cottage(
        108 + i * 45,
        240 - Math.sin(((i + 0.5) / 7) * Math.PI) * 15,
        tall,
        walls[(i + scene.seed) % walls.length] ?? WARM,
        scene.seed + i * 3,
      ),
    )
    .join('');
  return (
    sky(inks.sky) +
    rays(240, 226, PAPER, 0.35, 18) +
    path('M0 246 H480 V330 H0Z', inks.land) +
    line('M20 262 h40 M410 260 h44 M30 284 h26 M440 282 h30', PAPER, 4, 'opacity=".6"') +
    path(
      curve(
        [
          [56, 262],
          [110, 234],
          [240, 218],
          [370, 234],
          [426, 262],
          [380, 296],
          [240, 312],
          [100, 296],
        ],
        true,
      ),
      '#f2d49b',
      INK,
    ) +
    path(
      curve(
        [
          [74, 256],
          [120, 234],
          [240, 222],
          [360, 234],
          [408, 256],
          [350, 280],
          [240, 290],
          [124, 280],
        ],
        true,
      ),
      '#7fbf7a',
    ) +
    homes +
    troupe(scene, [
      { x: 240, y: 308, scale: 0.72, pose: 'cheer' },
      { x: 152, y: 304, scale: 0.66, pose: 'cheer', flip: true },
      { x: 328, y: 304, scale: 0.66, pose: 'cheer' },
    ]) +
    duck(50, 296, 0.44) +
    place(
      430,
      294,
      1,
      path('M-28 -6 H30 L20 10 H-18Z', RED, INK) +
        line('M0 -6 V-50', BROWN, 5) +
        path('M4 -48 L30 -12 H4Z M-4 -42 L-22 -12 H-4Z', PAPER, INK),
    ) +
    `<text x="40" y="58" transform="rotate(-5 40 58)" font-family="'Town Hand', cursive" font-size="40" font-weight="700" fill="${PAPER}" stroke="${inks.edge}" stroke-width="8" stroke-linejoin="round" paint-order="stroke">Greetings from</text>` +
    bigLetters(122, TOWN_NAME, 64, inks.edge, scene.seed)
  );
};

const CAVE: readonly [Inks, ...Inks[]] = [
  { sky: ['#16303a', '#27545a'], land: '#0c161d', title: GREEN, edge: '#07141a' },
  { sky: ['#33204a', '#5f3d7a'], land: '#170d26', title: GOLD, edge: '#170d26' },
  { sky: ['#402018', '#8a4a2e'], land: '#1d0d0a', title: '#ffd98a', edge: '#1d0d0a' },
  { sky: ['#1d2c55', '#3f5d9c'], land: '#0b1226', title: '#ff9f8a', edge: '#0b1226' },
];

const bug = (colour: string): Art => {
  const dark = mix(colour, DARK, 0.35);
  return (
    line('M-52 20 L-86 30 L-94 48 M-44 44 L-70 64 L-74 82 M52 20 L86 30 L94 48 M44 44 L70 64 L74 82', '#2c1a33', 9) +
    line('M-50 -6 L-84 -22 L-82 -58 M50 -6 L84 -22 L82 -58', '#2c1a33', 9) +
    circle(-82, -60, 9, '#2c1a33') +
    circle(82, -60, 9, '#2c1a33') +
    line('M-16 -52 Q-26 -86 -46 -84 M16 -52 Q26 -86 46 -84', '#2c1a33', 7) +
    circle(-47, -84, 6, RED) +
    circle(47, -84, 6, RED) +
    ellipse(0, 16, 62, 58, colour, INK) +
    line('M0 -20 V73', dark, 5) +
    circle(-31, 22, 11, dark) +
    circle(31, 22, 11, dark) +
    circle(-20, 52, 8, dark) +
    circle(22, 52, 8, dark) +
    path('M-48 -16 Q0 -88 48 -16 Q0 -4 -48 -16Z', '#2c1a33', INK) +
    circle(-19, -38, 17, PAPER, INK) +
    circle(19, -38, 17, PAPER, INK) +
    circle(-24, -36, 7, DARK) +
    circle(14, -36, 7, DARK) +
    ellipse(-2, -16, 6, 5, RED)
  );
};

const net = (): Art =>
  place(
    0,
    0,
    1.45,
    rotate(
      14,
      line('M0 30 V-40', DARK, 11) +
        line('M0 30 V-40', BROWN, 7) +
        path('M-27 -66 Q-30 -20 6 -14 Q32 -24 27 -66Z', PAPER, `fill-opacity=".4" stroke="${PAPER}" stroke-width="3"`) +
        ellipse(0, -66, 28, 11, 'none', `stroke="${GREY}" stroke-width="6"`),
    ),
  );

const cavern = (scene: Scene, inks: Inks): Art => {
  const glint = Array.from({ length: 12 }, (_, i) => {
    const [x, y] = [14 + noise(scene.seed + i) * 450, 96 + noise(scene.seed + i + 31) * 120];
    return circle(x - 5, y, 2.6, GOLD) + circle(x + 5, y, 2.6, GOLD);
  }).join('');
  return (
    sky(inks.sky, 0) +
    glint +
    path(
      'M0 0 H480 V104 L452 142 L426 84 L384 122 L340 78 L290 104 L236 76 L190 112 L146 78 L104 130 L70 84 L36 148 L0 96Z',
      inks.land,
    ) +
    path('M0 330 V268 L40 236 L76 264 Q220 282 360 266 L410 240 L452 262 L480 250 V330Z', inks.land)
  );
};

export const foundBug: DrawFront = (scene) => {
  const inks = choose(scene.seed, CAVE);
  const colour = choose(Math.floor(scene.seed / 4), ['#b06ac0', '#e8705f', '#5fae7c', '#e0a53f']);
  const torch = rotate(-8, box(-14, -7, 36, 14, '#4a5162', 4, INK) + path('M20 -7 L36 -14 V16 L20 7Z', GOLD, INK));
  const lead =
    scene.crew[0]?.trade === 'investigator'
      ? robotAt(scene, 0, { x: 84, y: 302, scale: 1.02 })
      : robotAt(scene, 0, { x: 94, y: 302, scale: 0.98, pose: 'cheer', flip: true }) +
        place(146, 206, 1, torch) +
        circle(146, 206, 8.5, RED);
  return (
    cavern(scene, inks) +
    path('M170 196 L490 76 V300 L170 224Z', '#fff3b0', 'opacity=".3"') +
    path('M170 202 L490 116 V276 L170 218Z', '#fff3b0', 'opacity=".28"') +
    ellipse(346, 286, 96, 13, '#fff3b0', 'opacity=".5"') +
    place(346, 200, 1.02, bug(colour)) +
    robotAt(scene, 2, { x: 448, y: 300, scale: 0.6, flip: true }) +
    robotAt(scene, 1, { x: 214, y: 304, scale: 0.64, pose: 'cheer', flip: true, holds: net() }) +
    lead +
    heading(240, 56, 'FOUND THE BUG!', { size: 54, fill: inks.title, edge: inks.edge, tilt: -1.5 })
  );
};
