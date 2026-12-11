import type { PrPerson } from '../types.js';

// → docs/spec/15-integrations.md

export interface PrReplyInput {
  prNumber: number;
  commentId: string | null;
  body: string;
  /** The fleet's own earlier reply on `commentId`'s thread, rewritten in place rather than answered. */
  edits?: string;
}

export interface PrThreadResolveInput {
  prNumber: number;
  commentId: string;
}

export type MergeMethod = 'merge' | 'squash' | 'rebase';

export interface PrMergeInput {
  prNumber: number;
  method: MergeMethod;
}

export interface PrCloseInput {
  prNumber: number;
}

export interface PrLabelInput {
  prNumber: number;
  label: string;
  present: boolean;
}

export interface PrCreateInput {
  branch: string;
  base: string;
  title: string;
  body: string;
}

export interface PrTitleInput {
  prNumber: number;
  title: string;
}

/**
 * A body written onto a pull request that is already open. The description is the
 * operator's and is written after they have read the pull request, so the body it
 * composes always lands as an edit — there is no open-time path for it.
 * → docs/spec/pull-request-descriptions.md#the-operator-writes-the-description
 */
export interface PrBodyInput {
  prNumber: number;
  body: string;
}

export interface PrBaseInput {
  prNumber: number;
  base: string;
}

export interface PrBaseUpdateInput {
  prNumber: number;
  base: string;
}

export interface CiCheckRequeueInput {
  prNumber: number;
  check: string;
  requeueRef: string;
}

export interface BranchDeleteInput {
  branch: string;
}

export interface WorkItemStateInput {
  number: number;
  state: string;
}

export interface WorkItemLinkInput {
  number: number;
  prNumber: number;
}

export interface WorkItemParentInput {
  number: number;
  parentNumber: number;
}

export interface WorkItemAreaPathInput {
  number: number;
  areaPath: string;
}

export interface IssueLabelInput {
  number: number;
  label: string;
  present: boolean;
}

export interface IssueCreateInput {
  title: string;
  body: string;
  labels: string[];
  type: string | null;
  assignee: string | null;
  relatedTo: number | null;
  /**
   * A key the item must be findable by exactly, carried where the provider's search can find it:
   * an Azure DevOps tag, lines in a GitHub body (`src/tickets/searchKey.ts`). Absent for most filings.
   * → docs/spec/15-integrations.md, docs/spec/39-app-errors.md#the-key-on-the-ticket
   */
  searchKey?: string;
  /**
   * The work item to file this one under, where the tracker has a hierarchy (Azure DevOps). A provider
   * without one ignores it. Absent for most filings. → docs/spec/41-repo-lessons.md#the-lessons-own-work-item
   */
  parent?: number;
}

export interface IssueCloseInput {
  number: number;
  reason: 'completed' | 'not_planned';
}

/** The parts of a ticket a suggested change may replace. → docs/spec/feature-supervisor.md#suggesting-a-change */
export type IssueField = 'title' | 'description' | 'acceptanceCriteria';

/** One field of a ticket replaced whole, on the operator's accept. */
export interface IssueFieldInput {
  number: number;
  /** The item's type, which on Azure DevOps decides the field the description lives in. */
  type: string | null;
  field: IssueField;
  value: string;
}

/** What a harness comment is for, so a tracker that keeps a dedicated field for it can write there instead. */
type CommentSlot = 'plan' | 'goalCheck' | 'arrival';

/** A value the harness keeps on a ticket only where the tracker has a field for it. → docs/spec/tracker-fields.md */
export type ValueSlot =
  'planStatus' | 'proofPlan' | 'proofResults' | 'watchStatus' | 'nextReading' | 'reachedEnvironment' | 'reachedAt';

export type TrackerSlot = CommentSlot | ValueSlot;

export interface IssueCommentInput {
  number: number;
  body: string;
  commentRef: string | null;
  slot?: CommentSlot;
}

/** One value slot replaced whole; null clears it. `proofPlan` and `proofResults` are Markdown, the rest plain. */
export interface IssueSlotInput {
  number: number;
  slot: ValueSlot;
  value: string | null;
}

export interface IssueSlotSink {
  canSetIssueSlot(slot: ValueSlot): boolean;
  setIssueSlot(input: IssueSlotInput): Promise<SendResult>;
}

/**
 * One image, put where the ticket itself keeps it. `bytes` rather than a path because the sink knows
 * nothing about the harness's directories, and `fileName` because that is what the tracker names the
 * attachment — never the harness's own path to it.
 */
