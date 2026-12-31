import type { LocalQueueDesk } from '../../localQueue/desk.js';
import type { ReviewPublisher } from '../../review/extensionReview.js';
import type { Store } from '../../store/store.js';
import type { ErrorRecorder } from '../../errorLog.js';
import type { PermissionDesk } from '../../agents/permissionDesk.js';
import type {
  Agent,
  AgentAsk,
  HumanTask,
  HumanTaskInput,
  IssueConclusion,
  IssueConclusionVerdict,
  GoalBlock,
  PadDecision,
  PartOutcomeKind,
  PlanPart,
  PrThreadLabel,
  Remedy,
  RetroMissInput,
  FeatureSequenceEdge,
  ScratchEntry,
  ShortfallCause,
  DecisionOutcome,
  Task,
  BugFiling,
  GoalKind,
} from '../../types.js';
import type { ActionSink } from '../../sink/actionSink.js';
import type { TicketFiler } from '../../tickets/filing.js';
import type { PromptTemplates } from '../../dispatcher/promptTemplates.js';
import type { WatchDryRunner } from '../../environments/watchDryRun.js';
import type { watchSourceRefusal } from '../../environments/watchSource.js';
import type { StateQueryDesk } from '../../validation/remote/stateQueries.js';
import type { RemoteReadingDesk } from '../../validation/remote/readings.js';
import type { RemoteListingDesk } from '../../validation/remote/listing.js';
import type { PrRefStyle } from '../../pr/prRef.js';
import type { PrAnswerBounds } from '../../pr/prAnswersPolicy.js';
import type { AssessmentVerdict } from '../assessment.js';
import type { GoalAppraisalVerdictName } from '../goalAppraisal.js';
import type { AreaPathTree } from '../../intake/placement.js';
import type { RemedySubmission } from '../../remedies/remedies.js';
import type { ReviewThreadLabelSubmission } from '../../review/threadLabels.js';
import type { ProjectLabels } from '../../insights/labels.js';
import type { FeatureSummaryInput } from '../../featureSummaries/featureSummary.js';
import type { BotPrRiskInput, BotPrRiskRecorded } from '../../botPrs/riskRecord.js';
import type { AppErrorDetailRead, AppErrorTriageInput, AppErrorTriageRecorded } from '../../appErrors/triageRecord.js';
import type { BotPrOutcomeInput, BotPrOutcomeRecorded } from '../../botPrs/outcome.js';
import type { LocalValidationDesk } from '../../validation/local/desk.js';
import type { LocalRunner } from '../../localRun/runner.js';
import type { LocalRunWatch } from '../../localRun/watch.js';
import type { StepCapabilities } from '../../validation/steps.js';
import type { DiscussionFiles, DiscussionSubject } from '../../discussions/discussionFile.js';
import type { LessonOutcomeDesk } from '../../lessons/outcomeDesk.js';
import type { PostMerge } from '../../supervisor/postMerge.js';
import { issueSubtreeNumber } from '../../issueOrigins.js';
import { issueOrigin } from '../../plans/planning.js';
import { type McpTool, toolJson, type ToolCallResult } from '../protocol.js';

// → docs/spec/tool-channel.md

