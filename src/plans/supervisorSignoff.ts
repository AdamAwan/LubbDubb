import type { Action, PlanCaveat, Proposal } from '../types.js';
import { proposedCaveats } from './planCaveats.js';

// → docs/spec/moves.md#a-plan-goes-straight-to-the-operator

const UNSIGNED = 'supervisor';
const CONCERNS = 'supervisor-concerns';

export function unsignedCaveat(goal: number, card: boolean): PlanCaveat {
  return {
    id: UNSIGNED,
    label: `#${goal}’s supervisor has not signed this plan off yet`,
    detail:
      'The plan reached you without waiting for it. Its view is asked for now; this line goes when it endorses ' +
      `the plan, or turns into its concerns.${card ? '' : ' Tick it to decide without its view.'}`,
    ...(card ? { kind: 'note' as const } : {}),
  };
}

export function awaitsSignoff(proposal: Proposal): boolean {
  return (
    proposal.kind === 'plan' &&
    proposal.status === 'pending' &&
    proposedCaveats(proposal).some((c) => c.id === UNSIGNED)
  );
}

/** The proposal's action once its goal's supervisor has signed the plan off: no unsigned line, and its concerns if it has any. */
export function signedOff(proposal: Proposal, goal: number, concerns: string | null): Action {
  const kept = proposedCaveats(proposal).filter((c) => c.id !== UNSIGNED && c.id !== CONCERNS);
  const caveats: PlanCaveat[] =
    concerns === null
      ? kept
      : [...kept, { id: CONCERNS, label: `#${goal}’s supervisor has concerns`, detail: concerns }];
  return { ...(proposal.action as Record<string, unknown>), caveats } as unknown as Action;
}
