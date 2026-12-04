import type { ReviewAreaRule } from '../config/config.js';
import { areasForPath } from '../review/areas.js';
import { authorKind } from '../review/authors.js';
import type {
  Agent,
  AgentSpan,
  FineCheck,
  InsightsPage,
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
import { mostlyRefusedTools } from './mcpInsights.js';
import type { AskRecord } from './askRecords.js';

// → docs/spec/25-insights.md

export const WINDOW_MS = 7 * 24 * 3_600_000;
const HOLDING_MS = 14 * 24 * 3_600_000;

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
  return {
    window: span(window),
    before: span(before),
    countedAt: new Date(now).toISOString(),
    vitals,
    effort: buildEffortSplit({ ...kinds, facts, byGoal, from: window.from, to: window.to }),
    trends: buildTrends({
      counting,
      kinds,
      threads: reviewThreads(input),
      now,
      recordsSince: input.recordsSince,
    }),
    fine: fineChecks(input, window, vitals.allowanceRunsOut.beforeReset),
    records: records(input, { stretches, goalOfAgent: attribution.goalOfAgent, window }),
  };
}

function span(w: { from: number; to: number }): WindowSpan {
  return { from: new Date(w.from).toISOString(), to: new Date(w.to).toISOString() };
}

function reviewThreads(input: InsightsPageInput): ReviewThread[] {
  return input.threadLabels.map((label) => {
    const areas = areasForPath(label.path, input.reviewAreas);
    const area = areas === null ? 'no file' : (areas[0] ?? 'other');
    return {
      agentId: label.agentId,
      answeredAt: Date.parse(label.answeredAt),
      part: `${area} · ${authorKind(label.author, label.authorIsBot, input.botAuthors)}`,
    };
  });
}

/** Goals whose work merged in the fortnight and were sent back after it. */
function shippedNotHolding(merges: readonly Merge[], sendBacks: readonly SendBack[], now: number): number[] {
  const goals = new Set<number>();
  for (const m of merges) {
    if (m.goal === null || !within(m.at, now - HOLDING_MS, now)) continue;
    if (sendBacks.some((s) => s.goal === m.goal && Date.parse(s.at) > m.at)) goals.add(m.goal);
  }
  return [...goals].sort((a, b) => a - b);
}

function fineChecks(
  input: InsightsPageInput,
  window: { from: number; to: number },
  allowanceBeforeReset: boolean | null,
): FineCheck[] {
  const fine: FineCheck[] = [];
  const calls = input.mcpCalls.filter((c) => within(Date.parse(c.createdAt), window.from, window.to));
  if (mostlyRefusedTools(calls).length === 0)
    fine.push({ key: 'unreachable_tool', line: 'A tool the fleet calls being refused more than half the time.' });
  if (shippedNotHolding(input.merges, input.sendBacks, input.now).length === 0)
    fine.push({ key: 'shipped_not_holding', line: 'Goals merged in the last fortnight being sent back or reopened.' });
  if (allowanceBeforeReset !== true)
    fine.push({ key: 'allowance', line: 'The weekly allowance running out before its reset.' });
  return fine;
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
    {
      key: 'send_backs',
      title: 'Send-backs',
      columns: ['goal', 'kind', 'at', 'detail'],
      rows: input.sendBacks.filter((s) => inWindow(s.at)).map((s) => [s.goal, s.kind, s.at, s.detail]),
    },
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
