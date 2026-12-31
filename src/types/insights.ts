import type { GoalKind } from './goals.js';
import type { LabelToDecide } from './labels.js';
import type { InsightQuestion, KindStats, PageFinding, RightWork } from './insightQuestions.js';

export type EffortKind = GoalKind | 'rework';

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
  /** Of the shipped goals past their grace, the share with a reading after the merge. → docs/spec/insights.md#shipped-and-checked */
  shippedChecked: Vital<number> & { checked: number; due: number };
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

/** Who has a goal at a moment of its clock: you, the machines, nobody (queued), or an agent. */
export type StageHolder = 'you' | 'machines' | 'queued' | 'agent';

export type StageKey =
  'queued' | 'building' | 'asks' | 'checks' | 'fixing' | 'description' | 'review' | 'deploy' | 'after_merge';

interface StageTime {
  stage: StageKey;
  holder: StageHolder;
  /** The average per shipped goal, this week and the week before. */
  ms: Vital<number>;
  /** The slowest tenth of this week's goals start here. */
  slowMs: number | null;
}

interface StageWeek {
  weekStart: string;
  count: number;
  /** The average per shipped goal by who held it; null for a week with too few goals to count. */
  parts: Record<StageHolder, number> | null;
}

/** Where a shipped goal's time went, from its first task to reaching an environment. */
export interface StageTimes {
  goals: number;
  totalMs: Vital<number>;
  /** In the order a goal passes through them. */
  stages: StageTime[];
  holders: { holder: StageHolder; ms: Vital<number> }[];
  weeks: StageWeek[];
}

export interface LabelCount {
  label: string;
  count: number;
}

/** Review comments over a fortnight, people and bots apart. → docs/spec/insights.md#people-and-bots */
export interface ReviewSplit {
  window: WindowSpan;
  /** The kinds counted as picky: a reviewer's taste rather than a fault. */
  pickyKinds: string[];
  people: {
    total: number;
    picky: number;
    before: { total: number; picky: number };
    labels: LabelCount[];
  };
  bots: {
    total: number;
    known: number;
    before: { total: number; known: number };
    labels: LabelCount[];
    sources: LabelCount[];
  };
}

/** What a supervisor suggests that a person accepts or declines. → docs/spec/insights.md#is-the-advice-any-good */
export type AdviceKind = 'story_change' | 'doc_change' | 'proof_plan' | 'recommendation';

type AdviceOutcome = 'accepted' | 'declined' | 'open';

/** One suggestion a supervisor put to a person, and what became of it. */
export interface AdviceRecord {
  kind: AdviceKind;
  level: SupervisorLevel;
  /** The supervisor's key. */
  owner: number;
  /** What it was, in a line. */
  title: string;
  raisedAt: string;
  settledAt: string | null;
  outcome: AdviceOutcome;
}

/** Suggestions settled or gone stale in a window: accepted, declined, or left a week unanswered. */
export interface AdviceTally {
  accepted: number;
  declined: number;
  stale: number;
}

export interface AdviceSplit {
  byKind: (AdviceTally & { kind: AdviceKind; before: AdviceTally })[];
  byLevel: (AdviceTally & { level: SupervisorLevel })[];
}

/** Bug and security review threads against where the pull request's answers said to read closely. → docs/spec/insights.md#did-review-triage-point-the-right-way */
/** One side of the prototype comparison: multi-part plans with a prototype, or without one. */
export interface PrototypeGroup {
  plans: number;
  parts: number;
  /** Median, from the planner's first dispatch to the plan arriving. */
  planMs: number | null;
  /** Median, from a part's first dispatch to its pull request being opened. */
  buildMs: number | null;
  /** Mean per part with a pull request: reviews that asked for changes. */
  reviewRounds: number | null;
  /** Mean per part with a pull request: distinct checks that failed on a head. */
  failedCi: number | null;
  /** Mean per plan: interface changes the parts recorded. */
  interfaceChanges: number | null;
}

export interface PrototypePays {
  with: PrototypeGroup;
  without: PrototypeGroup;
}

export interface TriageAim {
  window: WindowSpan;
  /** Inside a path the answers named. */
  inside: number;
  /** On a pull request whose answers named paths, outside all of them. */
  outside: number;
  /** On a pull request whose answers named none, or that had no answers. */
  unaimed: number;
  before: { inside: number; outside: number };
  /** The threads outside, by review area, most first. */
  outsideByArea: LabelCount[];
}

