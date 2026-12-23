import type { Action, Decision } from '../types.js';

// → docs/spec/dispatch.md

export interface CooldownPolicy {
  maxAttempts: number;
  cooldownMs: number;
}

export const DEFAULT_COOLDOWN: CooldownPolicy = { maxAttempts: 3, cooldownMs: 15 * 60_000 };

export type DispatchVerdict =
  { kind: 'dispatch' } | { kind: 'cooldown' } | { kind: 'escalate'; attempts: number } | { kind: 'hold' };

const ATTEMPT_TYPES: ReadonlySet<Action['type']> = new Set<Action['type']>([
  'dispatch_code_agent',
  'dispatch_desk_agent',
  'update_pr_branch',
  'requeue_ci_check',
]);

export function dispatchVerdict(
  origin: string,
  now: string,
  recentDecisions: Decision[],
  policy: CooldownPolicy,
): DispatchVerdict {
  let attempts = 0;
  let lastAttemptMs = -Infinity;
  let escalated = false;

  for (const d of sinceSettled(origin, recentDecisions)) {
    if (d.outcome !== 'executed') continue;
    if (isAttempt(d.action, origin)) {
      attempts += 1;
      const t = Date.parse(d.createdAt);
      if (!Number.isNaN(t) && t > lastAttemptMs) lastAttemptMs = t;
    } else if (isEscalation(d.action, origin)) {
      escalated = true;
    }
  }

  if (attempts >= policy.maxAttempts) {
    return escalated ? { kind: 'hold' } : { kind: 'escalate', attempts };
  }
  const nowMs = Date.parse(now);
  const cooling = lastAttemptMs !== -Infinity && lastAttemptMs > liftedAt(origin, recentDecisions);
  if (cooling && !Number.isNaN(nowMs) && nowMs - lastAttemptMs < policy.cooldownMs) {
    return { kind: 'cooldown' };
  }
  return { kind: 'dispatch' };
}

function isAttempt(a: Action, origin: string): boolean {
  return ATTEMPT_TYPES.has(a.type) && a.originRef === origin;
}

/** The no-op the operator's Lift cooldown records for one origin. → docs/spec/moves.md#lifting-a-cooldown */
export function cooldownLift(origin: string, goal: number): Action {
  return { type: 'no_op', reason: `the operator lifted the cooldown on ${origin}`, liftsCooldown: origin, goal };
}

function liftedAt(origin: string, recentDecisions: readonly Decision[]): number {
  return latestNoOp('liftsCooldown', origin, recentDecisions);
}

/** An origin's history since its problem last went away; an undated row is kept. → docs/spec/pull-requests.md#an-ask-about-a-problem-that-has-gone */
export function sinceSettled(origin: string, recentDecisions: readonly Decision[]): readonly Decision[] {
  const at = latestNoOp('settlesOrigin', origin, recentDecisions);
  return at === -Infinity ? recentDecisions : recentDecisions.filter((d) => !(Date.parse(d.createdAt) <= at));
}

function latestNoOp(
  key: 'liftsCooldown' | 'settlesOrigin',
  origin: string,
  recentDecisions: readonly Decision[],
): number {
  let latest = -Infinity;
  for (const d of recentDecisions) {
    if (d.outcome !== 'executed' || d.action.type !== 'no_op' || d.action[key] !== origin) continue;
    const t = Date.parse(d.createdAt);
    if (!Number.isNaN(t) && t > latest) latest = t;
  }
  return latest;
}

function isEscalation(a: Action, origin: string): boolean {
  if (a.type !== 'escalate_to_human') return false;
  const context = a.context as { originRef?: unknown } | undefined;
  return context?.originRef === origin;
}
