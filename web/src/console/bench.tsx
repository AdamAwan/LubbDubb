import { useEffect, useState, type JSX } from 'react';
import { OffToWork, Sitter } from './goalLineFigures.js';

// → docs/spec/needs-you.md#the-bench

const SEATS = 8;
const LEAVING = 3;
const LEAVE_MS = 1700;

/** How many have just been given work, until they have run off. */
function useLeaving(free: number, paused: boolean): number {
  const [last, setLast] = useState({ free, paused, leaving: 0 });
  if (last.free !== free || last.paused !== paused) {
    const left = paused || last.paused ? 0 : Math.max(0, last.free - free);
    setLast({ free, paused, leaving: Math.min(left, LEAVING) });
  }
  const { leaving } = last;
  useEffect(() => {
    if (leaving === 0) return;
    const timer = setTimeout(() => setLast((was) => ({ ...was, leaving: 0 })), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving, free]);
  return leaving;
}

/** The agents the cap allows and no work has called for, sat on a bench; asleep while the fleet is paused. */
export function Bench({ out, cap, paused }: { out: number; cap: number; paused: boolean }): JSX.Element | null {
  const free = Math.max(0, cap - out);
  const leaving = useLeaving(free, paused);
  if (cap === 0) return null;
  const sat = Math.min(free, SEATS);
  const said = paused
    ? 'Paused: nobody is sent out'
    : free === 0
      ? 'Bench empty: everyone is out'
      : `${String(free)} free on the bench`;
  return (
    <div className="cn-bench">
      <span className="cn-bench-seats" aria-hidden="true">
        {Array.from({ length: sat }, (_, seat) => (
          <span key={seat} className="cn-bench-seat">
            <Sitter seat={seat} asleep={paused} />
          </span>
        ))}
        {Array.from({ length: leaving }, (_, i) => (
          <span key={`off-${String(i)}`} className="cn-bench-seat cn-bench-off">
            <OffToWork />
          </span>
        ))}
        {free === 0 && leaving === 0 && <span className="cn-bench-seat" />}
      </span>
      <span className="cn-bench-said">
        {said}
        {!paused && free > SEATS && <em>{free - SEATS} more than it seats</em>}
      </span>
    </div>
  );
}
