import type { JSX, ReactNode } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import { SUPERVISOR_VIEW_LABEL, SUPERVISOR_VIEWS } from '../cockpit/orchPlace.js';
import type { ControlUsage } from '../types.js';
import { BareButton, Button } from './button.js';

export interface Segment<T extends string> {
  value: T;
  label: ReactNode;
  title?: string;
  disabled?: boolean;
}

/** A row of mutually exclusive views, the chosen one pressed. */
export function Segmented<T extends string>({
  label,
  segments,
  value,
  onPick,
  usage = 'orchestrator.filter',
}: {
  label: string;
  segments: readonly Segment<T>[];
  value: T | null;
  onPick: (value: T) => void;
  usage?: ControlUsage;
}): JSX.Element {
  return (
    <span className="orc-seg" role="group" aria-label={label}>
      {segments.map((s) => (
        <BareButton
          key={s.value}
          usage={usage}
          logs={s.value !== value}
          className={s.value === value ? 'cn-on' : undefined}
          aria-pressed={s.value === value}
          title={s.title}
          disabled={s.disabled}
          onClick={() => onPick(s.value)}
        >
          {s.label}
        </BareButton>
      ))}
    </span>
  );
}

/** The ways into a goal's supervisor: its wakes, its transcript, its notes. */
export function SupervisorLinks({
  goal,
  actions,
  small = false,
}: {
  goal: number;
  actions: CockpitActions;
  small?: boolean;
}): JSX.Element {
  return (
    <>
      {SUPERVISOR_VIEWS.map((v) =>
        small ? (
          <Button key={v} usage="orchestrator.open" size="small" onClick={() => actions.openSupervisor(goal, v)}>
            {SUPERVISOR_VIEW_LABEL[v]}
          </Button>
        ) : (
          <BareButton key={v} usage="orchestrator.open" onClick={() => actions.openSupervisor(goal, v)}>
            {SUPERVISOR_VIEW_LABEL[v]}
          </BareButton>
        ),
      )}
    </>
  );
}
