import type { ReviewAreaRule } from '../config/config.js';
import { areasForPath } from '../review/areas.js';
import { authorKind } from '../review/authors.js';
import type {
  Agent,
  AgentSpan,
  Finding,
  FindingActed,
  InsightsPage,
  LabelToDecide,
  LabelUse,
  McpCall,
  PrThreadLabel,
  RecordTable,
  SendBack,
  TaskSummary,
  UsageEvent,
  WindowSpan,
} from '../types.js';
import type { AllowanceProjection } from './allowanceRunway.js';
import { agentStretches, attributeAgents, clippedMs, within } from './agentTime.js';
import { buildEffortSplit, type GoalFacts } from './insightsEffort.js';
import { buildTrends, type ReviewThread } from './insightsTrends.js';
import { buildVitals, firstSendBacks, type Counting, type Merge } from './insightsVitals.js';
import { roundUsd } from './issueSpend.js';
import { countFindings } from './findings.js';
import { applyFilings, type NamedFiling } from './findingFilings.js';
import { countModule, moduleLook, type ModuleCounts, type ModuleCountsInput } from './moduleCounts.js';
import type { AskRecord } from './askRecords.js';
import { threadSubject } from './labels.js';

// → docs/spec/25-insights.md

export const WINDOW_MS = 7 * 24 * 3_600_000;

export interface SupervisorTurn {
  kind: 'goal' | 'ranking' | 'standup' | 'signals';
  goal: number | null;
  startedAt: string;
  costUsd: number | null;
}

export interface InsightsPageInput {
  now: number;
  agents: readonly Agent[];
  spans: readonly AgentSpan[];
  spanned: ReadonlySet<string>;
  tasks: readonly TaskSummary[];
  nodes: readonly { ref: string; parentRef: string | null }[];
  usageEvents: readonly UsageEvent[];
  merges: readonly Merge[];
  sendBacks: readonly SendBack[];
  asks: readonly AskRecord[];
  facts: GoalFacts;
  allowance: { now: AllowanceProjection | null; before: AllowanceProjection | null };
  threadLabels: readonly PrThreadLabel[];
  reviewAreas: readonly ReviewAreaRule[];
  botAuthors: readonly string[];
  turns: readonly SupervisorTurn[];
  mcpCalls: readonly McpCall[];
  recordsSince: number | null;
  acted: (subject: string) => FindingActed | null;
  /** Every label use since the trends' first week. */
  labelUses: readonly LabelUse[];
  labelsToDecide: LabelToDecide[];
  /** The supervisors' filings in the window; none where only LubbDubb's count is wanted. */
  filings: readonly NamedFiling[];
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

export function buildInsightsPage(input: InsightsPageInput): InsightsPage {
  const { now, facts } = input;
  const window = { from: now - WINDOW_MS, to: now };
  const before = { from: now - 2 * WINDOW_MS, to: now - WINDOW_MS };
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
    isBug: facts.isBug,
  };

  const byGoal = new Map<number | null, { agentMs: number; costUsd: number }>();
  const row = (goal: number | null): { agentMs: number; costUsd: number } => {
    const r = byGoal.get(goal) ?? { agentMs: 0, costUsd: 0 };
    byGoal.set(goal, r);
    return r;
  };
  for (const s of stretches) {
    const ms = clippedMs(s, window.from, window.to);
    if (ms > 0) row(s.goal).agentMs += ms;
  }
  for (const e of input.usageEvents) {
    const at = Date.parse(e.at);
    if (!within(at, window.from, window.to) || !attribution.goalOfAgent.has(e.agentId)) continue;
    const r = row(attribution.goalOfAgent.get(e.agentId) ?? null);
    r.costUsd = roundUsd(r.costUsd + e.costUsd);
  }

  const vitals = buildVitals({ counting, window, before, allowance: input.allowance });
  const trends = buildTrends({
    counting,
    kinds,
    threads: reviewThreads(input),
    now,
    recordsSince: input.recordsSince,
  });
  const counted = countFindings({
    now,
    window,
    before,
    stretches,
    events: input.usageEvents,
    goalOfAgent: attribution.goalOfAgent,
    asks: input.asks,
    askWait: { now: vitals.askWaitMs.now, before: vitals.askWaitMs.before },
    allowance: input.allowance.now,
    facts,
    firstSendBack: kinds.firstSendBack,
    merges: input.merges,
    sendBacks: input.sendBacks,
    mcpCalls: input.mcpCalls.filter((c) => within(Date.parse(c.createdAt), window.from, window.to)),
    reviewStacks: trends.reviewComments.stacks,
    labelUses: input.labelUses.filter((u) => within(Date.parse(u.at), window.from, window.to)),
    acted: input.acted,
  });
  const findings = judged(input, counted.findings, { window, before, stretches, firstSendBack: kinds.firstSendBack });
  return {
    window: span(window),
    before: span(before),
    countedAt: new Date(now).toISOString(),
    vitals,
    findings,
    labels: input.labelsToDecide,
    effort: buildEffortSplit({ ...kinds, facts, byGoal, from: window.from, to: window.to }),
    trends,
    fine: counted.fine,
    records: records(input, { stretches, goalOfAgent: attribution.goalOfAgent, window }),
  };
}

/** LubbDubb's findings with the supervisors' filings laid over them. */
function judged(
  input: InsightsPageInput,
  findings: Finding[],
  spans: Omit<ModuleCountsInput, 'facts' | 'labelUses'>,
): Finding[] {
  if (input.filings.length === 0) return findings;
  const counting: ModuleCountsInput = { ...spans, facts: input.facts, labelUses: input.labelUses };
  return applyFilings(findings, input.filings, (module, why) =>
    counting.facts.module === null ? null : moduleLook(countModule(counting, module), why),
  ).map((f) => ({ ...f, acted: input.acted(f.subject) }));
}