export interface AgentToolTarget {
  ask(
    agentId: string,
    ask: AgentAsk,
  ): { ok: true; escalationId: string | null; withSupervisor: boolean } | { ok: false; error: string };
  requestHumanTask(
    agentId: string,
    input: HumanTaskInput,
  ): { ok: true; task: HumanTask } | { ok: false; error: string };
  recordProgress(agentId: string, note: string): { ok: true; notedAt: string } | { ok: false; error: string };
  filingTarget(agentId: string): { ok: true; kind: 'bug'; storyNumber: number | null } | { ok: false; error: string };
  linkTicket(agentId: string, ticketRef: string): { ok: true; bug: BugFiling } | { ok: false; error: string };
  recordConclusion(
    agentId: string,
    verdict: IssueConclusionVerdict,
    note: string,
  ): { ok: true; conclusion: IssueConclusion } | { ok: false; error: string };
  recordBlocked(
    agentId: string,
    reason: string,
    note: string,
  ): { ok: true; block: GoalBlock } | { ok: false; error: string };
  recordAssessment(
    agentId: string,
    verdict: AssessmentVerdict,
    summary: string,
    detail: string | null,
    cause: ShortfallCause | null,
    part: string | null,
  ): { ok: true; issueOrigin: string; verdict: AssessmentVerdict } | { ok: false; error: string };
  notePlanVerdict(agentId: string): void;
  recordGoalMet(
    agentId: string,
    summary: string,
    detail: string,
  ): { ok: true; issueOrigin: string } | { ok: false; error: string };
  recordAppraisal(
    agentId: string,
    verdict: GoalAppraisalVerdictName,
    summary: string,
    profile: string | null,
    placement?: { missing?: string[]; parent: number | null; areaPath: string | null; kind?: GoalKind | null },
  ):
    | {
        ok: true;
        issueOrigin: string;
        verdict: GoalAppraisalVerdictName;
        profileHeld: boolean;
      }
    | { ok: false; error: string };
  recordPartOutcome(
    agentId: string,
    kind: PartOutcomeKind,
    summary: string,
    ref: string | null,
  ): { ok: true; part: PlanPart } | { ok: false; error: string };
  appendScratch(
    agentId: string,
    note: string,
    topic: string | null,
    decision: PadDecision | null,
  ): { ok: true; entry: ScratchEntry } | { ok: false; error: string };
  readScratch(agentId: string): { ok: true; padRef: string; entries: ScratchEntry[] } | { ok: false; error: string };
  recordFeatureSummary(
    agentId: string,
    input: FeatureSummaryInput,
  ): { ok: true; featureOrigin: string } | { ok: false; error: string };
  recordBotPrRisk(agentId: string, input: BotPrRiskInput): BotPrRiskRecorded;
  recordAppErrorTriage(agentId: string, input: AppErrorTriageInput): AppErrorTriageRecorded;
  readAppErrorDetail(agentId: string, key: string): Promise<AppErrorDetailRead>;
  recordBotPrOutcome(agentId: string, input: BotPrOutcomeInput): BotPrOutcomeRecorded;
  recordFeatureSequence(
    agentId: string,
    input: { reason: string; unsure: string | null; edges: FeatureSequenceEdge[] },
  ): { ok: true; featureOrigin: string; edges: number; carried: boolean } | { ok: false; error: string };
  recordRetrospective(
    agentId: string,
    summary: string,
    document: string,
    misses: readonly RetroMissInput[] | undefined,
  ): { ok: true; issueOrigin: string } | { ok: false; error: string };
  recordRemedy(
    agentId: string,
    submission: RemedySubmission,
  ): { ok: true; remedy: Remedy } | { ok: false; error: string };
  recordThreadLabel(
    agentId: string,
    submission: ReviewThreadLabelSubmission,
  ): { ok: true; label: PrThreadLabel } | { ok: false; error: string };
}

