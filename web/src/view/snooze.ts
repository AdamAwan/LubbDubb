// → docs/spec/44-snooze.md

export type SnoozeLength = 'day' | 'week' | 'woken';

export const SNOOZE_LENGTHS: readonly { length: SnoozeLength; label: string }[] = [
  { length: 'day', label: 'Until tomorrow' },
  { length: 'week', label: 'For a week' },
  { length: 'woken', label: 'Until I wake it' },
];

/** When a snooze of `length` from `now` ends: 9am local on the day it lands on, or null until woken. */
export function snoozeUntil(length: SnoozeLength, now: number): string | null {
  if (length === 'woken') return null;
  const at = new Date(now);
  at.setDate(at.getDate() + (length === 'day' ? 1 : 7));
  at.setHours(9, 0, 0, 0);
  return at.toISOString();
}

/** `snoozed until Tue 15 Dec`, or `snoozed` for one that lasts until woken. */
export function snoozeWords(snoozed: { until: string | null }): string {
  if (snoozed.until === null) return 'snoozed';
  const day = new Date(snoozed.until).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return `snoozed until ${day}`;
}
