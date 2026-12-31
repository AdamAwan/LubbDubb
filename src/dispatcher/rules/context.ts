import type { PrAnswerBounds } from '../../pr/prAnswersPolicy.js';
import type { ReviewPublisher, ReviewRouter } from '../../review/extensionReview.js';
import type { DispatchContext } from '../dispatcher.js';
import type { AdmissionId, DispatchRuleId } from '../rules.js';
import type { CooldownPolicy } from '../dispatchCooldown.js';
import type { IssuePickupPolicy } from '../issuePickup.js';
import type { InvestigationStandings } from '../../intake/investigation.js';
import type { PromptTemplates } from '../promptTemplates.js';
import type { LiftableHold, RuleHeld } from '../admission.js';
import type { CiPolicy } from '../../ci/ciPolicy.js';
import type { PrReviewPolicy } from '../../review/policy.js';
import type { PrReviewCharters } from '../../review/prReview.js';
import type { PlanningPolicy } from '../../plans/planning.js';
import type { LocalValidationPolicy } from '../../validation/local/policy.js';
import type { SequenceableFeature } from '../../sequence/sequence.js';
import type { SequenceWait, UnansweredOrderWait } from '../../sequence/readiness.js';
import type {
  Decision,
  FeatureSequence,
  Issue,
  IssueAppraisal,
  IssueConclusion,
  IssueRelative,
  IssueShortfall,
  LocalRun,
  LocalQueueEntry,
  ProofItem,
  LocalValidation,
  Plan,
  PrReview,
  PrReviewRoute,
  PrDescriptionDraft,
  DescriptionAwaitingCheck,
  PrAnswersOwed,
  PrAnswerGaps,
  PrSplitVerdict,
  PullRequest,
  RemoteRunBrief,
  PendingAppErrorTriageRun,
  PendingLessonDraft,
  PendingBotPrRiskRun,
  TaskSummary,
  ValidationCheck,
  ValidationPlanRecord,
  WatchPlanRecord,
  GoalLanding,
  GoalPullRequest,
} from '../../types.js';
import type { PlanRouteVerdict } from '../../plans/planning.js';
import type { PrRefStyle } from '../../pr/prRef.js';

// → docs/spec/dispatch.md (the rule book)

export interface IssueHold {
  held: LiftableHold;
  reason: string;
}

export interface StageContext {
  ctx: DispatchContext;
  now: string;
  raw: unknown[];
  candidates: Candidate[];
  activeOrigins: Set<string>;
  notified: Set<string>;
  dispatchedSignals: Set<string>;
  openPrs: PullRequest[];
  readingBehindFleet: (prNumber: number) => boolean;
  plansByOrigin: Map<string, Plan>;
  conclusions: Map<string, IssueConclusion>;
  shortfallsByOrigin: Map<string, IssueShortfall>;
  appraisals: Map<string, IssueAppraisal>;
  retained: Set<number>;
  liveIssue: (issueNumber: number) => Issue | null;
  partsPlanFor: (issueNumber: number) => Plan | null;
  deliveryParked: (issue: Issue) => boolean;
  appraisalParked: (issue: Issue) => boolean;
  /**
   * The sequence hold, then an unanswered order's hold, then the open-question hold; `sequence: false`
   * for a planned part, which skips only the first. → docs/spec/story-sequencing.md
   */
  issueHold: (issueNumber: number, opts?: { sequence: boolean }) => IssueHold | null;
  /** The appended Discussion section, or ''. → docs/spec/discussions.md#what-agents-read */
  discussionNote: (issueNumber: number) => string;
  /** What a planner, a part's builder or its reviewer must line the work up with, or ''. → docs/spec/feature-supervisor.md#building-to-the-ruling */
  alignmentNote: (issueNumber: number, audience: 'plan' | 'build' | 'review') => string;
  /** Why a goal waits for its feature supervisor's brief before it is planned, or null. → docs/spec/feature-supervisor.md#the-brief */
  briefHold: (issueNumber: number, nowIso: string) => string | null;
  /** The stored signal entries on the goal's feature, module and everyone, or ''. → docs/spec/signals.md#who-reads-them-at-review */
  signalsNote: (issueNumber: number, audience: 'review' | 'description' | 'answers', nowIso: string) => string;
  pinFor: (originRef: string | null) => string | null;
  profileOverrides: ReadonlyMap<string, string>;
  eligibleIssues: { issue: Issue; weight: number }[];
  parentCandidates: IssueRelative[];
  routes: Map<number, PlanRouteVerdict>;
  sequenceWaits: ReadonlyMap<number, SequenceWait>;
  /** Stories an order nobody has answered would hold. → docs/spec/story-sequencing.md */
  unansweredOrderWaits: ReadonlyMap<number, UnansweredOrderWait>;
  sequenceableFeatures: readonly SequenceableFeature[];
  sequences: ReadonlyMap<string, FeatureSequence>;
  validationChecks: Map<string, ValidationCheck[]>;
  /** Each goal's validation plan: the plan's hint, and the planner's stamp once it has run. */
  validationPlans: ReadonlyMap<string, ValidationPlanRecord>;
  /** Each goal's post-deploy watch record, keyed by goal ref. → docs/spec/post-merge.md#the-assessor-on-delivered-writes-the-checks */
  watchPlans: ReadonlyMap<string, WatchPlanRecord>;
  /** Goal refs carrying at least one live watch check, whoever wrote it. */
  watchedGoals: ReadonlySet<string>;
  /** The operator's words on each plan's `watch` caveat tick, keyed by plan id. */
  watchTickWords: ReadonlyMap<string, readonly string[]>;
  appraising: Set<number>;
  investigating: Set<number>;
  investigations: InvestigationStandings;
  /**
   * The cooldown gate every proposing rule shares: reads `dispatchVerdict` for the candidate's
   * origin, queues it as `held: 'cooldown'` inside the gap, and drops it once the cap is spent.
   * Returns whether it was proposed, for a rule that must record having claimed the origin.
   * → docs/spec/dispatch.md#the-re-dispatch-cooldown
   */
  consider: (candidate: Candidate, opts?: ConsiderOptions) => boolean;

