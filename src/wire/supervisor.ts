import type {
  FeedRow,
  GoalEvidence,
  ProofPlan,
  Supervisor,
  SupervisorPick,
  SupervisorTimer,
  SupervisorWake,
  TranscriptEntry,
} from '../types.js';

// → docs/spec/06-feed.md

export type {
  EvidenceVerdict,
  FeedKind,
  GoalEvidence,
  OfferedMove,
  ProofPlan,
  SupervisorPick,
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

/** The wake budget and how much of the fleet's has been spent this hour. → docs/spec/02-supervisor.md#budget */
interface SupervisorBudget {
  maxWakes: number;
  wakesPerHour: number;
  fleetWakesPerHour: number;
  fleetWakesThisHour: number;
  turnsPerSession: number;
}

/** The `supervisor` section of the state snapshot. */
export interface SupervisorSection {
  /** The newest rows, newest first. */
  feed: SupervisorFeedRow[];
  supervisors: SupervisorLine[];
  budget: SupervisorBudget;
  /** Every pending timer, soonest first. */
  timers: SupervisorTimer[];
}

/** `GET /api/supervisor/feed`: older rows, newest first, and whether there are older still. */
export interface SupervisorFeedPage {
  rows: SupervisorFeedRow[];
  more: boolean;
}

/** `GET /api/supervisor/goal/:goal`: everything the goal page's Supervisor pane draws. */
export interface SupervisorGoalPayload {
  goal: number;
  line: SupervisorLine | null;
  picks: SupervisorPick[];
  timers: SupervisorTimer[];
  proofPlan: ProofPlan | null;
  evidence: GoalEvidence[];
  feed: SupervisorFeedRow[];
  /** The supervisor's own memory of the goal. */
  notes: string;
  /** The newest wakes, newest first. */
  wakes: SupervisorWake[];
}

/** One saved conversation of a goal's supervisor. */
interface SupervisorSessionView {
  sessionId: string;
  wakes: number;
  firstAt: string;
  lastAt: string;
}

/** `GET /api/supervisor/goal/:goal/transcript`: one session's saved conversation. → docs/spec/06-feed.md#the-transcript */
export interface SupervisorTranscriptPayload {
  goal: number;
  /** Newest first; the first is the one in use. */
  sessions: SupervisorSessionView[];
  session: string | null;
  /** Null where no transcript is saved on this machine for the session. */
  entries: TranscriptEntry[] | null;
}
