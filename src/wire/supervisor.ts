import type {
  FeedRow,
  GoalEvidence,
  ModuleQuestion,
  OwnerCase,
  Preview,
  ProofPlan,
  Supervisor,
  SupervisorPick,
  SupervisorSession,
  SupervisorTimer,
  SupervisorWake,
  TranscriptEntry,
  ValidationMediaKind,
} from '../types.js';
import type { LocalQueueEntryView } from './localQueue.js';

// → docs/spec/feed.md

export type {
  EvidenceVerdict,
  FeedKind,
  GoalEvidence,
  OfferedMove,
  ProofItem,
  ProofPlan,
  SupervisorPick,
  SupervisorSession,
  SupervisorTimer,
  SupervisorWake,
  TranscriptEntry,
  TranscriptRole,
} from '../types.js';

export type SupervisorFeedRow = FeedRow;

/** One supervisor as the Feed tab's strip and the goal page draw it. */
export interface SupervisorLine extends Pick<
  Supervisor,
  'goal' | 'status' | 'lastWakeAt' | 'turns' | 'sessionTurns' | 'failedWakes'
> {
  nextTimerAt: string | null;
  pendingPicks: number;
  /** Wakes started in the last hour, against `SupervisorBudget.wakesPerHour`. */
  wakesThisHour: number;
  /** Events not yet delivered: waiting for a wake, or claimed by the one running. */
  queuedEvents: number;
  /** The newest row in which the supervisor chose, asked, decided or was refused. */
  lastWord: FeedRow | null;
}

/** A goal's supervisor. */
export interface GoalSupervisorLine extends SupervisorLine {
  /** Its feature was placed in no module. → docs/spec/module-supervisor.md#in-no-module */
  noModule: boolean;
  /** What its agents asked it, where no feature is above the goal. → docs/spec/guidance.md#an-agents-question */
  questions: WaitingQuestion[];
}

/**
 * A goal whose ticket has no parent Feature, and the module the extension placed its own item in, drawn on the
 * line alone; whether or not the goal has a supervisor. → docs/spec/module-supervisor.md#a-goal-with-no-feature
 */
export interface PlacedGoal {
  goal: number;
  module: string;
}

/** A feature's supervisor: its line, the feature's title, its notes and the live goals under it. */
export interface FeatureSupervisorLine extends SupervisorLine {
  title: string | null;
  /** It was placed in no module. → docs/spec/module-supervisor.md#in-no-module */
  noModule: boolean;
  notes: string;
  /** Its case for the ranking, where it wrote one. → docs/spec/priorities.md#the-owners-case */
  case: OwnerCase | null;
  goals: number[];
  questions: WaitingQuestion[];
}

/** A module's supervisor: its line, the module's name and document, its notes and the live features in it. */
export interface ModuleSupervisorLine extends SupervisorLine {
  name: string;
  /** The module's document, relative to the repository root. */
  doc: string;
  notes: string;
  case: OwnerCase | null;
  features: number[];
  questions: WaitingQuestion[];
}

/** A question waiting on a feature's or module's supervisor, which the operator can answer before it is passed on. → docs/spec/module-supervisor.md#waiting-questions */
export interface WaitingQuestion extends Pick<
  ModuleQuestion,
  'id' | 'feature' | 'goal' | 'prompt' | 'options' | 'recommend' | 'recommendWhy' | 'reason' | 'note' | 'createdAt'
> {
  /** When it is passed on, if nobody answers it first. */
  passesOnAt: string;
}

/** The wake budget and how much of the fleet's has been spent this hour. → docs/spec/supervisor.md#budget */
interface SupervisorBudget {
  maxWakes: number;
  wakesPerHour: number;
  fleetWakesPerHour: number;
  fleetWakesThisHour: number;
  /** When each wake counted in `fleetWakesThisHour` comes back, soonest first. */
  fleetWakesBack: string[];
  /** The operator's last reset of the budget, while it is inside the hour; null otherwise. */
  resetAt: string | null;
  featureWakesPerHour: number;
  moduleWakesPerHour: number;
  turnsPerSession: number;
}

/** `POST /api/supervisor/budget/reset`: when, and how many of the fleet's wakes it freed. → docs/spec/supervisor.md#budget */
export interface WakeBudgetResetPayload {
  resetAt: string;
  freed: number;
}