  pickup: IssuePickupPolicy;
  cooldown: CooldownPolicy;
  templates: PromptTemplates;
  planning: PlanningPolicy;
  ci: CiPolicy;
  review: PrReviewPolicy;
  reviewCharters: PrReviewCharters;
  reviewRouter: Pick<ReviewRouter, 'dispatchesTriage'>;
  reviewPublisher: Pick<ReviewPublisher, 'note'>;
  prReviews: ReadonlyMap<number, PrReview>;
  prReviewRoutes: ReadonlyMap<number, PrReviewRoute>;
  prSplits: ReadonlyMap<number, PrSplitVerdict>;
  descriptionDrafts: readonly PrDescriptionDraft[];
  uncheckedDescriptions: readonly DescriptionAwaitingCheck[];
  /** Watched, described pull requests with no answers on their head. → docs/spec/pull-request-answers.md */
  answersOwed: readonly PrAnswersOwed[];
  /** Fixes the answers name on the harness's own pull requests. → docs/spec/pull-request-answers.md#striving-for-green */
  answerGaps: ReadonlyMap<number, PrAnswerGaps>;
  prReviewedElsewhere: ReadonlySet<number>;
  defaultBranch: string;
  prRefStyle: PrRefStyle;
  watchNote: string;
  /** What a watch author must know of this deployment's telemetry; '' where no environment declares a `watch`. */
  watchPlanNote: string;
  /** The one watch sentence the working agents keep. → docs/spec/post-merge.md#while-the-work-happens-nothing-is-asked */
  instrumentationNote: string;
  testPartNote: string;
  /** Why a screen the fleet can capture is not a person's by default. → docs/spec/validation.md#who-carries-a-step */
  screenCheckNote: string;
  stateDeclareNote: string;
  /** What each configured environment can drive, and the areas its runner last offered. */
  validationPlanNote: string;
  /**
   * `validation.checkSets`. Read by rule `issue-assess` as well as by the two rules it gates, because
   * the assessor's second output is a check set and the fold asking for it is appended to its prompt.
   * → docs/spec/validation.md#the-authoring-gate
   */
  checkSets: boolean;
  /** `lessons.minGoals` is on: the remedy ask says what a repeat miss can turn into. → docs/spec/repo-lessons.md */
  lessonsOn: boolean;
  /** `prAnswers.skill`, or null where `prAnswers.enabled` is off. → docs/spec/pull-request-answers.md */
  prAnswersSkill: string | null;
  /** `prAnswers`' length bounds, stated in the appended level-and-verdict note. */
  prAnswerBounds: PrAnswerBounds;
  validationRoot: string;
  liveLocalRun: LocalRun | null;
  /** The local queue's running entry, when the queue is on; for a preview, `show` is what to show. → docs/spec/local-queue.md#running-the-head */
  localQueueRun: LocalQueueRunInput | null;
  /** Every live run row, with what the agent must read already rendered. → docs/spec/remote-validation.md */
  remoteRuns: readonly RemoteRunBrief[];
  botPrRiskRun: PendingBotPrRiskRun | null;
  appErrorTriageRun: PendingAppErrorTriageRun | null;
  lessonDraft: PendingLessonDraft | null;
  localValidations: LocalValidation[];
  localValidation: LocalValidationPolicy;
  validationClaimMinutes: number;
  workItemStates: { inReviewState: string; pickupStates: string[] } | null;
  workItemInProgress: { inProgressState: string; pickupStates: string[] } | null;
}

export interface ConsiderOptions {
  /** Raised at the attempt cap. A rule that omits it lets the origin fall silent instead. */
  escalate?: (attempts: number) => RawAction;
  /** Narrows the attempt window — the decisions since a reading, rather than all of them. */
  decisions?: Decision[];
}

export type RawAction = Record<string, unknown> & {
  type: string;
  reason: string;
  rule: DispatchRuleId | null;
  admission?: AdmissionId;
};

export interface Candidate {
  origin: string;
  rule: DispatchRuleId;
  title: string;
  kind: 'code' | 'desk';
  branch: string | null;
  reason: string;
  action: RawAction;
  held?: RuleHeld;
}

export function isActive(t: TaskSummary): boolean {
  return t.status === 'queued' || t.status === 'running' || t.status === 'waiting';
}

/** The local queue's running entry and what its worker is asked to do. */
export interface LocalQueueRunInput {
  entry: LocalQueueEntry;
  items: ProofItem[];
  title: string | null;
  show: string | null;
  /** `localQueue.skill`: the project's skill the run is told to use. */
  skill: string;
  /** The goal's pull requests and landings, which say whether its change is in the checkout. */
  prs: GoalPullRequest[];
  landings: GoalLanding[];
}
