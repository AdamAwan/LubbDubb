import type { AreaPathTree } from '../../intake/placement.js';
import type { MergeMethod } from '../../sink/actionSink.js';

// → docs/spec/15-integrations.md

export interface AzureDevOpsApi {
  viewerUniqueName(): Promise<string>;
  /** The credential's identity id — what a reviewer is added by. Empty where connectionData names none. */
  viewerId(): Promise<string>;

  listActivePullRequests(): Promise<AzPull[]>;
  listRecentlyClosedPullRequests(since: string): Promise<AzClosedPull[]>;
  listPullThreads(pullRequestId: number): Promise<AzThread[]>;
  listPolicyEvaluations(pullRequestId: number): Promise<AzPolicyEvaluation[]>;
  requeuePolicyEvaluation(evaluationId: string): Promise<AzPolicyRequeue>;
  getBuildTimeline(buildId: number): Promise<AzTimelineRecord[]>;
  getBuildLog(buildId: number, logId: number): Promise<string[]>;

  listPullLabels(pullRequestId: number): Promise<string[]>;

  listOpenWorkItems(tag?: string, assignedTo?: string): Promise<AzWorkItem[]>;
  listWorkItemsChangedSince(since: string, tag?: string, assignedTo?: string): Promise<AzWorkItem[]>;
  getWorkItems(ids: number[]): Promise<AzWorkItem[]>;
  /** Every work item in the project, open or closed, carrying any one of these tags. */
  queryWorkItemsByTags(tags: string[]): Promise<AzWorkItem[]>;
  listWorkItemUpdates(id: number): Promise<AzWorkItemUpdate[]>;

  createThreadReply(
    pullRequestId: number,
    threadId: number,
    parentCommentId: number,
    content: string,
  ): Promise<AzCommentRef>;
  updateThreadComment(
    pullRequestId: number,
    threadId: number,
    commentId: number,
    content: string,
  ): Promise<AzCommentRef>;
  setThreadStatus(pullRequestId: number, threadId: number, status: string): Promise<void>;
  createThread(pullRequestId: number, content: string): Promise<AzCommentRef>;
  /** The pull request's status as Azure names it: `active`, `completed` or `abandoned`. */
  getPullStatus(pullRequestId: number): Promise<string>;
  completePullRequest(
    pullRequestId: number,
    lastMergeSourceCommit: string,
    method: MergeMethod,
  ): Promise<AzMergeResult>;
  abandonPullRequest(pullRequestId: number): Promise<void>;
  setPullLabel(pullRequestId: number, label: string, present: boolean): Promise<void>;

  setWorkItemState(id: number, state: string): Promise<void>;

  /**
   * Upload one file to the project's attachment store and get back the URL a work item's HTML fields
   * may embed. It does **not** attach it to anything: an attachment nothing references is pruned, so
   * `linkWorkItemAttachment` is the second half and not an optional tidy.
   */
  createWorkItemAttachment(fileName: string, bytes: Buffer): Promise<AzAttachmentRef>;
  /** Hold an uploaded attachment against a work item, so it outlives the pruning of unreferenced ones. */
  linkWorkItemAttachment(id: number, url: string, comment: string): Promise<void>;

  /** The work item's discussion comments, oldest first, every page. */
  listWorkItemComments(id: number): Promise<AzWorkItemComment[]>;
  createWorkItemComment(id: number, text: string): Promise<AzWorkItemCommentRef>;
  updateWorkItemComment(id: number, commentId: number, text: string): Promise<AzWorkItemCommentRef>;

  linkWorkItemToPull(id: number, pullRequestId: number): Promise<void>;

