import type { ProposalDesk } from '../proposals/proposalDesk.js';
import { planAmendmentProposalRef, planProposalRef } from '../proposals/proposals.js';
import type { Store } from '../store/store.js';
import type { FreshReplan, Plan } from '../types.js';
import { supersedePlanAmendments } from './planAmendment.js';

// → docs/spec/planning.md#replan

interface ReplanDeps {
  store: Store;
  proposals: Pick<ProposalDesk, 'reject'>;
}

/**
 * Sends a plan back to a planner: `fresh` plans it again from the beginning, without it, the planner amends it.
 * Withdraws what was asked about the plan being replaced. The caller has checked `freshReplanRefusal`.
 */
export function replanPlan(d: ReplanDeps, plan: Plan, fresh?: Omit<FreshReplan, 'pending'>): Plan | null {
  const { store, proposals } = d;
  const replanned = store.plans.setPlanStatus(plan.id, 'planning');
  if (fresh) store.plans.setFreshReplan(plan.id, { ...fresh, pending: true });
  if (fresh && fresh.by !== 'operator') store.plans.setFeatureSentBack(plan.id, plan.featureSentBack ?? []);
  const pending = store.escalations.pendingProposalFor('plan', planProposalRef(plan.originRef));
  if (pending) proposals.reject(pending.id, 'superseded by a replan');
  const pendingAmendments = store.plans.listPlanAmendments(plan.id).filter((a) => a.status === 'pending');
  supersedePlanAmendments(store, plan.id, 'A replan replaced the plan this amendment was written against.');
  for (const amendment of pendingAmendments) {
    const card = store.escalations.pendingProposalFor('plan_amendment', planAmendmentProposalRef(amendment.id));
    if (card) proposals.reject(card.id, 'superseded by a replan');
  }
  return replanned && store.plans.getPlan(plan.id);
}
