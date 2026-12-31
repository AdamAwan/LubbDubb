import {
  defaultReviewPublisher,
  defaultReviewRouter,
  type ReviewPublisher,
  type ReviewRouter,
} from '../review/extensionReview.js';
import { investigateLabelFor } from '../watchLabels.js';
import type { Dispatcher, DispatchContext, DispatchGate, DispatchResult, QueueItem } from './dispatcher.js';
import type { RankingEntry } from '../types.js';
import type { PrRefStyle } from '../pr/prRef.js';
import type { ValidatedAction } from './actions.js';
import { parseActions } from './actions.js';
import { pausedIssueNumbers } from '../goalPause.js';
import { type IssuePickupPolicy } from './issuePickup.js';
import { DEFAULT_COOLDOWN, type CooldownPolicy } from './dispatchCooldown.js';
import { type CiPolicy } from '../ci/ciPolicy.js';
import { DISPATCH_PIPELINE, type DispatchRuleId, type OwnStageRuleId, type RuleConditions } from './rules.js';
import { DEFAULT_PR_REVIEW, type PrReviewPolicy } from '../review/policy.js';
import type { PrReviewCharters } from '../review/prReview.js';
import { rankCandidates } from './priorityOverride.js';
import { expeditedOrigins } from './goalPriority.js';
import { candidateParents } from '../issueRelations.js';
import { resolveAgentProfile } from '../agents/modelPolicy.js';
import { prReadRef, refsFinishedSince } from '../world/readPlan.js';
import { DEFAULT_VALIDATION, type ValidationPolicy } from '../validation/policy.js';
import { PromptTemplates, defaultPromptTemplates } from './promptTemplates.js';
import { DEFAULT_PLANNING, issueOrigin, type PlanningPolicy } from '../plans/planning.js';
import { pushedOrigins, pushStarts } from './push.js';
import { type Candidate, type RawAction, type StageContext } from './rules/context.js';
import {
  activeOriginsOf,
  checksByOrigin,
  considerWith,
  cycleLookups,
  watchLookups,
  investigationView,
  issueGates,
  pinResolver,
  planRoutes,
  sequencingView,
  discussionView,
  workItemGates,
} from './ruleDispatcherStage.js';
import { manualJob } from './rules/manualJob.js';
import { prConcerns } from './rules/prConcerns.js';
import { prReviewTriage } from './rules/prReviewTriage.js';
import { prSplit } from './rules/prSplit.js';
import { prDescribe } from './rules/prDescribe.js';
import { prDescriptionCheck } from './rules/prDescriptionCheck.js';
import { prAnswers } from './rules/prAnswers.js';
import { DEFAULT_PR_ANSWERS, type PrAnswerBounds, type PrAnswersPolicy } from '../pr/prAnswersPolicy.js';
import { workItemInReview } from './rules/workItemInReview.js';
import { workItemBackToPickup } from './rules/workItemBackToPickup.js';
import { workItemInProgress } from './rules/workItemInProgress.js';
import { issueAppraisal } from './rules/issueAppraisal.js';
import { issueInvestigate } from './rules/issueInvestigate.js';
import { issuePlan } from './rules/issuePlan.js';
import { issueAssess } from './rules/issueAssess.js';
import { issueShortfall } from './rules/issueShortfall.js';
import { issueRetro } from './rules/issueRetro.js';
import { planAmendment } from './rules/planAmendment.js';
import { planApproval } from './rules/planApproval.js';
import { planBlocked } from './rules/planBlocked.js';
import { planPart } from './rules/planPart.js';
import { localValidation } from './rules/localValidation.js';
import { localQueueRun } from './rules/localQueueRun.js';
import { localValidationFix } from './rules/localValidationFix.js';
import { validateCheck } from './rules/validateCheck.js';
import { DEFAULT_LOCAL_VALIDATION, type LocalValidationPolicy } from '../validation/local/policy.js';
import { featureSummary } from './rules/featureSummary.js';
import { featureSequence } from './rules/featureSequence.js';
import { validationFailed } from './rules/validationFailed.js';
import { validationPlan } from './rules/validationPlan.js';
import { watchPlan } from './rules/watchPlan.js';
import { validationPlanApproval } from './rules/validationPlanApproval.js';
import { remoteValidation } from './rules/remoteValidation.js';
import { botPrRisk } from './rules/botPrRisk.js';
import { appErrorTriage } from './rules/appErrorTriage.js';
import { repoLesson } from './rules/repoLesson.js';

// → docs/spec/dispatch.md

