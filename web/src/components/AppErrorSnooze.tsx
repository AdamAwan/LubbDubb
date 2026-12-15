import type { JSX } from 'react';
import { post } from '../apiTransport.js';
import type { AppErrorGroupView, AppErrorSnoozePayload } from '../types.js';
import { AsyncButton } from './AsyncButton.js';

// → docs/spec/app-errors.md#snooze-and-ignore

type AppErrorSnooze = NonNullable<AppErrorGroupView['snooze']>;

const snoozeKey = (key: string, days: number | null) =>
  post<AppErrorSnoozePayload>('/api/app-errors/snooze', { key, days });
const unsnoozeKey = (key: string) => post<AppErrorSnoozePayload>('/api/app-errors/unsnooze', { key });

const SNOOZE_DAYS = 7;

function mutedSaid(snooze: AppErrorSnooze): string {
  if (snooze.until === null) return 'Ignored';
  return `Snoozed until ${new Date(snooze.until).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
}

/** Mute an error key everywhere — for a week, or for good — or let it back in. */
export function SnoozeControl({
  errorKey,
  snooze,
  onPressed,
}: {
  errorKey: string;
  snooze: AppErrorSnooze | null;
  onPressed: () => void;
}): JSX.Element {
  if (snooze !== null)
    return (
      <span className="ae-snooze">
        <span className="ae-snooze-said">{mutedSaid(snooze)}</span>
        <AsyncButton
          usage="app-error.stop"
          size="small"
          ghost
          title="Count this error on goals again, and let triage see it"
          onClick={() => unsnoozeKey(errorKey).then(onPressed)}
        >
          Un-snooze
        </AsyncButton>
      </span>
    );
  return (
    <span className="ae-snooze">
      <AsyncButton
        usage="app-error.defer"
        size="small"
        ghost
        title={`Mute this error on every goal and environment for ${SNOOZE_DAYS} days — nothing asks you about it meanwhile`}
        onClick={() => snoozeKey(errorKey, SNOOZE_DAYS).then(onPressed)}
      >
        Snooze {SNOOZE_DAYS}d
      </AsyncButton>
      <AsyncButton
        usage="app-error.waive"
        size="small"
        ghost
        title="Mute this error for good: someone else owns it"
        onClick={() => snoozeKey(errorKey, null).then(onPressed)}
      >
        Ignore
      </AsyncButton>
    </span>
  );
}
