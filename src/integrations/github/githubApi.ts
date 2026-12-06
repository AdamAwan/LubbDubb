import type { MergeMethod } from '../../sink/actionSink.js';

// → docs/spec/15-integrations.md

export interface GitHubApi {
  viewerLogin(): Promise<string>;

  listOpenPulls(): Promise<GhPullSummary[]>;
  listRecentlyClosedPulls(since: string): Promise<GhClosedPull[]>;
  getPull(number: number): Promise<GhPullDetail>;
  listPullReviews(number: number): Promise<GhReview[]>;
  listPullReviewComments(number: number): Promise<GhReviewComment[]>;
  listPullReviewThreads(number: number): Promise<GhReviewThread[]>;
  resolveReviewThread(number: number, rootCommentId: number): Promise<boolean>;
  getCombinedStatus(sha: string): Promise<GhCombinedStatus>;
  listCheckRuns(sha: string): Promise<GhCheckRun[]>;
  listCheckRunAnnotations(checkRunId: number): Promise<GhAnnotation[]>;
  getJobLog(jobId: number): Promise<string>;

  listOpenIssues(label?: string): Promise<GhIssue[]>;
  listIssuesChangedSince(since: string, label?: string): Promise<GhIssue[]>;
  listIssueTimeline(number: number): Promise<GhTimelineEvent[]>;
  /** The issue's comments, oldest first; `since` narrows to those updated at or after it. */
  listIssueComments(number: number, since?: string): Promise<GhIssueComment[]>;

  createPullReviewReply(number: number, inReplyTo: number, body: string): Promise<GhCommentRef>;
  updatePullReviewComment(commentId: number, body: string): Promise<GhCommentRef>;
  createIssueComment(number: number, body: string): Promise<GhCommentRef>;
  updateIssueComment(commentId: number, body: string): Promise<GhCommentRef>;
  mergePull(number: number, method: MergeMethod): Promise<GhMergeResult>;
  closePull(number: number): Promise<void>;
  setPullLabel(number: number, label: string, present: boolean): Promise<void>;
  setIssueLabel(number: number, label: string, present: boolean): Promise<void>;
  closeIssue(number: number, reason: 'completed' | 'not_planned'): Promise<void>;
  reopenIssue(number: number): Promise<void>;
  /** Optional so the scripted clients that never write a ticket's fields need not say so. */
  updateIssue?(number: number, fields: { title?: string; body?: string }): Promise<void>;
  /** The issues — never pull requests — a search query matches, the first hundred of them. */
  searchIssues(query: string): Promise<GhSearchIssue[]>;
  createIssue(input: { title: string; body: string; labels: string[]; assignee: string | null }): Promise<{
    number: number;
  }>;
  createPull(input: { head: string; base: string; title: string; body: string }): Promise<{ number: number }>;
  setPullTitle(number: number, title: string): Promise<void>;
  setPullBody(number: number, body: string): Promise<void>;
  setPullBase(number: number, base: string): Promise<void>;
  addPullAssignee(number: number, login: string): Promise<void>;
  /** Every login the repository accepts as an assignee. */
  listAssignees(): Promise<string[]>;
  removePullAssignee(number: number, login: string): Promise<void>;
  listPullFiles(number: number): Promise<GhPullFile[]>;
  /** Another repository's release, by tag: a dependency's own notes. Null when there is none. */
  getReleaseBody(owner: string, repo: string, tag: string): Promise<string | null>;
  updatePullBranch(number: number): Promise<void>;
  deleteBranch(branch: string): Promise<boolean>;
}

export interface GhPullFile {
  path: string;
  additions: number;
  deletions: number;
  patch: string | null;
}

export interface GhPullSummary {
  number: number;
  title: string;
  branch: string;
  baseBranch: string;
  headSha: string;
  authorLogin: string;
  url: string;
  labels: string[];
  assigneeLogins: string[];
  updatedAt?: string;
  createdAt?: string;
  body?: string;
}

export interface GhClosedPull {
  number: number;
  title: string;
  branch: string;
  baseBranch: string;
  authorLogin: string;
  assigneeLogins?: string[];
  url: string;
  merged: boolean;
  closedAt: string;
  mergeCommitSha: string | null;
}

export interface GhPullDetail {
  mergeable: boolean | null;
  mergeableState: string | null;
  merged: boolean;
  changedFiles?: number | null;
}

export interface GhReview {
  reviewerLogin: string;
  state: string;
  submittedAt: string | null;
}

export interface GhReviewComment {
  id: number;
  authorLogin: string;
  /** The provider's own word: a GitHub App posts as type `Bot`. Undefined where it did not say. */
  authorIsBot?: boolean;
  body: string;
  inReplyToId: number | null;
  path?: string;
  line?: number | null;
}

export interface GhReviewThread {
  rootCommentId: number;
  isResolved: boolean;
}

export interface GhCombinedStatus {
  state: string;
  totalCount: number;
  statuses?: Array<{ context: string; state: string }>;
}

export interface GhCheckRun {
  name: string;
  status: string;
  conclusion: string | null;
  id?: number;
  detailsUrl?: string | null;
}

export interface GhAnnotation {
  path: string;
  startLine: number;
  level: string;
  message: string;
  title: string;
}

export interface GhIssue {
  number: number;
  title: string;
  body: string;
  labels: string[];
  state: string;
  url: string;
  isPullRequest: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GhSearchIssue {
  number: number;
  state: string;
  body: string;
  closedAt: string | null;
}

export interface GhTimelineEvent {
  event: string;
  sourcePrNumber: number | null;
  label: string | null;
  actorLogin: string | null;
}

export interface GhIssueComment {
  id: number;
  authorLogin: string;
  body: string;
  createdAt: string;
}

export interface GhCommentRef {
  url: string;
  id: number;
}

export interface GhMergeResult {
  sha: string;
  merged: boolean;
}
