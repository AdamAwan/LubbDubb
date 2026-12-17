import { buildPrototypePays, type PrototypePaysInput } from './prototypePays.js';
import type { ReviewAreaRule } from '../config/config.js';
import { areasForPath } from '../review/areas.js';
import { authorKind } from '../review/authors.js';
import { buildFaultCounts, buildFeatureUse } from './featureUse.js';
import type {
  Agent,
  AdviceRecord,
  ErrorLogEntry,
  SurfaceReach,
  AgentSpan,
  BeforeAfterCheck,
  CheckVerdict,
  Finding,
  FindingActed,
  InsightsPage,
  LabelToDecide,
  LayerSpend,
  LabelUse,
  McpCall,
  PrThreadLabel,
  SendBack,
  SupervisorLevel,
  TaskSummary,
  UsageEvent,
  WindowSpan,
} from '../types.js';
import type { AllowanceProjection } from './allowanceRunway.js';
import { agentStretches, attributeAgents, clippedMs, within } from './agentTime.js';
import { buildEffortSplit, type GoalFacts } from './insightsEffort.js';
import { buildTrends, TREND_WEEKS, WEEK_MS, type ReviewThread } from './insightsTrends.js';
import { buildStageTimes, type OpenedPr } from './stageTime.js';
import { buildReviewSplit } from './reviewSplit.js';
import { buildVitals, firstSendBacks, type Counting, type Merge } from './insightsVitals.js';
import { roundUsd } from './issueSpend.js';
import type { ChecksIgnored } from './flakyChecks.js';
import { countFindings, type FindingsInput, type MissingResource } from './findings.js';
import {
  beforeAfterLines,
  CHECK_MS,
  countCheck,
  returnedLine,
  type CheckCount,
  type CountInput,
} from './beforeAfter.js';
import { applyFilings, type NamedFiling } from './findingFilings.js';
import { countModule, moduleLook, type ModuleCounts, type ModuleCountsInput } from './moduleCounts.js';
import { countFleet, fleetLook } from './fleetLook.js';
import type { AskRecord } from './askRecords.js';
import { threadSubject } from './labels.js';
import { buildSupervisorSpend, type WakeFact } from './supervisorSpend.js';
import { buildLayerSpend } from './layerSpend.js';
import { buildAdviceSplit } from './advice.js';
import { buildAskKinds } from './askKinds.js';
import { buildOwnerLayer, type OwnerFacts } from './ownerLayer.js';
import type { ProofFacts } from './shippedChecked.js';
import { aimedThreads, buildTriageAim } from './triageAim.js';
import { records } from './insightsRecords.js';
import { buildKindStats } from './kindStats.js';
import { tagFine, tagFinding } from './questions.js';
import { buildRightWork, type OutcomesTrace } from './rightWork.js';

// → docs/spec/insights.md

export const WINDOW_MS = 7 * 24 * 3_600_000;
export const DISMISS_ACTION = 'dismiss';
const DISMISS_MS = 4 * WINDOW_MS;

export interface SupervisorTurn {
  kind: SupervisorLevel | 'ranking' | 'standup' | 'signals';
  goal: number | null;
  startedAt: string;
  costUsd: number | null;
}

export interface InsightsPageInput extends ChecksIgnored {
  now: number;
  agents: readonly Agent[];
  spans: readonly AgentSpan[];
  spanned: ReadonlySet<string>;
  tasks: readonly TaskSummary[];
  nodes: readonly { ref: string; parentRef: string | null }[];
  usageEvents: readonly UsageEvent[];
  errors: readonly ErrorLogEntry[];
  reach: readonly SurfaceReach[];
  merges: readonly Merge[];
  sendBacks: readonly SendBack[];
  asks: readonly AskRecord[];
  facts: GoalFacts;
  allowance: { now: AllowanceProjection | null; before: AllowanceProjection | null };
  threadLabels: readonly PrThreadLabel[];
  reviewAreas: readonly ReviewAreaRule[];
  botAuthors: readonly string[];
  turns: readonly SupervisorTurn[];
  /** Every supervisor wake since the week before the window. */
  wakes: readonly WakeFact[];
  mcpCalls: readonly McpCall[];
  missingResources: readonly MissingResource[];
  checkVerdicts: readonly CheckVerdict[];
  /** Every pull request the work graph has seen, with when it was first seen. */
  prs: readonly OpenedPr[];
  /** Every plan and part, which plans had a prototype, and the interface changes on each pad. */
  prototype: Pick<PrototypePaysInput, 'plans' | 'parts' | 'prototyped' | 'interfaceChanges'>;
  /** When each part's first description was written. */
  described: ReadonlyMap<string, number>;
  /** Each goal's arrivals in an environment. */
  arrivals: readonly { goal: number; at: number }[];
  /** What the feature supervisors settled for their goals since the week before the window. */
  owners: OwnerFacts;
  /** Every suggestion a supervisor put to a person since the week before the window. */
  advice: readonly AdviceRecord[];
  /** When each goal's post-merge readings were recorded, and whether proof plans are written at all. */
  proof: Omit<ProofFacts, 'arrivals'>;
  recordsSince: number | null;
  acted: (subject: string) => FindingActed | null;
  /** Every label use since the trends' first week. */
  labelUses: readonly LabelUse[];
  labelsToDecide: LabelToDecide[];
  /** The supervisors' filings in the window; none where only LubbDubb's count is wanted. */
  filings: readonly NamedFiling[];
  /** The latest before-and-after check on each subject. */
  checks: readonly BeforeAfterCheck[];
  /** Who owns a check, by its owner's key; null is LubbDubb. */
  ownerName: (owner: number | null) => string;
  /** The Outcomes page's kept reading, as right work reads it; never a read of its own. */
  trace: OutcomesTrace;
}