  createWorkItem(input: {
    type: string;
    title: string;
    description: string;
    tags: string[];
    assignedTo: string | null;
  }): Promise<{ id: number }>;
  relateWorkItem(id: number, relatedId: number): Promise<void>;
  setWorkItemTag(id: number, tag: string, present: boolean): Promise<void>;
  listAreaPaths(): Promise<AreaPathTree>;
  setWorkItemParent(id: number, parentId: number): Promise<void>;
  setWorkItemAreaPath(id: number, areaPath: string): Promise<void>;
  /** Optional so the scripted clients that never write a field need not say so. */
  /** Null removes the field's value. */
  setWorkItemField?(id: number, field: string, value: string | null): Promise<void>;
  createPull(input: { head: string; base: string; title: string; body: string }): Promise<{ pullRequestId: number }>;
  setPullTitle(pullRequestId: number, title: string): Promise<void>;
  /** One pull request's own read: the list truncates `description`, so it cannot answer this. */
  getPullBody(pullRequestId: number): Promise<string>;
  /** The paths the pull request's latest iteration changes, and the merge base and head it sits between. */
  listPullChanges(pullRequestId: number): Promise<AzPullChanges>;
  /** A file's text at one commit; empty where it does not exist there. Azure serves no patch, so a diff is ours to take. */
  getFileAtCommit(path: string, commit: string): Promise<string>;
  setPullBody(pullRequestId: number, body: string): Promise<void>;
  setPullBase(pullRequestId: number, base: string): Promise<void>;
  addPullReviewer(pullRequestId: number, reviewerId: string): Promise<void>;
  /** People in the organisation a search matches, by name or mail: the id a reviewer is added by. */
  searchIdentities(query: string): Promise<{ id: string; name: string }[]>;
  removePullReviewer(pullRequestId: number, reviewerId: string): Promise<void>;
  deleteBranch(branch: string): Promise<boolean>;
}

export interface AzWorkItemCommentRef {
  id: number;
}

export interface AzWorkItemComment {
  id: number;
  /** The author's unique name (their sign-in), else their display name. */
  author: string;
  text: string;
  createdDate: string;
}

export interface AzAttachmentRef {
  id: string;
  url: string;
}

/** `from` is the path at the base where the change is a rename or a move. */
export interface AzPullChanges {
  base: string | null;
  head: string | null;
  files: { path: string; from: string | null }[];
}

export interface AzPull {
  pullRequestId: number;
  title: string;
  branch: string;
  baseBranch: string;
  lastMergeSourceCommit: string;
  authorUniqueName: string;
  authorDisplayName: string;
  url: string;
  isDraft: boolean;
  mergeStatus: string;
  reviewers: AzReviewer[];
  /** Truncated by the list endpoint; `getPullBody` reads it whole. */
  description?: string;
  createdAt?: string;
}

export interface AzReviewer {
  id?: string;
  displayName?: string;
  uniqueName: string;
  vote: number;
  isRequired: boolean;
  isContainer: boolean;
}

export interface AzClosedPull {
  pullRequestId: number;
  title: string;
  branch: string;
  baseBranch: string;
  authorUniqueName: string;
  authorDisplayName?: string;
  reviewers?: AzReviewer[];
  url: string;
  merged: boolean;
  closedAt: string;
  mergeCommitSha: string | null;
}

export interface AzThread {
  id: number;
  status: string | null;
  filePath?: string | null;
  line?: number | null;
  properties?: Record<string, string> | null;
  comments: AzComment[];
}

interface AzComment {
  id: number;
  authorUniqueName: string;
  authorDisplayName?: string;
  content: string;
  parentCommentId: number | null;
  commentType: string;
}

export interface AzPolicyEvaluation {
  evaluationId?: string;
  typeId: string;
  displayName: string;
  displayAliases?: string[];
  typeName: string;
  buildDefinitionName?: string;
  status: string | null;
  buildId?: number;
  isExpired?: boolean;
  isBlocking: boolean;
  isEnabled: boolean;
}

export interface AzPolicyRequeue {
  status: string | null;
  isExpired?: boolean;
}

export interface AzTimelineRecord {
  type: string;
  name: string;
  result: string | null;
  logId: number | null;
  issues: AzTimelineIssue[];
}

interface AzTimelineIssue {
  type: string;
  message: string;
}

export interface AzWorkItem {
  id: number;
  title: string;
  body: string;
  state: string;
  workItemType: string;
  tags: string[];
  areaPath: string;
  relationUrls: string[];
  parentId: number | null;
  childIds: number[];
  dependsOnIds: number[];
  url: string;
  createdAt: string;
  changedAt: string;
  /** `Microsoft.VSTS.Common.ClosedDate`, where the process template keeps one. */
  closedAt?: string | null;
}

export interface AzWorkItemUpdate {
  revisedByUniqueName: string;
  tagsOld?: string;
  tagsNew?: string;
}

export interface AzCommentRef {
  url: string;
  id?: number;
  threadId?: number;
}

export interface AzMergeResult {
  status: string;
}
