import type { PlanCaveat, PlanCaveatKind, Proposal } from '../types.js';

// → docs/spec/planning.md#what-holds-an-approval

/* The desk's gate and the cockpit's held button read these, so the two cannot disagree about a plan. */

export const CAVEAT_KINDS = ['tick', 'note', 'choice', 'gap'] as const satisfies readonly PlanCaveatKind[];

/** The line an unsigned plan carries until its goal's supervisor has looked. */
export const UNSIGNED = 'supervisor';

/** The line a carded plan carries when its feature's supervisor never reviewed it. */
export const UNREVIEWED = 'feature-unreviewed';

/** The line a plan carries when its feature's supervisor had it planned again before the operator saw it. */
export const SENT_BACK = 'feature-sent-back';

/** A check of the card that has not happened: it holds nothing, and is said wherever the plan is approved. */
export const isUnchecked = (c: PlanCaveat): boolean => isNote(c) && (c.id === UNSIGNED || c.id === UNREVIEWED);

export const isPick = (c: PlanCaveat): boolean => c.kind === 'choice' || c.kind === 'gap';

export const isNote = (c: PlanCaveat): boolean => c.kind === 'note';

export const isTick = (c: PlanCaveat): boolean => !isPick(c) && !isNote(c);

/** The option picked on a choice or a gap, or null where the words are none of them. */
export function pickedOption(caveat: PlanCaveat, words: string | undefined): string | null {
  const picked = words?.trim();
  return caveat.options?.find((o) => o.label === picked)?.label ?? null;
}

/** Whether a pick is one the plan is not built on, so the accept sends it back. */
export function picksAgainst(caveat: PlanCaveat, words: string | undefined): boolean {
  const picked = isPick(caveat) ? pickedOption(caveat, words) : null;
  return picked !== null && picked !== caveat.recommended;
}

/** Whether a caveat still holds the approval. */
export function isOutstanding(caveat: PlanCaveat, ticked: boolean, words: string | undefined): boolean {
  if (isNote(caveat)) return false;
  return isPick(caveat) ? pickedOption(caveat, words) === null : !ticked;
}

export function proposedCaveats(proposal: Proposal): PlanCaveat[] {
  const raw = (proposal.action as Record<string, unknown>).caveats;
  return Array.isArray(raw) ? raw.flatMap(caveatOf) : [];
}

function caveatOf(entry: unknown): PlanCaveat[] {
  if (typeof entry !== 'object' || entry === null) return [];
  const { id, label, detail, kind, options, recommended } = entry as Record<string, unknown>;
  if (typeof id !== 'string' || id === '' || typeof label !== 'string' || label === '') return [];
  const known = CAVEAT_KINDS.find((k) => k === kind);
  return [
    {
      id,
      label,
      detail: textOf(detail),
      ...(known ? { kind: known } : {}),
      ...(Array.isArray(options) ? { options: options.flatMap(optionOf) } : {}),
      ...(typeof recommended === 'string' ? { recommended } : {}),
    },
  ];
}

const textOf = (raw: unknown): string | null => (typeof raw === 'string' && raw ? raw : null);

function optionOf(raw: unknown): NonNullable<PlanCaveat['options']> {
  if (typeof raw !== 'object' || raw === null) return [];
  const { label, detail } = raw as Record<string, unknown>;
  return typeof label === 'string' && label ? [{ label, detail: textOf(detail) }] : [];
}
