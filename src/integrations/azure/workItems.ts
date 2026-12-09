import { issueOriginRef } from '../../issueOrigins.js';
import type { ErrorRecorder } from '../../errorLog.js';
import type {
  IssueCloseInput,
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
  SendResult,
  WorkItemAreaPathInput,
  WorkItemLinkInput,
  WorkItemParentInput,
  WorkItemStateInput,
} from '../../sink/actionSink.js';
import type { Issue, IssueRelative, IssueState, TrackerComment, TrackerItem } from '../../types.js';
import type { AreaPathTree } from '../../intake/placement.js';
import type {
  WorldCapability,
  Integration,
  IssueCloseCapable,
  IssueCommentCapable,
  IssueCommentReadable,
  IssueImageCapable,
  IssueCreateCapable,
  IssueKeySearchCapable,
  IssueLabelCapable,
  IssueFieldCapable,
  IssueReopenCapable,
  RefResolvable,
  TicketHistoryCapable,
  WorkItemLinkCapable,
  AreaPathCapable,
  WorkItemPlacementCapable,
  WorkItemReadCapable,
  WorkItemStateCapable,
  WorldSlice,
} from '../integration.js';
import type { AzureDevOpsApi, AzWorkItem, AzWorkItemUpdate } from './azureDevOpsApi.js';
import { azureRefUrl } from './refUrl.js';
import { workItemField } from './workItemBody.js';
import { signOff } from '../../sink/signOff.js';
import { chunkIds, sameTag } from './restHelpers.js';
import { sameIdentity } from '../../pr/prOwnership.js';
import { HydrationCache } from '../hydrationCache.js';
import { hydrationMaxAgeMs, issueReadRef, type ReadPlan } from '../../world/readPlan.js';

// → docs/spec/15-integrations.md

interface AzureWorkItemsOpts {
  api: AzureDevOpsApi;
  errors?: ErrorRecorder;
  organization?: string;
  project?: string;
  repository?: string;
  workItemTag?: string;
  assignedTo?: string;
  ownershipTag?: string;
  harnessTags?: string[];
  completedState?: string;
  notPlannedState?: string;
  /** The state a reopened work item moves to — the first of `issuePickupStates`. */
  reopenState?: string;
  /** The work item field each tracker slot is written to instead of a comment. */
  fields?: ReadonlyMap<TrackerSlot, string>;
}

const FIELD_REF = 'field:';