export const STAGES: Record<OwnStageRuleId, (s: StageContext) => void> = {
  'manual-job': manualJob,
  'local-queue-run': localQueueRun,
  'pr-review-triage': prReviewTriage,
  'pr-split': prSplit,
  'pr-describe': prDescribe,
  'pr-description-check': prDescriptionCheck,
  'pr-answers': prAnswers,
  'pr-ci-failing': prConcerns,
  'work-item-in-progress': workItemInProgress,
  'work-item-in-review': workItemInReview,
  'work-item-back-to-pickup': workItemBackToPickup,
  'issue-appraisal': issueAppraisal,
  'issue-investigate': issueInvestigate,
  'issue-plan': issuePlan,
  'issue-assess': issueAssess,
  'issue-shortfall': issueShortfall,
  'issue-retro': issueRetro,
  'plan-approval': planApproval,
  'plan-amendment': planAmendment,
  'plan-blocked': planBlocked,
  'plan-part': planPart,
  'local-validation': localValidation,
  'local-validation-fix': localValidationFix,
  'validation-plan': validationPlan,
  'watch-plan': watchPlan,
  'validation-plan-approval': validationPlanApproval,
  'validate-check': validateCheck,
  'remote-validation': remoteValidation,
  'validation-failed': validationFailed,
  'repo-lesson': repoLesson,
  'bot-pr-risk': botPrRisk,
  'app-error-triage': appErrorTriage,
  'feature-summary': featureSummary,
  'feature-sequence': featureSequence,
};

interface RuleDispatcherOptions {
  pickup?: Partial<IssuePickupPolicy>;
  cooldown?: Partial<CooldownPolicy>;
  templates?: PromptTemplates;
  defaultBranch?: string;
  planning?: Partial<PlanningPolicy>;
  ci?: Partial<CiPolicy>;
  validation?: Partial<ValidationPolicy>;
  validationRoot?: string;
  prRefStyle?: PrRefStyle;
  review?: Partial<PrReviewPolicy>;
  reviewCharters?: PrReviewCharters;
  reviewRouter?: ReviewRouter;
  reviewPublisher?: ReviewPublisher;
  watchNote?: string;
  /** What a part's builder or reviewer must line the work up with. → docs/spec/feature-supervisor.md#building-to-the-ruling */
  alignmentNote?: (issueNumber: number, audience: 'plan' | 'build' | 'review') => string;
  /** Why a goal waits for a brief before it is planned. → docs/spec/feature-supervisor.md#the-brief */
  briefHold?: (issueNumber: number, nowIso: string) => string | null;
  /** The stored signal entries a pull request's reviewers are handed. → docs/spec/signals.md#who-reads-them-at-review */
  signalsNote?: (issueNumber: number, audience: 'review' | 'description' | 'answers', nowIso: string) => string;
  watchPlanNote?: string;
  instrumentationNote?: string;
  localValidation?: () => LocalValidationPolicy;
  testPartNote?: string;
  screenCheckNote?: string;
  stateDeclareNote?: string;
  remoteValidationOn?: boolean;
  checkSets?: boolean;
  validationPlanNote?: string;
  /** `lessons.minGoals` is on: rule `repo-lesson` is inert where it is not. */
  lessonsOn?: boolean;
  /** `prAnswers`: rule `pr-answers` is inert where it is off or absent. → docs/spec/pull-request-answers.md */
  prAnswers?: PrAnswersPolicy;
}

interface ReviewSeams {
  reviewRouter: ReviewRouter;
  reviewPublisher: ReviewPublisher;
}

function reviewSeamsOf(opts: RuleDispatcherOptions, review: PrReviewPolicy): ReviewSeams {
  return {
    reviewRouter: opts.reviewRouter ?? defaultReviewRouter(),
    reviewPublisher: opts.reviewPublisher ?? defaultReviewPublisher(review),
  };
}

function answersSkillOf(policy: PrAnswersPolicy | undefined): string | null {
  return policy?.enabled ? policy.skill : null;
}

export class RuleDispatcher implements Dispatcher {
  private readonly pickup: IssuePickupPolicy;
  private readonly cooldown: CooldownPolicy;
  private readonly templates: PromptTemplates;
  private readonly defaultBranch: string;
  private readonly prRefStyle: PrRefStyle;
  private readonly notes: PromptNotes;
  private readonly planning: PlanningPolicy;
  private readonly validation: Pick<ValidationPolicy, 'desktopClaimMinutes'>;
  private readonly validationRoot: string;
  private readonly localValidation: () => LocalValidationPolicy;
  private readonly remoteValidationOn: boolean;
  private readonly checkSets: boolean;
  private readonly lessonsOn: boolean;
  private readonly prAnswersSkill: string | null;
  private readonly prAnswerBounds: PrAnswerBounds;
  private readonly review: PrReviewPolicy;
  private readonly reviewCharters: PrReviewCharters;
  private readonly reviewSeams: ReviewSeams;
  private ci: CiPolicy;

