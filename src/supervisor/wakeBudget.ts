import type { SupervisorDeps } from './deps.js';
import { isFeature } from './feature/features.js';
import { supervisorName } from './fleet.js';
import { isModuleKey } from './module/moduleKey.js';

// → docs/spec/supervisor.md#budget

const HOUR_MS = 60 * 60_000;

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
    return new Date(this.deps.now().getTime() - HOUR_MS).toISOString();
  }
}
