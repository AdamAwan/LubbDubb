import type { JSX } from 'react';
import { useNow } from '../hooks.js';
import { elapsed } from './util.js';

// → docs/spec/17-cockpit.md#the-clock

/** A running span drawn as `m:ss`; only this leaf ticks each second, never the view above it. */
export function Elapsed({ from, to }: { from: string; to: string | null }): JSX.Element {
  return to === null ? <Running from={from} /> : <>{elapsed(from, to)}</>;
}

function Running({ from }: { from: string }): JSX.Element {
  const now = useNow(1000);
  return <>{elapsed(from, null, now)}</>;
}
