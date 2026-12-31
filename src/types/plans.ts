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
  /** Each time the feature supervisor sent the plan back since the operator last did. → docs/spec/feature-supervisor.md#sending-it-back */
  featureSentBack?: FeatureSentBack[];
  /** The feature supervisor's check of the whole once the plan completes. → docs/spec/feature-supervisor.md#the-whole */
  featureCheck: FeatureReview | null;
  /** What the parts meet on, pulled from the planner's prototype. → docs/spec/planning.md#the-prototype-and-the-interfaces */
  interfaces?: PlanInterface[];
  /** What the approval card is drawn from; null = a plan from before cards. → docs/spec/planning.md#what-the-operator-is-shown */
  card?: PlanCard | null;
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
  'due' | 'pending' | 'none' | 'passed' | 'endorsed' | 'concerns' | 'sent_back' | 'aligned' | 'misaligned';

export interface FeatureSentBack {
  feature: number;
  /** What was wrong with its direction, as the planner was told it. */
  note: string;
  at: string;
}

export interface FeatureReview {
  status: FeatureReviewStatus;
  feature: number | null;
  note: string | null;
  at: string;
}

/**
 * How a caveat stands in the way of an approval: `tick` holds it until acknowledged, `choice` and `gap`
 * until one of `options` is picked, and `note` never does. Absent reads as `tick`.
 * → docs/spec/planning.md#what-holds-an-approval
 */
export type PlanCaveatKind = 'tick' | 'note' | 'choice' | 'gap';

export interface PlanCaveat {
  id: string;
  label: string;
  detail: string | null;
  kind?: PlanCaveatKind;
  options?: PlanChoiceOption[];
  /** The option the planner built the plan on. */
  recommended?: string;
}

interface PlanChoiceOption {
  label: string;
  detail: string | null;
}

interface PlanChoice {
  slug: string;
  question: string;
  why: string;
  options: PlanChoiceOption[];
  recommended: string;
}

interface PlanCriterion {
  text: string;
  source: 'ticket' | 'feature';
  /** The parts that meet it; none is a gap. */
  parts: string[];
}

export interface PlanCard {
  purpose: string;
  choices: PlanChoice[];
  criteria: PlanCriterion[];
  /** Whether a before and after picture is held beside the plan, and in what form. */
  picture: PlanPicture['kind'] | null;
}

export interface PlanPicture {
  kind: 'html' | 'text';
  before: string | null;
  after: string;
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

export type PartChange = 'new' | 'reuses' | 'changes' | 'removes';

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
  /** What the part does to what is already there; null = the plan predates the tag. */
  change?: PartChange | null;
  /** What it reuses, changes or removes, or why nothing existing would do. */
  changeNote?: string | null;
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
  | 'change'
  | 'changeNote'
>;
