import { issueSubtreeNumber } from '../issueOrigins.js';
import { readProposedAct } from '../proposals/proposals.js';
import type { Store } from '../store/store.js';

// → docs/spec/25-insights.md#from-a-declined-plan

const WINDOW_MS = 14 * 24 * 3_600_000;
const DECLINES_SHOWN = 10;

export interface Decline {
  subject: string;
  what: string;
  at: string;
  note: string | null;
}

type DeclineStore = Pick<Store, 'escalations' | 'supervisor' | 'labels'>;

function planDeclines(store: DeclineStore, goal: number, since: string): Decline[] {
  const out: Decline[] = [];
  for (const proposal of store.escalations.rejectedPlanProposals(since)) {
    const read = readProposedAct(proposal);
    if (!read.ok || read.act.kind !== 'plan' || issueSubtreeNumber(read.act.originRef) !== goal) continue;
    const subject = `plan:${read.act.planId}`;
    if (out.some((d) => d.subject === subject)) continue;
    out.push({ subject, what: 'work plan', at: proposal.decidedAt ?? proposal.createdAt, note: proposal.note });
  }
  return out;
}

function proofPlanDeclines(store: DeclineStore, goal: number, since: string): Decline[] {
  return store.supervisor.sentBackProofPlans(goal, since).map((p) => ({
    subject: `proof_plan:${p.goal}:${p.version}`,
    what: `proof plan v${p.version}`,
    at: p.createdAt,
    note: p.note,
  }));
}

function declinesOf(store: DeclineStore, goal: number, since: string): Decline[] {
  return [...planDeclines(store, goal, since), ...proofPlanDeclines(store, goal, since)].sort((a, b) =>
    b.at.localeCompare(a.at),
  );
}

function labelled(store: DeclineStore, decline: Decline): boolean {
  const use = store.labels.useOf('gap', decline.subject);
  return use !== null && use.at >= decline.at;
}

/** The goal's declines of the last fourteen days no gap use settles yet, newest first. */
export function declinesToLabel(store: DeclineStore, goal: number, now: number): Decline[] {
  const since = new Date(now - WINDOW_MS).toISOString();
  return declinesOf(store, goal, since)
    .filter((d) => !labelled(store, d))
    .slice(0, DECLINES_SHOWN);
}

/** The decline a subject names on this goal, at any age; null when it names none. */
export function declineOn(store: DeclineStore, goal: number, subject: string): Decline | null {
  return declinesOf(store, goal, '').find((d) => d.subject === subject) ?? null;
}
