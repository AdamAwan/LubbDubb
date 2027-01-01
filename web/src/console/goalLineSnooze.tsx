import type { JSX } from 'react';
import type { LineGoal } from '../view/goalLine.js';
import { Logo } from '../components/Logo.js';
import { classes } from '../components/classes.js';
import { BareButton } from '../components/button.js';
import { plural } from '../view/plural.js';
import { snoozeWords } from '../view/snooze.js';
import { Nightcap } from './goalLineGear.js';

// → docs/spec/snooze.md#on-the-line

/** A snoozed goal's train: a sleeping robot in place of its dot or signal, which opens the goal. */
export function Asleep({
  goal,
  y,
  left,
  beside,
  onGoal,
}: {
  goal: LineGoal;
  y: number;
  /** Where its station stands, as a percentage of the map's width. */
  left: number;
  /** Whether an agent is still out on it, whose badge holds the station. */
  beside: boolean;
  onGoal: (ref: string) => void;
}): JSX.Element {
  const waiting = goal.snoozedAsks.length;
  const aside = waiting > 0 ? `, ${plural(waiting, 'ask')} set aside` : '';
  const title = `${goal.label} — ${snoozeWords(goal.snoozed ?? { until: null })}${aside}. Open the goal to wake it.`;
  return (
    <BareButton
      usage={{ counted: 'goal.view' }}
      className={classes('cn-gl-asleep', beside && 'cn-gl-asleep-beside')}
      style={{ left: `${String(left)}%`, top: y }}
      title={title}
      aria-label={title}
      onClick={() => onGoal(goal.ref)}
    >
      <Logo alive={false} size={18} />
      <Nightcap />
      <span className="cn-gl-zs" aria-hidden="true">
        <i>z</i>
        <i>z</i>
        <i>z</i>
      </span>
      {waiting > 1 && <b>{waiting}</b>}
    </BareButton>
  );
}
