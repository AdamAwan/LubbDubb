import { useContext, useEffect, useState, type CSSProperties, type JSX } from 'react';
import type { LineGoal } from '../view/goalLine.js';
import { builtOf, type Move } from '../view/lineNews.js';
import type { RobotJob } from '../view/robots.js';
import { LineNewsContext } from './lineNewsContext.js';
import { BlockCarrier } from './goalLineFigures.js';
import { Mascot } from './goalLineMascot.js';

// → docs/spec/needs-you.md#what-moved

/** The agent a robot took over from, which hands it a sheet and goes. */
export function HandsOver({ move, left, y }: { move: Move; left: string; y: number }): JSX.Element | null {
  if (move.over === null) return null;
  const job: RobotJob | null = move.over.job;
  return (
    <span className="cn-gl-before" style={{ left, top: y }} aria-hidden="true">
      <span className="cn-gl-before-bot">
        <Mascot job={job} mood={null} />
      </span>
      <svg className="cn-gl-passed" width="14" height="17" viewBox="0 0 14 17">
        <rect className="cn-gl-passed-sheet" x="0.5" y="0.5" width="13" height="16" rx="1.5" />
        <path className="cn-gl-passed-ink" d="M3 5h8M3 8.5h8M3 12h5" />
      </svg>
    </span>
  );
}

const HIGH = 3;

/** A goal's parts as blocks, built up from the bottom, one filled for each that is merged. */
export function Tower({
  built,
  fresh = 0,
  size,
}: {
  built: { merged: number; of: number };
  fresh?: number;
  size: number;
}): JSX.Element {
  const wide = Math.ceil(built.of / HIGH);
  const high = Math.min(HIGH, Math.ceil(built.of / wide));
  const step = size + 1.5;
  return (
    <svg className="cn-gl-tower" aria-hidden="true" width={wide * step} height={high * step}>
      {Array.from({ length: built.of }, (_, i) => {
        const merged = i < built.merged;
        const late = merged && i >= built.merged - fresh;
        return (
          <rect
            key={i}
            className={merged ? (late ? 'cn-gl-brick cn-gl-brick-new' : 'cn-gl-brick') : 'cn-gl-brick-due'}
            x={(i % wide) * step + 0.75}
            y={(high - 1 - Math.floor(i / wide)) * step + 0.75}
            width={size}
            height={size}
            rx={size / 5}
          />
        );
      })}
    </svg>
  );
}

/** What is merged so far, in the gap between a goal's fork and its rejoin. */
export function Merged({ goal, left, y }: { goal: LineGoal; left: string; y: number }): JSX.Element | null {
  const { carried } = useContext(LineNewsContext);
  const built = builtOf(goal);
  if (built === null) return null;
  return (
    <span className="cn-gl-merged" style={{ left, top: y }}>
      {built.merged} of {built.of} merged
      <Tower built={built} fresh={goal.parts.filter((part) => carried.has(part.key)).length} size={8} />
    </span>
  );
}

/** A part merged since the last look: its robot carries its block along its branch to the tower. */
export function Carrier({ part, ...ends }: { part: string } & CarrierEnds): JSX.Element | null {
  const { carried } = useContext(LineNewsContext);
  if (!carried.has(part)) return null;
  const style = {
    '--cn-gl-from': ends.from,
    '--cn-gl-to': ends.to,
    '--cn-gl-low': `${String(ends.y)}px`,
    '--cn-gl-high': `${String(ends.top)}px`,
  } as CSSProperties;
  return (
    <span className="cn-gl-carrier" style={style} aria-hidden="true">
      <BlockCarrier />
    </span>
  );
}

interface CarrierEnds {
  from: string;
  to: string;
  y: number;
  top: number;
}

const THANKS_MS = 3200;

/** Whether a robot is thanking the operator, which waits until the line is in view again. */
export function useThanks(answered: boolean): boolean {
  const { looking } = useContext(LineNewsContext);
  const [done, setDone] = useState(false);
  const on = answered && looking && !done;
  useEffect(() => {
    if (!answered) setDone(false);
    if (!on) return;
    const timer = setTimeout(() => setDone(true), THANKS_MS);
    return () => clearTimeout(timer);
  }, [answered, on]);
  return on;
}
