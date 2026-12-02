import type { GoalEvidence, ProofPlan } from '../types.js';

// → docs/spec/04-post-merge.md#the-verdict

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
    const newest = readings.reduce<GoalEvidence | null>((a, b) => (a === null || b.id > a.id ? b : a), null);
    if (newest === null) out.push(`${item.id}: no evidence recorded`);
    else if (newest.verdict !== 'pass') out.push(`${item.id}: the newest reading is ${newest.verdict}`);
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
