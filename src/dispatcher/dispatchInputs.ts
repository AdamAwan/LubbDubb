import { blocksWithSupervisor } from '../escalation/blocked.js';
import type { Store } from '../store/store.js';
import { goalPullRequests } from '../localQueue/goalPrs.js';
import { rejectionSignalQuery } from '../proposals/proposals.js';
import { answerGaps, prsOwedAnswers } from '../pr/prAnswers.js';
import type { DispatchContext } from './dispatcher.js';

// → docs/spec/dispatch.md

const PRIOR_REMEDY_ROWS = 40;

type PulseReadings = Pick<
  DispatchContext,
  | 'world'
  | 'hiddenPrs'
  | 'retainedIssues'
  | 'tasks'
  | 'agents'
  | 'queuedJobs'
  | 'plans'
  | 'planParts'
  | 'conclusions'
  | 'deliveries'
  | 'deliverySignals'
  | 'shortfalls'
  | 'appraisals'
  | 'retrospectiveOrigins'
  | 'recentDecisions'
  | 'prReviews'
  | 'prReviewRoutes'
  | 'featureStandings'
  | 'remoteRuns'
  | 'modelPins'
  | 'agentHeadroom'
  | 'discussion'
>;

/**
 * `watched`: some environment declares a `watch`. Where none does, the watch's three reads are skipped.
 * `localQueueOn`: the queue's run is dispatched, and rule `local-validation` stands down. → docs/spec/local-queue.md
 */
export function buildDispatchInputs(
  store: Store,
  pulse: PulseReadings,
  flags: { watched?: boolean; localQueueOn?: () => boolean; localQueueSkill?: () => string } = {},
): DispatchContext {
  const watched = flags.watched ?? false;
  const localQueueOn = flags.localQueueOn?.() ?? false;
  const proposals = store.escalations.listProposals();
  const signals = rejectionSignalQuery(proposals);
  const featureStandings = pulse.featureStandings ?? [];
  const botHeads = pulse.world.pullRequests
    .filter((pr) => pr.botAuthored === true && pr.headSha)
    .map((pr) => ({ prNumber: pr.number, headSha: pr.headSha! }));
  const localValidations = localQueueOn
    ? []
    : [
        ...store.localValidations.listOpenLocalValidations(),
        ...store.localValidations.listLocalValidationsAwaitingFix(),
      ];
  return {
    ...pulse,
    openEscalations: store.escalations.listOpenEscalations(),
    supervisorBlocks: blocksWithSupervisor(store),
    standingJobs: store.jobs.listStandingJobs(),
    shelves: store.shelves.open(),
    planAtoms: store.plans.listAllPlanAtoms(),
    planAmendments: store.plans.listPendingPlanAmendments(),
    validationChecks: store.validation.listAllValidationChecks(),
    validationPlans: store.validation.listValidationPlanRecords(),
    ...(watched
      ? {
          watchPlans: store.watches.listWatchPlanRecords(),
          watchedGoals: store.watches.listWatchedGoalRefs(),
          watchTickAnswers: store.plans.listWatchCaveatAnswers(),
        }
      : {}),
    localRun: store.localRuns.liveLocalRun(),
    localQueueRun: localQueueOn ? localQueueRunOf(store, pulse, flags.localQueueSkill) : null,
    botPrRiskRun: store.botPrRisks.pendingRun(),
    appErrorTriageRun: store.appErrorTriage.pendingRun(),
    lessonDraft: store.lessons.pendingDraft(),
    localValidations,
    goalLandings: localValidations.length === 0 ? [] : store.environments.listGoalLandings(),
    featureSummaryKeys:
      featureStandings.length === 0
        ? []
        : store.tickets.listFeatureSummaries().map((f) => ({
            originRef: f.originRef,
            standingKey: f.standingKey,
            standingLines: f.standingLines,
            repeats: f.repeats,
            repeatKeys: f.repeatKeys,
          })),
    featureSequences: store.sequences.listFeatureSequences(),
    proposals,
    rejectionSignals: signals ? store.world.listWorldEventsSince(signals.since, signals.refs) : [],
    priorityOverrides: store.priority.listPriorityOverrides(),
    goalPriorities: store.priority.listGoalPriorities(),
    pushes: store.priority.listPushes().map((p) => p.origin),
    priorityRanking: store.rankings.currentRanking()?.entries ?? [],
    goalPauses: store.pauses.listGoalPauses(),
    profileOverrides: store.profileOverrides.listProfileOverrides(),
    priorRemedies: [
      ...store.remedies.listRecentRemedies('ci', PRIOR_REMEDY_ROWS),
      ...store.remedies.listRecentRemedies('review', PRIOR_REMEDY_ROWS),
    ],
    botPrOutcomes: store.botPrOutcomes.onHeads(botHeads),
    botPrRisks: store.botPrRisks
      .risksFor(botHeads.map((h) => h.prNumber))
      .filter((r) => botHeads.some((h) => h.prNumber === r.prNumber && h.headSha === r.headSha)),
    prSplits: store.prSplits.listPrSplitVerdicts(),
    descriptionDrafts: store.prDescriptions.pendingDrafts(),
    uncheckedDescriptions: store.prDescriptions.uncheckedDescriptions(),
    answersOwed: answersOwedOf(store, pulse),
    answerGaps: answerGapsOf(store, pulse),
    prReviewedElsewhere: store.prReviewExternals.prsReviewedElsewhere(),
    investigations: store.investigations.list(),
  };
}

