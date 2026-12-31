import type { Escalation, Plan, PlanPart, Proposal } from '../types.js';
import { isNote, planCaveatsOf, UNSIGNED } from '../planCaveats.js';

import { liveParts } from './partGroups.js';

// → docs/spec/needs-you.md#small-plans

export interface SmallPlan {
  plan: Plan;
  part: PlanPart;
  proposalId: string;
  /** Its goal's supervisor has not looked yet. */
  unsigned: boolean;
  /** The ticket listed no criteria to check it against. */
  unchecked: boolean;
}

/**
 * The plans waiting on an approval with nothing in them to decide: one small part that builds on what is
 * there, every criterion covered, no choice, no open question and nothing to tick. Read off the plan, never claimed by it.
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
    const caveats = planCaveatsOf(proposal);
    if (!caveats.every(isNote)) return [];
    const live = liveParts(state.planParts.filter((p) => p.planId === plan.id));
    const [part] = live;
    if (part === undefined || live.length > 1 || !isSmall(part)) return [];
    return [
      {
        plan,
        part,
        proposalId: proposal.id,
        unsigned: caveats.some((c) => c.id === UNSIGNED),
        unchecked: plan.card.criteria.length === 0,
      },
    ];
  });
}

const isSmall = (part: PlanPart): boolean =>
  part.size === 's' && part.change != null && part.change !== 'new' && part.expectedKind !== 'human';