interface Span {
  from: number;
  to: number;
}

/** A module's own counts, as the weekly look carries them. */
export function countModuleOf(input: InsightsPageInput, module: string): ModuleCounts {
  const now = input.now;
  const attribution = attributeAgents(input);
  return countModule(
    {
      window: { from: now - WINDOW_MS, to: now },
      before: { from: now - 2 * WINDOW_MS, to: now - WINDOW_MS },
      stretches: agentStretches(input, attribution),
      firstSendBack: firstSendBacks(input.sendBacks),
      facts: input.facts,
      labelUses: input.labelUses,
    },
    module,
  );
}

type Basis = ReturnType<typeof basisOf>;

function basisOf(input: InsightsPageInput) {
  const attribution = attributeAgents(input);
  const stretches = agentStretches(input, attribution);
  const counting: Counting = {
    stretches,
    events: input.usageEvents,
    goalOfAgent: attribution.goalOfAgent,
    merges: input.merges,
    sendBacks: input.sendBacks,
    asks: input.asks,
  };
  const kinds = {
    stretches,
    events: input.usageEvents,
    goalOfAgent: attribution.goalOfAgent,
    firstSendBack: firstSendBacks(input.sendBacks),
    kind: input.facts.kind,
  };
  const proof: ProofFacts = { ...input.proof, arrivals: input.arrivals };
  const labelUses = input.labelUses.filter((u) => u.question === 'review_comment');
  const aimed = aimedThreads(input.threadLabels, labelUses, input.reviewAreas);
  return { attribution, stretches, counting, kinds, proof, aimed };
}

function trendsAt(input: InsightsPageInput, basis: Basis, now: number) {
  return buildTrends({
    counting: basis.counting,
    kinds: basis.kinds,
    threads: reviewThreads(input),
    now,
    recordsSince: input.recordsSince,
  });
}

/** What the detectors read over a window and the span before it. */
function findingsInput(
  input: InsightsPageInput,
  basis: Basis,
  span: { window: Span; before: Span },
  askWait: { now: number | null; before: number | null },
  reviewStacks: FindingsInput['reviewStacks'],
): CountInput {
  const { window, before } = span;
  return {
    now: window.to,
    window,
    before,
    stretches: basis.stretches,
    events: input.usageEvents,
    goalOfAgent: basis.attribution.goalOfAgent,
    asks: input.asks,
    askWait,
    allowance: input.allowance.now,
    facts: input.facts,
    firstSendBack: basis.kinds.firstSendBack,
    merges: input.merges,
    sendBacks: input.sendBacks,
    mcpCalls: input.mcpCalls.filter((c) => within(Date.parse(c.createdAt), window.from, window.to)),
    missingResources: input.missingResources,
    reviewStacks,
    labelUses: input.labelUses.filter((u) => within(Date.parse(u.at), window.from, window.to)),
    checkVerdicts: input.checkVerdicts,
    checkIgnored: input.checkIgnored,
    advice: input.advice,
    proof: basis.proof,
    aimed: basis.aimed,
    wakes: input.wakes,
    acted: input.acted,
  };
}

