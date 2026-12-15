import { issueOriginNumber, issueOriginRef, issueSubtreeNumber } from '../issueOrigins.js';
import { branchIssue } from '../pr/prIssue.js';
import type { Issue, IssueRun, Plan, PlanPart, PullRequest, WorkNode } from '../types.js';
import { prNumberOf } from '../primitives.js';

// → docs/spec/repo-lessons.md#a-remedys-goal

/** Each pull request in the work graph mapped to the `issue:<n>` root its `parentRef` chain reaches. */
export function prGoalIndex(nodes: readonly WorkNode[]): Map<number, string> {
  const byRef = new Map(nodes.map((n) => [n.ref, n]));
  const out = new Map<number, string>();
  for (const node of nodes) {
    if (node.kind !== 'pr') continue;
    const number = prNumberOf(node.ref);
    if (number === null) continue;
    let current: WorkNode | undefined = node;
    for (let hops = 0; hops < nodes.length && current !== undefined; hops += 1) {
      if (issueOriginNumber('root', current.ref) !== null) {
        out.set(number, current.ref);
        break;
      }
      current = current.parentRef === null ? undefined : byRef.get(current.parentRef);
    }
  }
  return out;
}

/** A pull request's goal, or `pr:<n>` for one the graph roots in no issue. */
export function goalOf(goalOfPr: ReadonlyMap<number, string>, prNumber: number): string {
  return goalOfPr.get(prNumber) ?? `pr:${prNumber}`;
}

export function planOrigins(plans: readonly Pick<Plan, 'id' | 'originRef'>[]): Map<string, string> {
  return new Map(plans.map((plan) => [plan.id, plan.originRef]));
}

/** Every pull request's goal, the surest evidence winning. → docs/spec/search.md#grouping */
export function prGoalsFromAll(from: {
  pullRequests: readonly Pick<PullRequest, 'number' | 'branch'>[];
  issueRuns: readonly Pick<IssueRun, 'issueNumber' | 'linkedPrNumber'>[];
  issues: readonly Pick<Issue, 'number' | 'linkedPrNumber'>[];
  nodes: readonly WorkNode[];
  plans: readonly Pick<Plan, 'id' | 'originRef'>[];
  planParts: readonly Pick<PlanPart, 'planId' | 'prNumber'>[];
}): Map<number, string> {
  const goals = new Map<number, string>();
  for (const pr of from.pullRequests) {
    const issue = branchIssue(pr.branch);
    if (issue !== null) goals.set(pr.number, issueOriginRef('root', issue));
  }
  for (const run of from.issueRuns)
    if (run.linkedPrNumber !== null) goals.set(run.linkedPrNumber, issueOriginRef('root', run.issueNumber));
  for (const issue of from.issues)
    if (issue.linkedPrNumber !== null) goals.set(issue.linkedPrNumber, issueOriginRef('root', issue.number));
  for (const [pr, goal] of prGoalIndex(from.nodes)) goals.set(pr, goal);
  const origins = planOrigins(from.plans);
  for (const part of from.planParts) {
    const issue = issueSubtreeNumber(origins.get(part.planId) ?? null);
    if (part.prNumber !== null && issue !== null) goals.set(part.prNumber, issueOriginRef('root', issue));
  }
  return goals;
}
