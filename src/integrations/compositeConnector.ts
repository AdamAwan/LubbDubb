import type { Connector, InjectableEvent } from './connector.js';
import type {
  ActionSink,
  BranchDeleteInput,
  CiCheckRequeueInput,
  IssueCloseInput,
  IssueField,
  IssueFieldInput,
  IssueCommentInput,
  IssueImageInput,
  IssueImageResult,
  IssueImageSink,
  IssueSlotInput,
  IssueSlotSink,
  ValueSlot,
  IssueKeyHit,
  IssueKeySink,
  WorkItemReading,
  PrAssignInput,
  PrAssignSink,
  IssueCreateInput,
  IssueLabelInput,
  PrBaseInput,
  PrBodyInput,
  PrBaseUpdateInput,
  PrCloseInput,
  PrCreateInput,
  PrLabelInput,
  PrMergeInput,
  PrReplyInput,
  PrThreadResolveInput,
  PrTitleInput,
  SendResult,
  WorkItemLinkInput,
  WorkItemAreaPathInput,
  WorkItemParentInput,
  WorkItemStateInput,
} from '../sink/actionSink.js';
import type {
  BotPrDetail,
  BotPullRequest,
  LessonPullRequest,
  PrPerson,
  TrackerComment,
  TrackerItem,
  WorldSnapshot,
} from '../types.js';
import { DEFAULT_READ_LANES, type ReadLanes, type ReadPlan } from '../world/readPlan.js';
import { signOff, type SignOffKind } from '../sink/signOff.js';
import { markdownToHtml } from '../sink/markdownToHtml.js';
import type { CiEvidenceReader, CiEvidenceTarget, CiFailureEvidence } from '../ci/ciEvidence.js';
import type { AreaPathTree } from '../intake/placement.js';
import {
  isBranchDeleteCapable,
  isCiCheckRequeueCapable,
  isCiEvidenceCapable,
  isInjectable,
  isIssueCloseCapable,
  isIssueCommentCapable,
  writesSlotToField,
  isIssueCommentReadable,
  isIssueCreateCapable,
  isIssueImageCapable,
  isIssueKeySearchCapable,
  isWorkItemReadCapable,
  isIssueFieldCapable,
  type IssueFieldCapable,
  isIssueReopenCapable,
  isLessonPrReadable,
  isIssueLabelCapable,
  isPrBaseCapable,
  isPrAssignCapable,
  isPrBaseUpdateCapable,
  isPrCloseCapable,
  isPrCreateCapable,
  isPrLabelCapable,
  isPrMergeCapable,
  isPrReplyCapable,
  isPrThreadResolveCapable,
  isPrTitleCapable,
  isPrBodyCapable,
  isRefResolvable,
  isBotPrReadable,
  isBotPrClaimable,
  isBotPrDetailReadable,
  isReleaseNotesReadable,
  isTicketHistoryCapable,
  isWorkItemLinkCapable,
  isAreaPathCapable,
  isWorkItemPlacementCapable,
  isWorkItemStateCapable,
  type Integration,
  type BotPrClaimable,
  type BotPrDetailReadable,
  type BotPrReadable,
  type ReleaseNotesReadable,
} from './integration.js';

// → docs/spec/15-integrations.md

const RICH_SLOTS: ReadonlySet<ValueSlot> = new Set(['proofPlan', 'proofResults']);

