import type {
  GoalBlock,
  GoalLanding,
  BotPrOutcome,
  BotPrRisk,
  FeatureSummary,
  Agent,
  Decision,
  Escalation,
  FeatureSequence,
  GoalPause,
  GoalPriority,
  RankingEntry,
  IssueConclusion,
  IssueAppraisal,
  IssueInvestigation,
  IssueDelivery,
  IssueShortfall,
  Job,
  Plan,
  PlanAmendment,
  PlanAtom,
  PlanPart,
  PriorityOverride,
  ProfileOverride,
  Proposal,
  PrReview,
  PrReviewRoute,
  PrSplitVerdict,
  PrDescriptionDraft,
  DescriptionAwaitingCheck,
  PrAnswersOwed,
  PrAnswerGaps,
  PullRequest,
  Remedy,
  TaskSummary,
  LocalRun,
  LocalValidation,
  RemoteRunBrief,
  PendingAppErrorTriageRun,
  PendingLessonDraft,
  PendingBotPrRiskRun,
  ValidationCheck,
  ValidationPlanRecord,
  WatchPlanRecord,
  PlanCaveatAnswer,
  Shelf,
  WorldEvent,
  WorldSnapshot,
} from '../types.js';
import type { AgentModels, ProfileSource } from '../agents/modelPolicy.js';
import type { ParseResult } from './actions.js';
import type { QueueStatus } from './admission.js';
import type { DispatchRuleId, OwnStageRuleId } from './rules.js';
import type { LocalQueueRunInput, StageContext } from './rules/context.js';
import type { DiscussionReader } from '../discussions/reader.js';

// → docs/spec/dispatch.md

export interface DispatchContext {
  world: WorldSnapshot;
  hiddenPrs?: PullRequest[];
  retainedIssues?: number[];
  modelPins?: { labelPrefix: string; models: AgentModels };
  priorRemedies?: Remedy[];
  /** Outcomes on the current heads of watched bot pull requests. → docs/spec/bot-prs.md#when-ci-fails-on-one */
  botPrOutcomes?: BotPrOutcome[];
  botPrRisks?: BotPrRisk[];
  prReviews?: PrReview[];
  prReviewRoutes?: PrReviewRoute[];
  prSplits?: PrSplitVerdict[];
  descriptionDrafts?: PrDescriptionDraft[];
  uncheckedDescriptions?: DescriptionAwaitingCheck[];
  answersOwed?: PrAnswersOwed[];
  answerGaps?: PrAnswerGaps[];
  prReviewedElsewhere?: ReadonlySet<number>;
  tasks: readonly TaskSummary[];
  agents: Agent[];
  openEscalations: Escalation[];
  /** Blocks a supervisor has not answered yet; they park their goals as an open one does. → docs/spec/guidance.md#a-block */
  supervisorBlocks?: GoalBlock[];
  queuedJobs: Job[];
  standingJobs?: Job[];
  /** Open shelves; a `shelved` one holds its origin. → docs/spec/shelving.md */
  shelves?: Shelf[];
  plans?: Plan[];
  planParts?: PlanPart[];
  planAtoms?: PlanAtom[];
  planAmendments?: PlanAmendment[];
  validationChecks?: ValidationCheck[];
  validationPlans?: ValidationPlanRecord[];
  watchPlans?: WatchPlanRecord[];
  /** Goal refs carrying a live watch check. */
  watchedGoals?: string[];
  /** Answers on plans' `watch` caveat, which reach the watch author with the hint. */
  watchTickAnswers?: PlanCaveatAnswer[];
  localRun?: LocalRun | null;
  /** The local queue's running entry, when the queue is on. → docs/spec/local-queue.md#running-the-head */
  localQueueRun?: LocalQueueRunInput | null;
  localValidations?: LocalValidation[];
  /** Merge commits per goal, read for a local validation running on the integration branch. */
  goalLandings?: GoalLanding[];
  remoteRuns?: RemoteRunBrief[];
  /** The one risk run waiting for its agent, if there is one. → docs/spec/bot-prs.md#the-risk-summary */
  botPrRiskRun?: PendingBotPrRiskRun | null;
  /** The one app error triage run waiting for its agent. → docs/spec/app-errors.md#agent-triage */
  appErrorTriageRun?: PendingAppErrorTriageRun | null;
  /** The one repo-lesson draft waiting for its agent. → docs/spec/repo-lessons.md#drafting-a-lesson */
  lessonDraft?: PendingLessonDraft | null;
  priorityOverrides?: PriorityOverride[];
  goalPriorities?: GoalPriority[];
  /** Items the operator pushed through. → docs/spec/dispatch.md#pushing-one-item-through */
  pushes?: string[];
  /** The current priorities ranking's entries. → docs/spec/priorities.md#applying-the-order */
  priorityRanking?: RankingEntry[];
  goalPauses?: GoalPause[];
  profileOverrides?: ProfileOverride[];
  conclusions?: IssueConclusion[];
  deliveries?: IssueDelivery[];
  deliverySignals?: WorldEvent[];
  shortfalls?: IssueShortfall[];
  appraisals?: IssueAppraisal[];
  investigations?: IssueInvestigation[];
  /** Each issue's discussion file, read at most once a cycle. → docs/spec/discussions.md */
  discussion?: DiscussionReader;
  retrospectiveOrigins?: string[];
  featureStandings?: { number: number; title: string; key: string; lines: string[] }[];
  featureSummaryKeys?: Pick<FeatureSummary, 'originRef' | 'standingKey' | 'standingLines' | 'repeats' | 'repeatKeys'>[];
  featureSequences?: FeatureSequence[];
  agentHeadroom: number;
  recentDecisions: Decision[];
  proposals?: Proposal[];
  rejectionSignals?: WorldEvent[];
}

export interface QueueItem {
  origin: string;
  rule: DispatchRuleId;
  title: string;
  kind: 'code' | 'desk';
  branch: string | null;
  status: QueueStatus;
  reason: string;
  expedited?: boolean;
  /** The operator pushed this item through. → docs/spec/dispatch.md#pushing-one-item-through */
  pushed?: boolean;
  profile?: string | null;
  profileSource?: ProfileSource;
  override?: string;
  ranked?: { rank: number; reason: string };
}

export interface DispatchResult extends ParseResult {
  rationale: string;
  upcoming?: QueueItem[];
}

/**
 * What a supervised cycle does to the rule pipeline's output before ranking: adds its own candidates
 * after a stage, then keeps in `s.raw` and `s.candidates` only what is admitted. → docs/spec/moves.md#the-arbiter
 */
export interface DispatchGate {
  afterStage(rule: OwnStageRuleId, s: StageContext): void;
  admit(s: StageContext): void;
}

export interface Dispatcher {
  decide(ctx: DispatchContext): Promise<DispatchResult>;
}