function answerGapsOf(store: Store, pulse: PulseReadings): DispatchContext['answerGaps'] {
  const prs = pulse.world.pullRequests;
  const opened = store.prDescriptions.bodiesOnRecord(prs.map((pr) => pr.number)).map((b) => b.prNumber);
  return answerGaps({
    pullRequests: prs,
    answers: opened.flatMap((n) => store.prReviews.answersOf(n) ?? []),
    harnessOpened: new Set(opened),
  });
}

function answersOwedOf(store: Store, pulse: PulseReadings): DispatchContext['answersOwed'] {
  const prs = pulse.world.pullRequests;
  return prsOwedAnswers({
    pullRequests: prs,
    issues: pulse.world.issues,
    answeredHeads: store.prReviews.answeredHeads(),
    bodiesOnRecord: store.prDescriptions.bodiesOnRecord(prs.map((pr) => pr.number)),
    owed: new Set([
      ...store.prDescriptions.unpushedDescriptions().map((p) => p.prNumber),
      ...store.prDescriptions.unpushedDrafts().map((p) => p.prNumber),
    ]),
  });
}

function localQueueRunOf(
  store: Store,
  pulse: PulseReadings,
  skillOf: (() => string) | undefined,
): DispatchContext['localQueueRun'] {
  const skill = skillOf?.() ?? 'test-local';
  const entry = store.localQueue.running();
  if (entry === null || entry.kind === 'look' || entry.dispatchedAt !== null || entry.commit === null) return null;
  const title = pulse.world.issues.find((i) => i.number === entry.goal)?.title ?? null;
  const basis = {
    prs: goalPullRequests(store, entry.goal, pulse.world),
    landings: store.environments.listGoalLandings(),
  };
  if (entry.kind === 'preview')
    return {
      entry,
      items: [],
      title,
      show: entry.show ?? store.localQueue.previews.forEntry(entry.id)?.show ?? null,
      skill,
      ...basis,
    };
  const plan = store.supervisor.newestProofPlan(entry.goal);
  const wanted = new Set(entry.items);
  const items = (plan?.items ?? []).filter((i) => i.kind === 'local' && (wanted.size === 0 || wanted.has(i.id)));
  return { entry, items, title, show: null, skill, ...basis };
}
