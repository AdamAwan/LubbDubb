import type { RobotJob } from '../../../src/wire.js';
import type { NeedRow } from './needsYou.js';

// → docs/spec/needs-you.md#robots

/* The server says a robot's job; this is the same function, so the line and the town cannot tell it differently. */
export { robotJob, type RobotJob } from '../../../src/wire.js';

export const JOB_WORD: Readonly<Record<RobotJob, string>> = {
  plan: 'planning',
  build: 'building',
  fix: 'fixing',
  investigate: 'investigating',
  review: 'reviewing',
  test: 'testing',
};

/** When the longest-waiting of these asks was raised; null where there is none, or none says when. */
export function oldestAsk(asks: readonly Pick<NeedRow, 'raisedAt'>[]): string | null {
  return asks.reduce<string | null>((oldest, { raisedAt }) => {
    const at = Date.parse(raisedAt);
    return Number.isNaN(at) || (oldest !== null && Date.parse(oldest) <= at) ? oldest : raisedAt;
  }, null);
}

export type RobotMood = 'tapping' | 'checking' | 'tea';

const HOUR = 3_600_000;

/** How a robot passes the time while the oldest ask on its train waits. */
export function robotMood(since: string | null, now: number): RobotMood | null {
  if (since === null) return null;
  const waited = now - Date.parse(since);
  if (waited >= 4 * HOUR) return 'tea';
  return waited >= HOUR ? 'checking' : 'tapping';
}

/** Whether a robot stopped on these asks holds the first one's number up: until it has waited four hours. */
export function holdsSign(asks: readonly Pick<NeedRow, 'raisedAt'>[], now: number): boolean {
  const mood = robotMood(oldestAsk(asks), now);
  return mood !== null && mood !== 'tea';
}
