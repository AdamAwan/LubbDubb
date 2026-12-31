import type { Escalation, Plan, PlanPart, Proposal } from '../types.js';
import { isNote, isUnchecked, planCaveatsOf, SENT_BACK } from '../planCaveats.js';

import { liveParts } from './partGroups.js';

// → docs/spec/needs-you.md#small-plans

export interface SmallPlan {
  plan: Plan;
  part: PlanPart;
  proposalId: string;
  /** The checks of it that have not happened, as the card says them. */
  unlooked: string[];
  /** The ticket listed no criteria to check it against. */
  noCriteria: boolean;
}

/**
 * The plans waiting on an approval with nothing in them to decide: one small part that builds on what is
 * there, every criterion covered, no choice, no open question and nothing to tick, endorsed by its feature where it has one. Read off the plan, never claimed by it.
 */
export function smallPlans(state: {
  escalations: readonly Escalation[];
  proposals: readonly Proposal[];
  plans: readonly Plan[];
  planParts: readonly PlanPart[];
}): SmallPlan[] {
  return state.escalations.flatMap((escalation): SmallPlan[] => {
    if (escalation.status !== 'open') return [];
    const proposal = state.proposals.find(
      (p) => p.escalationId === escalation.id && p.kind === 'plan' && p.status === 'pending',
    );
    const plan = state.plans.find((p) => p.id === escalation.context.planId);
    if (!proposal || !plan?.card || plan.openQuestions?.trim()) return [];
    if (plan.featureReview?.feature != null && plan.featureReview.status !== 'endorsed') return [];
    const caveats = planCaveatsOf(proposal);
    if (!caveats.every(isNote) || caveats.some((c) => c.id === SENT_BACK)) return [];
    const live = liveParts(state.planParts.filter((p) => p.planId === plan.id));
    const [part] = live;
    if (part === undefined || live.length > 1 || !isSmall(part)) return [];
    return [
      {
        plan,
        part,
        proposalId: proposal.id,
        unlooked: caveats.filter(isUnchecked).map((c) => c.label),
        noCriteria: plan.card.criteria.length === 0,
      },
    ];
  });
}

const isSmall = (part: PlanPart): boolean =>
  part.size === 's' && part.change != null && part.change !== 'new' && part.expectedKind !== 'human';