  constructor(opts: RuleDispatcherOptions = {}) {
    const {
      templates = defaultPromptTemplates(),
      defaultBranch = 'main',
      validation = {},
      validationRoot = '.lubbdubb/validation',
      prRefStyle = '#',
      review = {},
      reviewCharters = { routing: null, modes: {} },
      localValidation = () => DEFAULT_LOCAL_VALIDATION,
      remoteValidationOn = false,
      checkSets = false,
      lessonsOn = false,
    } = opts;
    this.lessonsOn = lessonsOn;
    this.prAnswersSkill = answersSkillOf(opts.prAnswers);
    this.prAnswerBounds = { ...DEFAULT_PR_ANSWERS, ...opts.prAnswers };
    this.remoteValidationOn = remoteValidationOn;
    this.checkSets = checkSets;
    this.notes = promptNotes(opts);
    this.review = { ...DEFAULT_PR_REVIEW, ...review };
    this.reviewCharters = reviewCharters;
    this.reviewSeams = reviewSeamsOf(opts, this.review);
    this.validation = {
      desktopClaimMinutes: validation.desktopClaimMinutes ?? DEFAULT_VALIDATION.desktopClaimMinutes,
    };
    this.validationRoot = validationRoot;
    this.localValidation = localValidation;
    this.defaultBranch = defaultBranch;
    this.prRefStyle = prRefStyle;
    this.ci = ciPolicyOf(opts.ci);
    this.planning = planningPolicyOf(opts.planning);
    this.templates = templates;
    this.pickup = pickupPolicyOf(opts.pickup);
    this.cooldown = cooldownPolicyOf(opts.cooldown);
  }

  /**
   * Re-seat the CI policy on a running dispatcher. The constructor takes a copy, so without
   * this a config reload leaves the cockpit drawing one policy while this ran another.
   *
   * @public — reached structurally, as `CiPolicyHolder` in `src/configApply.ts`.
   */
  setCiPolicy(ci: CiPolicy): void {
    this.ci = ciPolicyOf(ci);
  }

  async decide(ctx: DispatchContext, gate?: DispatchGate): Promise<DispatchResult> {
    const s = this.stageContext(ctx);

    const conditions: RuleConditions = {
      workItemStates: s.workItemStates !== null,
      workItemInProgress: s.workItemInProgress !== null,
      review: this.review.enabled,
      sequencer: this.pickup.sequencing === 'full',
      remoteValidation: this.remoteValidationOn,
      checkSets: this.checkSets,
      watch: this.notes.watchPlanNote !== '',
      lessons: this.lessonsOn,
      prAnswers: this.prAnswersSkill !== null,
    };
    for (const rule of DISPATCH_PIPELINE) {
      if (rule.emittedBy !== undefined) continue;
      if (rule.enabled && !rule.enabled(conditions)) continue;
      STAGES[rule.id](s);
      gate?.afterStage(rule.id, s);
    }
    gate?.admit(s);

    const expedited = expeditedFor(ctx, s.openPrs, this.pickup.containerTypes);
    const pushed = pushedOrigins(ctx.pushes ?? []);
    const lead = new Map((ctx.priorityRanking ?? []).map((e) => [e.origin, e]));
    const ranked = rankCandidates(ctx, s.candidates, expedited, pushed, lead);

    const upcoming = this.slice(ctx, s, ranked, (origin) => queueFlags(origin, expedited, lead, pushed));

    if (s.raw.length === 0) {
      s.raw.push({ type: 'no_op', rule: 'idle', reason: 'Nothing actionable this cycle.' } satisfies RawAction);
    }

    const parsed = parseActions(s.raw);
    return {
      ...parsed,
      rationale: buildRationale(parsed.actions),
      upcoming,
    };
  }

