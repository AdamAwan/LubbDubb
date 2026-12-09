import type { JSX } from 'react';
import type { LineGoal } from '../view/goalLine.js';
import { BareButton } from '../components/button.js';
import { plural } from '../view/plural.js';
import { snoozeWords } from '../view/snooze.js';

// → docs/spec/44-snooze.md#on-the-line

/** A snoozed goal's train: a sleeping mark in place of its dot or signal, which opens the goal. */
export function Asleep({
  goal,
  y,
  left,
  onGoal,
}: {
  goal: LineGoal;
  y: number;
  /** Where its station stands, as a percentage of the map's width. */
  left: number;
  onGoal: (ref: string) => void;
}): JSX.Element {
  const waiting = goal.snoozedAsks.length;
  const aside = waiting > 0 ? `, ${plural(waiting, 'ask')} set aside` : '';
  return (
    <BareButton
      usage={{ counted: 'goal.view' }}
      className="cn-gl-asleep"
      style={{ left: `${String(left)}%`, top: y }}
      title={`${goal.label} — ${snoozeWords(goal.snoozed ?? { until: null })}${aside}. Open the goal to wake it.`}
      onClick={() => onGoal(goal.ref)}
    >
      <span aria-hidden="true">💤</span>
      {waiting > 1 && <b>{waiting}</b>}
    </BareButton>
  );
}
