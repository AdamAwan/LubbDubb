import type { DispatchRuleId } from './rules.js';

// → docs/v1/05-dispatcher.md, docs/spec/14-priorities.md#applying-the-order

interface Rankable {
  origin: string;
  rule: DispatchRuleId;
}

type Lookup = (origin: string) => number | undefined;

export function rankByPriorityOverride<T extends Rankable>(
  candidates: readonly T[],
  overrideRank: ReadonlyMap<string, number>,
  isExpedited: (originRef: string) => boolean = () => false,
  leadRank: Lookup = () => undefined,
): T[] {
  const tiers: Lookup[] = [
    leadRank,
    (origin) => (isExpedited(origin) ? 0 : undefined),
    (origin) => overrideRank.get(origin),
  ];
  const keyOf = (candidate: T, index: number): [number, number] => {
    if (candidate.rule === 'manual-job') return [0, index];
    for (const [i, tier] of tiers.entries()) {
      const at = tier(candidate.origin);
      if (at !== undefined) return [i + 1, at];
    }
    return [tiers.length + 1, index];
  };
  const keyed = candidates.map((candidate, index) => ({ candidate, index, key: keyOf(candidate, index) }));
  keyed.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.index - b.index);
  return keyed.map((k) => k.candidate);
}
