// → docs/spec/17-cockpit.md#the-work-tab

/** The goals the goal line counts in flight: a parked or escalated goal is held, not done; a delivered one is done. */
export const WORK_IN_FLIGHT: ReadonlySet<string> = new Set([
  'active',
  'has_pr',
  'planning',
  'investigation',
  'parked',
  'escalated',
]);
