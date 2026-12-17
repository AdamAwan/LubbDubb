import type { AutonomyPass, Earned, HumanTaskStatus, ProofPlanStatus } from '../types.js';
import type { VerdictOutcome } from '../supervisor/verdict.js';
import { DAY_MS } from '../primitives.js';

// → docs/spec/autonomy.md#earned

export const EARNED_WINDOW_MS = 42 * DAY_MS;
const QUIET_MS = 14 * DAY_MS;
const MIN_COUNTED = 10;
const MIN_SHARE = 0.9;

/** One kind's record, as the store holds it; `earnedOf` keeps the counted weeks. */
export interface EarnedFacts {
  now: number;
  releaseGate: boolean;
  proofPlans: readonly { goal: number; version: number; status: ProofPlanStatus; createdAt: string }[];
  /** Each goal's first merge. */
  merges: readonly { goal: number; at: string }[];
  sendBacks: readonly { goal: number; at: string }[];
  outcomes: readonly {
    id: string;
    goal: number;
    status: HumanTaskStatus;
    outcome: VerdictOutcome | null;
    createdAt: string;
    resolvedAt: string | null;
  }[];
  passes: readonly AutonomyPass[];
}

function earned(signOff: Earned['signOff'], counted: number, asSuggested: number, shorts: string[]): Earned {
  return {
    signOff,
    earned: shorts.length === 0,
    counted,
    asSuggested,
    short: shorts.length === 0 ? null : shorts.join('; '),
  };
}

function shareShort(counted: number, asSuggested: number, what: string): string | null {
  return counted >= MIN_COUNTED && asSuggested < counted * MIN_SHARE
    ? `${asSuggested} of ${counted} ${what}; needs 90%`
    : null;
}

function countShort(counted: number, what: string): string | null {
  return counted < MIN_COUNTED ? `${counted} of ${MIN_COUNTED} ${what} so far` : null;
}

function passGoals(passes: readonly AutonomyPass[], signOff: Earned['signOff']): Set<number> {
  return new Set(passes.filter((p) => p.signOff === signOff).map((p) => p.goal));
}

function proofPlansEarned(facts: EarnedFacts, from: string): Earned {
  const passed = passGoals(facts.passes, 'proof_plan');
  const byGoal = new Map<number, EarnedFacts['proofPlans'][number][]>();
  for (const plan of facts.proofPlans) {
    if (plan.createdAt < from || passed.has(plan.goal)) continue;
    byGoal.set(plan.goal, [...(byGoal.get(plan.goal) ?? []), plan]);
  }
  const settled = [...byGoal.values()].filter((plans) => plans.some((p) => p.status !== 'proposed'));
  const asWritten = settled.filter(
    (plans) => plans.some((p) => p.status === 'accepted') && !plans.some((p) => p.status === 'sent_back'),
  ).length;
  const shorts = [
    countShort(settled.length, 'proof plans'),
    shareShort(settled.length, asWritten, 'accepted as written'),
  ];
  return earned(
    'proof_plan',
    settled.length,
    asWritten,
    shorts.filter((s) => s !== null),
  );
}

function mergesEarned(facts: EarnedFacts, from: string): Earned {
  const passed = passGoals(facts.passes, 'merge');
  const merges = facts.merges.filter((m) => m.at >= from && !passed.has(m.goal));
  const sentBack = (goal: number, after: string): boolean =>
    facts.sendBacks.some((s) => s.goal === goal && s.at >= after);
  const clean = merges.filter((m) => !sentBack(m.goal, from)).length;
  const quiet = new Date(facts.now - QUIET_MS).toISOString();
  const late = merges.find((m) => facts.sendBacks.some((s) => s.goal === m.goal && s.at > m.at && s.at >= quiet));
  const shorts = [
    facts.releaseGate ? null : 'needs a release-gate script',
    countShort(merges.length, 'merges'),
    shareShort(merges.length, clean, 'merged without a send-back'),
    late === undefined ? null : `#${late.goal} was sent back after it merged, in the last fortnight`,
  ];
  return earned(
    'merge',
    merges.length,
    clean,
    shorts.filter((s) => s !== null),
  );
}

function verdictsEarned(facts: EarnedFacts, from: string): Earned {
  const passed = new Set(facts.passes.filter((p) => p.signOff === 'verdict').map((p) => p.ref));
  const settled = facts.outcomes.filter(
    (o) => o.status !== 'open' && (o.resolvedAt ?? '') >= from && !passed.has(`human_task:${o.id}`),
  );
  const signed = settled.filter((o) => o.status === 'done').length;
  const regressed = facts.outcomes.find((o) => o.outcome === 'regressed' && (o.resolvedAt ?? o.createdAt) >= from);
  const shorts = [
    countShort(settled.length, 'verdicts'),
    shareShort(settled.length, signed, 'signed off'),
    regressed === undefined ? null : `#${regressed.goal} regressed`,
  ];
  return earned(
    'verdict',
    settled.length,
    signed,
    shorts.filter((s) => s !== null),
  );
}

/** What one kind's record says of each sign-off over the counted weeks. Never turns a switch. */
export function earnedOf(facts: EarnedFacts): Earned[] {
  const from = new Date(facts.now - EARNED_WINDOW_MS).toISOString();
  return [proofPlansEarned(facts, from), mergesEarned(facts, from), verdictsEarned(facts, from)];
}
