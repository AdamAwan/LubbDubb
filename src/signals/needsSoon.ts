import type { QueueItem } from '../dispatcher/dispatcher.js';
import type { PrioritiesPolicy } from '../priorities/policy.js';
import type { StandupPolicy } from '../standup/policy.js';
import { dueToday } from '../standup/standupDesk.js';

// → docs/spec/20-signals.md#when-it-wakes

const SOON_MS = 60 * 60_000;

interface Consumers {
  priorities: Pick<PrioritiesPolicy, 'enabled'>;
  standup: StandupPolicy;
  upcoming: readonly QueueItem[] | null;
  /** Whether a scheduled standup started at or after the given time. */
  standupWrittenSince: (iso: string) => boolean;
  /** Whether a feature or module supervisor lives to be told when a source changes. */
  bossesLive: () => boolean;
  now: Date;
}

/** Why a turn that reads the signals will run soon, or null when none will. */
export function signalsNeededSoon(c: Consumers): string | null {
  if (c.priorities.enabled && (c.upcoming ?? []).some((item) => item.status === 'waiting'))
    return 'work is waiting for a slot, so the queue will be ranked';
  if (standupSoon(c)) return 'the standup update is due within the hour';
  if (c.bossesLive()) return 'a feature or module supervisor watches the sources';
  return null;
}

function standupSoon(c: Consumers): boolean {
  if (!c.standup.enabled) return false;
  const due = dueToday(c.now, c.standup);
  if (due === null || c.now.getTime() < due.getTime() - SOON_MS) return false;
  return !c.standupWrittenSince(due.toISOString());
}
