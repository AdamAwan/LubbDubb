import type {
  Effort,
  EffortKind,
  GoalKind,
  EffortSplit,
  GoalEffort,
  KindEffort,
  ModuleEffort,
  UsageEvent,
} from '../types.js';
import { clippedMs, within, type Stretch } from './agentTime.js';
import { roundUsd } from './issueSpend.js';

// → docs/spec/25-insights.md#where-the-effort-went

const TOP_GOALS = 10;

const EFFORT_KINDS: readonly EffortKind[] = ['feature', 'bug', 'tech_debt', 'rework'];

export interface GoalFacts {
  title: (goal: number) => string | null;
  kind: (goal: number) => GoalKind;
  rank: (goal: number) => number | null;
  flagged: (goal: number) => boolean;
  /** Null when there are no modules; else the module's name, or null for no module. */
  module: ((goal: number) => string | null) | null;
  /** Whether the module of this name has a live supervisor to suggest a change to its document. */
  moduleSupervised: (module: string) => boolean;
}

export interface KindInput {
  stretches: readonly Stretch[];
  events: readonly UsageEvent[];
  goalOfAgent: ReadonlyMap<string, number | null>;
  firstSendBack: ReadonlyMap<number, number>;
  kind: (goal: number) => GoalKind;
}

/** Agent time and cost by kind of work in `[from, to)`. Work on no goal is in none of them. */
export function effortByKind(input: KindInput, from: number, to: number): KindEffort[] {
  const zero = (): Record<EffortKind, number> =>
    Object.fromEntries(EFFORT_KINDS.map((k) => [k, 0])) as Record<EffortKind, number>;
  const ms = zero();
  const usd = zero();
  for (const s of input.stretches) {
    if (s.goal === null) continue;
    const turned = input.firstSendBack.get(s.goal);
    if (turned === undefined) {
      ms[input.kind(s.goal)] += clippedMs(s, from, to);
      continue;
    }
    ms[input.kind(s.goal)] += clippedMs(s, from, Math.min(to, turned));
    ms.rework += clippedMs(s, Math.max(from, turned), to);
  }
  for (const e of input.events) {
    const at = Date.parse(e.at);
    const goal = input.goalOfAgent.get(e.agentId) ?? null;
    if (goal === null || !within(at, from, to)) continue;
    const turned = input.firstSendBack.get(goal);
    const kind = turned !== undefined && at >= turned ? 'rework' : input.kind(goal);
    usd[kind] = roundUsd(usd[kind] + e.costUsd);
  }
  return EFFORT_KINDS.map((kind) => ({ kind, agentMs: ms[kind], costUsd: usd[kind] }));
}

export interface EffortInput extends KindInput {
  facts: GoalFacts;
  byGoal: ReadonlyMap<number | null, { agentMs: number; costUsd: number }>;
  from: number;
  to: number;
}

export function buildEffortSplit(input: EffortInput): EffortSplit {
  const { facts, from, to } = input;
  const rows = [...input.byGoal]
    .filter(([, t]) => t.agentMs > 0 || t.costUsd > 0)
    .map(([goal, t]): GoalEffort => ({
      goal,
      title: goal === null ? null : facts.title(goal),
      rank: goal === null ? null : facts.rank(goal),
      flagged: goal === null ? false : facts.flagged(goal),
      agentMs: t.agentMs,
      costUsd: roundUsd(t.costUsd),
    }))
    .sort((a, b) => b.agentMs - a.agentMs || (b.costUsd ?? 0) - (a.costUsd ?? 0) || (a.goal ?? 0) - (b.goal ?? 0));
  const top = rows.slice(0, TOP_GOALS);
  const tail = rows.slice(TOP_GOALS);
  const total: Effort = rows.reduce(
    (sum, r) => ({ agentMs: sum.agentMs + r.agentMs, costUsd: roundUsd(sum.costUsd + (r.costUsd ?? 0)) }),
    {
      agentMs: 0,
      costUsd: 0,
    },
  );

  let fallbackMs = 0;
  for (const s of input.stretches) if (s.fallback) fallbackMs += clippedMs(s, from, to);

  return {
    total,
    byGoal: top,
    rest:
      tail.length === 0
        ? null
        : {
            goals: tail.length,
            agentMs: tail.reduce((n, r) => n + r.agentMs, 0),
            costUsd: roundUsd(tail.reduce((n, r) => n + (r.costUsd ?? 0), 0)),
          },
    byModule: facts.module === null ? null : byModule(rows, facts.module),
    byKind: effortByKind(input, from, to),
    fallbackMs,
  };
}

function byModule(rows: readonly GoalEffort[], moduleOf: (goal: number) => string | null): ModuleEffort[] {
  const out = new Map<string | null, ModuleEffort>();
  for (const row of rows) {
    const module = row.goal === null ? null : moduleOf(row.goal);
    const m = out.get(module) ?? { module, agentMs: 0, costUsd: 0 };
    m.agentMs += row.agentMs;
    m.costUsd = roundUsd((m.costUsd ?? 0) + (row.costUsd ?? 0));
    out.set(module, m);
  }
  return [...out.values()].sort((a, b) => b.agentMs - a.agentMs);
}
