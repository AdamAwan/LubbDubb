import type { SupervisorDeps } from './deps.js';
import { isReserved } from './fleet.js';
import { isFeature } from './feature/features.js';
import { isModuleKey } from './module/moduleKey.js';

// → docs/spec/supervisor.md#the-wake

export function isIssueGoal(deps: Pick<SupervisorDeps, 'store'>, goal: number): boolean {
  return !isReserved(goal) && !isModuleKey(goal) && !isFeature(deps, goal);
}

/** Holds the wake of a goal whose issue the world baseline does not list, with one `refused` row until it wakes. */
export class UnseenGoals {
  private readonly held = new Set<number>();

  constructor(private readonly deps: Pick<SupervisorDeps, 'store' | 'feed'>) {}

  holds(goal: number, listed: ReadonlySet<number> | null): boolean {
    if (listed === null || listed.has(goal) || !isIssueGoal(this.deps, goal)) {
      this.held.delete(goal);
      return false;
    }
    if (this.held.has(goal)) return true;
    this.held.add(goal);
    this.deps.feed.append({
      goal,
      wakeId: null,
      kind: 'refused',
      text: `wake held: #${goal} is not in the world snapshot yet; its events wait in the queue`,
    });
    return true;
  }
}
