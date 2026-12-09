import type { JSX } from 'react';
import type { Issue } from '../types.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { ControlButton, ControlSelect } from '../components/controls.js';
import { logControl } from '../cockpit/usage.js';
import { SNOOZE_LENGTHS, snoozeUntil, snoozeWords, type SnoozeLength } from '../view/snooze.js';

// → docs/spec/44-snooze.md#the-goal-page

export function SnoozeControl({
  issue,
  now,
  actions,
}: {
  issue: Pick<Issue, 'number' | 'snoozed'>;
  now: number;
  actions: Pick<CockpitActions, 'snoozeGoal'>;
}): JSX.Element {
  const { snoozed } = issue;
  if (snoozed !== null) {
    return (
      <ControlButton
        icon="play"
        tone="on"
        usage="snooze.undo"
        onClick={() => void actions.snoozeGoal(issue.number, false, null)}
        title={`This goal is ${snoozeWords(snoozed)}: nothing is picked up for it and its asks are out of Needs you. Click to wake it.`}
      >
        Wake
      </ControlButton>
    );
  }
  return (
    <ControlSelect icon="pause">
      <select
        className="cn-snooze"
        value=""
        aria-label="Snooze this goal"
        title="Set this goal aside: nothing is picked up for it, its asks leave Needs you and their wait is not counted against you"
        onChange={(e) => {
          const length = e.target.value as SnoozeLength | '';
          if (length === '') return;
          logControl('snooze.create');
          void actions.snoozeGoal(issue.number, true, snoozeUntil(length, now));
        }}
      >
        <option value="">Snooze</option>
        {SNOOZE_LENGTHS.map((s) => (
          <option key={s.length} value={s.length}>
            {s.label}
          </option>
        ))}
      </select>
    </ControlSelect>
  );
}
