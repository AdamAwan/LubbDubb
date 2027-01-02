import { memo, type JSX } from 'react';
import type { Art } from './art/types.js';

// → docs/spec/robot-town.md#the-drawings

const drawn = new Map<string, unknown>();
const KEEP = 600;

/** What `make` drew for this key, drawn once. */
export function once<T>(key: string, make: () => T): T {
  const had = drawn.get(key) as T | undefined;
  if (had !== undefined) return had;
  if (drawn.size > KEEP) drawn.clear();
  const made = make();
  drawn.set(key, made);
  return made;
}

/** Art with its own (0, 0) on a point of the drawing around it. It takes `Art` and nothing else: a title is React text. */
export const Drawn = memo(function Drawn({
  art,
  x = 0,
  y = 0,
  scale = 1,
}: {
  art: Art;
  x?: number;
  y?: number;
  scale?: number;
}): JSX.Element {
  return (
    <g
      className="town-drawn"
      transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale})`}
      dangerouslySetInnerHTML={{ __html: art }}
    />
  );
});
