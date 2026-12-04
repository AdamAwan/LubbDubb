import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { issueSubtreeNumber } from '../../issueOrigins.js';
import type { FindingActedPayload, InsightsPagePayload, LabelDecidedPayload } from '../../wire.js';
import { actOnFinding } from '../../insights/findingActs.js';
import { decideLabel, LABEL_QUESTIONS, labelsToDecide } from '../../insights/labels.js';
import { watchLabelFor } from '../../watchLabels.js';
import { checked, optionalText, requiredText } from '../validation.js';
import { allowanceRunway } from '../../insights/allowanceRunway.js';
import { buildInsightsPage, WINDOW_MS, type SupervisorTurn } from '../../insights/insightsPage.js';
import { TREND_WEEKS, WEEK_MS } from '../../insights/insightsTrends.js';
import { issueBehind } from '../../insights/issueSpend.js';
import { askRecords } from '../../insights/askRecords.js';
import type { Merge } from '../../insights/insightsVitals.js';
import type { Store } from '../../store/store.js';
import type { Config } from '../../config/config.js';
import type { InsightsPage, Issue, WorkNode } from '../../types.js';
import type { RouteContext } from './context.js';

// → docs/spec/25-insights.md

const EPOCH = new Date(0).toISOString();
const RUNWAY_LOOKBACK_MS = 3 * 24 * 3_600_000;
const ALL = 100_000;
const TURN_ROWS = 500;

const ActBody = z.object({
  subject: requiredText('subject required'),
  action: requiredText('action required'),
});

const DecideBody = z.object({
  question: z.enum(LABEL_QUESTIONS, { error: `question must be one of ${LABEL_QUESTIONS.join(', ')}` }),
  name: requiredText('name required'),
  decision: z.enum(['approve', 'reject'], { error: "decision must be 'approve' or 'reject'" }),
  into: optionalText('into'),
});

export function register(app: FastifyInstance, { system, hub }: RouteContext): void {
  app.get(
    '/api/insights',
    async () => ({ page: readInsightsPage(system.store, system.config, Date.now()) }) satisfies InsightsPagePayload,
  );

  app.post(
    '/api/insights/findings/act',
    checked({ body: ActBody }, async ({ body, reply }) => {
      const { findings } = readInsightsPage(system.store, system.config, Date.now());
      const outcome = await actOnFinding(
        { store: system.store, filing: system.filing, watchLabel: watchLabelFor(system.config.labelPrefix) },
        findings,
        body.subject,
        body.action,
      );
      if (!outcome.ok) {
        if (outcome.status === 502)
          system.errors.record({ source: 'provider', message: `opening a goal from a finding: ${outcome.error}` });
        return reply.code(outcome.status).send({ error: outcome.error });
      }
      if (outcome.steered) {
        hub.broadcast({ type: 'world:changed' });
        system.harness.startCycle('manual');
      }
      return {
        ok: true,
        acted: { action: outcome.act.action, at: outcome.act.actedAt },
        ticketRef: outcome.ticketRef,
      } satisfies FindingActedPayload;
    }),
  );

  app.post(
    '/api/insights/labels/decide',
    checked({ body: DecideBody }, ({ body, reply }) => {
      const { question, name, decision, into } = body;
      if (decision === 'reject' && into === undefined)
        return reply.code(400).send({ error: 'into required: where the rejected label folds' });
      const decided = decideLabel(
        { store: system.store, projectLabels: system.config.insights.labels },
        decision === 'approve' ? { question, name, decision } : { question, name, decision, into: into! },
      );
      if (!decided.ok) return reply.code(decided.status).send({ error: decided.error });
      return { ok: true, relabelled: decided.relabelled } satisfies LabelDecidedPayload;
    }),
  );
}

