import { planAmendmentProposalRef } from '../proposals/proposals.js';
import type { Store } from '../store/store.js';
import type { PlanAmendment, UncardedAmendment } from '../types.js';
import { planIssueNumber } from './parts.js';

// → docs/spec/needs-you.md#an-amendment-nobody-was-asked-about

/** A pending amendment as a goal's wake reads it: who wrote it, why, and the card it is on or null. */
export interface GoalAmendment {
  id: string;
  author: PlanAmendment['author'];
  note: string;
  card: string | null;
}

function amendmentCard(store: Store, amendment: PlanAmendment): string | null {
  return store.escalations.pendingProposalFor('plan_amendment', planAmendmentProposalRef(amendment.id))?.id ?? null;
}

function onRunningPlan(store: Store, amendment: PlanAmendment): number | null {
  const goal = planIssueNumber(amendment.originRef);
  return goal !== null && store.plans.getPlan(amendment.planId)?.status === 'active' ? goal : null;
}

/** Each pending amendment against the goal's running plan, with its card or none. */
export function goalAmendments(store: Store, goal: number): GoalAmendment[] {
  return store.plans
    .listPendingPlanAmendments()
    .filter((a) => planIssueNumber(a.originRef) === goal && onRunningPlan(store, a) === goal)
    .map((a) => ({ id: a.id, author: a.author, note: a.note, card: amendmentCard(store, a) }));
}

function supervisorPassed(store: Store, goal: number, since: string): boolean {
  const supervisor = store.supervisor.get(goal);
  if (supervisor === null || supervisor.status === 'retired') return true;
  return store.supervisor.listWakes(goal, 5).some((w) => w.startedAt >= since && w.endedAt !== null);
}

/**
 * Pending amendments to running plans that have had their chance at a card and have none: older than
 * `graceMs`, and either the operator's own (raised without a pick) or seen by a supervisor wake that
 * did not pick it, or on a goal with no live supervisor to pick it.
 */
export function uncardedAmendments(store: Store, now: number, graceMs: number): UncardedAmendment[] {
  return store.plans.listPendingPlanAmendments().flatMap((a) => {
    if (now - Date.parse(a.createdAt) < graceMs) return [];
    const goal = onRunningPlan(store, a);
    if (goal === null || amendmentCard(store, a) !== null) return [];
    if (a.author !== 'operator' && !supervisorPassed(store, goal, a.createdAt)) return [];
    return [{ amendmentId: a.id, goal, author: a.author, note: a.note, createdAt: a.createdAt }];
  });
}
