import type {
  DiscussionEntry,
  DiscussionSubjectKind,
  FeatureSequence,
  FeatureSummary,
  GoalPause,
  GoalPriority,
  GoalEnvironmentReach,
  GoalReachStatus,
  IssueState,
  PlanStatus,
} from '../types.js';

export type FeatureChildStanding = 'delivered' | 'inFlight' | 'queued' | 'fellShort' | 'settled' | 'unwatched';

export interface FeatureChildRow {
  number: number;
  title: string;
  issueType: string | null;
  standing: FeatureChildStanding;
  outcome: string | null;
  workItemState: string | null;
  costUsd: number | null;
  changedAt: string;
}

export interface FeatureCounts {
  delivered: number;
  inFlight: number;
  queued: number;
  fellShort: number;
  settled: number;
  unwatched: number;
  total: number;
}

export interface FeatureReach {
  environment: string;
  status: GoalReachStatus;
  goals: number;
  total: number;
}

export interface FeatureWorkingRow {
  number: number;
  title: string;
  since: string;
}

export interface FeatureReportRow {
  number: number;
  title: string;
  summary: string;
  by: string;
  at: string;
}

type FeatureBlockKind = 'question' | 'fellShort';

export interface FeatureBlockRow {
  number: number;
  title: string;
  kind: FeatureBlockKind;
  summary: string;
  since: string;
}

export interface FeatureBriefing {
  working: FeatureWorkingRow[];
  workingTotal: number;
  delivered: FeatureReportRow[];
  deliveredTotal: number;
  blocking: FeatureBlockRow[];
  blockingTotal: number;
}

export interface FeatureRollup {
  number: number;
  title: string;
  slot: number;
  /** Null when the Feature itself is not mirrored. */
  state: IssueState | null;
  workItemState: string | null;
  issueType: string | null;
  counts: FeatureCounts;
  briefing: FeatureBriefing;
  children: FeatureChildRow[];
  costUsd: number | null;
  reach: FeatureReach[];
  summary: FeatureSummary | null;
  sequence: FeatureSequence | null;
  lastLandingAt: string | null;
  landings: FeatureLandingRow[];
  standingKey: string;
  /** The summary was refiled unchanged until rule `feature-summary` stopped re-dispatching. → docs/spec/dispatch.md */
  summaryHeld: boolean;
  paused: GoalPause | null;
  priority: GoalPriority | null;
}

export interface FeatureLandingRow {
  goal: number;
  prNumber: number;
  at: string;
}

/** A story's feature, or a feature's story, as its own Discussion tab gathers it. → docs/spec/discussions.md#in-the-cockpit */
export interface DiscussionNeighbour {
  number: number;
  title: string | null;
  kind: DiscussionSubjectKind;
  path: string;
  obsidianUrl: string | null;
  standingDecisions: DiscussionEntry[];
  openQuestions: DiscussionEntry[];
}

/** `GET /api/discussions/:number`. → docs/spec/discussions.md#in-the-cockpit */
export interface DiscussionReading {
  /** False where `discussionsDir` is unset — the tab says how to turn it on. */
  enabled: boolean;
  number: number;
  kind: DiscussionSubjectKind | null;
  title: string | null;
  /** The file, or null where none has been written yet. */
  path: string | null;
  /** `obsidian://open?path=…` where the file sits inside a vault, else null. */
  obsidianUrl: string | null;
  entries: DiscussionEntry[];
  related: DiscussionNeighbour[];
}

export interface FeatureBoardPayload {
  features: FeatureRollup[];
  orphans: Omit<
    FeatureRollup,
    | 'number'
    | 'title'
    | 'slot'
    | 'state'
    | 'workItemState'
    | 'issueType'
    | 'reach'
    | 'summary'
    | 'sequence'
    | 'standingKey'
    | 'summaryHeld'
    | 'paused'
    | 'priority'
  > | null;
  unresolved: number;
  environments: string[];
  backfilling: boolean;
  refUrls: Record<string, string>;
}

/** A part as the feature page's order draws it: `working` is dispatched or in review. → docs/spec/cockpit.md#where-the-feature-has-got-to */
export type FeaturePartState = 'merged' | 'concluded' | 'working' | 'ready' | 'pending' | 'blocked' | 'retired';

interface FeatureProgressPart {
  slug: string;
  title: string;
  state: FeaturePartState;
  prNumber: number | null;
  dependsOn: string[];
  visible: string | null;
  flag: string | null;
}

export interface FeatureProgressStory {
  number: number;
  title: string;
  wave: number;
  /** The stories in this Feature it waits on, from the order's edges. */
  waitsOn: number[];
  plan: PlanStatus | null;
  parts: FeatureProgressPart[];
  reach: GoalEnvironmentReach[];
}

export type FeatureHoldCause = 'operator' | 'fleet' | 'anotherGoal' | 'notQueued';

export interface FeatureProgressHold {
  cause: FeatureHoldCause;
  story: number;
  part: string | null;
  says: string;
}

interface FeatureFleetFacts {
  cap: number;
  running: number;
  paused: boolean;
  fiveHourUsed: number | null;
  sevenDayUsed: number | null;
}

export interface FeatureFirstVisible {
  story: number;
  part: string;
  title: string;
  visible: string;
  flag: string | null;
  state: FeaturePartState;
  /** Unfinished parts it waits on: earlier parts of its own plan it depends on, and every part of the stories its story waits on. */
  ahead: number;
}

/** `GET /api/features/:number/progress`. → docs/spec/cockpit.md#where-the-feature-has-got-to */
export interface FeatureProgress {
  number: number;
  stories: FeatureProgressStory[];
  holds: FeatureProgressHold[];
  fleet: FeatureFleetFacts;
  /** The first part in the order that changes something a user sees, or null where no part says so. */
  firstVisible: FeatureFirstVisible | null;
  /** Why the Feature has no written account, or null where it has one. */
  noAccount: string | null;
}