function readInsightsPage(store: Store, config: Config, now: number): InsightsPage {
  const trendsFrom = new Date(now - TREND_WEEKS * WEEK_MS - WINDOW_MS).toISOString();
  const world = store.world.getWorldBaseline();
  const issues = new Map((world?.issues ?? []).map((i) => [i.number, i]));
  const nodes = store.graph.listWorkNodes();

  const spans = store.agentSpans.list();
  const bugType = (config.issueBugType?.trim() || 'Bug').toLowerCase();
  const bugLabels = new Set(config.insights.bugLabels.map((l) => l.toLowerCase()));
  const ranks = new Map(
    (store.rankings.currentRanking()?.entries ?? []).flatMap((e) => {
      const goal = issueSubtreeNumber(e.origin);
      return goal === null ? [] : [[goal, e.rank] as const];
    }),
  );
  const flagged = new Set(
    store.priority
      .listGoalPriorities()
      .map((p) => issueSubtreeNumber(p.originRef))
      .filter((g): g is number => g !== null),
  );
  const moduleOf = (goal: number): string | null => {
    const feature = store.features.isFeature(goal) ? goal : (store.features.featureOf(goal)?.feature ?? null);
    if (feature === null) return null;
    const module = store.modules.moduleOf(feature)?.module ?? null;
    return module === null ? null : (store.modules.get(module)?.name ?? null);
  };

  const weekReadings = store.rateLimits.listRateLimitReadingsSince(
    new Date(now - WINDOW_MS - RUNWAY_LOOKBACK_MS).toISOString(),
  );
  const beforeAt = now - WINDOW_MS;
  const firstSpan = store.agentSpans.firstSpanAt();
  const acts = store.findings.latestActs();

  return buildInsightsPage({
    now,
    agents: store.agents.listAgents(),
    spans,
    spanned: new Set(spans.map((s) => s.agentId)),
    tasks: store.tasks.listTasks(),
    nodes,
    usageEvents: store.agents.listUsageEventsSince(EPOCH),
    merges: mergesOf(store, world?.issues ?? [], nodes),
    sendBacks: store.sendBacks.list(),
    asks: askRecords({
      escalations: store.escalations.listEscalations(),
      humanTasks: store.humanTasks.listHumanTasks(ALL),
      proposals: store.escalations.listProposals(),
    }),
    facts: {
      title: (goal) => issues.get(goal)?.title ?? null,
      isBug: (goal) => {
        const issue = issues.get(goal);
        if (issue === undefined) return false;
        return issue.issueType?.toLowerCase() === bugType || issue.labels.some((l) => bugLabels.has(l.toLowerCase()));
      },
      rank: (goal) => ranks.get(goal) ?? null,
      flagged: (goal) => flagged.has(goal),
      module: config.supervisor.moduleExtension ? moduleOf : null,
    },
    allowance: {
      now: allowanceRunway(weekReadings, now),
      before: allowanceRunway(
        weekReadings.filter((r) => Date.parse(r.capturedAt) <= beforeAt),
        beforeAt,
      ),
    },
    threadLabels: store.prThreadLabels.listThreadLabelsSince(trendsFrom),
    reviewAreas: config.reviewAreas,
    botAuthors: config.review.machineAuthors,
    turns: supervisorTurns(store, trendsFrom),
    mcpCalls: store.mcpCalls.listMcpCallsSince(new Date(now - WINDOW_MS).toISOString()),
    recordsSince: firstSpan === null ? null : Date.parse(firstSpan),
    acted: (subject) => {
      const act = acts.get(subject);
      return act === undefined ? null : { action: act.action, at: act.actedAt };
    },
    labelUses: store.labels.usesSince(trendsFrom),
    labelsToDecide: labelsToDecide({ store, projectLabels: config.insights.labels }, now),
  });
}

function mergesOf(store: Store, issues: readonly Issue[], nodes: readonly WorkNode[]): Merge[] {
  const parentOf = new Map(nodes.map((n) => [n.ref, n.parentRef]));
  const linked = new Map(
    issues.flatMap((i) => (i.linkedPrNumber === null ? [] : [[i.linkedPrNumber, i.number] as const])),
  );
  return store.world.listWorldEventsOfKindsSince(EPOCH, ['pr_merged']).flatMap((e) => {
    const pr = Number(/^pr:(\d+)/.exec(e.ref ?? '')?.[1] ?? NaN);
    if (Number.isNaN(pr)) return [];
    return [{ pr, goal: issueBehind(e.ref, parentOf) ?? linked.get(pr) ?? null, at: Date.parse(e.createdAt) }];
  });
}

function supervisorTurns(store: Store, since: string): SupervisorTurn[] {
  return [
    ...store.supervisor
      .listWakesSince(since)
      .map((w): SupervisorTurn => ({ kind: 'goal', goal: w.goal, startedAt: w.startedAt, costUsd: w.costUsd })),
    ...store.rankings
      .listRankings(TURN_ROWS)
      .map((r): SupervisorTurn => ({ kind: 'ranking', goal: null, startedAt: r.startedAt, costUsd: r.costUsd })),
    ...store.standups
      .listStandups(TURN_ROWS)
      .map((s): SupervisorTurn => ({ kind: 'standup', goal: null, startedAt: s.startedAt, costUsd: s.costUsd })),
    ...store.signals
      .listRefreshes(TURN_ROWS)
      .map((s): SupervisorTurn => ({ kind: 'signals', goal: null, startedAt: s.startedAt, costUsd: s.costUsd })),
  ];
}