export interface FineCheck {
  key: FindingCheck;
  line: string;
  question: InsightQuestion;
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
  | 'flaky_check'
  | 'module_look'
  | 'advice_declined'
  | 'shipped_unchecked'
  | 'triage_missed'
  | 'fleet_look';

/** What a finding's cost counts: agent time spent, workers parked on a person, or slots at risk. */
type FindingCostKind = 'agent' | 'parked' | 'at_risk';

export interface FindingCost {
  agentMs: number;
  costUsd: number | null;
  kind: FindingCostKind;
  /** A second, smaller figure where there is no money: `3 goals waiting`, `2 refused calls`. */
  note: string | null;
}

type FindingActionKind =
  | 'needs_you'
  | 'put_first'
  | 'pause'
  | 'split'
  | 'open_goal'
  | 'module_doc'
  | 'proof'
  | 'setup'
  | 'labels'
  | 'upstream';

export interface FindingAction {
  /** Unique within its finding, and stable across reads: `put_first:398`, `setup:mcp`. */
  id: string;
  kind: FindingActionKind;
  label: string;
  /** The goal a `put_first`, `pause`, `split` or `proof` acts on. */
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

export type SupervisorLevel = 'goal' | 'feature' | 'module' | 'fleet';

/** What one level of supervisor cost over the window, and what it did for it. */
export interface SupervisorSpend {
  level: SupervisorLevel;
  /** Supervisors of this level that woke in the window. */
  supervisors: number;
  wakes: number;
  /** Wakes that chose, asked or decided something. */
  acted: number;
  failed: number;
  costUsd: number;
  costBeforeUsd: number;
  /** Cost of the wakes that did nothing. */
  idleCostUsd: number;
  /** Cost over the wakes that acted; null where none did. */
  costPerActUsd: number | null;
  /** Findings filed in the window. */
  filed: number;
}

/** A part of the fleet that spends: the workers, a level of supervisor, or the other turns (ranking, standup, signals). */
export type SpendLayer = 'workers' | SupervisorLevel | 'other';

export interface LayerCost {
  layer: SpendLayer;
  costUsd: number;
  costBeforeUsd: number;
}

/** One goal's own supervisor against the workers on that goal, over the window. */
export interface GoalOverhead {
  goal: number;
  workerUsd: number;
  supervisorUsd: number;
  /** Supervisor cost over worker cost; null where no worker spent on the goal. */
  ratio: number | null;
}

/** Where the window's money went, by layer, and how much of it was coordination. */
export interface LayerSpend {
  layers: LayerCost[];
  /** Everything but the workers, over the workers; null where no worker spent. */
  overhead: number | null;
  overheadBefore: number | null;
  goals: GoalOverhead[];
}

/** What the goal and feature supervisors did for each other over one week. */
export interface OwnerCounts {
  /** Goals whose supervisor woke, and of them those placed under a feature that has a supervisor. */
  goals: number;
  underFeature: number;
  /** Goal questions put to a feature: settled by it, passed up to its module, passed on to the operator, still open. */
  answered: number;
  passedUp: number;
  forwarded: number;
  open: number;
  /** Plans a feature ruled on: endorsed, sent back to be planned again, with concerns, or passed on unreviewed. */
  endorsed: number;
  sentBack: number;
  concerns: number;
  unreviewed: number;
  /** Doubts a plan should have declared and did not, found by the feature's review. */
  undeclared: number;
  /** Goals a feature checked once built: as meant, missing something, or passed on unchecked. */
  aligned: number;
  misaligned: number;
  unchecked: number;
  /** Fleet reviews that found the diff departing from the plan, the ruling or the module. */
  departures: number;
}

/** How one kind of ask was settled. → docs/spec/insights.md#are-your-asks-worth-your-time */
export type AskReading = 'maybe_skip' | 'mostly_taken' | 'worth_asking';

/** One kind of ask over the window: how often it was settled as suggested, and how long it waited. */
export interface AskKindRow {
  key: string;
  label: string;
  /** Settled in the window, a decline included. */
  settled: number;
  /** Of those, the ones that suggested an answer. */
  suggested: number;
  /** Of those, the ones settled as suggested. */
  taken: number;
  /** Null under the least it takes to say. */
  reading: AskReading | null;
  medianMs: number | null;
  /** The ninetieth percentile: how long the slow ones took. */
  slowMs: number | null;
  open: number;
  oldestOpenMs: number | null;
}

/** Something about an ask, as it was raised, that may be why it waited. */
export type AskClue =
  { kind: 'others_open'; count: number } | { kind: 'no_recommendation' } | { kind: 'long'; words: number };

/** One of the window's longest waits. */
export interface SlowAsk {
  label: string;
  title: string;
  /** The goal it is about, where it names one. */
  goal: number | null;
  raisedAt: string;
  waitedMs: number;
  open: boolean;
  clues: AskClue[];
}

export interface AskKinds {
  kinds: AskKindRow[];
  slowest: SlowAsk[];
}

/** The goal and feature supervisors' contributions, this week and the week before. */
export interface OwnerLayer {
  now: OwnerCounts;
  before: OwnerCounts;
}

export interface InsightsPage {
  window: WindowSpan;
  before: WindowSpan;
  countedAt: string;
  vitals: Vitals;
  findings: PageFinding[];
  rightWork: RightWork;
  /** Each kind of work, this week and the week before. */
  kinds: KindStats[];
  /** Labels to decide: provisional ones, and approved ones unused for thirty days. */
  labels: LabelToDecide[];
  effort: EffortSplit;
  time: StageTimes;
  layers: LayerSpend;
  supervisors: SupervisorSpend[];
  owners: OwnerLayer;
  advice: AdviceSplit;
  asks: AskKinds;
  triage: TriageAim;
  prototype: PrototypePays;
  trends: Trends;
  reviewSplit: ReviewSplit;
  /** What went wrong this week, by fault code. → docs/spec/insights.md#what-keeps-going-wrong */
  faults: FaultCount[];
  /** Which features a person reached for this week. → docs/spec/insights.md#what-are-people-using */
  usage: FeatureUse[];
  fine: FineCheck[];
  /** Before-and-after checks still open, and those that held, for a week after they closed. */
  beforeAfter: BeforeAfterLine[];
  records: RecordTable[];
}

export type BeforeAfterStatus = 'open' | 'held' | 'returned';

/** A before-and-after check as checked and fine draws it. */
export interface BeforeAfterLine {
  id: number;
  subject: string;
  status: Exclude<BeforeAfterStatus, 'returned'>;
  line: string;
  /** Who owns it: `LubbDubb`, or the supervisor that filed the finding. */
  owner: string;
  endsAt: string;
  /** The one line its filer wrote when it ended. */
  note: string | null;
}

/** A finding acted on, watched for fourteen days, as `finding_checks` keeps it. */
export interface BeforeAfterCheck {
  id: number;
  subject: string;
  checks: FindingCheck[];
  /** The check whose count is compared: the first the finding carried. */
  check: FindingCheck;
  action: string;
  actionLabel: string;
  /** The filer's supervisor key, or null where LubbDubb filed it. */
  owner: number | null;
  /** The count over the seven days before acting. */
  before: number;
  startedAt: string;
  endsAt: string;
  status: BeforeAfterStatus;
  closedAt: string | null;
  /** The count over the fortnight, once closed. */
  after: number | null;
  note: string | null;
}

export type BeforeAfterCheckInput = Pick<
  BeforeAfterCheck,
  'subject' | 'checks' | 'check' | 'action' | 'actionLabel' | 'owner' | 'before' | 'startedAt' | 'endsAt'
>;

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

/** One fault code's count over the window. The example is this fleet's own message and never leaves it. */
export interface FaultCount {
  code: string;
  label: string;
  times: number;
  lastAt: string;
  example: string;
}

/** A usage subject: one feature, every verb a person did to it summed. */
export interface FeatureUse {
  subject: string;
  label: string;
  uses: number;
  lastAt: string | null;
}

/** A figure each fleet has one of, set side by side: the middle one, the spread and yours. */
export interface PoolSpread {
  median: number | null;
  low: number | null;
  high: number | null;
  /** Fleets that had a figure. */
  fleets: number;
  you: number | null;
}

/** A count summed across the pool, out of a count summed the same way, with yours. */
export interface PoolShare {
  part: number;
  whole: number;
  fleets: number;
  you: { part: number; whole: number } | null;
}

interface PoolVitals {
  askWaitMs: PoolSpread;
  mergedClean: PoolShare;
  agentMsPerShippedGoal: PoolSpread;
  costPerShippedGoalUsd: PoolSpread;
  shippedChecked: PoolShare;
  /** Fleets whose allowance runs out before its reset, of those with a reading. */
  runsOut: PoolShare;
}

export interface PoolFaultRow {
  code: string;
  label: string;
  times: number;
  fleets: number;
  you: number;
}

export interface PoolFeatureRow {
  subject: string;
  label: string;
  uses: number;
  fleets: number;
  you: number;
}

export interface PoolAskRow {
  key: string;
  label: string;
  settled: number;
  suggested: number;
  taken: number;
  wait: PoolSpread;
  you: { settled: number; suggested: number; taken: number } | null;
}

export interface PoolSupervisorRow {
  level: SupervisorLevel;
  fleets: number;
  wakes: number;
  acted: number;
  costUsd: number;
  idleCostUsd: number;
  you: { wakes: number; acted: number; costUsd: number; idleCostUsd: number } | null;
}

export interface PoolSpendRow {
  phase: string;
  label: string;
  costUsd: number;
  runs: number;
  you: number | null;
}

/** Insights answered from every fleet in the pool. → docs/spec/insights.md#across-the-pool */
export interface PoolInsights {
  fleetId: string;
  /** Fleets counted: this one and every mirrored fleet not stale, ahead or behind. */
  fleets: number;
  projects: number;
  /** Listed and not counted: on an older schema, a newer one, or silent for a week. */
  behind: number;
  ahead: number;
  stale: number;
  vitals: PoolVitals;
  faults: PoolFaultRow[];
  features: PoolFeatureRow[];
  asks: PoolAskRow[];
  supervisors: PoolSupervisorRow[];
  spend: PoolSpendRow[];
  /** Runs that reported no usage, summed: what the spend leaves out. */
  unmeasured: number;
}
