import type { Agent, AgentSpan, TaskSummary, UsageEvent } from '../types.js';
import { issueBehind, roundUsd } from './issueSpend.js';

// → docs/spec/25-insights.md#agent-time

export interface Stretch {
  agentId: string;
  taskId: string;
  originRef: string | null;
  goal: number | null;
  from: number;
  to: number;
  fallback: boolean;
}

export interface AgentTimeInput {
  agents: readonly Agent[];
  spans: readonly AgentSpan[];
  /** Agents with at least one span anywhere; the rest count their `started_at` to `ended_at`. */
  spanned: ReadonlySet<string>;
  tasks: readonly TaskSummary[];
  nodes: readonly { ref: string; parentRef: string | null }[];
  now: number;
}

export interface Attribution {
  goalOfAgent: Map<string, number | null>;
  taskOfAgent: Map<string, TaskSummary | null>;
}

export function attributeAgents(input: Pick<AgentTimeInput, 'agents' | 'tasks' | 'nodes'>): Attribution {
  const taskById = new Map(input.tasks.map((t) => [t.id, t]));
  const parentOf = new Map(input.nodes.map((n) => [n.ref, n.parentRef]));
  const goalOfAgent = new Map<string, number | null>();
  const taskOfAgent = new Map<string, TaskSummary | null>();
  for (const agent of input.agents) {
    const task = taskById.get(agent.taskId) ?? null;
    taskOfAgent.set(agent.id, task);
    goalOfAgent.set(agent.id, issueBehind(task?.originRef ?? null, parentOf));
  }
  return { goalOfAgent, taskOfAgent };
}

export function agentStretches(input: AgentTimeInput, attribution: Attribution = attributeAgents(input)): Stretch[] {
  const agentById = new Map(input.agents.map((a) => [a.id, a]));
  const stretch = (agent: Agent, from: number, to: number, fallback: boolean): Stretch | null => {
    if (Number.isNaN(from) || Number.isNaN(to) || to <= from) return null;
    const task = attribution.taskOfAgent.get(agent.id) ?? null;
    return {
      agentId: agent.id,
      taskId: agent.taskId,
      originRef: task?.originRef ?? null,
      goal: attribution.goalOfAgent.get(agent.id) ?? null,
      from,
      to,
      fallback,
    };
  };
  const out: Stretch[] = [];
  for (const span of input.spans) {
    const agent = agentById.get(span.agentId);
    if (agent === undefined) continue;
    const s = stretch(
      agent,
      Date.parse(span.startedAt),
      span.endedAt === null ? input.now : Date.parse(span.endedAt),
      false,
    );
    if (s !== null) out.push(s);
  }
  for (const agent of input.agents) {
    if (input.spanned.has(agent.id)) continue;
    const s = stretch(
      agent,
      Date.parse(agent.startedAt),
      agent.endedAt === null ? input.now : Date.parse(agent.endedAt),
      true,
    );
    if (s !== null) out.push(s);
  }
  return out;
}

/** Whether an instant falls in the window `(from, to]`: a window ending now holds what happened now. */
export function within(at: number, from: number, to: number): boolean {
  return at > from && at <= to;
}

/** The part of a stretch inside `[from, to)`, in milliseconds. */
export function clippedMs(stretch: Pick<Stretch, 'from' | 'to'>, from: number, to: number): number {
  return Math.max(0, Math.min(stretch.to, to) - Math.max(stretch.from, from));
}

export interface GoalTime {
  agentMs: number;
  costUsd: number;
}

export function timeByGoal(
  stretches: readonly Stretch[],
  events: readonly UsageEvent[],
  goalOfAgent: ReadonlyMap<string, number | null>,
  from: number,
  to: number,
): Map<number | null, GoalTime> {
  const out = new Map<number | null, GoalTime>();
  const row = (goal: number | null): GoalTime => {
    const r = out.get(goal) ?? { agentMs: 0, costUsd: 0 };
    out.set(goal, r);
    return r;
  };
  for (const s of stretches) {
    const ms = clippedMs(s, from, to);
    if (ms > 0) row(s.goal).agentMs += ms;
  }
  for (const e of events) {
    const at = Date.parse(e.at);
    if (!within(at, from, to) || !goalOfAgent.has(e.agentId)) continue;
    const r = row(goalOfAgent.get(e.agentId) ?? null);
    r.costUsd = roundUsd(r.costUsd + e.costUsd);
  }
  return out;
}

export function median(values: readonly number[]): number | null {
  return quantile(values, 0.5);
}

export function quantile(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo] ?? 0;
  const b = sorted[hi] ?? a;
  return a + (b - a) * (pos - lo);
}
