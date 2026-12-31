import { issueSubtreeNumber } from '../issueOrigins.js';
import { readProposedAct } from '../proposals/proposals.js';
import type { Store } from '../store/store.js';
import type { ProofPlan } from '../types.js';

// → docs/spec/insights.md#from-a-declined-plan

const WINDOW_MS = 14 * 24 * 3_600_000;
const DECLINES_SHOWN = 10;

export interface Decline {
  subject: string;
  what: string;
  at: string;
  note: string | null;
}

interface GoalDecline extends Decline {
  goal: number;
}

type DeclineStore = Pick<Store, 'escalations' | 'supervisor' | 'labels'>;

function planDeclines(store: DeclineStore, since: string): GoalDecline[] {
  const out: GoalDecline[] = [];
  for (const proposal of store.escalations.rejectedPlanProposals(since)) {
    const read = readProposedAct(proposal);
    if (!read.ok || read.act.kind !== 'plan') continue;
    const goal = issueSubtreeNumber(read.act.originRef);
    const subject = `plan:${read.act.planId}`;
    if (goal === null || out.some((d) => d.subject === subject)) continue;
    const at = proposal.decidedAt ?? proposal.createdAt;
    out.push({ goal, subject, what: 'work plan', at, note: proposal.note });
  }
  return out;
}

function proofPlanDecline(p: ProofPlan): GoalDecline {
  return {
    goal: p.goal,
    subject: `proof_plan:${p.goal}:${p.version}`,
    what: `proof plan v${p.version}`,
    at: p.createdAt,
    note: p.note,
  };
}

/** Every plan the operator turned down since then, on any goal. */
export function declinesSince(store: DeclineStore, since: string): GoalDecline[] {
  return [...planDeclines(store, since), ...store.supervisor.sentBackProofPlans(null, since).map(proofPlanDecline)];
}

function declinesOf(store: DeclineStore, goal: number, since: string): Decline[] {
  return [
    ...planDeclines(store, since).filter((d) => d.goal === goal),
    ...store.supervisor.sentBackProofPlans(goal, since).map(proofPlanDecline),
  ].sort((a, b) => b.at.localeCompare(a.at));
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