export interface McpToolDeps {
  store: Store;
  agents: AgentToolTarget;
  profiles?: { name: string; description: string }[];
  areaPaths?: () => AreaPathTree | null;
  reviewModes?: string[];
  reviewAllowSkip?: boolean;
  /** Where a recorded review goes next: `review.publish`'s note only, or the project's `publishReview` slot. */
  reviewPublisher?: Pick<ReviewPublisher, 'publish'>;
  /**
   * `validation.checkSets`. The fence on the authoring tools: absent is **off**, because the two rules
   * that brief an agent to call them are off there too, and a tool that stays callable with nothing
   * asking for it writes a set no rule will ever propose.
   * → docs/spec/validation.md#the-authoring-gate
   */
  checkSets?: boolean;
  permissions?: PermissionDesk;
  /** `config.autoUseAgentDescriptions`: the draft is handed over at the open. Absent is off. */
  autoUseAgentDescriptions?: boolean;
  /** `prAnswers`' length bounds for `pr_answers`. Absent is the defaults. */
  prAnswerBounds?: PrAnswerBounds;
  openPr?: {
    sink: ActionSink;
    defaultBranch: string;
    prompts: PromptTemplates;
    watchLabel: string;
    prRefStyle: PrRefStyle;
  };
  prReply?: PrReplyDesk;
  filing?: TicketFiler;
  watch?: WatchDryRunner;
  /**
   * Some environment declares a `watch`: the one answer the plan's hint, `assess_issue`'s reply and `watch_plan`'s
   * gate read. → docs/spec/post-merge.md#the-planner-at-plan-time-writes-a-hint. Absent is *none*.
   */
  watchHintRequired?: boolean;
  /** The configured environments, for `watch_plan`'s source refusals. */
  watchEnvironments?: Parameters<typeof watchSourceRefusal>[0];
  state?: Pick<StateQueryDesk, 'configured' | 'declare' | 'dryRun'>;
  localValidations?: () => LocalValidationDesk;
  /**
   * The one reader of a run's report. It is a seam here rather than a body in the report tool
   * because folding a report needs the environment's config and its `at` command, and a tool module
   * holds neither — the tool stays an origin fence and a parse call.
   */
  remoteReadings?: () => RemoteReadingDesk;
  /**
   * The one reader of a run's selector listing, and the one writer of `matched`. A seam here for
   * `remoteReadings`' reason: the tool stays an origin fence and a parse call.
   */
  remoteListings?: () => RemoteListingDesk;
  localRun?: () => { runner: LocalRunner; watch: LocalRunWatch };
  /** The local queue's desk, which the queue's worker reports its steps and result to. → docs/spec/local-queue.md */
  localQueue?: () => LocalQueueDesk;
  repoRoot?: string;
  /**
   * What the configured environments declare they can drive, which is the whole of who carries a
   * validation step. Absent is *nothing declared*, so every step is a person's — the direction this
   * has to fail in, because a step wrongly given to a fleet that cannot carry it is dispatched, held
   * and blocking nothing. → docs/spec/validation.md#who-carries-a-step
   */
  stepCapabilities?: StepCapabilities;
  /**
   * Puts the investigate label on an issue, once ever, and folds it onto the stored world. The
   * appraisal awaits it before recording its verdict, so the label is in the world before the
   * verdict can release the planner. → docs/spec/bug-investigation.md#the-label
   */
  investigateLabel?: (issueNumber: number) => Promise<void>;
  /** Answers the appraisal's profile and board asks for the operator. → docs/spec/handled.md */
  handleAppraisal?: (issueNumber: number) => Promise<unknown>;
  /** → docs/spec/discussions.md#what-fleet-agents-write */
  discussions?: {
    files: Pick<DiscussionFiles, 'enabled' | 'add'>;
    subject: (issueNumber: number) => DiscussionSubject;
  };
  /** What `lesson_conclude` does. → docs/spec/repo-lessons.md#the-outcome */
  lessons?: () => LessonOutcomeDesk;
  errors?: ErrorRecorder;
  /** Where `evidence_record` tells a goal's supervisor. → docs/spec/post-merge.md#evidence */
  postMerge?: Pick<PostMerge, 'events' | 'validationRoot'>;
  /** `insights.labels`: the project's labels beyond the core list. → docs/spec/insights.md#labels */
  projectLabels?: ProjectLabels;
}

interface PrReplyDesk {
  proposeReply(input: {
    agentId: string;
    prNumber: number;
    commentId: string | null;
    edits: string | null;
    draft: string;
    resolve: boolean;
    originRef: string;
    reason: string;
  }): Promise<{ outcome: DecisionOutcome; detail: string }>;
}

export interface McpIdentity {
  agent: Agent;
  task: Task;
}

interface StatusEnvelope {
  origin: string | null;
  task: { title: string; status: string };
  awaitingHuman: { prompt: string } | null;
  plan?: { status: string; parts: { slug: string; status: string }[] };
}

function statusEnvelope(store: Store, agent: Agent, task: Task): StatusEnvelope {
  const open = store.escalations.listOpenEscalations().find((e) => e.agentId === agent.id) ?? null;
  const env: StatusEnvelope = {
    origin: task.originRef,
    task: { title: task.title, status: task.status },
    awaitingHuman: open ? { prompt: open.prompt } : null,
  };
  const issue = issueSubtreeNumber(task.originRef);
  const plan = issue === null ? null : store.plans.getPlanByOrigin(issueOrigin(issue));
  if (plan) {
    env.plan = {
      status: plan.status,
      parts: store.plans.listPlanParts(plan.id).map((p) => ({ slug: p.slug, status: p.status })),
    };
  }
  return env;
}

interface ToolContext {
  deps: McpToolDeps;
  agent: Agent;
  task: Task;
  ok: (payload: Record<string, unknown>) => ToolCallResult;
}

export type ToolFactory = (ctx: ToolContext) => Omit<McpTool, 'name'>;

export function buildToolContext(deps: McpToolDeps, identity: McpIdentity): ToolContext {
  const { agent, task } = identity;
  return {
    deps,
    agent,
    task,
    ok: (payload) => toolJson({ ...payload, _status: statusEnvelope(deps.store, agent, task) }),
  };
}
