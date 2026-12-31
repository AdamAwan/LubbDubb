import type { Decision, Escalation } from '../types.js';
import { sinceSettled } from './dispatchCooldown.js';
import { DISPATCH_RULES, type DispatchRuleId } from './rules.js';

// → docs/spec/dispatch.md

type HeldReason =
  'cooldown' | 'capped' | 'unapproved' | 'superseded' | 'sequenced' | 'questions' | 'briefing' | 'waiting';

export type RuleHeld = Exclude<HeldReason, 'waiting'>;

export type LiftableHold = Extract<RuleHeld, 'sequenced' | 'questions'>;

export const LIFTABLE_HOLDS: ReadonlySet<RuleHeld> = new Set<LiftableHold>(['sequenced', 'questions']);

/** What an operator's push lifts: every cap and wait, never a plan's approval or another move's question. → docs/spec/dispatch.md#pushing-one-item-through */
export const PUSH_LIFTS: ReadonlySet<RuleHeld> = new Set<RuleHeld>([
  'cooldown',
  'capped',
  'sequenced',
  'questions',
  'briefing',
]);

export type QueueStatus = 'dispatching' | HeldReason;

export function askedAlready(
  originRef: string,
  openEscalations: readonly Escalation[],
  recentDecisions: readonly Decision[],
): boolean {
  if (openEscalations.some((e) => e.context.originRef === originRef)) return true;
  return sinceSettled(originRef, recentDecisions).some(
    (d) =>
      d.outcome === 'executed' &&
      d.action.type === 'escalate_to_human' &&
      (d.action.context as { originRef?: unknown } | undefined)?.originRef === originRef,
  );
}

export function supersededReason(by: DispatchRuleId, what: string): string {
  return `${what} Held: superseded this cycle by "${DISPATCH_RULES[by].name}", which is asking a question about the same issue.`;
}
