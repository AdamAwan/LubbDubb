import type { LabelToDecide } from './labels.js';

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

export type FindingCheck =
  | 'ask_wait'
  | 'goal_over_rank'
  | 'module_bugs'
  | 'allowance'
  | 'unreachable_tool'
  | 'review_kind'
  | 'shipped_not_holding'
  | 'gap_repeats'
  | 'other_overused'
  | 'module_look';

/** What a finding's cost counts: agent time spent, workers parked on a person, or slots at risk. */
type FindingCostKind = 'agent' | 'parked' | 'at_risk';

export interface FindingCost {
  agentMs: number;
  costUsd: number | null;
  kind: FindingCostKind;
  /** A second, smaller figure where there is no money: `3 goals waiting`, `2 refused calls`. */
  note: string | null;
}

type FindingActionKind = 'needs_you' | 'put_first' | 'pause' | 'open_goal' | 'proof' | 'setup' | 'labels';

export interface FindingAction {
  /** Unique within its finding, and stable across reads: `put_first:398`, `setup:mcp`. */
  id: string;
  kind: FindingActionKind;
  label: string;
  /** The goal a `put_first`, `pause` or `proof` acts on. */
  goal: number | null;
  /** The Config tab a `setup` opens. */
  configTab: 'mcp' | 'values' | null;
  /** What an `open_goal` files. */
  ticket: { title: string; body: string } | null;
}

/** Who filed a line: LubbDubb counting, or the supervisor that judged it. */
export type FindingFiledBy = 'lubbdubb' | 'fleet' | 'feature' | 'module';

export interface FindingLine {
  check: FindingCheck;
  filedBy: FindingFiledBy;
  /** The supervisor that filed it, by name, with the feature's number where a feature's did; null for LubbDubb. */
  filer: { name: string; goal: number | null } | null;
  sentence: string;
  detail: string | null;
  /** Goals the line names besides the finding's own, drawn as references beside it. */
  goals: number[];
}

export interface FindingActed {
  action: string;
  at: string;
}

export interface Finding {
  /** What it is about — `goal:412`, `module:billing`, `asks` — and the key acting records it under. */
  subject: string;
  goal: number | null;
  lines: FindingLine[];
  cost: FindingCost;
  actions: FindingAction[];
  acted: FindingActed | null;
}

export interface InsightsPage {
  window: WindowSpan;
  before: WindowSpan;
  countedAt: string;
  vitals: Vitals;
  findings: Finding[];
  /** Labels to decide: provisional ones, and approved ones unused for thirty days. */
  labels: LabelToDecide[];
  effort: EffortSplit;
  trends: Trends;
  fine: FineCheck[];
  records: RecordTable[];
}

/** A finding acted on, as the `findings` table keeps it. */
export interface FindingAct {
  subject: string;
  checks: FindingCheck[];
  sentence: string;
  action: string;
  actedAt: string;
}

export type FindingActInput = Omit<FindingAct, 'actedAt'>;

/** A supervisor's judgement of a finding, as `finding_filings` keeps it. */
export interface FindingFiling {
  id: number;
  /** The filer's supervisor key: `0` the fleet, a feature's number, a module's negative key. */
  filer: number;
  subject: string;
  why: string;
  /** The finding's action ids it chose, in its order; empty keeps LubbDubb's. */
  actions: string[];
  filedAt: string;
}

export type FindingFilingInput = Omit<FindingFiling, 'id' | 'filedAt'>;

/** A tripped count told to its owner, one row per subject and check per trip. */
export interface FindingTrip {
  id: number;
  subject: string;
  check: FindingCheck;
  owner: number | null;
  trippedAt: string;
  clearedAt: string | null;
}
