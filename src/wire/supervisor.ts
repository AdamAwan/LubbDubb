import type { Decider } from '../supervisor/policy.js';
import type { FeedRow, GoalEvidence, ProofPlan, Supervisor, SupervisorPick, SupervisorTimer } from '../types.js';

// → docs/spec/06-feed.md

export type {
  EvidenceVerdict,
  FeedKind,
  GoalEvidence,
  ProofItem,
  ProofPlan,
  SupervisorPick,
  SupervisorStatus,
  SupervisorTimer,
} from '../types.js';

export type SupervisorFeedRow = FeedRow;

/** One supervisor as the Feed tab's strip and the goal page draw it. */
export interface SupervisorLine extends Pick<Supervisor, 'goal' | 'status' | 'lastWakeAt' | 'turns' | 'failedWakes'> {
  nextTimerAt: string | null;
  pendingPicks: number;
}

/** The `supervisor` section of the state snapshot. Empty, never absent, when `decider` is `rules`. */
export interface SupervisorSection {
  decider: Decider;
  /** The newest rows, newest first. */
  feed: SupervisorFeedRow[];
  supervisors: SupervisorLine[];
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
}
