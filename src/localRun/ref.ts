import { bySlug, partOpensPr, partSettled, stackedOn } from '../plans/parts.js';
import { prState } from '../pr/prHealth.js';
import type { PlanPart, PullRequest } from '../types.js';

// → docs/spec/local-runs.md

export interface LocalRunOption {
  ref: string;
  part: { slug: string; title: string; seq: number; status: PlanPart['status'] } | null;
}

export interface LeftOutPart {
  title: string;
  seq: number;
  started: boolean;
}

export interface LocalRunChoices {
  target: string | null;
  options: LocalRunOption[];
  parts: { total: number; merged: number };
}

function skippable(part: PlanPart): boolean {
  return part.status === 'retired' || partSettled(part);
}

function carriesCode(part: PlanPart): boolean {
  return partOpensPr(part) || part.prNumber !== null;
}

function heldBy(part: PlanPart, parts: readonly PlanPart[], prs: readonly PullRequest[]): Set<string> {
  const index = bySlug([...parts]);
  const cutFrom = (from: PlanPart): PlanPart | null => {
    const base = prs.find((pr) => pr.branch === from.branch && prState(pr) === 'open')?.baseBranch;
    return base === undefined ? stackedOn(from, index) : (parts.find((p) => p.branch === base) ?? null);
  };
  const held = new Set<string>();
  for (let at: PlanPart | null = part; at !== null && !held.has(at.slug); at = cutFrom(at)) held.add(at.slug);
  return held;
}

function missingFrom(parts: readonly PlanPart[], at: PlanPart | null, prs: readonly PullRequest[]): PlanPart[] {
  const held = at === null ? new Set<string>() : heldBy(at, parts, prs);
  return parts.filter((p) => !skippable(p) && carriesCode(p) && !held.has(p.slug)).sort((a, b) => a.seq - b.seq);
}

export function partsLeftOut(
  parts: readonly PlanPart[],
  ref: string,
  defaultBranch: string,
  prs: readonly PullRequest[],
): LeftOutPart[] {
  const at = parts.find((p) => p.branch === ref) ?? null;
  if (at === null && ref !== defaultBranch) return [];
  return missingFrom(parts, at, prs).map((p) => ({ title: p.title, seq: p.seq, started: Boolean(p.branch) }));
}

export function localRunChoices(
  parts: readonly PlanPart[],
  own: string | null = null,
  prs: readonly PullRequest[] = [],
): LocalRunChoices {
  const ordered = [...parts].sort((a, b) => a.seq - b.seq);
  const options: LocalRunOption[] = own === null ? [] : [{ ref: own, part: null }];
  let best: { ref: string; missing: number } | null = null;
  for (const part of ordered) {
    if (part.branch === null || part.branch === '') continue;
    options.push({
      ref: part.branch,
      part: { slug: part.slug, title: part.title, seq: part.seq, status: part.status },
    });
    if (skippable(part)) continue;
    const missing = missingFrom(parts, part, prs).length;
    if (best === null || missing <= best.missing) best = { ref: part.branch, missing };
  }
  return {
    target: best?.ref ?? own,
    options,
    parts: { total: ordered.length, merged: ordered.filter((p) => p.status === 'merged').length },
  };
}
