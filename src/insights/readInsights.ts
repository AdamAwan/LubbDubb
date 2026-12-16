import { INTERFACES_TOPIC } from '../plans/interfaces.js';
import { existsSync } from 'node:fs';
import { failuresIgnored } from '../ci/ciPolicy.js';
import type { Config } from '../config/config.js';
import { issueOriginRef, issueSubtreeNumber } from '../issueOrigins.js';
import type { Store } from '../store/store.js';
import type {
  BeforeAfterCheck,
  Escalation,
  FindingFiling,
  GoalKind,
  InsightsPage,
  Issue,
  SupervisorLevel,
  WorkNode,
} from '../types.js';
import { allowanceRunway } from './allowanceRunway.js';
import { askRecords } from './askRecords.js';
import { snoozeStretches } from '../goalPause.js';
import type { NamedFiling } from './findingFilings.js';
import type { GoalFacts } from './insightsEffort.js';
import { CHECK_MS, type CheckCount } from './beforeAfter.js';
import {
  buildInsightsPage,
  countBefore,
  countModuleOf,
  countSince,
  WINDOW_MS,
  type InsightsPageInput,
  type SupervisorTurn,
} from './insightsPage.js';
import { supervisorWakes } from './supervisorWakes.js';
import { buildAdviceSplit } from './advice.js';
import { countFleet, type FleetCounts } from './fleetLook.js';
import { adviceRecords } from './advice.js';
import type { MissingResource } from './findings.js';
import { validationResourcePath } from '../validation/resources.js';
import { TREND_WEEKS, WEEK_MS } from './insightsTrends.js';
import type { Merge } from './insightsVitals.js';
import type { OpenedPr } from './stageTime.js';
import { issueBehind } from './issueSpend.js';
import { levelOf } from './supervisorWakes.js';
import { labelsToDecide } from './labels.js';
import type { ModuleCounts } from './moduleCounts.js';
import { moduleKey } from '../supervisor/module/moduleKey.js';
import { moduleLive } from '../supervisor/module/modules.js';

// → docs/spec/insights.md

const EPOCH = new Date(0).toISOString();
const RUNWAY_LOOKBACK_MS = 3 * 24 * 3_600_000;
const ALL = 100_000;
const TURN_ROWS = 500;

/** The CI policy's ignore verdict per check name, resolved once per read. */
function ignoredChecks(config: Config): (check: string) => boolean {
  const seen = new Map<string, boolean>();
  return (check) => {
    if (!seen.has(check)) seen.set(check, failuresIgnored(config.ci, check));
    return seen.get(check)!;
  };
}

/** The page as counted now; without filings, LubbDubb's count alone, as a supervisor's filing is checked against. */
export function readInsightsPage(store: Store, config: Config, now: number, filings = true): InsightsPage {
  return buildInsightsPage(insightsInput(store, config, now, filings));
}

/** A module's own counts this week and the week before. */
export function readModuleCounts(store: Store, config: Config, now: number, module: string): ModuleCounts {
  return countModuleOf(insightsInput(store, config, now, false), module);
}

/** The fleet's supervisors over the last seven days against the seven before, as the daily look reads them. */
export function readFleetCounts(store: Store, config: Config, now: number): FleetCounts {
  const input = insightsInput(store, config, now, false);
  const window = { from: now - WINDOW_MS, to: now };
  const before = { from: now - 2 * WINDOW_MS, to: now - WINDOW_MS };
  const holds = store.supervisor
    .listFeedSince(new Date(before.from).toISOString(), ['refused'], ALL)
    .filter((r) => r.wakeId === null && /^wakes? held/.test(r.text))
    .map((r) => Date.parse(r.at));
  return countFleet(input.wakes, holds, buildAdviceSplit(input.advice, window, before).byKind, window, before);
}

/** A check's count over the seven days to now: its before, when the finding is acted on. */
export function readCheckBefore(
  store: Store,
  config: Config,
  now: number,
  check: Pick<BeforeAfterCheck, 'subject' | 'checks' | 'check'>,
): CheckCount {
  return countBefore(insightsInput(store, config, now, false), check);
}

/** A check's count from acting to `to`. */
export function readCheckSince(
  store: Store,
  config: Config,
  now: number,
  check: BeforeAfterCheck,
  to: number,
): CheckCount {
  return countSince(insightsInput(store, config, now, false), check, to);
}

