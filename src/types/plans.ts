import type { GoalWatchKind } from './watch.js';

export type PlanStatus = 'planning' | 'awaiting_approval' | 'active' | 'complete' | 'abandoned';

interface WatchIntent {
  kind: GoalWatchKind;
  source: string;
  says: string;
  why: string | null;
}

export type WatchHint = { intents: WatchIntent[] } | { none: string };

export interface Plan {
  id: string;
  originRef: string;
  title: string;
  status: PlanStatus;
  diagnosis: string | null;
  approach: string | null;
  reason: string | null;
  risks: string | null;
  outOfScope: string | null;
  alternatives: string | null;
  openQuestions: string | null;
  verification: string | null;
  evidence: PlanEvidence[];
  document: string | null;
  watchHint: WatchHint | null;
  /** Where the planner found the ticket at odds with the code, the module's document, the notes or a source. */
  conflicts: string | null;
  /** The feature supervisor's review of the plan before its approval ask. → docs/spec/feature-supervisor.md#the-plan */
  featureReview: FeatureReview | null;
  /** The feature supervisor's check of the whole once the plan completes. → docs/spec/feature-supervisor.md#the-whole */
  featureCheck: FeatureReview | null;
  /** What the parts meet on, pulled from the planner's prototype. → docs/spec/planning.md#the-prototype-and-the-interfaces */
  interfaces?: PlanInterface[];
  /** The last replan from scratch asked for, and whether its planner has written yet. → docs/spec/planning.md#replanning-from-scratch */
  freshReplan?: FreshReplan | null;
  statusCommentRef: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A replan from scratch: who asked, why, and whether the planner it dispatches has yet written a plan. */
export interface FreshReplan {
  at: string;
  /** `operator`, or `feature #<n>` for a feature supervisor. */
  by: string;
  why: string;
  pending: boolean;
}

/**
 * `due`: the plan arrived and its feature has not been asked yet. `pending`: put to the feature supervisor.
 * `none`: no live feature supervisor to ask. `passed`: not answered in time, or its supervisor went away.
 */
export type FeatureReviewStatus =
  'due' | 'pending' | 'none' | 'passed' | 'endorsed' | 'concerns' | 'aligned' | 'misaligned';

export interface FeatureReview {
  status: FeatureReviewStatus;
  feature: number | null;
  note: string | null;
  at: string;
}

export interface PlanCaveat {
  id: string;
  label: string;
  detail: string | null;
}

export interface PlanCaveatAnswer {
  id: string;
  planId: string;
  caveatId: string;
  label: string;
  answer: string;
  at: string;
}

export interface PlanNarrative {
  reason: string | null;
  diagnosis: string | null;
  approach: string | null;
  risks: string | null;
  outOfScope: string | null;
  alternatives: string | null;
  openQuestions: string | null;
  verification: string | null;
  document: string | null;
  evidence: PlanEvidence[];
}

export interface PlanRevision {
  id: string;
  planId: string;
  seq: number;
  narrative: PlanNarrative;
  parts: PlanPartInput[];
  at: string;
}

export type PlanAmendmentAuthor = 'agent' | 'operator';

export type PlanAmendmentStatus = 'pending' | 'applied' | 'declined' | 'superseded';

/** A pending amendment to a running plan with no card up for it, past the time one should have been. → docs/spec/needs-you.md#an-amendment-nobody-was-asked-about */
export interface UncardedAmendment {
  amendmentId: string;
  goal: number;
  author: PlanAmendmentAuthor;
  note: string;
  createdAt: string;
}

export interface PlanAmendment {
  id: string;
  planId: string;
  originRef: string;
  document: string;
  note: string;
  author: PlanAmendmentAuthor;
  authorRef: string | null;
  status: PlanAmendmentStatus;
  resolution: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface PlanEvidence {
  path: string;
  line: number | null;
  note: string | null;
}

export type PartSize = 's' | 'm' | 'l';

type PlanPartStatus = 'pending' | 'ready' | 'dispatched' | 'in_review' | 'merged' | 'concluded' | 'blocked' | 'retired';

export type PartOutcomeKind = 'code' | 'report' | 'determination' | 'human';

export interface PlanPart {
  id: string;
  planId: string;
  slug: string;
  seq: number;
  title: string;
  scope: string;
  touches: string[];
  atoms?: string[];
  rationale: string | null;
  acceptance: string | null;
  acceptanceMet: string[];
  size: PartSize | null;
  expectedKind: PartOutcomeKind | null;
  profile?: string | null;
  coverage?: string | null;
  /** What a user sees change once this part ships, in words; null = nothing a user sees. → docs/spec/planning.md#what-a-user-sees */
  visible?: string | null;
  /** The flag the visible change ships behind; null = none. */
  flag?: string | null;
  outcomeKind: PartOutcomeKind | null;
  outcomeRef: string | null;
  outcomeSummary: string | null;
  dependsOn: string[];
  branch: string | null;
  prNumber: number | null;
  status: PlanPartStatus;
  blockedReason: string | null;
  blockedBy: PlanPartBlocker | null;
  taskId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PlanPartBlocker = 'collision' | 'declined';

export interface PlanInterface {
  name: string;
  signature: string;
  lives: string;
  createdBy: string;
  usedBy: string[];
}

export interface PlanAtomRejection {
  route: string;
  because: string;
}

export interface PlanAtom {
  id: string;
  planId: string;
  slug: string;
  seq: number;
  title: string;
  intent: string;
  touches: string[];
  acceptance: string | null;
  dependsOn: string[];
  rejected: PlanAtomRejection[];
}

export type PlanAtomInput = Omit<PlanAtom, 'id' | 'planId'>;

export type PlanPartInput = Pick<
  PlanPart,
  | 'slug'
  | 'seq'
  | 'title'
  | 'scope'
  | 'touches'
  | 'atoms'
  | 'dependsOn'
  | 'rationale'
  | 'acceptance'
  | 'size'
  | 'expectedKind'
  | 'profile'
  | 'coverage'
  | 'visible'
  | 'flag'
>;
