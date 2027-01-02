import type { Art } from '../art/types.js';

// → docs/spec/robot-town.md#the-lively-town

/** A drawing, and the styles that pose it for each frame. One with no frames never changes. */
export interface Sprite {
  key: string;
  art: Art;
  frames: readonly string[];
  /** Room round it for what its frames move. */
  pad: number;
}

const TURN = Math.PI * 2;
const EYES = '.tw-blink{transform:scaleY(.1)}';

const frames = (count: number, pose: (turn: number, i: number) => string): string[] =>
  Array.from({ length: count }, (_, i) => pose((i / count) * TURN, i));

const turned = (name: string, degrees: number): string => `.${name}{transform:rotate(${degrees.toFixed(1)}deg)}`;
const lifted = (by: number): string => `.tw-bob{transform:translateY(${by.toFixed(1)}px)}`;

const LOOP = frames(
  12,
  (turn, i) =>
    turned('tw-sway', Math.sin(turn) * 9) +
    turned('tw-wave', Math.sin(turn) * 12) +
    turned('tw-spin', i * 30) +
    lifted(-Math.sin(turn) * 3) +
    (i === 5 ? EYES : ''),
);
const WALK = frames(8, (turn) => turned('tw-walk-l', Math.sin(turn) * 24) + turned('tw-walk-r', -Math.sin(turn) * 24));
const WORK = frames(8, (turn) => turned('tw-wave', Math.sin(turn) * 16) + lifted(-Math.sin(turn) * 4));

const still = (art: Art): Sprite => ({ key: art, art, frames: [], pad: 5 });

/** Goes round on its own where the drawing has anything in it that moves. */
export const looping = (art: Art): Sprite =>
  /class="tw-/.test(art) ? { key: `loop ${art}`, art, frames: LOOP, pad: 16 } : still(art);

export const walking = (art: Art): Sprite => ({ key: `walk ${art}`, art, frames: WALK, pad: 14 });
export const working = (art: Art): Sprite => ({ key: `work ${art}`, art, frames: WORK, pad: 18 });
/** Its second frame has its eyes shut. */
export const standing = (art: Art): Sprite => ({ key: `stand ${art}`, art, frames: ['', EYES], pad: 5 });
export { still };
