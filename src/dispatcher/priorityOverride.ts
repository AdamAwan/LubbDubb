import type { RankingEntry } from '../types.js';
import { LIFTABLE_HOLDS, PUSH_LIFTS } from './admission.js';
import type { DispatchContext } from './dispatcher.js';
import type { DispatchRuleId } from './rules.js';
import type { Candidate } from './rules/context.js';

// → docs/spec/dispatch.md, docs/spec/priorities.md#applying-the-order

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
  isPushed: (origin: string) => boolean = () => false,
): T[] {
  const tiers: Lookup[] = [
    (origin) => (isPushed(origin) ? 0 : undefined),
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

/** Lifts the holds a push, a flag or a drag lifts, then ranks. → docs/spec/dispatch.md#pushing-one-item-through */
export function rankCandidates(
  ctx: DispatchContext,
  candidates: readonly Candidate[],
  expedited: (origin: string) => boolean,
  pushed: (origin: string) => boolean,
  lead: ReadonlyMap<string, RankingEntry>,
): Candidate[] {
  const overrideRank = new Map((ctx.priorityOverrides ?? []).map((o) => [o.origin, o.rank]));
  const lifts = (c: Candidate): boolean =>
    c.held !== undefined &&
    ((pushed(c.origin) && PUSH_LIFTS.has(c.held)) ||
      (LIFTABLE_HOLDS.has(c.held) && (expedited(c.origin) || overrideRank.has(c.origin))));
  const cleared = candidates.map((c) => (lifts(c) ? { ...c, held: undefined } : c));
  return rankByPriorityOverride(cleared, overrideRank, expedited, (o) => lead.get(o)?.rank, pushed);
}
