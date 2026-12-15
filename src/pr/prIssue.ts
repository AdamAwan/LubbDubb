import type { Issue, PullRequest } from '../types.js';

// → docs/spec/pull-requests.md

export function branchIssue(branch: string): number | null {
  const number = /^issue\/(\d+)(?:\/|$)/.exec(branch)?.[1];
  return number === undefined ? null : Number(number);
}

export function issueForPr(pr: PullRequest, issues: Issue[]): Issue | null {
  const linked = issues.find((i) => i.linkedPrNumber === pr.number);
  if (linked) return linked;
  const number = branchIssue(pr.branch);
  return issues.find((i) => i.number === number) ?? null;
}
