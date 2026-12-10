import type { Store } from '../store/store.js';
import type { FeedKind, SupervisorLevel } from '../types.js';
import type { WakeFact } from './supervisorSpend.js';

// → docs/spec/25-insights.md#what-the-supervisors-cost

const ACTED: readonly FeedKind[] = ['action', 'asked', 'decided'];
const FEED_ROWS = 100_000;

/** A supervisor's level as its key stands now: 0 the fleet, negative a module, a feature's number, else a goal. */
export function levelOf(store: Store, key: number): SupervisorLevel {
  if (key === 0) return 'fleet';
  if (key < 0) return 'module';
  return store.features.isFeature(key) ? 'feature' : 'goal';
}

export function supervisorWakes(store: Store, since: string): WakeFact[] {
  const acted = new Set(
    store.supervisor
      .listFeedSince(since, ACTED, FEED_ROWS)
      .map((r) => r.wakeId)
      .filter((id): id is string => id !== null),
  );
  const levels = new Map<number, SupervisorLevel>();
  return store.supervisor.listWakesSince(since).map((w) => {
    const level = levels.get(w.goal) ?? levelOf(store, w.goal);
    levels.set(w.goal, level);
    return {
      level,
      owner: w.goal,
      at: Date.parse(w.startedAt),
      costUsd: w.costUsd,
      failed: w.outcome === 'failed',
      acted: acted.has(w.wakeId),
      inputTokens: w.inputTokens,
      cacheReadTokens: w.cacheReadTokens,
    };
  });
}
