import type { Config } from '../config/config.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import type { InjectableEvent } from './connector.js';
import type {
  BranchDeleteInput,
  CiCheckRequeueInput,
  IssueCloseInput,
  IssueField,
  IssueFieldInput,
  IssueCommentInput,
  TrackerSlot,
  IssueSlotInput,
  IssueCreateInput,
  IssueImageInput,
  IssueImageResult,
  IssueKeyHit,
  WorkItemReading,
  IssueLabelInput,
  PrBaseInput,
  PrAssignInput,
  PrBaseUpdateInput,
  PrCloseInput,
  PrCreateInput,
  PrLabelInput,
  PrMergeInput,
  PrReplyInput,
  PrThreadResolveInput,
  PrTitleInput,
  PrBodyInput,
  SendResult,
  WorkItemAreaPathInput,
  WorkItemLinkInput,
  WorkItemParentInput,
  WorkItemStateInput,
} from '../sink/actionSink.js';
import type { BodyFormat } from '../sink/signOff.js';
import type { CiEvidenceTarget, CiFailureEvidence } from '../ci/ciEvidence.js';
import type { AreaPathTree } from '../intake/placement.js';
import type {
  BotPrDetail,
  BotPullRequest,
  LessonPullRequest,
  PrPerson,
  TrackerComment,
  TrackerItem,
  WorldSnapshot,
} from '../types.js';
import type { ReadPlan } from '../world/readPlan.js';

// → docs/spec/15-integrations.md

export type WorldCapability = 'sourceControl' | 'issues';

type Capability = WorldCapability | 'pool';

export type IntegrationSelection = Record<Capability, string>;

export type WorldSlice = Partial<Pick<WorldSnapshot, 'pullRequests' | 'closedPullRequests' | 'issues'>> & {
  stale?: boolean;
};

export interface IntegrationContext {
  store: Store;
  config: Config;
  now: () => string;
  errors?: ErrorRecorder;
}

export interface Integration {
  readonly id: string;
  readonly capability: WorldCapability;
  snapshot(plan?: ReadPlan): Promise<WorldSlice>;
  readonly bodyFormat?: BodyFormat;
}

export interface PrReplyCapable {
  postPrReply(input: PrReplyInput): Promise<SendResult>;
}

export function isPrReplyCapable(x: Integration): x is Integration & PrReplyCapable {
  return typeof (x as Partial<PrReplyCapable>).postPrReply === 'function';
}

export interface PrThreadResolveCapable {
  resolvePrThread(input: PrThreadResolveInput): Promise<SendResult>;
}

export function isPrThreadResolveCapable(x: Integration): x is Integration & PrThreadResolveCapable {
  return typeof (x as Partial<PrThreadResolveCapable>).resolvePrThread === 'function';
}

export interface PrMergeCapable {
  mergePr(input: PrMergeInput): Promise<SendResult>;
}

export function isPrMergeCapable(x: Integration): x is Integration & PrMergeCapable {
  return typeof (x as Partial<PrMergeCapable>).mergePr === 'function';
}

export interface PrCloseCapable {
  closePr(input: PrCloseInput): Promise<SendResult>;
}

export function isPrCloseCapable(x: Integration): x is Integration & PrCloseCapable {
  return typeof (x as Partial<PrCloseCapable>).closePr === 'function';
}

export interface BotPrReadable {
  listBotPullRequests(authors: readonly RegExp[]): Promise<BotPullRequest[]>;
}

export function isBotPrReadable(x: Integration): x is Integration & BotPrReadable {
  return typeof (x as Partial<BotPrReadable>).listBotPullRequests === 'function';
}

/** Every pull request on a `lesson/` branch, open or closed since `since`, with no author or label filter. */
export interface LessonPrReadable {
  listLessonPullRequests(since: string): Promise<LessonPullRequest[]>;
}

export function isLessonPrReadable(x: Integration): x is Integration & LessonPrReadable {
  return typeof (x as Partial<LessonPrReadable>).listLessonPullRequests === 'function';
}

/** What a risk summary reads beyond the listing: the changed files, and the body where the list truncates it. */
export interface BotPrDetailReadable {
  readBotPrDetail(prNumber: number): Promise<BotPrDetail>;
}

export function isBotPrDetailReadable(x: Integration): x is Integration & BotPrDetailReadable {
  return typeof (x as Partial<BotPrDetailReadable>).readBotPrDetail === 'function';
}

/** A dependency's release notes from its own repository, the first of `tags` that has a release. */
export interface ReleaseNotesReadable {
  readReleaseNotes(source: { owner: string; repo: string }, tags: readonly string[]): Promise<string | null>;
}

export function isReleaseNotesReadable(x: Integration): x is Integration & ReleaseNotesReadable {
  return typeof (x as Partial<ReleaseNotesReadable>).readReleaseNotes === 'function';
}

/** Puts the credential's own identity on a bot's pull request, or with `on` false takes it off. */
export interface BotPrClaimable {
  claimBotPr(prNumber: number, on?: boolean): Promise<SendResult>;
}