/** The supervisors' suggestions and what became of them, and the readings that say a shipped goal was checked. */
function adviceAndProof(
  store: Store,
  escalations: readonly Escalation[],
  merges: readonly Merge[],
  now: number,
): Pick<InsightsPageInput, 'advice' | 'proof'> {
  const levels = new Map<number, SupervisorLevel>();
  const levelAt = (key: number): SupervisorLevel => {
    const level = levels.get(key) ?? levelOf(store, key);
    levels.set(key, level);
    return level;
  };
  const advice = adviceRecords({ escalations, levelOf: levelAt });
  const since = now - 3 * CHECK_MS;
  const shipped = new Set(merges.flatMap((m) => (m.goal !== null && m.at > since ? [m.goal] : [])));
  const evidence = [...shipped].flatMap((goal) =>
    store.supervisor
      .listEvidence(goal)
      .flatMap((e) => (e.verdict === 'unknown' ? [] : [{ goal, at: Date.parse(e.createdAt) }])),
  );
  return {
    advice,
    proof: {
      inUse: advice.some((r) => r.kind === 'proof_plan'),
      evidence,
    },
  };
}

function insightsInput(store: Store, config: Config, now: number, withFilings: boolean): InsightsPageInput {
  const trendsFrom = new Date(now - TREND_WEEKS * WEEK_MS - WINDOW_MS).toISOString();
  const world = store.world.getWorldBaseline();
  const issues = new Map((world?.issues ?? []).map((i) => [i.number, i]));
  const nodes = store.graph.listWorkNodes();

  const spans = store.agentSpans.list();
  const tasks = store.tasks.listTasks();
  const taskOrigins = new Map(tasks.map((t) => [t.id, t.originRef]));
  const weekReadings = store.rateLimits.listRateLimitReadingsSince(
    new Date(now - WINDOW_MS - RUNWAY_LOOKBACK_MS).toISOString(),
  );
  const beforeAt = now - WINDOW_MS;
  const firstSpan = store.agentSpans.firstSpanAt();
  const acts = store.findings.latestActs();
  const escalations = store.escalations.listEscalations();
  const merges = mergesOf(store, world?.issues ?? [], nodes);

  return {
    now,
    agents: store.agents.listAgents(),
    spans,
    spanned: new Set(spans.map((s) => s.agentId)),
    tasks,
    nodes,
    usageEvents: store.agents.listUsageEventsSince(EPOCH),
    merges,
    sendBacks: store.sendBacks.list(),
    asks: askRecords({
      escalations,
      humanTasks: store.humanTasks.listHumanTasks(ALL),
      proposals: store.escalations.listProposals(),
      taskOrigin: (id) => taskOrigins.get(id) ?? null,
      snoozes: snoozeStretches(store.pauses.listGoalPauseSpans(), world?.issues ?? [], config.issueContainerTypes),
    }),
    facts: goalFacts(store, config, issues),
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
    wakes: supervisorWakes(store, new Date(now - 2 * WINDOW_MS).toISOString()),
    mcpCalls: store.mcpCalls.listMcpCallsSince(new Date(now - 2 * CHECK_MS).toISOString()),
    missingResources: missingResources(store, config),
    checkVerdicts: store.world.checkVerdictsSince(
      new Date(Math.min(now - 3 * CHECK_MS, Date.parse(trendsFrom))).toISOString(),
    ),
    checkIgnored: ignoredChecks(config),
    prs: openedPrs(nodes),
    prototype: {
      plans: store.plans.listPlans(),
      parts: store.plans.listAllPlanParts(),
      prototyped: store.plans.prototypedPlanIds(),
      interfaceChanges: store.scratch.countTopicByPad(INTERFACES_TOPIC),
    },
    described: store.prDescriptions.firstDescribed(),
    arrivals: store.environments.listGoalArrivals().flatMap((a) => {
      const goal = issueSubtreeNumber(a.goalRef);
      return goal === null ? [] : [{ goal, at: Date.parse(a.arrivedAt) }];
    }),
    owners: ownerFacts(store, new Date(now - 2 * WINDOW_MS).toISOString()),
    ...adviceAndProof(store, escalations, merges, now),
    recordsSince: firstSpan === null ? null : Date.parse(firstSpan),
    acted: (subject) => {
      const act = acts.get(subject);
      return act === undefined ? null : { action: act.action, at: act.actedAt };
    },
    labelUses: store.labels.usesSince(trendsFrom),
    labelsToDecide: labelsToDecide({ store, projectLabels: config.insights.labels }, now),
    filings: withFilings
      ? store.findings.filingsSince(new Date(now - WINDOW_MS).toISOString()).map((f) => named(store, f, issues))
      : [],
    checks: store.findings.latestChecks(),
    ownerName: (owner) => (owner === null ? 'LubbDubb' : filerOf(store, owner, issues).named.name),
  };
}

