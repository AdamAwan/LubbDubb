import { proposedCaveats, type PlanCaveat, type Proposal } from './types.js';

// → docs/spec/planning.md#what-holds-an-approval

/* The desk refuses an accept by these same rules, so the cockpit cannot hold a button it would take. */
export { isNote, isOutstanding, isPick, isTick, isUnchecked, picksAgainst, SENT_BACK } from '../../src/wire.js';

export function planCaveatsOf(proposal: Proposal | undefined): PlanCaveat[] {
  return proposal?.kind === 'plan' ? proposedCaveats(proposal) : [];
}
