import type { JSX } from 'react';
import type { LineGoal } from '../view/goalLine.js';
import { Ref } from '../components/refs.js';
import { classes } from '../components/classes.js';
import { plural } from '../view/plural.js';

// → docs/spec/11-needs-you.md#owners-on-the-line

export interface Head {
  kind: 'module' | 'feature';
  key: string;
  label: string;
  ref: string | null;
  y: number;
  /** The row this one hangs from: a feature's module row. */
  from: number | null;
  urgent: boolean;
}

export const moduleKey = (goal: LineGoal): string => goal.module ?? '';
export const featureKey = (goal: LineGoal): string => `${moduleKey(goal)}:${String(goal.feature?.number ?? 0)}`;

export function OwnerLabel({ head, height }: { head: Head; height: number }): JSX.Element {
  return (
    <div
      className={classes(
        'cn-gl-label',
        'cn-gl-owner-label',
        `cn-gl-owner-${head.kind}`,
        head.urgent && 'cn-gl-label-urgent',
      )}
      style={{ height }}
    >
      <span className="cn-gl-head-kind">{head.kind === 'module' ? 'Module' : 'Feature'}</span>
      {head.ref !== null && (
        <span className="cn-refs">
          <Ref to={head.ref} />
        </span>
      )}
      <b>{head.label}</b>
      {head.urgent && <span className="cn-gl-head-flag">urgent</span>}
    </div>
  );
}

/** An owner's stop: a square on its station, with the questions waiting on it beside. */
export function OwnerStop({ head, waiting, left }: { head: Head; waiting: number; left: number }): JSX.Element {
  return (
    <span
      className={classes('cn-gl-owner', waiting > 0 && 'cn-gl-owner-asks', head.urgent && 'cn-gl-owner-urgent')}
      style={{ left: `${String(left)}%`, top: head.y }}
      title={`${head.label} — ${head.kind === 'module' ? 'the module' : 'the feature'}’s owner`}
    >
      <i aria-hidden="true" />
      {waiting > 0 && <span className="cn-gl-owner-ask">{plural(waiting, 'question')} waiting</span>}
    </span>
  );
}
