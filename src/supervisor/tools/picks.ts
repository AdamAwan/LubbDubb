import type { SupervisorToolContext } from './context.js';

// → docs/spec/03-moves.md#picks

const MAX_PENDING_PICKS = 5;

/** Why the goal can take no further pick now, or null when it can. */
export function pickRoomRefusal(ctx: SupervisorToolContext): string | null {
  const { goal } = ctx.caller;
  const pending = ctx.deps.store.supervisor.countPendingPicks(goal);
  return pending >= MAX_PENDING_PICKS
    ? `#${goal} already has ${pending} moves chosen and waiting, the most a goal may hold; wait for one to settle`
    : null;
}
