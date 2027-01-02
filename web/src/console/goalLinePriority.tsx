import type { JSX } from 'react';

// → docs/spec/needs-you.md#priority-goals

/** A priority goal's class, or nothing for any other. */
export const gold = (priority: boolean | undefined, name: string): string | false => priority === true && name;

/** The ★ beside a priority goal's name. */
export function Star({ on }: { on: boolean }): JSX.Element | null {
  if (!on) return null;
  return (
    <em className="cn-gl-priority" title="Marked a priority — the queue takes its work first">
      ★
    </em>
  );
}