/** A check's count over `window`, against as long a span before it, by the detectors that found it. */
function countSpan(
  input: InsightsPageInput,
  basis: Basis,
  check: Pick<BeforeAfterCheck, 'subject' | 'checks' | 'check'>,
  window: Span,
  before: Span,
): CheckCount {
  const vitals = buildVitals({
    counting: basis.counting,
    window,
    before,
    allowance: input.allowance,
    proof: basis.proof,
  });
  const stacks = trendsAt(input, basis, window.to).reviewComments.stacks;
  return countCheck(
    findingsInput(
      input,
      basis,
      { window, before },
      { now: vitals.askWaitMs.now, before: vitals.askWaitMs.before },
      stacks,
    ),
    check,
  );
}

/** A check's count over the page's window: what acting on it records as its before. */
export function countBefore(
  input: InsightsPageInput,
  check: Pick<BeforeAfterCheck, 'subject' | 'checks' | 'check'>,
): CheckCount {
  const { now } = input;
  return countSpan(
    input,
    basisOf(input),
    check,
    { from: now - WINDOW_MS, to: now },
    {
      from: now - 2 * WINDOW_MS,
      to: now - WINDOW_MS,
    },
  );
}

/** A check's count from acting to `to`, against the fortnight before acting. */
export function countSince(input: InsightsPageInput, check: BeforeAfterCheck, to: number): CheckCount {
  return sinceOf(input, basisOf(input), check, to);
}

function sinceOf(input: InsightsPageInput, basis: Basis, check: BeforeAfterCheck, to: number): CheckCount {
  const from = Date.parse(check.startedAt);
  return countSpan(input, basis, check, { from, to }, { from: from - CHECK_MS, to: from });
}

export function buildInsightsPage(input: InsightsPageInput): InsightsPage {
  const { now, facts } = input;
  const window = { from: now - WINDOW_MS, to: now };
  const before = { from: now - 2 * WINDOW_MS, to: now - WINDOW_MS };
  const basis = basisOf(input);
  const { attribution, stretches, counting, kinds } = basis;

  const byGoal = goalTime(input, basis, window);

  const vitals = buildVitals({ counting, window, before, allowance: input.allowance, proof: basis.proof });
  const trends = trendsAt(input, basis, now);
  const counted = countFindings(
    findingsInput(
      input,
      basis,
      { window, before },
      { now: vitals.askWaitMs.now, before: vitals.askWaitMs.before },
      trends.reviewComments.stacks,
    ),
  );
  const findings = returned(
    judged(input, counted.findings, { window, before, stretches, firstSendBack: kinds.firstSendBack }),
    input.checks,
  )
    .filter((f) => !dismissed(input.acted(f.subject), now))
    .map(tagFinding);
  return {
    window: span(window),
    before: span(before),
    countedAt: new Date(now).toISOString(),
    vitals,
    findings,
    rightWork: buildRightWork(byGoal, facts, input.trace),
    kinds: buildKindStats(counting, facts.kind, window, before),
    labels: input.labelsToDecide,
    effort: buildEffortSplit({ ...kinds, facts, byGoal, from: window.from, to: window.to }),
    time: buildStageTimes(
      {
        now,
        stretches,
        goalOfAgent: attribution.goalOfAgent,
        tasks: input.tasks,
        parentOf: new Map(input.nodes.map((n) => [n.ref, n.parentRef])),
        asks: input.asks,
        merges: input.merges,
        prs: input.prs,
        described: input.described,
        checkVerdicts: input.checkVerdicts,
        arrivals: input.arrivals,
      },
      { window, before },
      Array.from({ length: TREND_WEEKS }, (_, i) => now - (TREND_WEEKS - i) * WEEK_MS),
      WEEK_MS,
    ),
    layers: layersOf(input, byGoal, window, before),
    supervisors: supervisorsOf(input, window, before),
    owners: ownersOf(input, window, before),
    advice: buildAdviceSplit(input.advice, window, before),
    asks: buildAskKinds(input.asks, window),
    triage: buildTriageAim(basis.aimed, now),
    prototype: buildPrototypePays({ ...input, ...input.prototype }),
    trends,
    reviewSplit: buildReviewSplit(input),
    faults: buildFaultCounts(input.errors, window),
    usage: buildFeatureUse(input.reach, window),
    fine: counted.fine.map(tagFine),
    beforeAfter: beforeAfterLines(input.checks, now, (c) => sinceOf(input, basis, c, now), input.ownerName),
    records: records(input, { stretches, goalOfAgent: attribution.goalOfAgent, window }),
  };
}