/** The `supervisor` section of the state snapshot. */
export interface SupervisorSection {
  /** The newest rows, newest first. */
  feed: SupervisorFeedRow[];
  /** Every goal's supervisor; the fleet supervisor is `fleet`. */
  supervisors: GoalSupervisorLine[];
  /** The fleet supervisor, once born. → docs/spec/fleet-supervisor.md */
  fleet: SupervisorLine | null;
  /** Each feature's supervisor. → docs/spec/feature-supervisor.md#in-the-cockpit */
  features: FeatureSupervisorLine[];
  /** Each module's supervisor. → docs/spec/module-supervisor.md#in-the-cockpit */
  modules: ModuleSupervisorLine[];
  /** Every goal with no Feature placed in a module; empty with modules off. */
  placedGoals: PlacedGoal[];
  budget: SupervisorBudget;
  /** Every pending timer, soonest first. */
  timers: SupervisorTimer[];
}

/** `PUT /api/supervisor/:key/notes`: whether the notes changed, and who below was told. → docs/spec/feature-supervisor.md#in-the-cockpit */
export interface NotesCorrectedPayload {
  written: boolean;
  told: number[];
}

/** `GET /api/supervisor/feed`: older rows, newest first, and whether there are older still. */
export interface SupervisorFeedPage {
  rows: SupervisorFeedRow[];
  more: boolean;
}

/** A reading, plus where its capture can be looked at. Null where it has none. → docs/spec/post-merge.md#evidence */
export interface GoalEvidenceView extends GoalEvidence {
  captureUrl: string | null;
  captureKind: ValidationMediaKind | null;
}

/** `GET /api/supervisor/goal/:goal`: everything the goal page's Supervisor pane draws. */
export interface SupervisorGoalPayload {
  goal: number;
  line: SupervisorLine | null;
  picks: SupervisorPick[];
  timers: SupervisorTimer[];
  proofPlan: ProofPlan | null;
  evidence: GoalEvidenceView[];
  feed: SupervisorFeedRow[];
  /** The supervisor's own memory of the goal. */
  notes: string;
  /** The newest wakes, newest first. */
  wakes: SupervisorWake[];
  /** Every saved conversation, newest first; the first is the one in use. */
  sessions: SupervisorSession[];
  /** Each pull request's newest preview decision, and each open one with none. → docs/spec/previews.md#in-the-cockpit */
  previews: PreviewView[];
}

/** A pull request's newest preview decision, or null for an open one not decided; with its run, where it asked for one. */
export interface PreviewView {
  pr: number;
  decision: Preview | null;
  run: LocalQueueEntryView | null;
}

/** `GET /api/supervisor/goal/:goal/transcript`: one session's saved conversation. → docs/spec/feed.md#the-transcript */
export interface SupervisorTranscriptPayload {
  goal: number;
  session: string | null;
  /** Null where no transcript is saved on this machine for the session. */
  entries: TranscriptEntry[] | null;
}

/** One goal on the Watch tab: its watch window, where it arrived, its plan, readings, timers and verdict. */
export interface WatchGoal {
  goal: number;
  /** The feature it sits under, or null. */
  feature: number | null;
  status: Supervisor['status'];
  watchStartedAt: string | null;
  watchLimitAt: string | null;
  mergedAt: string | null;
  arrivals: { environment: string; arrivedAt: string }[];
  proofPlan: ProofPlan | null;
  evidence: GoalEvidence[];
  timers: SupervisorTimer[];
  verdict: { taskId: string; outcome: 'proven' | 'not_proven' | 'regressed'; title: string; open: boolean } | null;
}

/** One reading of a feature's standing read. */
export interface WatchFeatureReading {
  id: number;
  at: string;
  verdict: 'pass' | 'fail' | 'unknown' | null;
  seen: number | null;
  summary: string;
}

/** A feature's ongoing check: its own standing read, or one a goal handed up. */
export interface WatchFeatureRead {
  id: number;
  label: string;
  reason: string;
  everyMinutes: number;
  handedFrom: number | null;
  readings: WatchFeatureReading[];
}

/** A feature with goals on the watch or checks of its own. */
export interface WatchFeature {
  feature: number;
  reads: WatchFeatureRead[];
}

/** `GET /api/watch`: every goal merged with a supervisor, newest watch first, and their features. */
export interface WatchPayload {
  goals: WatchGoal[];
  features: WatchFeature[];
  /** How far back a feature's readings reach. */
  featureWindowMs: number;
}
