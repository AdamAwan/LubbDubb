import { robotsBody } from './buildingRobots.js';
import { type Body, isPlanned, wallsBody } from './buildingWalls.js';
import { DARK, GOLD, GREY, INK, ORANGE, PAPER, box, line, path, place, rotate } from './rig.js';
import { roofArt, roofHeight } from './roofs.js';
import type { Art, BuildingLook, Standing } from './types.js';
import type { RoofId } from '../../types.js';

// → docs/spec/robot-town.md#the-drawings

const JIB = 58;

/** What hangs from the arm has its own (0, 0) where its rope leaves it, which is `at`. */
interface Crane {
  load: Art;
  at: readonly [number, number];
  mast: Art;
  /** The building without its crane. */
  rest: Art;
}

const crane = (body: Body): Omit<Crane, 'rest'> => {
  const { free, half, y, builtY, x } = body;
  const mast = half + 24;
  const jib = y - JIB;
  const rungs = Math.max(2, Math.round(-jib / 22));
  const lattice = Array.from({ length: rungs }, (_, i) => {
    const [low, high] = [(jib * i) / rungs, (jib * (i + 1)) / rungs];
    return `M${mast - 7} ${low} L${mast + 7} ${high}`;
  }).join(' ');
  const frame = `M${mast - 7} 0 V${jib} M${mast + 7} 0 V${jib} M${mast + 32} ${jib} H${-half * 0.5} M${mast} ${jib - 26} L${-half * 0.3} ${jib} M${mast} ${jib - 26} L${mast + 30} ${jib} M${mast - 7} ${jib} L${mast} ${jib - 26} L${mast + 7} ${jib}`;
  const low = Math.min(builtY - 16, -44) - jib;
  const load =
    line(`M0 0 V${low - 20}`, GREY, 2.5) +
    line(`M-18 ${low - 18} L0 ${low - 30} L18 ${low - 18}`, GREY, 2.5) +
    box(-22, low - 20, 44, 20, body.colour, 2, INK);
  const mastArt =
    `<g transform="scale(${free} 1)">` +
    line(lattice, GOLD, 3) +
    line(frame, DARK, 8) +
    line(frame, GOLD, 4.5) +
    box(mast + 20, jib + 1, 20, 18, '#4a5162', 2, INK) +
    box(mast - 13, jib + 4, 22, 20, GOLD, 3, INK) +
    box(mast - 9, jib + 8, 11, 9, '#bfe3ff', 1) +
    path(`M${mast - 20} 2 L${mast - 14} -9 H${mast + 14} L${mast + 20} 2Z`, '#4a5162', INK) +
    '</g>';
  return { load, at: [x, jib], mast: mastArt };
};

const fence = (half: number): Art => {
  const panel = (half * 2 + 12) / 3;
  const stripe = panel / 5;
  return [0, 1, 2]
    .map((i) => {
      const x = -half - 6 + i * panel;
      const stripes = [0, 1]
        .map((j) => path(`M${x + stripe * (1 + j * 2)} -28 h${stripe} l-7 14 h${-stripe}Z`, PAPER))
        .join('');
      const posts = `M${x + 8} 0 V-34 M${x + panel - 8} 0 V-34`;
      return (
        line(posts, DARK, 8) +
        line(posts, GREY, 4) +
        box(x + 1, -28, panel - 2, 14, ORANGE, 2) +
        stripes +
        box(x + 1, -28, panel - 2, 14, 'none', 2, INK)
      );
    })
    .join('');
};

const wearing = (body: Body, roof: RoofId): { art: Art; height: number; half: number } => {
  const scale = Math.max(0.74, Math.min(1, body.top / 112));
  const width = Math.max(112, body.top / scale + 2);
  const poles = [-0.36, 0.36].map((at) => `M${body.x + at * body.top} ${body.builtY} V${body.y}`).join(' ');
  return {
    art:
      (body.builtY > body.y + 6 ? line(poles, '#c9a36a', 6) : '') +
      `<g data-roof="${roof}">${place(body.x, body.y + 1, scale, rotate(body.tilt, roofArt(roof, width)))}</g>`,
    height: roofHeight(roof) * scale,
    half: 98 * scale,
  };
};

/** A feature's building: a floor for each goal, and a roof once the feature is finished. */
export const buildingArt = (look: BuildingLook): Standing & { crane?: Crane } => {
  const built = look.floors.filter((floor) => !isPlanned(floor));
  const sorted = { ...look, floors: [...built, ...look.floors.filter(isPlanned)] };
  const body = look.style === 'walls' ? wallsBody(sorted) : robotsBody(sorted);
  const site = built.length ? '' : fence(body.half);
  if (look.roof === null) {
    const { load, at, mast } = crane(body);
    const rest = body.art + site;
    return {
      art: `<g data-crane="">${place(...at, 1, load)}${mast}</g>${rest}`,
      crane: { load, at, mast, rest },
      width: 2 * Math.max(body.reach, body.half + 66),
      height: -body.y + JIB + 30,
    };
  }
  const roof = wearing(body, look.roof);
  return {
    art: body.art + roof.art + site,
    width: 2 * Math.max(body.reach, Math.abs(body.x) + roof.half),
    height: -body.y + roof.height + 6,
  };
};
