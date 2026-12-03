import type { DispatchRuleId } from './rules.js';

// → docs/v1/05-dispatcher.md, docs/spec/14-priorities.md#applying-the-order

interface Rankable {
  origin: string;
  rule: DispatchRuleId;
}

export function rankByPriorityOverride<T extends Rankable>(
  candidates: readonly T[],
  overrideRank: ReadonlyMap<string, number>,
  isExpedited: (originRef: string) => boolean = () => false,
  leadRank: ReadonlyMap<string, number> = new Map(),
): T[] {
  const keyed = candidates.map((candidate, index) => {
    const lead = leadRank.get(candidate.origin);
    const override = overrideRank.get(candidate.origin);
    const tier =
      candidate.rule === 'manual-job'
        ? 0
        : lead !== undefined
          ? 1
          : isExpedited(candidate.origin)
            ? 2
            : override !== undefined
              ? 3
              : 4;
    const secondary = tier === 1 ? lead! : tier === 3 ? override! : index;
    return { candidate, index, tier, secondary };
  });
  keyed.sort((a, b) => a.tier - b.tier || a.secondary - b.secondary || a.index - b.index);
  return keyed.map((k) => k.candidate);
}