export function isBotPrClaimable(x: Integration): x is Integration & BotPrClaimable {
  return typeof (x as Partial<BotPrClaimable>).claimBotPr === 'function';
}

export function authoredBy(authors: readonly RegExp[], ...names: readonly string[]): boolean {
  return names.some((name) => name !== '' && authors.some((pattern) => pattern.test(name)));
}

export interface RefResolvable {
  resolveRefUrl(ref: string): string | null;
}

export function isRefResolvable(x: Integration): x is Integration & RefResolvable {
  return typeof (x as Partial<RefResolvable>).resolveRefUrl === 'function';
}

export interface PrLabelCapable {
  setPrLabel(input: PrLabelInput): Promise<SendResult>;
}

export function isPrLabelCapable(x: Integration): x is Integration & PrLabelCapable {
  return typeof (x as Partial<PrLabelCapable>).setPrLabel === 'function';
}

export interface PrCreateCapable {
  createPullRequest(input: PrCreateInput): Promise<SendResult>;
}

export function isPrCreateCapable(x: Integration): x is Integration & PrCreateCapable {
  return typeof (x as Partial<PrCreateCapable>).createPullRequest === 'function';
}

export interface PrTitleCapable {
  setPullTitle(input: PrTitleInput): Promise<SendResult>;
}

export function isPrTitleCapable(x: Integration): x is Integration & PrTitleCapable {
  return typeof (x as Partial<PrTitleCapable>).setPullTitle === 'function';
}

export interface PrBodyCapable {
  setPullBody(input: PrBodyInput): Promise<SendResult>;
}

export function isPrBodyCapable(x: Integration): x is Integration & PrBodyCapable {
  return typeof (x as Partial<PrBodyCapable>).setPullBody === 'function';
}

export interface PrBaseCapable {
  setPullBase(input: PrBaseInput): Promise<SendResult>;
}

export function isPrBaseCapable(x: Integration): x is Integration & PrBaseCapable {
  return typeof (x as Partial<PrBaseCapable>).setPullBase === 'function';
}

export interface PrAssignCapable {
  assignPr(input: PrAssignInput): Promise<SendResult>;
  findAssignees(query: string): Promise<PrPerson[]>;
}

export function isPrAssignCapable(x: Integration): x is Integration & PrAssignCapable {
  return typeof (x as Partial<PrAssignCapable>).assignPr === 'function';
}

export interface PrBaseUpdateCapable {
  updatePrBranch(input: PrBaseUpdateInput): Promise<SendResult>;
}

export function isPrBaseUpdateCapable(x: Integration): x is Integration & PrBaseUpdateCapable {
  return typeof (x as Partial<PrBaseUpdateCapable>).updatePrBranch === 'function';
}

export interface CiCheckRequeueCapable {
  requeueCiCheck(input: CiCheckRequeueInput): Promise<SendResult>;
}

export function isCiCheckRequeueCapable(x: Integration): x is Integration & CiCheckRequeueCapable {
  return typeof (x as Partial<CiCheckRequeueCapable>).requeueCiCheck === 'function';
}

export interface BranchDeleteCapable {
  deleteBranch(input: BranchDeleteInput): Promise<SendResult>;
}

export function isBranchDeleteCapable(x: Integration): x is Integration & BranchDeleteCapable {
  return typeof (x as Partial<BranchDeleteCapable>).deleteBranch === 'function';
}

export interface CiEvidenceCapable {
  readCiFailureEvidence(prNumber: number, checks: CiEvidenceTarget[]): Promise<CiFailureEvidence[]>;
}

export function isCiEvidenceCapable(x: Integration): x is Integration & CiEvidenceCapable {
  return typeof (x as Partial<CiEvidenceCapable>).readCiFailureEvidence === 'function';
}

export interface TicketHistoryCapable {
  listTicketHistory(since: string): Promise<TrackerItem[]>;
}

export function isTicketHistoryCapable(x: Integration): x is Integration & TicketHistoryCapable {
  return typeof (x as Partial<TicketHistoryCapable>).listTicketHistory === 'function';
}

export interface AreaPathCapable {
  listAreaPaths(): Promise<AreaPathTree>;
}

export function isAreaPathCapable(x: Integration): x is Integration & AreaPathCapable {
  return typeof (x as Partial<AreaPathCapable>).listAreaPaths === 'function';
}

export interface IssueLabelCapable {
  setIssueLabel(input: IssueLabelInput): Promise<SendResult>;
}

export function isIssueLabelCapable(x: Integration): x is Integration & IssueLabelCapable {
  return typeof (x as Partial<IssueLabelCapable>).setIssueLabel === 'function';
}

export interface IssueCloseCapable {
  closeIssue(input: IssueCloseInput): Promise<SendResult>;
  /** Answers false where the provider could close but this deployment has not said with which state. */
  canCloseIssue?(): boolean;
}

export function isIssueCloseCapable(x: Integration): x is Integration & IssueCloseCapable {
  const candidate = x as Partial<IssueCloseCapable>;
  return typeof candidate.closeIssue === 'function' && (candidate.canCloseIssue?.() ?? true);
}

