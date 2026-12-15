import type { SupervisorDeps } from './deps.js';
import type { Store } from '../store/store.js';
import { isFeature } from './feature/features.js';
import { supervisorName } from './fleet.js';
import { isModuleKey } from './module/moduleKey.js';

// → docs/spec/supervisor.md#budget

const HOUR_MS = 60 * 60_000;

interface BudgetWindow {
  /** Where the budget's count starts: an hour ago, or the operator's last reset if later. */
  since: string;
  /** That reset, while it is inside the hour. */
  resetAt: string | null;
}

export function budgetWindow(store: Pick<Store, 'supervisor'>, nowMs: number): BudgetWindow {
  const hourAgo = new Date(nowMs - HOUR_MS).toISOString();
  const reset = store.supervisor.lastWakeBudgetReset();
  return reset !== null && reset > hourAgo && Date.parse(reset) <= nowMs
    ? { since: reset, resetAt: reset }
    : { since: hourAgo, resetAt: null };
}

/** When each wake counted against the fleet's budget comes back, soonest first. */
export function fleetWakesBack(store: Pick<Store, 'supervisor'>, since: string): string[] {
  return store.supervisor.countedWakeStarts(null, since).map((at) => new Date(Date.parse(at) + HOUR_MS).toISOString());
}

/** The operator gives every spent wake back; how many of the fleet's it freed. */
export function resetWakeBudget(deps: Pick<SupervisorDeps, 'store' | 'now' | 'feed'>): {
  resetAt: string;
  freed: number;
} {
  const now = deps.now();
  const freed = deps.store.supervisor.countWakesSince(null, budgetWindow(deps.store, now.getTime()).since);
  const resetAt = now.toISOString();
  deps.store.supervisor.resetWakeBudget(resetAt);
  deps.feed.append({
    goal: null,
    wakeId: null,
    kind: 'decided',
    text: `wake budget reset by the operator: ${freed} ${freed === 1 ? 'wake' : 'wakes'} freed`,
  });
  return { resetAt, freed };
}

/** The hourly wake budgets, per goal and for the fleet, each held with one feed row until it frees. */
export class WakeBudget {
  private readonly goalsHeld = new Set<number>();
  private fleetHeld = false;

  constructor(private readonly deps: Pick<SupervisorDeps, 'store' | 'config' | 'now' | 'feed'>) {}

  fleetSpent(): boolean {
    const { store, config, feed } = this.deps;
    const perHour = config.supervisor.fleetWakesPerHour;
    if (store.supervisor.countWakesSince(null, this.since()) < perHour) {
      this.fleetHeld = false;
      return false;
    }
    if (!this.fleetHeld)
      feed.append({
        goal: null,
        wakeId: null,
        kind: 'refused',
        text: `wakes held: the fleet has had its ${perHour} supervisor wakes this hour; every goal's events wait in the queue`,
      });
    this.fleetHeld = true;
    return true;
  }

  goalSpent(goal: number): boolean {
    const perHour = this.perHour(goal);
    if (this.deps.store.supervisor.countWakesSince(goal, this.since()) < perHour) return false;
    if (this.goalsHeld.has(goal)) return true;
    this.goalsHeld.add(goal);
    this.deps.feed.append({
      goal,
      wakeId: null,
      kind: 'refused',
      text: `wake held: ${supervisorName(goal)} has had its ${perHour} wakes this hour; its events wait in the queue`,
    });
    return true;
  }

  woke(goal: number): void {
    this.goalsHeld.delete(goal);
  }

  private perHour(goal: number): number {
    const { supervisor } = this.deps.config;
    if (isModuleKey(goal)) return supervisor.moduleWakesPerHour;
    return isFeature(this.deps, goal) ? supervisor.featureWakesPerHour : supervisor.wakesPerHour;
  }

  private since(): string {
    return budgetWindow(this.deps.store, this.deps.now().getTime()).since;
  }
}
