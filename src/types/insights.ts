export type EffortKind = 'feature' | 'bug' | 'rework';

export interface Effort {
  agentMs: number;
  costUsd: number | null;
}

export interface WindowSpan {
  from: string;
  to: string;
}

export interface Vital<T> {
  now: T | null;
  before: T | null;
  worse: boolean;
}

export interface Vitals {
  askWaitMs: Vital<number> & { oldestOpenMs: number | null; answered: number };
  allowanceRunsOut: Vital<string> & { resetsAt: string | null; beforeReset: boolean | null };
  mergedClean: Vital<number> & { clean: number; merged: number };
  agentMsPerShippedGoal: Vital<number> & { costUsd: number | null; shipped: number };
}

export interface GoalEffort extends Effort {
  goal: number | null;
  title: string | null;
  rank: number | null;
  flagged: boolean;
}

export interface ModuleEffort extends Effort {
  module: string | null;
}

export interface KindEffort extends Effort {
  kind: EffortKind;
}

export interface EffortSplit {
  total: Effort;
  byGoal: GoalEffort[];
  rest: (Effort & { goals: number }) | null;
  byModule: ModuleEffort[] | null;
  byKind: KindEffort[];
  fallbackMs: number;
}

export type TrendVerdict = 'better' | 'worse' | 'steady' | 'too_early';
export type SpreadVerdict = 'converging' | 'spreading' | 'steady' | 'too_early';

export interface TrendPoint {
  weekStart: string;
  value: number | null;
  count: number;
}

export interface Trend {
  verdict: TrendVerdict;
  since: string | null;
  points: TrendPoint[];
}

export interface GoalTimeTrendPoint extends TrendPoint {
  p25: number | null;
  p75: number | null;
  costUsd: number | null;
}

export interface StackPoint {
  weekStart: string;
  parts: Record<string, number>;
}

export interface Trends {
  agentMsPerShippedGoal: Trend & { spread: SpreadVerdict; points: GoalTimeTrendPoint[] };
  mergedClean: Trend;
  askWaitMs: Trend;
  reviewComments: Trend & { stacks: StackPoint[]; threadsPerMerge: TrendPoint[] };
  effortByKind: { verdict: TrendVerdict; stacks: StackPoint[] };
}

export interface FineCheck {
  key: string;
  line: string;
}

export interface RecordTable {
  key: string;
  title: string;
  columns: string[];
  rows: (string | number | null)[][];
}

export interface InsightsPage {
  window: WindowSpan;
  before: WindowSpan;
  countedAt: string;
  vitals: Vitals;
  effort: EffortSplit;
  trends: Trends;
  fine: FineCheck[];
  records: RecordTable[];
}
