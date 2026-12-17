import type { FastifyInstance } from 'fastify';
import { issueOriginRef } from '../../issueOrigins.js';
import type { FeatureBoardPayload, FeatureProgress } from '../../wire.js';
import { environmentGroups } from '../../environments/groups.js';
import { allGoalReach } from '../../environments/reach.js';
import { buildFeatureBoard, featureBoardOn, featureSummariesOn } from '../../features/featureBoard.js';
import { buildFeatureProgress } from '../../features/featureProgress.js';
import { buildSpendGoals } from '../../insights/spendInsights.js';
import { featureRecords } from '../../featureSummaries/featureRecord.js';
import { ticketOutcomes } from '../../tickets/outcomes.js';
import { watchLabelFor } from '../../watchLabels.js';
import { checked, requiredBoolean } from '../validation.js';
import { NumberParams, SequenceAnswerBody } from '../../sequence/answer.js';
import { z } from 'zod';
import { goalPauseOrigin } from '../../goalPause.js';
import { issueWatchGateReason } from '../../dispatcher/issuePickup.js';
import type { RouteContext } from './context.js';

// → docs/spec/http-api.md

export function register(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, connector } = system;

  const FEATURES_RATE_LIMIT = { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };

  app.get(
    '/api/features',
    FEATURES_RATE_LIMIT,
    checked({}, async ({ reply }) => {
      if (!featureBoardOn(connector)) {
        return reply.code(404).send({ error: 'no feature board on this deployment' });
      }

      return featureBoardPayload(system);
    }),
  );

  app.get(
    '/api/features/:number/progress',
    FEATURES_RATE_LIMIT,
    checked({ params: NumberParams }, async ({ params, reply }) => {
      if (!featureBoardOn(connector)) {
        return reply.code(404).send({ error: 'no feature board on this deployment' });
      }
      return featureProgressPayload(system, params.number);
    }),
  );

  app.post(
    '/api/features/:number/sequence',
    FEATURES_RATE_LIMIT,
    checked({ params: NumberParams, body: SequenceAnswerBody }, async ({ params, body, reply }) => {
      if (!featureBoardOn(connector)) {
        return reply.code(404).send({ error: 'no feature board on this deployment' });
      }
      const answered = store.sequences.answerFeatureSequence(
        issueOriginRef('root', params.number),
        body.answer,
        body.by,
      );
      if (!answered) {
        return reply
          .code(404)
          .send({ error: `feature #${params.number} has no order to answer — it may have been re-proposed` });
      }
      hub.broadcast({ type: 'world:changed' });
      return answered;
    }),
  );

  const PauseBody = z.object({ paused: requiredBoolean('paused must be a boolean') });
  app.post(
    '/api/features/:number/pause',
    FEATURES_RATE_LIMIT,
    checked({ params: NumberParams, body: PauseBody }, ({ params, body, reply }) => {
      if (!featureBoardOn(connector)) {
        return reply.code(404).send({ error: 'no feature board on this deployment' });
      }
      store.pauses.setGoalPause(goalPauseOrigin(params.number), body.paused);
      hub.broadcast({ type: 'world:changed' });
      return { ok: true, paused: body.paused };
    }),
  );
}