export class CompositeConnector
  implements
    Connector,
    ActionSink,
    CiEvidenceReader,
    IssueImageSink,
    IssueSlotSink,
    IssueKeySink,
    PrAssignSink,
    BotPrReadable,
    BotPrClaimable,
    BotPrDetailReadable,
    ReleaseNotesReadable
{
  constructor(
    private readonly integrations: Integration[],
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly lanes: ReadLanes = DEFAULT_READ_LANES,
  ) {}

  async getState(plan?: ReadPlan): Promise<WorldSnapshot> {
    const read: ReadPlan = plan ?? { hot: 'all', ...this.lanes };
    const slices = await Promise.all(this.integrations.map(async (i) => ({ id: i.id, slice: await i.snapshot(read) })));
    const staleSources = slices.filter(({ slice }) => slice.stale === true).map(({ id }) => id);
    return {
      takenAt: this.now(),
      pullRequests: slices.flatMap(({ slice }) => slice.pullRequests ?? []),
      closedPullRequests: slices.flatMap(({ slice }) => slice.closedPullRequests ?? []),
      issues: slices.flatMap(({ slice }) => slice.issues ?? []),
      ...(staleSources.length > 0 ? { staleSources } : {}),
    };
  }

  async readCiFailureEvidence(prNumber: number, checks: CiEvidenceTarget[]): Promise<CiFailureEvidence[]> {
    const handler = this.integrations.find(isCiEvidenceCapable);
    if (!handler) return [];
    return handler.readCiFailureEvidence(prNumber, checks);
  }

  async listTicketHistory(since: string): Promise<TrackerItem[]> {
    const handler = this.integrations.find(isTicketHistoryCapable);
    if (!handler) return [];
    return handler.listTicketHistory(since);
  }

  /**
   * The project's area tree, or **null when no provider has one** — the third
   * routed read that answers rather than throwing, for {@link listTicketHistory}'s
   * reason. A tracker with no classification tree is an ordinary configuration
   * (GitHub, the fake), and the whole area-path question is then absent.
   *
   * Null rather than an empty tree, because the two are different readings and
   * only one of them is about this project: an empty tree is a project that has
   * never subdivided, and null is a tracker with no such concept at all.
   *
   * @public read structurally through `AreaPathSource` (`src/intake/areaPaths.ts`),
   * which is what `AreaPathDirectory` is handed. Name-based analysis cannot see
   * that seam.
   */
  async listAreaPaths(): Promise<AreaPathTree | null> {
    const handler = this.integrations.find(isAreaPathCapable);
    if (!handler) return null;
    return handler.listAreaPaths();
  }

  /**
   * Whether any provider can answer {@link listTicketHistory} at all.
   *
   * @public — read structurally through `TicketHistorySource` (`src/tickets/sweep.ts`),
   * which is what `TicketSweep` is handed. Name-based analysis cannot see that seam.
   */
  get tracksTicketHistory(): boolean {
    return this.integrations.some(isTicketHistoryCapable);
  }

  private signed(handler: Integration, body: string, kind: SignOffKind = 'comment'): string {
    const format = handler.bodyFormat ?? 'markdown';
    return signOff(format === 'html' ? markdownToHtml(body) : body, format, kind);
  }

  async postPrReply(input: PrReplyInput): Promise<SendResult> {
    const handler = this.integrations.find(isPrReplyCapable);
    if (!handler) throw new Error('no integration can post PR replies (no sourceControl provider is PrReplyCapable)');
    return handler.postPrReply({ ...input, body: this.signed(handler, input.body) });
  }

  canResolvePrThread(): boolean {
    return this.integrations.some(isPrThreadResolveCapable);
  }

  async resolvePrThread(input: PrThreadResolveInput): Promise<SendResult> {
    const handler = this.integrations.find(isPrThreadResolveCapable);
    if (!handler)
      throw new Error(
        'no integration can resolve review threads (no sourceControl provider is PrThreadResolveCapable)',
      );
    return handler.resolvePrThread(input);
  }

  async mergePr(input: PrMergeInput): Promise<SendResult> {
    const handler = this.integrations.find(isPrMergeCapable);
    if (!handler) throw new Error('no integration can merge PRs (no sourceControl provider is PrMergeCapable)');
    return handler.mergePr(input);
  }

  canClosePr(): boolean {
    return this.integrations.some(isPrCloseCapable);
  }

  async closePr(input: PrCloseInput): Promise<SendResult> {
    const handler = this.integrations.find(isPrCloseCapable);
    if (!handler) throw new Error('no integration can close PRs (no sourceControl provider is PrCloseCapable)');
    return handler.closePr(input);
  }

  async setPrLabel(input: PrLabelInput): Promise<SendResult> {
    const handler = this.integrations.find(isPrLabelCapable);
    if (!handler) throw new Error('no integration can label PRs (no sourceControl provider is PrLabelCapable)');
    return handler.setPrLabel(input);
  }

  async createPullRequest(input: PrCreateInput): Promise<SendResult> {
    const handler = this.integrations.find(isPrCreateCapable);
    if (!handler) throw new Error('no integration can open PRs (no sourceControl provider is PrCreateCapable)');
    return handler.createPullRequest({ ...input, body: this.signed(handler, input.body) });
  }

  async setPullTitle(input: PrTitleInput): Promise<SendResult> {
    const handler = this.integrations.find(isPrTitleCapable);
    if (!handler) throw new Error('no integration can retitle PRs (no sourceControl provider is PrTitleCapable)');
    return handler.setPullTitle(input);
  }

  // Signed like `createPullRequest`'s, because the body being rewritten is the body
  // that carries the sigil: an edit that dropped it would leave a pull request the
  // harness opened reading as somebody else's. → docs/spec/07-pull-requests.md
  async setPullBody(input: PrBodyInput): Promise<SendResult> {
    const handler = this.integrations.find(isPrBodyCapable);
    if (!handler) throw new Error('no integration can rewrite PR bodies (no sourceControl provider is PrBodyCapable)');
    return handler.setPullBody({ ...input, body: this.signed(handler, input.body) });
  }

  async setPullBase(input: PrBaseInput): Promise<SendResult> {
    const handler = this.integrations.find(isPrBaseCapable);
    if (!handler) throw new Error('no integration can retarget PRs (no sourceControl provider is PrBaseCapable)');
    return handler.setPullBase(input);
  }

  canAssignPr(): boolean {
    return this.integrations.some(isPrAssignCapable);
  }

  async assignPr(input: PrAssignInput): Promise<SendResult> {
    const handler = this.integrations.find(isPrAssignCapable);
    if (!handler) throw new Error('no integration can assign PRs (no sourceControl provider is PrAssignCapable)');
    return handler.assignPr(input);
  }

  async findAssignees(query: string): Promise<PrPerson[]> {
    return (await this.integrations.find(isPrAssignCapable)?.findAssignees(query)) ?? [];
  }

  async updatePrBranch(input: PrBaseUpdateInput): Promise<SendResult> {
    const handler = this.integrations.find(isPrBaseUpdateCapable);
    if (!handler) return { ok: false };
    return handler.updatePrBranch(input);
  }

  async requeueCiCheck(input: CiCheckRequeueInput): Promise<SendResult> {
    const handler = this.integrations.find(isCiCheckRequeueCapable);
    if (!handler) return { ok: false };
    return handler.requeueCiCheck(input);
  }

  async deleteBranch(input: BranchDeleteInput): Promise<SendResult> {
    const handler = this.integrations.find(isBranchDeleteCapable);
    if (!handler)
      throw new Error('no integration can delete branches (no sourceControl provider is BranchDeleteCapable)');
    return handler.deleteBranch(input);
  }

  async setIssueLabel(input: IssueLabelInput): Promise<SendResult> {
    const handler = this.integrations.find(isIssueLabelCapable);
    if (!handler) throw new Error('no integration can label issues (no issues provider is IssueLabelCapable)');
    return handler.setIssueLabel(input);
  }

  async linkWorkItem(input: WorkItemLinkInput): Promise<SendResult> {
    const handler = this.integrations.find(isWorkItemLinkCapable);
    if (!handler) return { ok: false };
    return handler.linkWorkItem(input);
  }

  canCloseIssue(): boolean {
    return this.integrations.some(isIssueCloseCapable);
  }

  async closeIssue(input: IssueCloseInput): Promise<SendResult> {
    const handler = this.integrations.find(isIssueCloseCapable);
    if (!handler) throw new Error('no integration can close issues (no issues provider is IssueCloseCapable)');
    return handler.closeIssue(input);
  }

  canSetWorkItemState(): boolean {
    return this.integrations.some(isWorkItemStateCapable);
  }

  async setWorkItemState(input: WorkItemStateInput): Promise<SendResult> {
    const handler = this.integrations.find(isWorkItemStateCapable);
    if (!handler)
      throw new Error('no integration can set work item state (no issues provider is WorkItemStateCapable)');
    return handler.setWorkItemState(input);
  }

  canPlaceWorkItem(): boolean {
    return this.integrations.some(isWorkItemPlacementCapable);
  }

  async setWorkItemParent(input: WorkItemParentInput): Promise<SendResult> {
    const handler = this.integrations.find(isWorkItemPlacementCapable);
    if (!handler)
      throw new Error('no integration can place work items (no issues provider is WorkItemPlacementCapable)');
    return handler.setWorkItemParent(input);
  }

  async setWorkItemAreaPath(input: WorkItemAreaPathInput): Promise<SendResult> {
    const handler = this.integrations.find(isWorkItemPlacementCapable);
    if (!handler)
      throw new Error('no integration can place work items (no issues provider is WorkItemPlacementCapable)');
    return handler.setWorkItemAreaPath(input);
  }

  async createIssue(input: IssueCreateInput): Promise<SendResult> {
    const handler = this.integrations.find(isIssueCreateCapable);
    if (!handler) throw new Error('no integration can create issues (no issues provider is IssueCreateCapable)');
    return handler.createIssue({ ...input, body: this.signed(handler, input.body, 'ticket') });
  }

  /**
   * Whether any provider can hold an image for a ticket at all. False is not a failure and has a
   * working answer behind it — a comment carrying a link — so a caller reads this rather than
   * catching a throw. → docs/spec/15-integrations.md#uploading-an-image-to-a-ticket
   */
  canAttachIssueImage(): boolean {
    return this.integrations.some(isIssueImageCapable);
  }

  /**
   * The bytes are **not** signed and **not** converted: `signed` is about a body a person reads, and
   * an image is neither markdown nor HTML. It is the comment that later embeds the returned URL that
   * goes through the ordinary body path.
   */
  async attachIssueImage(input: IssueImageInput): Promise<IssueImageResult> {
    const handler = this.integrations.find(isIssueImageCapable);
    if (!handler)
      throw new Error('no integration can attach images to issues (no issues provider is IssueImageCapable)');
    return handler.attachIssueImage(input);
  }

  /** One work item by number, for the lessons' parent check; null when it does not exist, and a failed read throws. */
  async readWorkItem(number: number): Promise<WorkItemReading | null> {
    const handler = this.integrations.find(isWorkItemReadCapable);
    if (!handler) throw new Error('no integration can read a work item (no issues provider is WorkItemReadCapable)');
    return handler.readWorkItem(number);
  }

  canSearchIssueKeys(): boolean {
    return this.integrations.some(isIssueKeySearchCapable);
  }

  async findIssuesByKeys(keys: readonly string[]): Promise<Map<string, IssueKeyHit[]>> {
    const handler = this.integrations.find(isIssueKeySearchCapable);
    if (!handler)
      throw new Error('no integration can search issues by key (no issues provider is IssueKeySearchCapable)');
    return handler.findIssuesByKeys(keys);
  }

  canReopenIssue(): boolean {
    return this.integrations.some(isIssueReopenCapable);
  }

  async reopenIssue(number: number): Promise<SendResult> {
    const handler = this.integrations.find(isIssueReopenCapable);
    if (!handler) throw new Error('no integration can reopen issues (no issues provider is IssueReopenCapable)');
    return handler.reopenIssue(number);
  }

  canSetIssueField(field: IssueField): boolean {
    return this.integrations.some((i) => isIssueFieldCapable(i, field));
  }

  async setIssueField(input: IssueFieldInput): Promise<SendResult> {
    const handler = this.integrations.find((i): i is Integration & IssueFieldCapable =>
      isIssueFieldCapable(i, input.field),
    );
    if (!handler) throw new Error(`no integration can write a ticket's ${input.field}`);
    return handler.setIssueField(input);
  }

  async upsertIssueComment(input: IssueCommentInput): Promise<SendResult> {
    const handler = this.integrations.find(isIssueCommentCapable);
    if (!handler) throw new Error('no integration can comment on issues (no issues provider is IssueCommentCapable)');
    const body = writesSlotToField(handler, input.slot)
      ? (handler.bodyFormat ?? 'markdown') === 'html'
        ? markdownToHtml(input.body)
        : input.body
      : this.signed(handler, input.body);
    return handler.upsertIssueComment({ ...input, body });
  }

  canSetIssueSlot(slot: ValueSlot): boolean {
    return this.integrations.some((i) => writesSlotToField(i, slot));
  }

  async setIssueSlot(input: IssueSlotInput): Promise<SendResult> {
    const handler = this.integrations.find((i) => writesSlotToField(i, input.slot));
    if (!handler) throw new Error(`no integration keeps a field for ${input.slot}`);
    const rich = RICH_SLOTS.has(input.slot) && input.value !== null && (handler.bodyFormat ?? 'markdown') === 'html';
    return handler.setIssueSlot({ ...input, value: rich ? markdownToHtml(input.value!) : input.value });
  }

  canListIssueComments(): boolean {
    return this.integrations.some(isIssueCommentReadable);
  }

  async listIssueComments(number: number, since: string | null): Promise<TrackerComment[]> {
    const handler = this.integrations.find(isIssueCommentReadable);
    if (!handler)
      throw new Error('no integration can read issue comments (no issues provider is IssueCommentReadable)');
    return handler.listIssueComments(number, since);
  }

  async listBotPullRequests(authors: readonly RegExp[]): Promise<BotPullRequest[]> {
    const lists = await Promise.all(
      this.integrations.filter(isBotPrReadable).map((i) => i.listBotPullRequests(authors)),
    );
    return lists.flat();
  }

  async listLessonPullRequests(since: string): Promise<LessonPullRequest[]> {
    const lists = await Promise.all(
      this.integrations.filter(isLessonPrReadable).map((i) => i.listLessonPullRequests(since)),
    );
    return lists.flat();
  }

  async claimBotPr(prNumber: number, on = true): Promise<SendResult> {
    const handler = this.integrations.find(isBotPrClaimable);
    if (!handler) return { ok: false };
    return handler.claimBotPr(prNumber, on);
  }

  async readBotPrDetail(prNumber: number): Promise<BotPrDetail> {
    const handler = this.integrations.find(isBotPrDetailReadable);
    return handler ? handler.readBotPrDetail(prNumber) : { body: null, files: null };
  }

  async readReleaseNotes(source: { owner: string; repo: string }, tags: readonly string[]): Promise<string | null> {
    const handler = this.integrations.find(isReleaseNotesReadable);
    return handler ? handler.readReleaseNotes(source, tags) : null;
  }

  resolveRefUrl(ref: string): string | null {
    const resolver = this.integrations.find(isRefResolvable);
    return resolver ? resolver.resolveRefUrl(ref) : null;
  }

  inject(event: InjectableEvent): void {
    const target = this.integrations.find((i) => isInjectable(i) && i.handles(event.kind));
    if (target && isInjectable(target)) target.inject(event);
  }
}
