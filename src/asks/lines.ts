import type { Issue, Plan, PlanPart, PullRequest } from '../wire.js';
import type { AskDestination } from './askRow.js';
import type { AskInputs } from './queue.js';
import { issueOriginNumber, issueOriginRef } from '../issueOrigins.js';
import { branchIssue } from '../pr/prIssue.js';
import { standsFor } from '../primitives.js';

// → docs/spec/cockpit.md#a-row-is-one-factual-line

const MAX_SUMMARY = 110;

type GoalPr = Pick<PullRequest, 'number' | 'branch'>;

interface PrGoalInputs {
  plans?: readonly Pick<Plan, 'id' | 'originRef'>[];
  planParts?: readonly Pick<PlanPart, 'planId' | 'prNumber'>[];
  archivedPullRequests?: readonly GoalPr[];
  world: {
    pullRequests: readonly GoalPr[];
    closedPullRequests?: readonly GoalPr[];
    issues: readonly Pick<Issue, 'number' | 'linkedPrNumber'>[];
  };
}

function closedPrs(state: PrGoalInputs): GoalPr[] {
  const byNumber = new Map<number, GoalPr>();
  for (const pr of state.archivedPullRequests ?? []) byNumber.set(pr.number, pr);
  for (const pr of state.world.closedPullRequests ?? []) byNumber.set(pr.number, pr);
  return [...byNumber.values()];
}

export function goalOfPr(state: PrGoalInputs, prNumber: number): string | null {
  const part = (state.planParts ?? []).find((p) => p.prNumber === prNumber);
  const plan = part ? (state.plans ?? []).find((pl) => pl.id === part.planId) : undefined;
  if (plan) return plan.originRef;

  const linked = state.world.issues.find((i) => i.linkedPrNumber === prNumber);
  if (linked) return `issue:${linked.number}`;

  const pr = [...state.world.pullRequests, ...closedPrs(state)].find((p) => p.number === prNumber);
  const number = pr === undefined ? null : branchIssue(pr.branch);
  return number === null ? null : issueOriginRef('root', number);
}

/** The goal's issue, off the world or, once it has left the world, the retained runs. */
export function goalIssue<I extends Pick<Issue, 'number'>>(
  state: { retainedRuns?: readonly I[]; world: { issues: readonly I[] } },
  ref: string,
): I | undefined {
  const number = issueOriginNumber('root', ref);
  if (number === null) return undefined;
  return (
    state.world.issues.find((i) => i.number === number) ?? (state.retainedRuns ?? []).find((i) => i.number === number)
  );
}

export function goalOf(ref: string | null | undefined, state: AskInputs): string | null {
  const origin = standsFor(ref ?? null, (id) => state.jobs.find((j) => j.id === id));
  const m = /^(issue:\d+)/.exec(origin ?? '');
  if (m?.[1]) return m[1];
  const pr = /^pr:(\d+)/.exec(origin ?? '');
  return pr?.[1] ? goalOfPr(state, Number(pr[1])) : null;
}

export function agentLabelOf(agentId: string | null, state: AskInputs): string | null {
  if (agentId === null) return null;
  const agent = state.agents.find((a) => a.id === agentId);
  const title = agent === undefined ? null : (state.tasks.find((t) => t.id === agent.taskId)?.title ?? null);
  const line = title?.split('\n')[0]?.trim() ?? '';
  return line === '' ? null : line;
}

/** The row's title and, apart, the ask without its goal — what the cockpit's ask card draws as its body. */
export function askTitle(
  summary: string,
  goalRef: string | null,
  state: AskInputs,
): { title: string; summary: string } {
  return { title: askLine(summary, goalRef, state), summary };
}

function askLine(summary: string, goalRef: string | null, state: AskInputs): string {
  const issue = goalRef === null ? undefined : goalIssue(state, goalRef);
  if (issue === undefined) return summary;
  const named = new RegExp(`#${issue.number}(?!\\d)`).test(summary);
  if (named && summary.includes(issue.title)) return summary;
  return `${summary}${named ? '' : ` for #${issue.number}`} · ${issue.title}`;
}

export function oneLine(text: string | null | undefined): string {
  const line = (text ?? '').split('\n')[0]?.trim() ?? '';
  return line.length <= MAX_SUMMARY ? line : `${line.slice(0, MAX_SUMMARY - 1).trimEnd()}…`;
}

/** Only a goal with a page is a destination, asked through the same lookup the goal page is built on. */
export function opensAt(goalRef: string | null, state: AskInputs): AskDestination {
  return goalRef !== null && goalIssue(state, goalRef) !== undefined ? 'goal' : 'ask';
}

export function prAddress(state: Pick<AskInputs, 'refUrls'>, number: number): string | undefined {
  return state.refUrls[`pr:${number}`] ?? state.refUrls[`#${number}`];
}

export function issueAddress(
  state: Pick<AskInputs, 'refUrls'>,
  issue: Pick<Issue, 'url' | 'number'>,
): string | undefined {
  return issue.url ?? state.refUrls[`issue:${issue.number}`] ?? state.refUrls[`#${issue.number}`];
}