function featureBoardPayload(system: RouteContext['system']): FeatureBoardPayload {
  const { store, connector, config } = system;
  const runs = store.runs.listIssueRuns();
  const plans = store.plans.listPlans();
  const planParts = store.plans.listAllPlanParts();
  const goalLandings = store.environments.listGoalLandings();
  const { goals } = buildSpendGoals({
    agents: store.agents.listAgents(),
    localRuns: store.localRuns.listLocalRuns(),
    tasks: store.tasks.listTasks(),
    nodes: store.graph.listWorkNodes(),
    issues: store.world.getWorldBaseline()?.issues ?? [],
    runs,
  });
  const deliveries = store.verdicts.listDeliveries();
  const shortfalls = store.verdicts.listShortfalls();
  const items = store.tickets.listTrackerItems();
  const featureSlots = store.tickets.ensureFeatureColors(items.flatMap((i) => (i.parent ? [i.parent.number] : [])));

  const standingKeys = new Map(
    featureRecords(store, {
      containerTypes: config.issueContainerTypes,
      watchLabel: watchLabelFor(config.labelPrefix),
      environments: config.environments,
    }).map((f) => [f.number, f.key]),
  );

  const board = buildFeatureBoard({
    items,
    standingKeys,
    outcomes: ticketOutcomes({
      runs,
      conclusions: store.verdicts.listIssueConclusions(),
      deliveries,
      shortfalls,
      plans,
      planParts,
    }),
    deliveries,
    shortfalls,
    summaries: new Map(store.tickets.listFeatureSummaries().map((f) => [f.originRef, f])),
    sequences: new Map(store.sequences.listFeatureSequences().map((s) => [s.originRef, s])),
    escalations: store.escalations.listOpenEscalations(),
    costs: new Map(goals.map((g) => [g.issueNumber, g.costUsd])),
    featureSlots,
    running: new Map(
      runs.filter((r) => r.completedAt === null && r.dismissedAt === null).map((r) => [r.issueNumber, r.startedAt]),
    ),
    reach: allGoalReach({
      landings: goalLandings,
      readings: store.environments.listEnvironmentReach(),
      nodes: store.graph.listWorkNodes(),
      landed: store.environments.landedPrs(),
      plans,
      parts: planParts,
      environments: config.environments,
    }),
    landings: goalLandings,
    environments: environmentGroups(config.environments),
    containerTypes: config.issueContainerTypes,
    watchLabel: watchLabelFor(config.labelPrefix),
    pauses: new Map(store.pauses.listGoalPauses().map((p) => [p.originRef, p])),
    priorities: new Map(store.priority.listGoalPriorities().map((p) => [p.originRef, p])),
  });

  return {
    ...board,
    backfilling: system.tickets.backfilling,
    refUrls: boardRefUrls(connector, board),
  } satisfies FeatureBoardPayload;
}

function featureProgressPayload(system: RouteContext['system'], number: number): FeatureProgress {
  const { store, connector, config, harness, runtimeControl } = system;
  const plans = store.plans.listPlans();
  const parts = store.plans.listAllPlanParts();
  const control = runtimeControl.snapshot();
  const featureRef = issueOriginRef('root', number);
  return buildFeatureProgress({
    number,
    items: store.tickets.listTrackerItems(),
    containerTypes: config.issueContainerTypes,
    plans,
    parts,
    sequence: store.sequences.listFeatureSequences().find((s) => s.originRef === featureRef) ?? null,
    queue: harness.upcoming?.items ?? null,
    control: { ...control, running: store.agents.countLiveAgents() },
    limits: store.rateLimits.readRateLimits(),
    reach: allGoalReach({
      landings: store.environments.listGoalLandings(),
      readings: store.environments.listEnvironmentReach(),
      nodes: store.graph.listWorkNodes(),
      landed: store.environments.landedPrs(),
      plans,
      parts,
      environments: config.environments,
    }),
    storyGates: storyGates(system),
    activeOrigins: activeOrigins(system),
    hasSummary: store.tickets.getFeatureSummary(featureRef) !== null,
    summariesOn: featureSummariesOn(config, connector),
  });
}

function storyGates(system: RouteContext['system']): Map<number, string> {
  const issues = system.store.world.getWorldBaseline()?.issues ?? [];
  const gates = new Map<number, string>();
  for (const issue of issues) {
    const gate = issue.state !== 'open' ? 'the story is closed' : issueWatchGateReason(issue, system.issuePickup);
    if (gate !== null) gates.set(issue.number, gate);
  }
  return gates;
}

function activeOrigins(system: RouteContext['system']): Set<string> {
  const { store } = system;
  const origins = new Set<string>();
  for (const agent of store.agents.listAgentsByStatus('starting', 'running', 'waiting')) {
    const origin = store.tasks.getTask(agent.taskId)?.originRef;
    if (origin) origins.add(origin);
  }
  return origins;
}

function boardRefUrls(
  connector: RouteContext['system']['connector'],
  board: ReturnType<typeof buildFeatureBoard>,
): Record<string, string> {
  const refUrls: Record<string, string> = {};
  const refs = [
    ...board.features.map((f) => f.number),
    ...board.features.flatMap((f) => f.children.map((c) => c.number)),
    ...(board.orphans?.children ?? []).map((c) => c.number),
  ];
  for (const number of refs) {
    const url = connector.resolveRefUrl(issueOriginRef('root', number));
    if (url) refUrls[issueOriginRef('root', number)] = url;
  }
  return refUrls;
}
