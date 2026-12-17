import type { RecordTable } from '../types.js';
import { clippedMs, within, type Stretch } from './agentTime.js';
import { waitedMs, type AskRecord } from './askRecords.js';
import type { InsightsPageInput } from './insightsPage.js';
import { roundUsd } from './issueSpend.js';

// → docs/spec/insights.md#records

/** The raw rows behind the window's numbers, one table per record. */
export function records(
  input: InsightsPageInput,
  c: {
    stretches: readonly Stretch[];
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
        a.sort?.label ?? a.kind,
        a.title,
        a.openedAt,
        a.settledAt,
        a.settledAt === null ? null : waitedMs(a, Date.parse(a.settledAt)),
      ])
      .sort((a, b) => String(a[2]).localeCompare(String(b[2]))),
  };
}
