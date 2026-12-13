import type { SupervisorDeps } from './deps.js';
import { isIssueKey, isReserved } from './fleet.js';

// → docs/spec/supervisor.md#the-wake

/** Holds the wake of a goal whose issue the world baseline does not list, with one `refused` row until it wakes. */
export class UnseenGoals {
  private readonly held = new Set<number>();

  constructor(private readonly deps: Pick<SupervisorDeps, 'store' | 'feed'>) {}

  holds(goal: number): boolean {
    const { store, feed } = this.deps;
    if (!isIssueKey(goal) || isReserved(goal) || store.features.isFeature(goal)) return false;
    const world = store.world.getWorldBaseline();
    if (world === null || world.issues.some((i) => i.number === goal)) {
      this.held.delete(goal);
      return false;
    }
    if (this.held.has(goal)) return true;
    this.held.add(goal);
    feed.append({
      goal,
      wakeId: null,
      kind: 'refused',
      text: `wake held: #${goal} is not in the world snapshot yet; its events wait in the queue`,
    });
    return true;
  }
}
