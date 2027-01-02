import { useEffect, useLayoutEffect, useState, type CSSProperties, type JSX, type RefObject } from 'react';
import type { Camera } from './camera.js';
import { Drawn } from './Drawn.js';
import type { Spot } from './layout.js';

// → docs/spec/robot-town.md#motion

/** One who can move, where it stands in the town. */
export interface Actor {
  key: string;
  spot: Spot;
  art: string;
  act: 'stroll' | 'stand';
}

const TURN_MS = 6000;
const BOX = { left: -120, top: -290, width: 240, height: 300 };
const STEP = 34;

/** Who moves this turn: `many` of them, from different parts of the list each time. */
export function actingOn(turn: number, actors: readonly Actor[], many: number): Actor[] {
  const count = Math.min(many, actors.length);
  const apart = Math.floor(actors.length / Math.max(1, count));
  return Array.from({ length: count }, (_, i) => actors[(turn * 3 + i * apart) % actors.length]).filter(
    (actor) => actor !== undefined,
  );
}

const REDUCED = '(prefers-reduced-motion: reduce)';

/** Whether anything may move: in view, in a tab being looked at, by someone who has not asked for stillness. */
function useMayMove(inView: boolean): boolean {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    const reduced = window.matchMedia(REDUCED);
    const read = (): void => setAllowed(!reduced.matches && !document.hidden);
    read();
    reduced.addEventListener('change', read);
    document.addEventListener('visibilitychange', read);
    return () => {
      reduced.removeEventListener('change', read);
      document.removeEventListener('visibilitychange', read);
    };
  }, []);
  return inView && allowed;
}

/** A few robots at a time, each on a small layer of its own over the still drawing, which hides its own copy of them. */
export function Lively({
  actors,
  many,
  camera,
  inView,
  world,
}: {
  actors: readonly Actor[];
  many: number;
  camera: Camera;
  inView: boolean;
  world: RefObject<HTMLElement | null>;
}): JSX.Element | null {
  const moves = useMayMove(inView);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!moves) return;
    const timer = setInterval(() => setTurn((was) => was + 1), TURN_MS);
    return () => clearInterval(timer);
  }, [moves]);
  const acting = moves ? actingOn(turn, actors, many) : [];
  const names = acting.map((actor) => actor.key).join(' ');
  useLayoutEffect(() => {
    const copies = names
      .split(' ')
      .flatMap((name) => [
        ...(world.current?.querySelectorAll<SVGElement>(`[data-stands="${CSS.escape(name)}"]`) ?? []),
      ]);
    for (const copy of copies) copy.style.opacity = '0';
    return () => {
      for (const copy of copies) copy.style.opacity = '';
    };
  }, [names, world]);
  if (acting.length === 0) return null;
  return (
    <div className="town-lively" aria-hidden="true">
      {acting.map(({ key, spot, art, act }) => {
        const scale = spot.scale * camera.scale;
        const style = {
          left: camera.x + spot.x * camera.scale + BOX.left * scale,
          top: camera.y + spot.y * camera.scale + BOX.top * scale,
          width: BOX.width * scale,
          height: BOX.height * scale,
          '--town-step': `${(STEP * scale).toFixed(1)}px`,
        } as CSSProperties;
        const box = `${BOX.left} ${BOX.top} ${BOX.width} ${BOX.height}`;
        return (
          <div key={`${key} ${turn}`} className={`town-actor town-actor-${act} tw-still`} style={style}>
            {['town-pose', 'town-pose town-pose-other'].map((pose) => (
              <svg key={pose} className={pose} viewBox={box}>
                <Drawn art={art} />
              </svg>
            ))}
          </div>
        );
      })}
    </div>
  );
}
