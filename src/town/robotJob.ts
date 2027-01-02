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

/** What an agent is doing, off its origin already read through the job it stands in for; null where the origin does not say. */
export function robotJob(origin: string | null): RobotJob | null {
  const [, kind, suffix = ''] = /^(issue|pr):\d+(?::([^:]+))?(?::.+)?$/.exec(origin ?? '') ?? [];
  if (kind === undefined) return null;
  const jobs = kind === 'issue' ? ISSUE_JOBS : PR_JOBS;
  return Object.hasOwn(jobs, suffix) ? (jobs[suffix] ?? null) : null;
}