export interface WorkItemStateCapable {
  setWorkItemState(input: WorkItemStateInput): Promise<SendResult>;
}

export function isWorkItemStateCapable(x: Integration): x is Integration & WorkItemStateCapable {
  return typeof (x as Partial<WorkItemStateCapable>).setWorkItemState === 'function';
}

export interface WorkItemPlacementCapable {
  setWorkItemParent(input: WorkItemParentInput): Promise<SendResult>;
  setWorkItemAreaPath(input: WorkItemAreaPathInput): Promise<SendResult>;
}

export function isWorkItemPlacementCapable(x: Integration): x is Integration & WorkItemPlacementCapable {
  return typeof (x as Partial<WorkItemPlacementCapable>).setWorkItemParent === 'function';
}

export interface WorkItemLinkCapable {
  linkWorkItem(input: WorkItemLinkInput): Promise<SendResult>;
}

export function isWorkItemLinkCapable(x: Integration): x is Integration & WorkItemLinkCapable {
  return typeof (x as Partial<WorkItemLinkCapable>).linkWorkItem === 'function';
}

export interface IssueCreateCapable {
  createIssue(input: IssueCreateInput): Promise<SendResult>;
}

export function isIssueCreateCapable(x: Integration): x is Integration & IssueCreateCapable {
  return typeof (x as Partial<IssueCreateCapable>).createIssue === 'function';
}

export interface WorkItemReadCapable {
  readWorkItem(number: number): Promise<WorkItemReading | null>;
}

export function isWorkItemReadCapable(x: Integration): x is Integration & WorkItemReadCapable {
  return typeof (x as Partial<WorkItemReadCapable>).readWorkItem === 'function';
}

export interface IssueKeySearchCapable {
  findIssuesByKeys(keys: readonly string[]): Promise<Map<string, IssueKeyHit[]>>;
}

export function isIssueKeySearchCapable(x: Integration): x is Integration & IssueKeySearchCapable {
  return typeof (x as Partial<IssueKeySearchCapable>).findIssuesByKeys === 'function';
}

export interface IssueFieldCapable {
  setIssueField(input: IssueFieldInput): Promise<SendResult>;
  /** False where the provider's API client cannot write the field, or the tracker keeps no such field. */
  canSetIssueField(field: IssueField): boolean;
}

export function isIssueFieldCapable(x: Integration, field: IssueField): x is Integration & IssueFieldCapable {
  const candidate = x as Partial<IssueFieldCapable>;
  return typeof candidate.setIssueField === 'function' && (candidate.canSetIssueField?.(field) ?? false);
}

export interface IssueReopenCapable {
  reopenIssue(number: number): Promise<SendResult>;
  /** Answers false where the provider could reopen but this deployment has not said into which state. */
  canReopenIssue?(): boolean;
}

export function isIssueReopenCapable(x: Integration): x is Integration & IssueReopenCapable {
  const candidate = x as Partial<IssueReopenCapable>;
  return typeof candidate.reopenIssue === 'function' && (candidate.canReopenIssue?.() ?? true);
}

export interface IssueImageCapable {
  attachIssueImage(input: IssueImageInput): Promise<IssueImageResult>;
}

export function isIssueImageCapable(x: Integration): x is Integration & IssueImageCapable {
  return typeof (x as Partial<IssueImageCapable>).attachIssueImage === 'function';
}

export interface IssueCommentCapable {
  upsertIssueComment(input: IssueCommentInput): Promise<SendResult>;
}

/** A provider that writes some of the harness's comments to dedicated fields instead. → docs/spec/40-tracker-fields.md */
export interface TrackerSlotCapable {
  slotField(slot: TrackerSlot | undefined): string | null;
  setIssueSlot(input: IssueSlotInput): Promise<SendResult>;
}

export function writesSlotToField(
  x: Integration,
  slot: TrackerSlot | undefined,
): x is Integration & TrackerSlotCapable {
  const f = (x as Partial<TrackerSlotCapable>).slotField;
  return typeof f === 'function' && f.call(x, slot) !== null;
}

export function isIssueCommentCapable(x: Integration): x is Integration & IssueCommentCapable {
  return typeof (x as Partial<IssueCommentCapable>).upsertIssueComment === 'function';
}

/** → docs/spec/40-discussions.md#pulling-tracker-comments-in */
export interface IssueCommentReadable {
  listIssueComments(number: number, since: string | null): Promise<TrackerComment[]>;
}

export function isIssueCommentReadable(x: Integration): x is Integration & IssueCommentReadable {
  return typeof (x as Partial<IssueCommentReadable>).listIssueComments === 'function';
}

export interface Injectable {
  handles(kind: InjectableEvent['kind']): boolean;
  inject(event: InjectableEvent): void;
}

export function isInjectable(x: Integration): x is Integration & Injectable {
  const maybe = x as Partial<Injectable>;
  return typeof maybe.handles === 'function' && typeof maybe.inject === 'function';
}
