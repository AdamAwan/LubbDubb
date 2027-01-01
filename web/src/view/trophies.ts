import type { AppState } from '../types.js';
import { closedGoals, type ClosedGoal } from './celebrate.js';
import { PART_GROUP } from './partGroups.js';

// → docs/spec/needs-you.md#the-trophy-shelf

export type TrophySize = 'medal' | 'silver' | 'gold';

export interface Trophy extends ClosedGoal {
  /** How many parts its plan had; 0 with no plan, or one of a single pull request. */
  parts: number;
  size: TrophySize;
}

const SHELF_MS = 30 * 24 * 60 * 60 * 1000;

const sizeOf = (parts: number): TrophySize => (parts >= 4 ? 'gold' : parts >= 2 ? 'silver' : 'medal');

/** The goals closed in the last thirty days, oldest first, so a new one joins at the end of the shelf. */
export function trophies(state: Pick<AppState, 'retainedRuns' | 'plans' | 'planParts'>, now: number): Trophy[] {
  const planOf = new Map(state.plans.map((plan) => [plan.originRef, plan.id]));
  const count = new Map<string, number>();
  for (const part of state.planParts)
    if (PART_GROUP[part.status] !== null) count.set(part.planId, (count.get(part.planId) ?? 0) + 1);
  return closedGoals(state)
    .filter((goal) => now - Date.parse(goal.closedAt) < SHELF_MS)
    .sort((a, b) => Date.parse(a.closedAt) - Date.parse(b.closedAt))
    .map((goal) => {
      const parts = count.get(planOf.get(goal.ref) ?? '') ?? 0;
      return { ...goal, parts, size: sizeOf(parts) };
    });
}