  /** Walks the ranked candidates: dispatches what fits the headroom, or a push's one start over it, and queues the rest. */
  private slice(
    ctx: DispatchContext,
    s: StageContext,
    ranked: readonly Candidate[],
    flagOf: (origin: string) => Pick<QueueItem, 'expedited' | 'ranked' | 'pushed'>,
  ): QueueItem[] {
    let headroom = ctx.agentHeadroom;
    const priceOf = (
      origin: string,
      rule: DispatchRuleId,
    ): Pick<QueueItem, 'profile' | 'profileSource' | 'override'> => {
      const override = s.profileOverrides.get(origin);
      const resolved = resolveAgentProfile(ctx.modelPins?.models, rule, s.pinFor(origin));
      return {
        profile: resolved?.name ?? null,
        ...(resolved ? { profileSource: resolved.source } : {}),
        ...(override === undefined ? {} : { override }),
      };
    };
    const upcoming: QueueItem[] = [];
    const overCap = pushStarts(ctx.pushes ?? []);
    for (const c of ranked) {
      if (s.activeOrigins.has(c.origin)) continue;
      const { origin, rule, title, kind, branch, reason } = c;
      const flag = flagOf(origin);
      const priced = priceOf(origin, rule);
      const over = c.held === undefined && overCap(origin);
      if (c.held) {
        upcoming.push({ origin, rule, title, kind, branch, status: c.held, reason, ...flag, ...priced });
      } else if (over || headroom > 0) {
        s.raw.push(pinAction(c.action, s.pinFor(c.origin), over));
        s.activeOrigins.add(origin);
        headroom -= 1;
        upcoming.push({ origin, rule, title, kind, branch, status: 'dispatching', reason, ...flag, ...priced });
      } else {
        upcoming.push({ origin, rule, title, kind, branch, status: 'waiting', reason, ...flag, ...priced });
      }
    }

    return upcoming;
  }

  private stageContext(ctx: DispatchContext): StageContext {
    const raw: unknown[] = [];
    const activeOrigins = activeOriginsOf(ctx);
    const candidates: Candidate[] = [];
    const now = ctx.world.takenAt;

    const plansByOrigin = new Map((ctx.plans ?? []).map((p) => [p.originRef, p]));

    const profileOverrides = new Map((ctx.profileOverrides ?? []).map((o) => [o.origin, o.profile]));

    // The pause set is folded in per cycle, not at boot: a policy snapshotted once
    // would go on dispatching under a Feature an operator paused ten minutes ago.
    const pickup: IssuePickupPolicy = {
      ...this.pickup,
      pausedIssues: pausedIssueNumbers(ctx.goalPauses ?? [], ctx.world.issues, this.pickup.containerTypes),
    };

    const openPrs = ctx.hiddenPrs?.length ? [...ctx.world.pullRequests, ...ctx.hiddenPrs] : ctx.world.pullRequests;

    const behind = refsFinishedSince(ctx.tasks, openPrs, now);

    const gates = issueGates(ctx, pickup, openPrs);
    const { retained } = gates;

    const investigations = investigationView(ctx, pickup);
    const issueByNumber = new Map(ctx.world.issues.map((i) => [i.number, i]));
    const sequencing = sequencingView(ctx, pickup);

    return {
      ...cycleLookups(ctx),
      ...watchLookups(ctx),
      ...gates,
      ...sequencing,
      ...discussionView(
        ctx,
        sequencing.sequenceWaits,
        plansByOrigin,
        issueByNumber,
        this.pickup.containerTypes,
        sequencing.unansweredOrderWaits,
      ),
      ...this.policies(),
      ...workItemGates(pickup),
      ctx,
      now,
      raw,
      candidates,
      activeOrigins,
      openPrs,
      readingBehindFleet: (prNumber: number) => behind.has(prReadRef(prNumber)),
      plansByOrigin,
      liveIssue: (issueNumber: number) => (retained.has(issueNumber) ? null : (issueByNumber.get(issueNumber) ?? null)),
      partsPlanFor: (issueNumber: number) => {
        const plan = plansByOrigin.get(issueOrigin(issueNumber));
        if (!plan || (plan.status !== 'active' && plan.status !== 'complete')) return null;
        return plan;
      },
      profileOverrides,
      pinFor: pinResolver(ctx, plansByOrigin, profileOverrides),
      parentCandidates: candidateParents(ctx.world.issues, pickup.containerTypes),
      routes: planRoutes(ctx, gates.eligibleIssues, plansByOrigin, this.cooldown),
      validationChecks: checksByOrigin(ctx.validationChecks ?? []),
      appraising: new Set<number>(),
      investigating: new Set<number>(),
      investigations,
      consider: considerWith(ctx, this.cooldown, raw, candidates),
      pickup,
    };
  }

