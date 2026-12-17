import type { RightWork, UntracedGoal } from '../types.js';
import type { GoalFacts } from './insightsEffort.js';

// → docs/spec/insights.md#right-work

const TOP_RANKS = 5;
const UNTRACED = 5;

/** What the Outcomes page's kept reading says of the goals: off, never read, or the goals an opportunity reaches. */
export type OutcomesTrace =
  { state: 'off' } | { state: 'no_reading' } | { state: 'read'; readAt: string; goals: ReadonlySet<number> };

export const TRACE_OFF: OutcomesTrace = { state: 'off' };

/** The window's goal agent time against the opportunity tree and the ranking. */
export function buildRightWork(
  byGoal: ReadonlyMap<number | null, { agentMs: number; costUsd: number }>,
  facts: Pick<GoalFacts, 'title' | 'rank'>,
  trace: OutcomesTrace,
): RightWork {
  const goals = [...byGoal].flatMap(([goal, r]) => (goal === null || r.agentMs <= 0 ? [] : [{ goal, ...r }]));
  const goalMs = goals.reduce((n, g) => n + g.agentMs, 0);
  const share = (ms: number): number | null => (goalMs === 0 ? null : ms / goalMs);
  const topMs = goals.reduce((n, g) => {
    const rank = facts.rank(g.goal);
    return rank !== null && rank <= TOP_RANKS ? n + g.agentMs : n;
  }, 0);
  const base = { goalMs, top: share(topMs) };
  if (trace.state !== 'read') return { ...base, trace: trace.state, readAt: null, traced: null, untraced: [] };
  const reached = trace.goals;
  const tracedMs = goals.reduce((n, g) => (reached.has(g.goal) ? n + g.agentMs : n), 0);
  const untraced = goals
    .filter((g) => !reached.has(g.goal))
    .sort((a, b) => b.agentMs - a.agentMs || a.goal - b.goal)
    .slice(0, UNTRACED)
    .map((g): UntracedGoal => ({
      goal: g.goal,
      title: facts.title(g.goal),
      rank: facts.rank(g.goal),
      agentMs: g.agentMs,
      costUsd: g.costUsd,
    }));
  return { ...base, trace: 'read', readAt: trace.readAt, traced: share(tracedMs), untraced };
}
