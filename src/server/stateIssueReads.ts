import type {
  Issue,
  IssueAppraisal,
  IssueRelative,
  IssueDelivery,
  Retrospective,
  ScratchPadSummary,
} from '../types.js';
import { issueCommentRef } from './refUrls.js';
import { isAreaPathMissing, placementAsks, type AreaPathTree, type PlacementTypePolicy } from '../intake/placement.js';
import { issuePickupStatus, type IssuePickupContext } from '../dispatcher/issuePickup.js';
import { issueConclusionOrigin, resolveIssueConclusion } from '../issueConclusion.js';
import { rollUpIssueSpend } from '../insights/issueSpend.js';
import { retainedRunIssues } from '../runs/runs.js';
import { deliveryHold } from '../delivery/delivery.js';
import { validationVerdict } from '../validation/verdict.js';
import { resolveModelTag } from '../modelLabels.js';
import { once, type ContextReadsOn } from './stateReads.js';
import { localValidationView } from './stateLocalRunViews.js';
import { investigationStanding } from '../intake/investigation.js';
import { pauseByIssue } from '../goalPause.js';

// → docs/spec/16-http-api.md

export type IssueReadsOn = ContextReadsOn & ReturnType<typeof issueReads>;

export function issueReads(r: ContextReadsOn) {
  const { system, store, connector, config, world, tasks, agents, issueRuns, runByOrigin } = r;
  const workNodes = once(() => store.graph.listWorkNodes());
  const spend = once(() =>
    rollUpIssueSpend({
      agents: agents(),
      tasks,
      nodes: workNodes(),
      localRuns: store.localRuns.listLocalRuns(),
    }),
  );
  const placementCtx: PlacementContext = {
    areaTree: system.areaPaths.current(),
    canPlace: connector.canPlaceWorkItem(),
    types: { containerTypes: config.issueContainerTypes, parentedTypes: config.issueParentedTypes },
  };
  const enrichIssue = issueEnricher(r, spend, placementCtx);
  const retainedRuns = () => {
    const retained = retainedRunIssues(issueRuns, world.issues);
    const mirrored = new Map(store.tickets.readTrackerItems(retained.map((i) => i.number)).map((t) => [t.number, t]));
    const parentOf = retainedParents(store, world.issues, [...mirrored.values()]);
    return retained.flatMap((issue) => {
      const run = runByOrigin.get(issueConclusionOrigin(issue.number));
      if (run === undefined) return [];
      const ticket = mirrored.get(issue.number);
      return [
        {
          ...enrichIssue(ticket?.parent === undefined ? issue : { ...issue, parent: parentOf(ticket.parent) }),
          stale: {
            lastSeenAt: run.updatedAt,
            tracker: ticket
              ? { state: ticket.state, workItemState: ticket.workItemState, changedAt: ticket.changedAt }
              : null,
          },
        },
      ];
    });
  };
  return { workNodes, spend, placementCtx, retainedRuns, enrichIssue };
}

/** A closed goal is gone from the world, so its parent is read from the tracker mirror. → docs/spec/11-needs-you.md#owners-on-the-line */
function retainedParents(
  store: ContextReadsOn['store'],
  live: readonly Issue[],
  tickets: readonly { parent?: { number: number } | null }[],
) {
  const wanted = tickets.flatMap((t) => (t.parent == null ? [] : [t.parent.number]));
  const known = new Map(store.tickets.readTrackerItems(wanted).map((t) => [t.number, t]));
  return (parent: { number: number; title: string } | null): IssueRelative | null => {
    if (parent === null) return null;
    const read = live.find((i) => i.number === parent.number) ?? known.get(parent.number);
    return {
      number: parent.number,
      title: read?.title ?? parent.title,
      issueType: read?.issueType ?? '',
      workItemState: read?.workItemState ?? '',
      state: read?.state ?? 'open',
    };
  };
}

