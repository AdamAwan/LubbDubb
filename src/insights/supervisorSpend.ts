import type { SupervisorLevel, SupervisorSpend } from '../types.js';
import { roundUsd } from './issueSpend.js';
import { within } from './agentTime.js';

// → docs/spec/25-insights.md#what-the-supervisors-cost

const LEVELS: readonly SupervisorLevel[] = ['goal', 'feature', 'module', 'fleet'];

export interface WakeFact {
  level: SupervisorLevel;
  owner: number;
  at: number;
  costUsd: number | null;
  failed: boolean;
  /** Whether the wake chose, asked or decided anything. */
  acted: boolean;
  /** Every input token the turn read, and of those the ones read from the prompt cache. */
  inputTokens?: number | null;
  cacheReadTokens?: number | null;
}

export function buildSupervisorSpend(
  wakes: readonly WakeFact[],
  filedBy: (level: SupervisorLevel) => number,
  window: { from: number; to: number },
  before: { from: number; to: number },
): SupervisorSpend[] {
  return LEVELS.flatMap((level) => {
    const mine = wakes.filter((w) => w.level === level);
    const now = mine.filter((w) => within(w.at, window.from, window.to));
    const then = mine.filter((w) => within(w.at, before.from, before.to));
    if (now.length === 0 && then.length === 0) return [];
    const cost = (ws: readonly WakeFact[]): number => roundUsd(ws.reduce((sum, w) => sum + (w.costUsd ?? 0), 0));
    const acted = now.filter((w) => w.acted);
    const costUsd = cost(now);
    return [
      {
        level,
        supervisors: new Set(now.map((w) => w.owner)).size,
        wakes: now.length,
        acted: acted.length,
        failed: now.filter((w) => w.failed).length,
        costUsd,
        costBeforeUsd: cost(then),
        idleCostUsd: roundUsd(costUsd - cost(acted)),
        costPerActUsd: acted.length === 0 ? null : roundUsd(costUsd / acted.length),
        filed: filedBy(level),
      },
    ];
  });
}
