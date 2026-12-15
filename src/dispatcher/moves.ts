import { isContainerIssue } from '../issueRelations.js';
import { issueOriginRef, issueSubtreeNumber } from '../issueOrigins.js';
import { branchIssue } from '../pr/prIssue.js';
import type { DispatchContext } from './dispatcher.js';

// → docs/spec/moves.md#the-menu

type Act = Record<string, unknown>;

const NO_GOAL_RULES: ReadonlySet<string> = new Set([
  'manual-job',
  'local-queue-run',
  'bot-pr-risk',
  'app-error-triage',
  'repo-lesson',
  'feature-summary',
  'feature-sequence',
]);

const KEY_FIELDS = ['prNumber', 'commentId', 'planId', 'amendmentId', 'partId', 'number', 'escalationType'] as const;

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function subjectRef(act: Act): string | null {
  const own = text(act.originRef);
  if (own !== null) return own;
  const context = act.context as Act | undefined;
  const contextual = text(context?.originRef);
  if (contextual !== null) return contextual;
  if (typeof act.prNumber === 'number') return `pr:${act.prNumber}`;
  if (act.type === 'set_work_item_state' && typeof act.number === 'number') return `issue:${act.number}`;
  return null;
}

/**
 * A move's key: its type, its subject, its rule, and the pull request, comment, plan or part it is about.
 * The same move proposed on two cycles has the same key, because none of the parts is per-cycle.
 */
export function moveKey(act: Act): string {
  const parts = [text(act.type) ?? '?', subjectRef(act) ?? '-', text(act.rule) ?? '-'];
  for (const field of KEY_FIELDS) {
    const value = act[field];
    if (typeof value === 'string' || typeof value === 'number') parts.push(`${field}=${value}`);
  }
  return parts.join('|');
}

/** The goal a pull request delivers: its plan part's goal, the issue that links it, or its `issue/<n>` branch. */
function goalOfPr(ctx: Pick<DispatchContext, 'world' | 'plans' | 'planParts'>, prNumber: number): string | null {
  const part = (ctx.planParts ?? []).find((p) => p.prNumber === prNumber);
  const plan = part === undefined ? undefined : (ctx.plans ?? []).find((pl) => pl.id === part.planId);
  if (plan !== undefined) return plan.originRef;
  const linked = ctx.world.issues.find((i) => i.linkedPrNumber === prNumber);
  if (linked !== undefined) return issueOriginRef('root', linked.number);
  const pr = [...ctx.world.pullRequests, ...(ctx.world.closedPullRequests ?? [])].find((p) => p.number === prNumber);
  const number = pr === undefined ? null : branchIssue(pr.branch);
  return number === null ? null : issueOriginRef('root', number);
}

/** The goal an act is for, or null for an act that is no goal's and passes through. */
export function goalOfAct(
  act: Act,
  ctx: Pick<DispatchContext, 'world' | 'plans' | 'planParts'>,
  containerTypes: readonly string[] | undefined,
): number | null {
  if (NO_GOAL_RULES.has(text(act.rule) ?? '')) return null;
  const ref = subjectRef(act);
  const pr = /^pr:(\d+)/.exec(ref ?? '');
  const goalRef = pr?.[1] === undefined ? ref : goalOfPr(ctx, Number(pr[1]));
  const goal = issueSubtreeNumber(goalRef);
  if (goal === null) return null;
  const issue = ctx.world.issues.find((i) => i.number === goal);
  return issue !== undefined && isContainerIssue(issue, containerTypes) ? null : goal;
}

export function moveSummary(act: Act, held?: string): string {
  const line = (text(act.title) ?? text(act.reason) ?? text(act.type) ?? 'a move').split('\n')[0]!.trim();
  return held === undefined ? line : `${line} (held: ${held})`;
}

/** The supervisor's note on a picked dispatch, appended to the prompt the rule rendered. */
export function withNote(act: Act, note: string | null): Act {
  if (note === null || note.trim() === '') return act;
  if (act.type !== 'dispatch_code_agent' && act.type !== 'dispatch_desk_agent') return act;
  if (typeof act.prompt !== 'string') return act;
  return { ...act, prompt: `${act.prompt}\n\n## Guidance from the goal's supervisor\n\n${note.trim()}\n` };
}
