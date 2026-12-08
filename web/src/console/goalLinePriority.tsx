import type { JSX } from 'react';

// → docs/spec/11-needs-you.md#priority-goals

/** A priority goal's class, or nothing for any other. */
export const gold = (priority: boolean | undefined, name: string): string | false => priority === true && name;

/** The pulsing gold halo along a priority goal's track. */
export function Halo({ on, d }: { on: boolean; d: string }): JSX.Element | null {
  return on ? <path className="cn-gl-express-halo" d={d} /> : null;
}

/** The ★ beside a priority goal's name. */
export function Star({ on }: { on: boolean }): JSX.Element | null {
  if (!on) return null;
  return (
    <em className="cn-gl-priority" title="Marked a priority — the queue takes its work first">
      ★
    </em>
  );
}

/** A priority goal's clear road: chevrons streaming from its train toward Watch. */
export function Express({ on, from, to, y }: { on: boolean; from: number; to: number; y: number }): JSX.Element | null {
  if (!on || from >= to) return null;
  return (
    <i
      className="cn-gl-express"
      aria-hidden="true"
      style={{ left: `${String(from / 10)}%`, width: `${String((to - from) / 10)}%`, top: y }}
    />
  );
}

/** Gold sparks flicking backwards off a priority goal's train. */
export function Sparks({ on }: { on: boolean | undefined }): JSX.Element | null {
  if (on !== true) return null;
  return (
    <span className="cn-gl-sparks" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