/** What the feature supervisors settled for their goals since `since`. */
function ownerFacts(store: Store, since: string): InsightsPageInput['owners'] {
  const from = Date.parse(since);
  const dated = <T extends { at: number }>(xs: T[]): T[] => xs.filter((x) => x.at >= from);
  const plans = store.plans.listPlans();
  const settled = (pick: 'featureReview' | 'featureCheck') =>
    dated(
      plans.flatMap((p) => {
        const r = p[pick];
        return r === null ? [] : [{ status: r.status, at: Date.parse(r.at) }];
      }),
    );
  return {
    underFeature: new Set(store.features.features().flatMap((f) => store.features.goalsOf(f))),
    questions: store.features.questionsSince(since).map((q) => ({ status: q.status, at: Date.parse(q.createdAt) })),
    reviews: settled('featureReview'),
    checks: settled('featureCheck'),
    undeclared: store.labels
      .usesSince(since)
      .filter((u) => u.question === 'send_back' && u.subject.startsWith('plan:'))
      .map((u) => ({ at: Date.parse(u.at) })),
    departures: dated(
      store.prReviews
        .listPrReviews()
        .flatMap((r) => ((r.departures ?? []).length === 0 ? [] : [{ at: Date.parse(r.reviewedAt) }])),
    ),
  };
}

/** A resource a delivered goal asked a person for, whose ask is still open and whose file is not there. */
function missingResources(store: Store, config: Config): MissingResource[] {
  return store.validation.listAllValidationResources().flatMap((r) => {
    if (r.humanTaskId === null) return [];
    const ask = store.humanTasks.getHumanTask(r.humanTaskId);
    if (ask?.status !== 'open') return [];
    if (existsSync(validationResourcePath(config.validationRoot, r.originRef, r.name))) return [];
    return [{ originRef: r.originRef, goal: issueSubtreeNumber(r.originRef), name: r.name, askedAt: ask.createdAt }];
  });
}

function goalFacts(store: Store, config: Config, issues: ReadonlyMap<number, Issue>): GoalFacts {
  const bugType = (config.issueBugType?.trim() || 'Bug').toLowerCase();
  const bugLabels = new Set(config.insights.bugLabels.map((l) => l.toLowerCase()));
  const debtLabels = new Set(config.insights.techDebtLabels.map((l) => l.toLowerCase()));
  const appraised = new Map(
    store.verdicts.listAppraisals().flatMap((a) => (a.kind === null ? [] : [[a.originRef, a.kind] as const])),
  );
  const trackerKind = (issue: Issue | undefined): GoalKind => {
    if (issue === undefined) return 'feature';
    const labels = issue.labels.map((l) => l.toLowerCase());
    if (issue.issueType?.toLowerCase() === bugType || labels.some((l) => bugLabels.has(l))) return 'bug';
    return labels.some((l) => debtLabels.has(l)) ? 'tech_debt' : 'feature';
  };
  const kinds = new Map<number, GoalKind>();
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

  return {
    title: (goal) => issues.get(goal)?.title ?? null,
    kind: (goal) => {
      let kind = kinds.get(goal);
      if (kind === undefined) {
        kind = appraised.get(issueOriginRef('root', goal)) ?? trackerKind(issues.get(goal));
        kinds.set(goal, kind);
      }
      return kind;
    },
    rank: (goal) => ranks.get(goal) ?? null,
    flagged: (goal) => flagged.has(goal),
    module: config.supervisor.moduleExtension ? moduleOf : null,
    moduleSupervised: (name) => {
      const module = store.modules.byName(name);
      return module !== null && moduleLive({ store, config }, moduleKey(module.id));
    },
  };
}

function named(store: Store, filing: FindingFiling, issues: ReadonlyMap<number, Issue>): NamedFiling {
  return { ...filing, ...filerOf(store, filing.filer, issues) };
}

function filerOf(
  store: Store,
  filer: number,
  issues: ReadonlyMap<number, Issue>,
): Pick<NamedFiling, 'filedBy' | 'named' | 'module'> {
  if (filer === 0) return { filedBy: 'fleet', named: { name: 'the fleet supervisor', goal: null }, module: null };
  if (filer < 0) {
    const name = store.modules.get(-filer)?.name ?? `module ${-filer}`;
    return { filedBy: 'module', named: { name: `module ${name}`, goal: null }, module: name };
  }
  const title = issues.get(filer)?.title;
  return {
    filedBy: 'feature',
    named: { name: `feature #${filer}${title === undefined ? '' : ` ${title}`}`, goal: filer },
    module: null,
  };
}

function openedPrs(nodes: readonly WorkNode[]): OpenedPr[] {
  const parentOf = new Map(nodes.map((n) => [n.ref, n.parentRef]));
  return nodes.flatMap((n) => {
    const pr = Number(/^pr:(\d+)$/.exec(n.ref)?.[1] ?? NaN);
    if (n.kind !== 'pr' || Number.isNaN(pr)) return [];
    return [{ pr, goal: issueBehind(n.ref, parentOf), part: n.parentRef, openedAt: Date.parse(n.firstSeenAt) }];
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
    ...store.supervisor.listWakesSince(since).map((w): SupervisorTurn => ({
      kind: levelOf(store, w.goal),
      goal: w.goal,
      startedAt: w.startedAt,
      costUsd: w.costUsd,
    })),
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