/** Each goal's agent time and worker cost over the window; work on no goal under null. */
function goalTime(input: InsightsPageInput, basis: Basis, window: Span): Map<number | null, GoalSpend> {
  const byGoal = new Map<number | null, GoalSpend>();
  const row = (goal: number | null): GoalSpend => {
    const r = byGoal.get(goal) ?? { agentMs: 0, costUsd: 0 };
    byGoal.set(goal, r);
    return r;
  };
  for (const s of basis.stretches) {
    const ms = clippedMs(s, window.from, window.to);
    if (ms > 0) row(s.goal).agentMs += ms;
  }
  const { goalOfAgent } = basis.attribution;
  for (const e of input.usageEvents) {
    const at = Date.parse(e.at);
    if (!within(at, window.from, window.to) || !goalOfAgent.has(e.agentId)) continue;
    const r = row(goalOfAgent.get(e.agentId) ?? null);
    r.costUsd = roundUsd(r.costUsd + e.costUsd);
  }
  return byGoal;
}

interface GoalSpend {
  agentMs: number;
  costUsd: number;
}

function supervisorsOf(input: InsightsPageInput, window: Span, before: Span) {
  const filed = (level: SupervisorLevel): number => input.filings.filter((f) => f.filedBy === level).length;
  return buildSupervisorSpend(input.wakes, filed, window, before);
}

/** What the feature supervisors added for their goals. */
function ownersOf(input: InsightsPageInput, window: Span, before: Span) {
  const read = { wakes: input.wakes, labelUses: input.labelUses, owners: input.owners };
  return buildOwnerLayer(read, window, before);
}

/** Spend by layer, from the window's worker cost on each goal. */
function layersOf(
  input: InsightsPageInput,
  byGoal: ReadonlyMap<number | null, { costUsd: number }>,
  window: Span,
  before: Span,
): LayerSpend {
  return buildLayerSpend(
    {
      usageEvents: input.usageEvents,
      wakes: input.wakes,
      otherTurns: input.turns
        .filter((t) => t.kind === 'ranking' || t.kind === 'standup' || t.kind === 'signals')
        .map((t) => ({ at: Date.parse(t.startedAt), costUsd: t.costUsd })),
      workerUsdByGoal: new Map([...byGoal].map(([goal, r]) => [goal, r.costUsd])),
    },
    window,
    before,
  );
}

/** A finding the operator dismissed stays off the page for four weeks; still tripping then, it is back. */
function dismissed(acted: FindingActed | null, now: number): boolean {
  return acted !== null && acted.action === DISMISS_ACTION && now - Date.parse(acted.at) < DISMISS_MS;
}

/** A finding whose last check came back says so. */
function returned(findings: Finding[], checks: readonly BeforeAfterCheck[]): Finding[] {
  const back = new Map(checks.filter((c) => c.status === 'returned').map((c) => [c.subject, c]));
  return findings.map((f) => {
    const check = back.get(f.subject);
    return check === undefined ? f : { ...f, lines: [...f.lines, returnedLine(check)] };
  });
}

/** LubbDubb's findings with the supervisors' filings laid over them. */
function judged(
  input: InsightsPageInput,
  findings: Finding[],
  spans: Omit<ModuleCountsInput, 'facts' | 'labelUses'>,
): Finding[] {
  if (input.filings.length === 0) return findings;
  const counting: ModuleCountsInput = { ...spans, facts: input.facts, labelUses: input.labelUses };
  const fleet = countFleet(input.wakes, [], [], spans.window, spans.before);
  return applyFilings(findings, input.filings, (filing) => {
    if (filing.filedBy === 'fleet') return fleetLook(filing, fleet);
    if (filing.module === null || filing.subject !== `module:${filing.module}` || counting.facts.module === null)
      return null;
    return moduleLook(countModule(counting, filing.module), filing.why);
  }).map((f) => ({ ...f, acted: input.acted(f.subject) }));
}

function span(w: { from: number; to: number }): WindowSpan {
  return { from: new Date(w.from).toISOString(), to: new Date(w.to).toISOString() };
}

const AREA_PART = 'area: ';

function reviewThreads(input: InsightsPageInput): ReviewThread[] {
  const kinds = new Map(
    input.labelUses.filter((u) => u.question === 'review_comment').map((u) => [u.subject, u.label] as const),
  );
  return input.threadLabels.map((label) => {
    const who = authorKind(label.author, label.authorIsBot, input.botAuthors);
    const kind = kinds.get(threadSubject(label.prNumber, label.threadId));
    const at = { agentId: label.agentId, answeredAt: Date.parse(label.answeredAt) };
    if (kind !== undefined) return { ...at, part: `${kind} · ${who}` };
    const areas = areasForPath(label.path, input.reviewAreas);
    const area = areas === null ? 'no file' : (areas[0] ?? 'other');
    return { ...at, part: `${AREA_PART}${area} · ${who}` };
  });
}
