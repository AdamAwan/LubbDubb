import type { LessonFix, LessonPeriod } from './lessons.js';
import type { RemedyCause, RemedyKind } from './remedies.js';
import type { SupervisorLevel } from './insights.js';

export type PoolClockKind = 'digest';

interface PoolEnvelope {
  pool: number;
  kind: PoolClockKind;
  fleetId: string;
  project: string;
  publishedAt: string;
  harnessVersion: string;
}

export interface PoolDigestRow {
  day: string;
  key: string;
  count: number;
  costUsd: number | null;
  partial: boolean;
}

export interface PoolDigestDocument extends PoolEnvelope {
  kind: 'digest';
  byPhase: PoolDigestRow[];
  byCause: PoolDigestRow[];
  byCheck: PoolDigestRow[];
  unaccounted: PoolDigestRow[];
  unmeasured: PoolDigestRow[];
  byUsage: PoolDigestRow[];
  byThroughput: PoolDigestRow[];
  /* Which of `byThroughput`'s measures this fleet's world was scoped tightly enough
     for the pool to sum. Published by the fleet that knows, never guessed by a
     reader. → docs/spec/pool.md */
  poolableThroughput: string[];
  byFault: PoolDigestRow[];
  byChoice: PoolDigestRow[];
  byRule: PoolDigestRow[];
  byVersion: PoolDigestRow[];
  lessons: PoolLessonRow[];
  /* This fleet's Insights week as it read at publishing, for the figures a day's
     count cannot rebuild: medians, and per-level supervisor cost. Read per fleet
     and set side by side, or summed where it is a count. → docs/spec/pool.md#the-week */
  week: PoolWeek | null;
}

export interface PoolWeek {
  /** The end of the seven days it was counted over. */
  to: string;
  vitals: PoolWeekVitals;
  asks: PoolWeekAsk[];
  supervisors: PoolWeekSupervisor[];
}

interface PoolWeekVitals {
  askWaitMs: number | null;
  asksSettled: number;
  merged: number;
  mergedClean: number;
  agentMsPerShippedGoal: number | null;
  costPerShippedGoalUsd: number | null;
  due: number;
  checked: number;
  /** Null where the allowance had no reading. */
  runsOutBeforeReset: boolean | null;
}

export interface PoolWeekAsk {
  /** An ask kind's key: a Needs you card, `supervisor:<mark>`, `supervisor` or `other`. */
  key: string;
  settled: number;
  suggested: number;
  taken: number;
  medianMs: number | null;
  slowMs: number | null;
  open: number;
}

export interface PoolWeekSupervisor {
  level: SupervisorLevel;
  supervisors: number;
  wakes: number;
  acted: number;
  costUsd: number;
  idleCostUsd: number;
}

/* An adopted repo lesson as the pool carries it: counts over closed vocabularies
   and a link. No title, no free text and no `where` — a check name does not cross
   projects. → docs/spec/pool.md#the-lessons-section */
export interface PoolLessonRow {
  kind: RemedyKind;
  cause: RemedyCause;
  guards: { documented: number; undocumented: number };
  fix: LessonFix;
  prUrl: string;
  mergedAt: string;
  before: LessonPeriod;
  /** Null until 30 days have passed since the merge. */
  after: LessonPeriod | null;
}

export type PoolClockDocument = PoolDigestDocument;

export type PoolDocument = PoolClockDocument;

export interface PoolFleetReading {
  fleetId: string;
  project: string | null;
  digestAt: string | null;
  ahead: boolean;
  /** It published with an older schema than this build reads, so nothing of it is counted. */
  behind: boolean;
  seenAt: string;
  stale: boolean;
}

export interface PoolPublication {
  kind: PoolClockKind;
  contentHash: string | null;
  publishedAt: string | null;
  dirty: boolean;
  checkedAt: string | null;
}