export interface IssueImageInput {
  number: number;
  fileName: string;
  bytes: Buffer;
}

/** Where the provider put it, which is what a comment body embeds. */
export interface IssueImageResult {
  ok: boolean;
  url: string;
}

/**
 * Uploading an image to a ticket, which **only some providers can do**. It is a capability beside
 * `ActionSink` rather than two more members on it for one reason: Azure DevOps has a documented
 * attachment API and GitHub has none — the upload endpoint its web UI uses is not in the REST API —
 * so this is permanently a thing one provider does and another does not. A caller asks
 * `canAttachIssueImage()` and has a **working** answer either way: the image where it can be had, a
 * link where it cannot.
 * → docs/spec/15-integrations.md#uploading-an-image-to-a-ticket
 */
export interface IssueImageSink {
  canAttachIssueImage(): boolean;
  attachIssueImage(input: IssueImageInput): Promise<IssueImageResult>;
}

/** One tracker item found carrying an app error key. */
export interface IssueKeyHit {
  ref: string;
  state: 'open' | 'closed';
  closedAt: string | null;
}

/**
 * Finding the tickets an app error key was filed under — the tracker as the lock between fleets. A
 * capability beside `ActionSink` because only the app errors desk and its routes read it. A search
 * that fails **throws**: a failed search is never an empty answer.
 * → docs/spec/39-app-errors.md#the-tracker-lock
 */
export interface IssueKeySink {
  canSearchIssueKeys(): boolean;
  findIssuesByKeys(keys: readonly string[]): Promise<Map<string, IssueKeyHit[]>>;
}

/** One work item as read by its number, for a check that it is fit to file under. */
export interface WorkItemReading {
  number: number;
  labels: string[];
}

export interface PrAssignInput {
  prNumber: number;
  personId: string;
}

/**
 * Putting a person on a pull request in the tracker — a GitHub assignee, an Azure reviewer. A
 * capability beside `ActionSink` because only the cockpit's assign ask writes one, and a provider
 * that cannot is an ask never raised rather than a refusal.
 * → docs/spec/pull-requests.md#asking-who-should-look-at-it
 */
export interface PrAssignSink {
  canAssignPr(): boolean;
  assignPr(input: PrAssignInput): Promise<SendResult>;
  /** Anyone the tracker would accept on a pull request whose id or name matches `query`. */
  findAssignees(query: string): Promise<PrPerson[]>;
}

export interface FilingTarget {
  target: string;
  identity: string | null;
}

export interface SendResult {
  ok: boolean;
  ref?: string;
  commentRef?: string;
  threadRef?: string;
  alreadyMerged?: boolean;
}

export interface ActionSink {
  postPrReply(input: PrReplyInput): Promise<SendResult>;
  canResolvePrThread(): boolean;
  resolvePrThread(input: PrThreadResolveInput): Promise<SendResult>;
  mergePr(input: PrMergeInput): Promise<SendResult>;
  canClosePr(): boolean;
  closePr(input: PrCloseInput): Promise<SendResult>;
  setPrLabel(input: PrLabelInput): Promise<SendResult>;
  setIssueLabel(input: IssueLabelInput): Promise<SendResult>;
  canCloseIssue(): boolean;
  closeIssue(input: IssueCloseInput): Promise<SendResult>;
  /** False where the provider could reopen but this deployment has not said into which state. */
  canReopenIssue(): boolean;
  reopenIssue(number: number): Promise<SendResult>;
  canSetWorkItemState(): boolean;
  setWorkItemState(input: WorkItemStateInput): Promise<SendResult>;
  canPlaceWorkItem(): boolean;
  setWorkItemParent(input: WorkItemParentInput): Promise<SendResult>;
  setWorkItemAreaPath(input: WorkItemAreaPathInput): Promise<SendResult>;
  upsertIssueComment(input: IssueCommentInput): Promise<SendResult>;
  createIssue(input: IssueCreateInput): Promise<SendResult>;
  linkWorkItem(input: WorkItemLinkInput): Promise<SendResult>;
  createPullRequest(input: PrCreateInput): Promise<SendResult>;
  setPullTitle(input: PrTitleInput): Promise<SendResult>;
  setPullBody(input: PrBodyInput): Promise<SendResult>;
  setPullBase(input: PrBaseInput): Promise<SendResult>;
  updatePrBranch(input: PrBaseUpdateInput): Promise<SendResult>;
  requeueCiCheck(input: CiCheckRequeueInput): Promise<SendResult>;
  deleteBranch(input: BranchDeleteInput): Promise<SendResult>;
}
