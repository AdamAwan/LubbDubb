import type { NeedRow } from './needsYou.js';

// → docs/spec/needs-you.md#robots

export type RobotJob = 'plan' | 'build' | 'fix' | 'investigate' | 'review' | 'test';

/** The `issue:<n>:<suffix>` families that say what their agent does; every other family says nothing. */
const ISSUE_JOBS: Readonly<Record<string, RobotJob>> = {
  plan: 'plan',
  '': 'build',
  part: 'build',
  'validate-local-fix': 'fix',
  appraisal: 'investigate',
  investigate: 'investigate',
  'validate-failure': 'investigate',
  validate: 'test',
  'validate-local': 'test',
  'validate-remote': 'test',
  local: 'test',
};

/** The `pr:<n>:<suffix>` origins that do. A bare `pr:<n>` does not say review from fix, so it is not here. */
const PR_JOBS: Readonly<Record<string, RobotJob>> = {
  review: 'review',
  ci: 'fix',
  mergeable: 'fix',
  comments: 'fix',
  comment: 'fix',
  'answers-fix': 'fix',
};

/** What an agent is doing, off its origin already read through `standsFor`; null where the origin does not say. */
export function robotJob(origin: string | null): RobotJob | null {
  const [, kind, suffix = ''] = /^(issue|pr):\d+(?::([^:]+))?(?::.+)?$/.exec(origin ?? '') ?? [];
  if (kind === undefined) return null;
  const jobs = kind === 'issue' ? ISSUE_JOBS : PR_JOBS;
  return Object.hasOwn(jobs, suffix) ? (jobs[suffix] ?? null) : null;
}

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
