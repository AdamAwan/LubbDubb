import type { AppState, SearchHit, SearchKind } from '../types.js';
import type { GoalTab } from './goalPage.js';
import { goalIssue } from './goalRefs.js';
import { hasPrPage } from './prPage.js';

// → docs/spec/search.md#where-a-result-leads

export const KIND_LABEL: Record<SearchKind, string> = {
  ticket: 'Ticket',
  pr: 'PR',
  plan: 'Plan',
  ask: 'Ask',
  decision: 'Decision',
  investigation: 'Investigation',
  verdict: 'Verdict',
  review: 'Review',
  evidence: 'Evidence',
  retro: 'Retro',
  note: 'Note',
  job: 'Job',
  run: 'Agent run',
};

export type SearchDoor =
  | { to: 'ask' | 'agent'; id: string }
  | { to: 'retro' | 'notes'; ref: string }
  | { to: 'pr'; number: number }
  | { to: 'goal'; ref: string; pane: GoalTab | null }
  | { to: 'tracker'; href: string };

const PANE: Partial<Record<SearchKind, GoalTab>> = {
  plan: 'plan',
  evidence: 'validate',
  decision: 'supervisor',
};

function ownDoor(hit: SearchHit, state: AppState): SearchDoor | null {
  if (hit.kind === 'ask' && state.asks.some((ask) => ask.id === hit.id)) return { to: 'ask', id: hit.id };
  if (hit.agentId !== null && state.agents.some((agent) => agent.id === hit.agentId))
    return { to: 'agent', id: hit.agentId };
  if (hit.kind === 'retro' && hit.ref !== null) return { to: 'retro', ref: hit.ref };
  if (hit.kind === 'note' && hit.ref !== null) return { to: 'notes', ref: hit.ref };
  return null;
}

/** Where a result opens: its own surface, else the page of what it is about, else the tracker, else nowhere. */
export function searchDoor(
  hit: SearchHit,
  groupRef: string | null,
  state: AppState,
  refUrls: Readonly<Record<string, string>>,
): SearchDoor | null {
  const own = ownDoor(hit, state);
  if (own !== null) return own;
  for (const ref of [hit.ref, groupRef]) {
    if (ref === null) continue;
    const pr = /^pr:(\d+)$/.exec(ref)?.[1];
    if (pr !== undefined && hasPrPage(state, Number(pr))) return { to: 'pr', number: Number(pr) };
    if (pr === undefined && goalIssue(state, ref) !== undefined)
      return { to: 'goal', ref, pane: PANE[hit.kind] ?? null };
    const href = refUrls[ref];
    if (href !== undefined) return { to: 'tracker', href };
  }
  return null;
}

/** `text` in runs, each marked where it is one of the terms. */
export function markTerms(text: string, terms: readonly string[]): { text: string; hit: boolean }[] {
  const wanted = terms.filter((term) => term !== '').sort((a, b) => b.length - a.length);
  if (wanted.length === 0) return [{ text, hit: false }];
  const any = new RegExp(`(${wanted.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text
    .split(any)
    .map((run, i) => ({ text: run, hit: i % 2 === 1 }))
    .filter((run) => run.text !== '');
}
