import type { PlanCaveat, Proposal } from './types.js';

type CaveatKind = NonNullable<PlanCaveat['kind']>;
type Options = NonNullable<PlanCaveat['options']>;

// → docs/spec/planning.md

export function planCaveatsOf(proposal: Proposal | undefined): PlanCaveat[] {
  if (!proposal || proposal.kind !== 'plan') return [];
  const raw = (proposal.action as Record<string, unknown>).caveats;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(caveatOf);
}

function caveatOf(entry: unknown): PlanCaveat[] {
  if (typeof entry !== 'object' || entry === null) return [];
  const { id, label, detail, kind, options, recommended } = entry as Record<string, unknown>;
  if (typeof id !== 'string' || id === '' || typeof label !== 'string' || label === '') return [];
  return [
    {
      id,
      label,
      detail: typeof detail === 'string' && detail ? detail : null,
      ...(isKind(kind) ? { kind } : {}),
      ...(Array.isArray(options) ? { options: options as Options } : {}),
      ...(typeof recommended === 'string' ? { recommended } : {}),
    },
  ];
}

const KINDS: readonly unknown[] = ['tick', 'note', 'choice', 'gap'] satisfies CaveatKind[];

const isKind = (kind: unknown): kind is CaveatKind => KINDS.includes(kind);

export const isPick = (c: PlanCaveat): boolean => c.kind === 'choice' || c.kind === 'gap';

export const isNote = (c: PlanCaveat): boolean => c.kind === 'note';

export const isTick = (c: PlanCaveat): boolean => !isPick(c) && !isNote(c);

/** A pick the plan is not built on: another option than the planner's, or a gap to be covered. */
export function picksAgainst(c: PlanCaveat, picked: string | undefined): boolean {
  if (!isPick(c) || picked === undefined || picked === '') return false;
  return c.kind === 'gap' ? picked === c.options?.[0]?.label : picked !== c.recommended;
}
