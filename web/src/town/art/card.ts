import type { CardFront } from '../../types.js';
import { allParts, fullSpeed, match, noQuestions, wishDry } from './cardFronts.js';
import { express, ghost, grandOpening, nightShift, twentyQuestions } from './cardFrontsMore.js';
import { foundBug, greetings, holeInOne, longHaul, smallMighty } from './cardFrontsRest.js';
import { TALL, WIDE } from './cardScenes.js';
import type { DrawFront } from './cardScenes.js';
import { DARK, line, path } from './rig.js';
import type { Art, Dressed } from './types.js';

// → docs/spec/robot-town.md#postcards

const FRONTS: Readonly<Record<CardFront, DrawFront>> = {
  'grand-opening': grandOpening,
  'found-bug': foundBug,
  match,
  ghost,
  'wish-dry': wishDry,
  'twenty-questions': twentyQuestions,
  'full-speed': fullSpeed,
  'all-parts': allParts,
  'night-shift': nightShift,
  express,
  'long-haul': longHaul,
  'hole-in-one': holeInOne,
  'no-questions': noQuestions,
  'small-mighty': smallMighty,
  greetings,
};

const BORDER = 13;

const FRAME = path(
  `M6 0 H474 Q480 0 480 6 V314 Q480 320 474 320 H6 Q0 320 0 314 V6 Q0 0 6 0Z M17 ${String(BORDER)} Q${String(BORDER)} ${String(BORDER)} ${String(BORDER)} 17 V303 Q${String(BORDER)} 307 17 307 H463 Q467 307 467 303 V17 Q467 ${String(BORDER)} 463 ${String(BORDER)}Z`,
  '#fdf8ea',
  'fill-rule="evenodd"',
);

/** The printer's dots, as dotted lines: a pattern would need an id, and a board shows 14 cards. */
const DOTS = line(
  Array.from({ length: 54 }, (_, i) => `M${i % 2 === 0 ? '0' : '3'} ${String(i * 6)}H${String(WIDE)}`).join(''),
  DARK,
  2,
  'stroke-dasharray="0 6" opacity=".09"',
);

const cleanScore = (score: string | null): string | null => {
  const trimmed = score?.trim() ?? '';
  return /^[0-9][0-9 –]{0,8}$/.test(trimmed) ? trimmed : null;
};

/** 480 by 320 from the top left, its white border included. */
export function cardFrontArt(front: CardFront, opts: { crew: Dressed[]; score: string | null; seed: number }): Art {
  const scene = { crew: opts.crew.slice(0, 3), score: cleanScore(opts.score), seed: opts.seed };
  return (
    `<svg x="6" y="4" width="468" height="312" viewBox="0 0 ${String(WIDE)} ${String(TALL)}" overflow="hidden">` +
    `${FRONTS[front](scene)}${DOTS}</svg>${FRAME}`
  );
}