function span(w: { from: number; to: number }): WindowSpan {
  return { from: new Date(w.from).toISOString(), to: new Date(w.to).toISOString() };
}

function reviewThreads(input: InsightsPageInput): ReviewThread[] {
  const kinds = new Map(
    input.labelUses.filter((u) => u.question === 'review_comment').map((u) => [u.subject, u.label] as const),
  );
  return input.threadLabels.map((label) => {
    const kind = kinds.get(threadSubject(label.prNumber, label.threadId));
    if (kind !== undefined) return { agentId: label.agentId, answeredAt: Date.parse(label.answeredAt), part: kind };
    const areas = areasForPath(label.path, input.reviewAreas);
    const area = areas === null ? 'no file' : (areas[0] ?? 'other');
    return {
      agentId: label.agentId,
      answeredAt: Date.parse(label.answeredAt),
      part: `${area} · ${authorKind(label.author, label.authorIsBot, input.botAuthors)}`,
    };
  });
}

function records(
  input: InsightsPageInput,
  c: {
    stretches: ReturnType<typeof agentStretches>;
    goalOfAgent: ReadonlyMap<string, number | null>;
    window: { from: number; to: number };
  },
): RecordTable[] {
  const { from, to } = c.window;
  const inWindow = (iso: string | null): boolean => {
    if (iso === null) return false;
    const at = Date.parse(iso);
    return within(at, from, to);
  };
  const iso = (ms: number): string => new Date(ms).toISOString();

  const taskById = new Map(input.tasks.map((t) => [t.id, t]));
  const runMs = new Map<string, number>();
  for (const s of c.stretches) {
    const ms = clippedMs(s, from, to);
    if (ms > 0) runMs.set(s.agentId, (runMs.get(s.agentId) ?? 0) + ms);
  }
  const runCost = new Map<string, number>();
  for (const e of input.usageEvents)
    if (inWindow(e.at)) runCost.set(e.agentId, roundUsd((runCost.get(e.agentId) ?? 0) + e.costUsd));
  const runIds = [...new Set([...runMs.keys(), ...runCost.keys()])];
  const agentById = new Map(input.agents.map((a) => [a.id, a]));

  return [
    {
      key: 'agent_runs',
      title: 'Agent runs',
      columns: ['agent', 'goal', 'task', 'kind', 'started', 'agent time (ms)', 'cost (USD)'],
      rows: runIds
        .map((id) => {
          const agent = agentById.get(id);
          const task = agent === undefined ? undefined : taskById.get(agent.taskId);
          return [
            id,
            c.goalOfAgent.get(id) ?? null,
            task?.title ?? null,
            task?.kind ?? null,
            agent?.startedAt ?? null,
            runMs.get(id) ?? 0,
            runCost.get(id) ?? 0,
          ];
        })
        .sort((a, b) => String(a[4]).localeCompare(String(b[4]))),
    },
    asksTable(input.asks, inWindow, to),
    ...labelTables(input, inWindow),
    {
      key: 'merges',
      title: 'Merges',
      columns: ['pull request', 'goal', 'at'],
      rows: input.merges.filter((m) => within(m.at, from, to)).map((m) => [m.pr, m.goal, iso(m.at)]),
    },
    {
      key: 'supervisor_turns',
      title: 'Supervisor turns',
      columns: ['kind', 'goal', 'started', 'cost (USD)'],
      rows: input.turns
        .filter((t) => inWindow(t.startedAt))
        .map((t) => [t.kind, t.goal, t.startedAt, t.costUsd])
        .sort((a, b) => String(a[2]).localeCompare(String(b[2]))),
    },
  ];
}

function labelTables(input: InsightsPageInput, inWindow: (iso: string | null) => boolean): RecordTable[] {
  const sendBackLabels = new Map(
    input.labelUses.filter((u) => u.question === 'send_back').map((u) => [u.subject, u] as const),
  );
  return [
    {
      key: 'send_backs',
      title: 'Send-backs',
      columns: ['goal', 'kind', 'at', 'detail', 'label', 'line'],
      rows: input.sendBacks
        .filter((s) => inWindow(s.at))
        .map((s) => {
          const use = sendBackLabels.get(`send_back:${s.id}`);
          return [s.goal, s.kind, s.at, s.detail, use?.label ?? null, use?.line ?? null];
        }),
    },
    {
      key: 'labels',
      title: 'Labels',
      columns: ['question', 'label', 'line', 'goal', 'what', 'by', 'at'],
      rows: input.labelUses
        .filter((u) => inWindow(u.at))
        .map((u) => [u.question, u.label, u.line, u.goal, u.subject, u.by, u.at]),
    },
  ];
}

function asksTable(asks: readonly AskRecord[], inWindow: (iso: string | null) => boolean, to: number): RecordTable {
  return {
    key: 'asks',
    title: 'Asks',
    columns: ['kind', 'ask', 'raised', 'answered', 'wait (ms)'],
    rows: asks
      .filter((a) => inWindow(a.openedAt) || inWindow(a.settledAt) || (a.open && Date.parse(a.openedAt) <= to))
      .map((a) => [
        a.kind,
        a.title,
        a.openedAt,
        a.settledAt,
        a.settledAt === null ? null : Math.max(0, Date.parse(a.settledAt) - Date.parse(a.openedAt)),
      ])
      .sort((a, b) => String(a[2]).localeCompare(String(b[2]))),
  };
}