export class AzureDevOpsWorkItemsIntegration
  implements
    Integration,
    RefResolvable,
    WorkItemStateCapable,
    IssueCloseCapable,
    WorkItemLinkCapable,
    WorkItemPlacementCapable,
    AreaPathCapable,
    IssueLabelCapable,
    IssueCreateCapable,
    IssueCommentCapable,
    IssueCommentReadable,
    IssueImageCapable,
    IssueKeySearchCapable,
    WorkItemReadCapable,
    IssueReopenCapable,
    IssueFieldCapable,
    TicketHistoryCapable
{
  readonly id = 'issues:azure';
  readonly capability: WorldCapability = 'issues';
  readonly bodyFormat = 'html' as const;

  private lastGood: Issue[] | null = null;
  private readonly tagAuthorship = new HydrationCache<{ token: string; tags: string[] }>();

  private readonly reopenState: string | undefined;

  constructor(private readonly opts: AzureWorkItemsOpts) {
    this.reopenState = opts.reopenState?.trim() === '' ? undefined : opts.reopenState;
  }

  resolveRefUrl(ref: string): string | null {
    const { organization, project, repository } = this.opts;
    return organization && project && repository ? azureRefUrl(organization, project, repository, ref) : null;
  }

  async listTicketHistory(since: string): Promise<TrackerItem[]> {
    const { api, workItemTag, assignedTo } = this.opts;
    const raw = await api.listWorkItemsChangedSince(since, workItemTag, assignedTo);
    return raw.map((w) => ({
      number: w.id,
      title: w.title,
      labels: this.inHarnessCasing(w.tags),
      state: normalizeState(w.state),
      workItemState: w.state,
      url: w.url,
      createdAt: w.createdAt,
      changedAt: w.changedAt,
    }));
  }

  async snapshot(plan?: ReadPlan): Promise<WorldSlice> {
    try {
      const { api, workItemTag, assignedTo, ownershipTag } = this.opts;
      const raw = await api.listOpenWorkItems(workItemTag, assignedTo);
      const viewer = ownershipTag ? await api.viewerUniqueName() : null;
      const hierarchy = await this.hydrateHierarchy(raw);
      const issues = await Promise.all(
        raw.map(async (w): Promise<Issue> => {
          const tracksOwner =
            viewer !== null && ownershipTag !== undefined && w.tags.some((t) => sameTag(t, ownershipTag));
          const labelsAddedByViewer = tracksOwner
            ? await this.viewerAddedTagsFor(w, viewer, hydrationMaxAgeMs(plan, issueReadRef(w.id)))
            : undefined;
          return {
            id: `issue_${w.id}`,
            number: w.id,
            title: w.title,
            body: w.body,
            labels: this.inHarnessCasing(w.tags),
            ...(labelsAddedByViewer ? { labelsAddedByViewer } : {}),
            state: normalizeState(w.state),
            issueType: w.workItemType,
            areaPath: w.areaPath,
            ...hierarchy(w),
            workItemState: w.state,
            linkedPrNumber: linkedPrFromRelations(w.relationUrls),
            url: w.url,
          };
        }),
      );
      this.tagAuthorship.retain(raw.map((w) => w.id));
      this.lastGood = issues;
      return { issues };
    } catch (err) {
      this.opts.errors?.record({
        source: 'provider',
        message: `${this.id} snapshot failed: ${(err as Error).message}`,
      });
      if (this.lastGood === null) throw err;
      return { issues: this.lastGood, stale: true };
    }
  }

  private inHarnessCasing(tags: string[]): string[] {
    const { harnessTags = [], ownershipTag } = this.opts;
    const known = ownershipTag === undefined ? harnessTags : [...harnessTags, ownershipTag];
    return tags.map((t) => known.find((k) => sameTag(k, t)) ?? t);
  }

  private async viewerAddedTagsFor(w: AzWorkItem, viewer: string, maxAgeMs: number): Promise<string[]> {
    const token = `${viewer}\u0000${w.changedAt}`;
    if (w.changedAt !== '') {
      const hit = this.tagAuthorship.get(w.id, maxAgeMs);
      if (hit !== undefined && hit.token === token) return [...hit.tags];
    }
    const tags = this.inHarnessCasing([...viewerAddedTags(await this.opts.api.listWorkItemUpdates(w.id), viewer)]);
    if (w.changedAt !== '') this.tagAuthorship.set(w.id, { token, tags });
    return tags;
  }

  private async hydrateHierarchy(raw: AzWorkItem[]): Promise<(w: AzWorkItem) => Partial<Issue>> {
    const none = (): Partial<Issue> => ({});
    try {
      const listed = new Map(raw.map((w) => [w.id, w]));
      const known = new Map(listed);
      const wanted = new Set<number>();
      for (const w of raw) {
        if (w.parentId !== null) wanted.add(w.parentId);
        for (const id of w.childIds) wanted.add(id);
        for (const id of w.dependsOnIds) wanted.add(id);
      }
      for (const w of await this.fetch([...wanted], known)) known.set(w.id, w);

      const siblings = new Set<number>();
      for (const w of raw) {
        const parent = w.parentId === null ? undefined : known.get(w.parentId);
        for (const id of parent?.childIds ?? []) if (id !== w.id) siblings.add(id);
      }
      for (const w of await this.fetch([...siblings], known)) known.set(w.id, w);

      return (w: AzWorkItem): Partial<Issue> => {
        const parent = w.parentId === null ? null : (known.get(w.parentId) ?? null);
        if (w.parentId !== null && parent === null) {
          return { children: relatives(w.childIds, known), dependsOn: relatives(w.dependsOnIds, known) };
        }
        return {
          parent: parent === null ? null : relative(parent, { withBody: true }),
          children: relatives(w.childIds, known),
          dependsOn: relatives(w.dependsOnIds, known),
          ...(parent === null
            ? {}
            : {
                siblings: relatives(
                  parent.childIds.filter((id) => id !== w.id),
                  known,
                ),
              }),
        };
      };
    } catch (err) {
      this.opts.errors?.record({
        source: 'provider',
        message: `${this.id} relation hydration failed: ${(err as Error).message}`,
      });
      return none;
    }
  }

  private async fetch(ids: number[], known: Map<number, AzWorkItem>): Promise<AzWorkItem[]> {
    const missing = ids.filter((id) => !known.has(id));
    return missing.length === 0 ? [] : this.opts.api.getWorkItems(missing);
  }

  async setWorkItemState(input: WorkItemStateInput): Promise<SendResult> {
    await this.opts.api.setWorkItemState(input.number, input.state);
    return { ok: true };
  }

  canCloseIssue(): boolean {
    return this.closeState('completed') !== null || this.closeState('not_planned') !== null;
  }

  async closeIssue(input: IssueCloseInput): Promise<SendResult> {
    const state = this.closeState(input.reason);
    if (state === null)
      throw new Error(
        `${input.reason === 'completed' ? 'issueCompletedState' : 'issueNotPlannedState'} names no state on this ` +
          'deployment, so there is no column a work item closed for that reason moves to. Name it in the config.',
      );
    await this.opts.api.setWorkItemState(input.number, state);
    return { ok: true, ref: `#${input.number} -> ${state}` };
  }

  private closeState(reason: IssueCloseInput['reason']): string | null {
    const named = reason === 'completed' ? this.opts.completedState : this.opts.notPlannedState;
    return named !== undefined && named.trim() !== '' ? named : null;
  }

  async linkWorkItem(input: WorkItemLinkInput): Promise<SendResult> {
    await this.opts.api.linkWorkItemToPull(input.number, input.prNumber);
    return { ok: true, ref: `#${input.number} -> PR ${input.prNumber}` };
  }

  /**
   * The screen itself, into the work item's own attachment store — so it is visible **in** the
   * comment rather than behind a link, it lives as long as the work item does, and it is gated by the
   * same project access the ticket is.
   *
   * Two calls and both are required. The upload alone yields a URL that renders today and is a broken
   * image later, because Azure DevOps prunes attachments no work item references; the relation is
   * what holds it. A relation that fails is **not** swallowed — the caller is told, and its fallback
   * is a comment carrying a link, which is a worse answer rather than no answer.
   * → docs/spec/15-integrations.md#uploading-an-image-to-a-ticket
   */
  async attachIssueImage(input: IssueImageInput): Promise<IssueImageResult> {
    const attachment = await this.opts.api.createWorkItemAttachment(input.fileName, input.bytes);
    await this.opts.api.linkWorkItemAttachment(input.number, attachment.url, input.fileName);
    return { ok: true, url: attachment.url };
  }

  async listIssueComments(number: number, since: string | null): Promise<TrackerComment[]> {
    const comments = await this.opts.api.listWorkItemComments(number);
    return comments
      .filter((c) => since === null || Date.parse(c.createdDate) > Date.parse(since))
      .map((c) => ({ id: String(c.id), author: c.author, body: c.text, createdAt: c.createdDate }));
  }

  slotField(slot: TrackerSlot | undefined): string | null {
    if (slot === undefined || this.opts.api.setWorkItemField === undefined) return null;
    return this.opts.fields?.get(slot) ?? null;
  }

  async setIssueSlot(input: IssueSlotInput): Promise<SendResult> {
    const field = this.slotField(input.slot);
    if (field === null) throw new Error(`no work item field is named for ${input.slot}`);
    await this.opts.api.setWorkItemField!(input.number, field, input.value);
    return { ok: true, ref: `${FIELD_REF}${field}` };
  }

  async upsertIssueComment(input: IssueCommentInput): Promise<SendResult> {
    const field = this.slotField(input.slot);
    if (field !== null) {
      try {
        await this.opts.api.setWorkItemField!(input.number, field, input.body);
        return { ok: true, ref: `${FIELD_REF}${field}` };
      } catch (err) {
        this.opts.errors?.record({
          source: 'provider',
          message: `writing ${field} on work item ${input.number} failed, so it went to a comment: ${(err as Error).message}`,
        });
      }
    }
    const body = field === null ? input.body : signOff(input.body, 'html', 'comment');
    const existing = input.commentRef === null ? null : Number(input.commentRef);
    const ref =
      existing !== null && Number.isInteger(existing)
        ? await this.opts.api.updateWorkItemComment(input.number, existing, body)
        : await this.opts.api.createWorkItemComment(input.number, body);
    return { ok: true, ref: String(ref.id) };
  }

  async createIssue(input: IssueCreateInput): Promise<SendResult> {
    const created = await this.opts.api.createWorkItem({
      type: input.type ?? 'Task',
      title: input.title,
      description: input.body,
      tags: input.searchKey === undefined ? input.labels : [...input.labels, input.searchKey],
      assignedTo: input.assignee,
    });
    const ref = issueOriginRef('root', created.id);
    const { parent, relatedTo } = input;
    if (parent !== undefined) await this.fileUnder(created.id, parent);
    if (relatedTo !== null) {
      try {
        await this.opts.api.relateWorkItem(created.id, relatedTo);
      } catch (err) {
        throw new Error(
          `work item ${created.id} was created but linking it to #${relatedTo} failed: ${(err as Error).message}`,
          { cause: err },
        );
      }
    }
    return { ok: true, ref };
  }

  /** A parent that fails costs only the hierarchy: the item exists and its ref is what the caller links and closes. */
  private async fileUnder(id: number, parent: number): Promise<void> {
    try {
      await this.opts.api.setWorkItemParent(id, parent);
    } catch (err) {
      this.opts.errors?.record({
        source: 'provider',
        message: `work item ${id} was created but filing it under #${parent} failed: ${(err as Error).message}`,
      });
    }
  }

  async readWorkItem(number: number): Promise<WorkItemReading | null> {
    const [w] = await this.opts.api.getWorkItems([number]);
    return w === undefined ? null : { number: w.id, labels: this.inHarnessCasing(w.tags) };
  }

  async findIssuesByKeys(keys: readonly string[]): Promise<Map<string, IssueKeyHit[]>> {
    const found = new Map<string, IssueKeyHit[]>(keys.map((k) => [k, []]));
    for (const batch of chunkIds([...new Set(keys)], TAG_QUERY_BATCH))
      for (const w of await this.opts.api.queryWorkItemsByTags(batch))
        for (const key of batch.filter((k) => w.tags.some((t) => sameTag(t, k)))) {
          const state = normalizeState(w.state);
          found.get(key)!.push({
            ref: issueOriginRef('root', w.id),
            state,
            closedAt: state === 'closed' ? (w.closedAt ?? (w.changedAt === '' ? null : w.changedAt)) : null,
          });
        }
    return found;
  }

  canReopenIssue(): boolean {
    return this.reopenState !== undefined;
  }

  canSetIssueField(): boolean {
    return this.opts.api.setWorkItemField !== undefined;
  }

  async setIssueField(input: IssueFieldInput): Promise<SendResult> {
    if (this.opts.api.setWorkItemField === undefined)
      throw new Error('this Azure DevOps client cannot write a work item field');
    await this.opts.api.setWorkItemField(input.number, workItemField(input.field, input.type ?? ''), input.value);
    return { ok: true };
  }

  async reopenIssue(number: number): Promise<SendResult> {
    const state = this.reopenState;
    if (state === undefined)
      throw new Error(
        'issuePickupStates names no state on this deployment, so there is no column a reopened work item ' +
          'moves to. Name it in the config, or reopen the item in Azure DevOps.',
      );
    await this.opts.api.setWorkItemState(number, state);
    return { ok: true, ref: issueOriginRef('root', number) };
  }

  async listAreaPaths(): Promise<AreaPathTree> {
    return this.opts.api.listAreaPaths();
  }

  async setWorkItemParent(input: WorkItemParentInput): Promise<SendResult> {
    await this.opts.api.setWorkItemParent(input.number, input.parentNumber);
    return { ok: true, ref: `#${input.number} -> #${input.parentNumber}` };
  }

  async setWorkItemAreaPath(input: WorkItemAreaPathInput): Promise<SendResult> {
    await this.opts.api.setWorkItemAreaPath(input.number, input.areaPath);
    return { ok: true, ref: input.areaPath };
  }

  async setIssueLabel(input: IssueLabelInput): Promise<SendResult> {
    await this.opts.api.setWorkItemTag(input.number, input.label, input.present);
    return { ok: true };
  }
}