function issueEnricher(
  r: ContextReadsOn,
  spend: () => ReturnType<typeof rollUpIssueSpend>,
  placementCtx: PlacementContext,
) {
  const { system, store, config, opts, runByOrigin, pickupCtx, conclusions, planByOrigin, planPartsOf } = r;
  const { shortfallsByOrigin, deliveriesByOrigin, appraisalsByOrigin, padsByOrigin, instructionsByOrigin } = r;
  const { checksByGoal } = r;
  const goalPriorities = once(
    () => new Map(store.priority.listGoalPriorities().map((g) => [g.originRef, { since: g.since }])),
  );
  const snoozes = once(() =>
    pauseByIssue(store.pauses.listGoalPauses(), r.world.issues, system.issuePickup.containerTypes),
  );
  const localValidations = once(
    () => new Map(store.localValidations.listLatestLocalValidations().map((v) => [v.originRef, v])),
  );
  const liveLocalRun = once(() => store.localRuns.liveLocalRun());
  const validationChecksFor = (origin: string): ReturnType<typeof validationVerdict> | null => {
    const checks = checksByGoal().get(origin) ?? [];
    return checks.length === 0 ? null : validationVerdict(checks);
  };
  return (issue: Issue) => {
    const origin = issueConclusionOrigin(issue.number);
    const run = runByOrigin.get(origin);
    const investigation = investigationStanding(pickupCtx().investigations, issue.number);
    return {
      ...issue,
      pickup: issuePickupStatus(issue, pickupCtx()),
      conclusion: resolveIssueConclusion(
        conclusions().get(origin) ?? null,
        planByOrigin().get(origin) ?? null,
        planPartsOf(origin),
        shortfallsByOrigin().get(origin) ?? null,
      ),
      shortfall: shortfallsByOrigin().get(origin) ?? null,
      delivery: standingDelivery(deliveriesByOrigin().get(origin), issue, pickupCtx()),
      appraisal: appraisalVerdictOf(appraisalsByOrigin().get(origin), issue, placementCtx),
      investigation: investigation.current,
      investigationHold: investigation.hold,
      modelPin: (({ profile, ignored }) => ({ profile, ignoredTags: ignored }))(
        resolveModelTag(issue.labels, config.labelPrefix, config.agentModels),
      ),
      priority: goalPriorities().get(origin) ?? null,
      snoozed: snoozes().get(issue.number) ?? null,
      retrospective: retroReading(store.scratch.getRetrospective(origin)),
      scratchpad: padReading(padsByOrigin().get(origin)),
      instructions: instructionsByOrigin().get(origin) ?? [],
      run: run
        ? {
            startedAt: run.startedAt,
            completedAt: run.completedAt,
            outcome: run.outcome,
            dismissed: run.dismissedAt !== null,
          }
        : undefined,
      spend: spend().byIssue.get(origin) ?? null,
      validation: validationChecksFor(origin),
      localValidation: localValidationView(
        localValidations().get(origin),
        liveLocalRun(),
        system.store,
        opts?.localValidationFileSigner,
      ),
    };
  };
}

function standingDelivery(delivery: IssueDelivery | undefined, issue: Issue, ctx: IssuePickupContext) {
  if (!delivery) return null;
  const held = deliveryHold(delivery, issue, { pickupStates: ctx.policy.pickupStates, signals: ctx.deliverySignals });
  if (!held) return null;
  const { summary, by, decidedAt } = delivery;
  return { summary, by, decidedAt };
}

function retroReading(retro: Retrospective | null) {
  return retro ? { summary: retro.summary, hasDocument: retro.document.length > 0, updatedAt: retro.updatedAt } : null;
}

function padReading(pad: ScratchPadSummary | undefined) {
  return pad && pad.entries > 0 ? { entries: pad.entries, updatedAt: pad.updatedAt } : null;
}

function appraisalVerdictOf(appraisal: IssueAppraisal | undefined, issue: Issue, placement: PlacementContext) {
  if (!appraisal) return null;
  const { verdict, summary, missing, by, decidedAt, proposedProfile } = appraisal;
  return {
    verdict,
    summary,
    missing,
    by,
    decidedAt,
    commentRef: issueCommentRef(appraisal.originRef, appraisal.commentRef),
    proposedProfile,
    awaitingProfileAnswer: proposedProfile !== null && appraisal.profileAnsweredAt === null,
    placement: placement.canPlace
      ? placementAsks(appraisal, issue, placement.areaTree, appraisal.goalRef, placement.types)
      : [],
    parentSettledAt: appraisal.parentSettledAt,
    areaPathUnset:
      placement.canPlace && appraisal.areaPathSettledAt === null && isAreaPathMissing(issue, placement.areaTree),
  };
}

interface PlacementContext {
  areaTree: AreaPathTree | null;
  canPlace: boolean;
  types: PlacementTypePolicy;
}