  private policies(): Pick<
    StageContext,
    | 'cooldown'
    | 'templates'
    | 'planning'
    | 'ci'
    | 'review'
    | 'reviewCharters'
    | 'reviewRouter'
    | 'reviewPublisher'
    | 'defaultBranch'
    | 'prRefStyle'
    | keyof PromptNotes
    | 'checkSets'
    | 'lessonsOn'
    | 'prAnswersSkill'
    | 'prAnswerBounds'
    | 'validationRoot'
    | 'localValidation'
    | 'validationClaimMinutes'
  > {
    return {
      cooldown: this.cooldown,
      templates: this.templates,
      planning: this.planning,
      ci: this.ci,
      review: this.review,
      reviewCharters: this.reviewCharters,
      ...this.reviewSeams,
      defaultBranch: this.defaultBranch,
      prRefStyle: this.prRefStyle,
      ...this.notes,
      checkSets: this.checkSets,
      lessonsOn: this.lessonsOn,
      prAnswersSkill: this.prAnswersSkill,
      prAnswerBounds: this.prAnswerBounds,
      validationRoot: this.validationRoot,
      localValidation: this.localValidation(),
      validationClaimMinutes: this.validation.desktopClaimMinutes,
    };
  }
}

type PromptNotes = Pick<
  StageContext,
  | 'watchNote'
  | 'watchPlanNote'
  | 'instrumentationNote'
  | 'testPartNote'
  | 'screenCheckNote'
  | 'validationPlanNote'
  | 'stateDeclareNote'
  | 'alignmentNote'
  | 'briefHold'
  | 'signalsNote'
>;

function promptNotes(opts: RuleDispatcherOptions): PromptNotes {
  const {
    watchNote = '',
    watchPlanNote = '',
    instrumentationNote = '',
    testPartNote = '',
    screenCheckNote = '',
    validationPlanNote = '',
    stateDeclareNote = '',
    alignmentNote = () => '',
    briefHold = () => null,
    signalsNote = () => '',
  } = opts;
  return {
    watchNote,
    watchPlanNote,
    instrumentationNote,
    testPartNote,
    screenCheckNote,
    validationPlanNote,
    stateDeclareNote,
    alignmentNote,
    briefHold,
    signalsNote,
  };
}

function ciPolicyOf(ci: Partial<CiPolicy> = {}): CiPolicy {
  return { checks: ci.checks ?? [] };
}

function planningPolicyOf(planning: Partial<PlanningPolicy> = {}): PlanningPolicy {
  return {
    maxConcurrentPartsPerIssue: planning.maxConcurrentPartsPerIssue ?? DEFAULT_PLANNING.maxConcurrentPartsPerIssue,
    gitFetchIntervalMs: planning.gitFetchIntervalMs ?? DEFAULT_PLANNING.gitFetchIntervalMs,
    fileBudget: planning.fileBudget ?? DEFAULT_PLANNING.fileBudget,
  };
}

function pickupPolicyOf(pickup: Partial<IssuePickupPolicy> = {}): IssuePickupPolicy {
  return {
    ...pickup,
    priorityLabels: pickup.priorityLabels ?? {},
    defaultPriority: pickup.defaultPriority ?? 0,
    investigateLabel: pickup.investigateLabel ?? investigateLabelFor(''),
  };
}

function cooldownPolicyOf(cooldown: Partial<CooldownPolicy> = {}): CooldownPolicy {
  return {
    maxAttempts: cooldown.maxAttempts ?? DEFAULT_COOLDOWN.maxAttempts,
    cooldownMs: cooldown.cooldownMs ?? DEFAULT_COOLDOWN.cooldownMs,
  };
}

function expeditedFor(
  ctx: DispatchContext,
  openPrs: StageContext['openPrs'],
  containerTypes: string[] | undefined,
): ReturnType<typeof expeditedOrigins> {
  return expeditedOrigins(
    ctx.goalPriorities ?? [],
    {
      openPrs,
      issues: ctx.world.issues,
      plans: ctx.plans ?? [],
      parts: ctx.planParts ?? [],
    },
    containerTypes,
  );
}

function queueFlags(
  origin: string,
  expedited: (origin: string) => boolean,
  lead: ReadonlyMap<string, RankingEntry>,
  pushed: (origin: string) => boolean,
): Pick<QueueItem, 'expedited' | 'ranked' | 'pushed'> {
  const placed = lead.get(origin);
  return {
    ...(expedited(origin) ? { expedited: true } : {}),
    ...(pushed(origin) ? { pushed: true } : {}),
    ...(placed ? { ranked: { rank: placed.rank, reason: placed.reason } } : {}),
  };
}

function pinAction(action: RawAction, profile: string | null, overCap: boolean): RawAction {
  const pinned = profile === null ? action : { ...action, profile };
  return overCap ? { ...pinned, pushed: true } : pinned;
}

function buildRationale(actions: ValidatedAction[]): string {
  if (actions.length === 1 && actions[0]?.type === 'no_op') return 'Rule dispatcher: nothing actionable.';
  return `Rule dispatcher chose ${actions.length} action(s): ` + actions.map((a) => a.type).join(', ');
}
