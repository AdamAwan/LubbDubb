import type { Decision, Escalation, EscalationContext, PrState, PullRequest } from '../types.js';
import { sinceSettled } from '../dispatcher/dispatchCooldown.js';
import { ciNeedsAttention, needsBaseUpdate } from '../pr/prHealth.js';
import { endedWords } from '../proposals/settledMerges.js';
import { supervisorMark } from './context.js';

// → docs/spec/pull-requests.md#an-ask-about-a-problem-that-has-gone

interface SettledPrAsk {
  escalation: Escalation;
  originRef: string;
  reason: string;
}

interface PrConcernAsk {
  originRef: string;
  prNumber: number;
  concern: string;
  checks: string[];
}

const PR_CONCERN = /^pr:(\d+):(.+)$/;

function concernIn(context: EscalationContext): PrConcernAsk | null {
  const originRef = context.originRef ?? '';
  const match = PR_CONCERN.exec(originRef);
  if (match === null) return null;
  return { originRef, prNumber: Number(match[1]), concern: match[2]!, checks: context.ciChecks ?? [] };
}

/** The pull-request problem an ask of the harness's own is about; null for a person's, a worker's or a supervisor's. */
function concernOf(esc: Escalation): PrConcernAsk | null {
  if (esc.type !== 'resolve_ambiguity' || esc.agentId !== null || supervisorMark(esc.context) !== null) return null;
  return concernIn(esc.context);
}

/** A check gone from the reading has only passed where CI as a whole has: a push drops checks before they start again. */
function checksSettled(pr: PullRequest, names: readonly string[], settled: (status: string) => boolean): boolean {
  if (names.length === 0) return pr.ciStatus === 'passing';
  return names.every((name) => {
    const runs = (pr.ciChecks ?? []).filter((c) => c.name === name);
    return runs.length === 0 ? pr.ciStatus === 'passing' : runs.every((c) => settled(c.status));
  });
}

const SETTLEABLE: ReadonlySet<string> = new Set(['ci', 'ci-gate', 'mergeable', 'comments']);

/** An ask about a pull request problem this sweep cannot see go away, so standing is no sign anybody still owes an answer. */
export function mayOutliveProblem(esc: Escalation): boolean {
  const about = concernOf(esc);
  return about !== null && !SETTLEABLE.has(about.concern);
}

function goneFrom(pr: PullRequest, { concern, checks }: PrConcernAsk): string | null {
  switch (concern) {
    case 'ci':
      return !ciNeedsAttention(pr) && checksSettled(pr, checks, (s) => s === 'passing')
        ? `CI on PR #${pr.number} is no longer failing`
        : null;
    case 'ci-gate':
      return checksSettled(pr, checks, (s) => s !== 'pending')
        ? `the check PR #${pr.number} was waiting on has finished`
        : null;
    case 'mergeable':
      return pr.mergeable && pr.mergeableState !== undefined && pr.mergeableState !== 'unknown' && !needsBaseUpdate(pr)
        ? `PR #${pr.number} is up to date with its base and has no conflicts`
        : null;
    case 'comments':
      return pr.unresolvedComments.every((c) => c.handled)
        ? `every review thread on PR #${pr.number} has been handled`
        : null;
    default:
      return null;
  }
}

const openPr = (openPrs: readonly PullRequest[], n: number): PullRequest | undefined =>
  openPrs.find((p) => p.number === n && !p.merged);

export function settledPrAsks(input: {
  openEscalations: readonly Escalation[];
  /** Read only for an ask whose pull request is not in the open list. */
  settledPrs: () => ReadonlyMap<number, Exclude<PrState, 'open'>>;
  /** The open pull requests as just read, or none where the reading is partial. */
  openPrs: readonly PullRequest[];
}): SettledPrAsk[] {
  const reasonFor = (about: PrConcernAsk): string | null => {
    const pr = openPr(input.openPrs, about.prNumber);
    if (pr !== undefined) return goneFrom(pr, about);
    const ended = input.settledPrs().get(about.prNumber);
    return ended === undefined ? null : endedWords(about.prNumber, ended);
  };
  return input.openEscalations.flatMap((escalation) => {
    const about = concernOf(escalation);
    const reason = about === null ? null : reasonFor(about);
    return about === null || reason === null ? [] : [{ escalation, originRef: about.originRef, reason }];
  });
}

/** Origins whose ask a person already closed and whose problem has since gone: no card is left to take down, but their attempts are still spent. */
export function clearedOrigins(input: {
  openEscalations: readonly Escalation[];
  recentDecisions: readonly Decision[];
  openPrs: readonly PullRequest[];
}): { originRef: string; reason: string }[] {
  const open = new Set(input.openEscalations.map((e) => e.context.originRef));
  const out = new Map<string, string>();
  for (const d of input.recentDecisions) {
    if (d.outcome !== 'executed' || d.action.type !== 'escalate_to_human') continue;
    const about = concernIn((d.action.context ?? {}) as EscalationContext);
    if (about === null || open.has(about.originRef) || out.has(about.originRef)) continue;
    if (sinceSettled(about.originRef, input.recentDecisions).every((kept) => kept !== d)) continue;
    const pr = openPr(input.openPrs, about.prNumber);
    const reason = pr === undefined ? null : goneFrom(pr, about);
    if (reason !== null) out.set(about.originRef, reason);
  }
  return [...out].map(([originRef, reason]) => ({ originRef, reason }));
}