/** Keys OR'd into one WIQL query; the query text is capped at 32K, which this stays far inside. */
const TAG_QUERY_BATCH = 50;

function relative(w: AzWorkItem, opts: { withBody: boolean } = { withBody: false }): IssueRelative {
  return {
    number: w.id,
    title: w.title,
    issueType: w.workItemType,
    workItemState: w.state,
    state: normalizeState(w.state),
    ...(opts.withBody ? { body: w.body } : {}),
    url: w.url,
  };
}

function relatives(ids: number[], known: Map<number, AzWorkItem>): IssueRelative[] {
  const out: IssueRelative[] = [];
  for (const id of ids) {
    const w = known.get(id);
    if (w) out.push(relative(w));
  }
  return out;
}

export function parseTags(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(';')
    .map((t) => t.trim())
    .filter((t) => t !== '');
}

export function viewerAddedTags(updates: AzWorkItemUpdate[], viewer: string): Set<string> {
  let owned: string[] = [];
  for (const u of updates) {
    const before = parseTags(u.tagsOld);
    const after = parseTags(u.tagsNew);
    const byViewer = sameIdentity(u.revisedByUniqueName, viewer);
    for (const tag of after) {
      if (before.some((b) => sameTag(b, tag))) {
        owned = owned.map((o) => (sameTag(o, tag) ? tag : o));
        continue;
      }
      owned = owned.filter((o) => !sameTag(o, tag));
      if (byViewer) owned.push(tag);
    }
    for (const tag of before) {
      if (!after.some((a) => sameTag(a, tag))) owned = owned.filter((o) => !sameTag(o, tag));
    }
  }
  return new Set(owned);
}

const CLOSED_STATES: ReadonlySet<string> = new Set(['Closed', 'Done', 'Removed', 'Resolved']);

export function normalizeState(state: string): IssueState {
  return CLOSED_STATES.has(state) ? 'closed' : 'open';
}

export function linkedPrFromRelations(relationUrls: string[]): number | null {
  let linked: number | null = null;
  for (const url of relationUrls) {
    const match = /\/Git\/PullRequestId\/.*(?:%2F|\/)(\d+)$/i.exec(url);
    if (match) linked = Number(match[1]);
  }
  return linked;
}
