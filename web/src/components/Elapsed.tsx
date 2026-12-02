import type { JSX } from 'react';
import { useNow } from '../hooks.js';
import { elapsed, timeLeft, untilTime } from './util.js';

// → docs/spec/17-cockpit.md#the-clock

export function Elapsed({ from, to }: { from: string; to: string | null }): JSX.Element {
  return to === null ? <Running from={from} /> : <>{elapsed(from, to)}</>;
}

function Running({ from }: { from: string }): JSX.Element {
  const now = useNow(1000);
  return <>{elapsed(from, null, now)}</>;
}

export function TimeLeft({ at }: { at: string }): JSX.Element {
  const now = useNow(1000);
  return <>{timeLeft(at, now)}</>;
}

export function UntilTime({ at }: { at: string }): JSX.Element {
  const now = useNow(1000);
  return <>{untilTime(at, now)}</>;
}
