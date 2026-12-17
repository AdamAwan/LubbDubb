import type { GoalEvidence, ProofPlan } from '../types.js';
import { looksFor } from './proofPlans.js';

// → docs/spec/post-merge.md#the-verdict

function newestOf(readings: readonly GoalEvidence[]): GoalEvidence | null {
  return readings.reduce<GoalEvidence | null>((a, b) => (a === null || b.id > a.id ? b : a), null);
}

export function provenShortfalls(input: {
  plan: ProofPlan | null;
  evidence: readonly GoalEvidence[];
  watchStartedAt: string | null;
}): string[] {
  const { plan, evidence, watchStartedAt } = input;
  if (plan === null) return ['the goal has no proof plan'];
  if (plan.status !== 'accepted') return [`proof plan v${plan.version} is ${plan.status}, not accepted`];
  const out: string[] = [];
  for (const item of plan.items) {
    const readings = evidence.filter((e) => e.item === item.id);
    const newest = newestOf(readings);
    const usage = looksFor(item) === 'usage';
    if (newest === null) out.push(`${item.id}: no evidence recorded`);
    else if (usage ? newest.verdict === 'unknown' : newest.verdict !== 'pass')
      out.push(`${item.id}: the newest reading is ${newest.verdict}`);
    if (item.kind !== 'watch') continue;
    if (watchStartedAt === null) {
      out.push(`${item.id}: the watch has not started, so the changed path was never seen in it`);
      continue;
    }
    const from = Date.parse(watchStartedAt);
    if (!readings.some((e) => e.seen > 0 && Date.parse(e.createdAt) >= from))
      out.push(`${item.id}: the changed path was never seen running since the watch started`);
  }
  return out;
}

export type Reception = 'met' | 'below' | 'unknown' | 'unmeasured';

export function reception(plan: ProofPlan | null, evidence: readonly GoalEvidence[]): Reception {
  const items = (plan?.items ?? []).filter((item) => looksFor(item) === 'usage');
  if (items.length === 0) return 'unmeasured';
  const verdicts = items.map((item) => newestOf(evidence.filter((e) => e.item === item.id))?.verdict ?? 'unknown');
  if (verdicts.includes('fail')) return 'below';
  if (verdicts.includes('unknown')) return 'unknown';
  return 'met';
}

export type VerdictOutcome = 'proven' | 'not_proven' | 'regressed';

export const OUTCOME_SAID: Record<VerdictOutcome, string> = {
  proven: 'proven',
  not_proven: 'not proven',
  regressed: 'regressed',
};

export function verdictTitle(named: string, outcome: VerdictOutcome, usage: string): string {
  return `Sign off the verdict on ${named}: ${OUTCOME_SAID[outcome]}, ${usage}`;
}

/** The outcome an outcome task's title states, as {@link verdictTitle} wrote it. → docs/spec/autonomy.md#earned */
export function verdictOutcomeOf(title: string): VerdictOutcome | null {
  const said = /: (proven|not proven|regressed), usage [^:]*$/.exec(title)?.[1];
  if (said === undefined) return null;
  return said === 'not proven' ? 'not_proven' : (said as VerdictOutcome);
}

/** The note on a verdict task the harness declined because a newer one replaced it: not the operator's answer. */
export const VERDICT_SUPERSEDED = 'A newer verdict was proposed.';
