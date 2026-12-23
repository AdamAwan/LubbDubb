import { bySlug, partOpensPr, stackedOn } from '../plans/parts.js';
import type { PlanPart } from '../types.js';

// → docs/spec/local-runs.md

export interface LocalRunOption {
  ref: string;
  part: { slug: string; title: string; seq: number; status: PlanPart['status'] } | null;
}

export interface LocalRunChoices {
  target: string | null;
  options: LocalRunOption[];
  parts: { total: number; merged: number };
}

function skippable(status: PlanPart['status']): boolean {
  return status === 'merged' || status === 'retired' || status === 'concluded';
}

function carriesCode(part: PlanPart): boolean {
  return partOpensPr(part) || part.prNumber !== null;
}

function heldBy(part: PlanPart, index: Map<string, PlanPart>): Set<string> {
  const held = new Set<string>();
  for (let at: PlanPart | null = part; at !== null && !held.has(at.slug); at = stackedOn(at, index)) held.add(at.slug);
  return held;
}

export function partsLeftOut(parts: readonly PlanPart[], at: PlanPart | null): PlanPart[] {
  const held = at === null ? new Set<string>() : heldBy(at, bySlug([...parts]));
  return parts.filter((p) => !skippable(p.status) && carriesCode(p) && !held.has(p.slug)).sort((a, b) => a.seq - b.seq);
}

export function localRunChoices(parts: readonly PlanPart[], own: string | null = null): LocalRunChoices {
  const ordered = [...parts].sort((a, b) => a.seq - b.seq);
  const options: LocalRunOption[] = own === null ? [] : [{ ref: own, part: null }];
  let tip: { ref: string; leftOut: number } | null = null;
  for (const part of ordered) {
    if (part.branch === null || part.branch === '') continue;
    options.push({
      ref: part.branch,
      part: { slug: part.slug, title: part.title, seq: part.seq, status: part.status },
    });
    if (skippable(part.status)) continue;
    const leftOut = partsLeftOut(parts, part).length;
    if (tip === null || leftOut <= tip.leftOut) tip = { ref: part.branch, leftOut };
  }
  return {
    target: tip?.ref ?? own,
    options,
    parts: { total: ordered.length, merged: ordered.filter((p) => p.status === 'merged').length },
  };
}
