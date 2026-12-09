import { computeApproved } from '../src/integrations/azure/reviewers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { threadComments } from '../src/pr/prThreads.js';
import type { PrComment } from '../src/types.js';
import { Store } from '../src/store/store.js';
import { ErrorLog } from '../src/errorLog.js';
import { CompositeConnector } from '../src/integrations/compositeConnector.js';
import {
  AzureDevOpsSourceControlIntegration,
  aggregatePolicyCiStatus,
  buildReviewThreads,
  listPolicyCiChecks,
  mergeStrategyFor,
  mergeableFromStatus,
  normalizeMergeState,
  stripRef,
} from '../src/integrations/azure/sourceControl.js';
import { isIssueCloseCapable } from '../src/integrations/integration.js';
import {
  AzureDevOpsWorkItemsIntegration,
  linkedPrFromRelations,
  normalizeState,
  parseTags,
  viewerAddedTags,
} from '../src/integrations/azure/workItems.js';
import { RestAzureDevOpsApi } from '../src/integrations/azure/restAzureDevOpsApi.js';
import type { AzureAuth } from '../src/integrations/azure/azureAuth.js';
import { isSignInHtml } from '../src/integrations/azure/azureTransport.js';
import { policyDisplayName } from '../src/integrations/azure/restShapes.js';
import { buildOpenWorkItemQuery, buildTagsQuery, buildWorkItemHistoryQuery } from '../src/integrations/azure/wiql.js';
import type {
  AzClosedPull,
  AzCommentRef,
  AzMergeResult,
  AzPolicyEvaluation,
  AzTimelineRecord,
  AzPull,
  AzThread,
  AzWorkItem,
  AzWorkItemUpdate,
  AzureDevOpsApi,
} from '../src/integrations/azure/azureDevOpsApi.js';
import { validatePolicyCheckModes, type PolicyCheckModes } from '../src/integrations/azure/policyKinds.js';
import type { MergeMethod } from '../src/sink/actionSink.js';
import type { AreaPathTree } from '../src/intake/placement.js';

interface Script {
  viewer?: string;
  pulls?: AzPull[];
  fullBodies?: Record<number, string>;
  closedPulls?: AzClosedPull[];
  threads?: Record<number, AzThread[]>;
  policyEvals?: Record<number, AzPolicyEvaluation[]>;
  labels?: Record<number, string[]>;
  workItems?: AzWorkItem[];
  relatedWorkItems?: AzWorkItem[];
  updates?: Record<number, AzWorkItemUpdate[]>;
  throwOn?:
    'listActivePullRequests' | 'listOpenWorkItems' | 'getBuildTimeline' | 'getPullBody' | 'queryWorkItemsByTags';
  taggedWorkItems?: AzWorkItem[];
  historyItems?: AzWorkItem[];
  timeline?: Record<number, AzTimelineRecord[]>;
  buildLogs?: Record<string, string[]>;
  createdPullNumber?: number;
  createdWorkItemId?: number;
  areaPaths?: AreaPathTree;
  createThrows?: string;
  relateThrows?: string;
  missingBranches?: string[];
  pullStatuses?: Record<number, string>;
}

interface Recorded {
  threadStatuses: Array<{ pullRequestId: number; threadId: number; status: string }>;
  threadReplies: Array<{ prId: number; threadId: number; parentCommentId: number; content: string }>;
  threadCommentEdits: Array<{ prId: number; threadId: number; commentId: number; content: string }>;
  newThreads: Array<{ prId: number; content: string }>;
  completions: Array<{ prId: number; commit: string; method: MergeMethod }>;
  tagQueries: Array<string | undefined>;
  historySince: string[];
  assignedToQueries: Array<string | undefined>;
  updateQueries: number[];
  itemReads: number[][];
  labelSets: Array<{ prId: number; label: string; present: boolean }>;
  stateSets: Array<{ id: number; state: string }>;
  tagSets: Array<{ id: number; tag: string; present: boolean }>;
  parentSets: Array<{ id: number; parentId: number }>;
  areaPathSets: Array<{ id: number; areaPath: string }>;
  workItemLinks: Array<{ id: number; pullRequestId: number }>;
  createdWorkItems: Array<{
    type: string;
    title: string;
    description: string;
    tags: string[];
    assignedTo: string | null;
  }>;
  relations: Array<{ id: number; relatedId: number }>;
  comments: Array<{ id: number; commentId: number | null; text: string }>;
  closedSince: string[];
  timelineReads: number[];
  requeues: string[];
  logReads: Array<{ buildId: number; logId: number }>;
  createdPulls: Array<{ head: string; base: string; title: string; body: string }>;
  titleSets: Array<{ id: number; title: string }>;
  bodySets: Array<{ id: number; body: string }>;
  bodyReads: number[];
  baseSets: Array<{ id: number; base: string }>;
  reviewersAdded: Array<{ id: number; reviewerId: string }>;
  deletedBranches: string[];
  abandoned: number[];
  attachments: Array<{ fileName: string; bytes: number }>;
  attachmentLinks: Array<{ id: number; url: string; comment: string }>;
  tagSearches: string[][];
}

function fakeApi(script: Script = {}): { api: AzureDevOpsApi; recorded: Recorded } {
  const recorded: Recorded = {
    threadStatuses: [],
    threadReplies: [],
    threadCommentEdits: [],
    requeues: [],
    newThreads: [],
    completions: [],
    tagQueries: [],
    historySince: [],
    assignedToQueries: [],
    updateQueries: [],
    itemReads: [],
    labelSets: [],
    stateSets: [],
    tagSets: [],
    parentSets: [],
    areaPathSets: [],
    workItemLinks: [],
    createdWorkItems: [],
    relations: [],
    comments: [],
    closedSince: [],
    timelineReads: [],
    logReads: [],
    createdPulls: [],
    titleSets: [],
    bodySets: [],
    bodyReads: [],
    baseSets: [],
    reviewersAdded: [],
    deletedBranches: [],
    abandoned: [],
    attachments: [],
    attachmentLinks: [],
    tagSearches: [],
  };
  const api: AzureDevOpsApi = {
    async queryWorkItemsByTags(tags) {
      recorded.tagSearches.push([...tags]);
      if (script.throwOn === 'queryWorkItemsByTags') throw new Error('TF400898: the query timed out');
      const wanted = tags.map((t) => t.toLowerCase());
      return (script.taggedWorkItems ?? []).filter((w) => w.tags.some((t) => wanted.includes(t.toLowerCase())));
    },
    async createWorkItemAttachment(fileName, bytes) {
      recorded.attachments.push({ fileName, bytes: bytes.length });
      return { id: 'att-1', url: `https://dev.azure.test/_apis/wit/attachments/att-1?fileName=${fileName}` };
    },
    async linkWorkItemAttachment(id, url, comment) {
      recorded.attachmentLinks.push({ id, url, comment });
    },
    async createPull(input) {
      recorded.createdPulls.push(input);
      return { pullRequestId: script.createdPullNumber ?? 88 };
    },
    async setPullTitle(id, title) {
      recorded.titleSets.push({ id, title });
    },
    async getPullBody(id) {
      recorded.bodyReads.push(id);
      if (script.throwOn === 'getPullBody') throw new Error('503');
      return script.fullBodies?.[id] ?? '';
    },
    async setPullBody(id, body) {
      recorded.bodySets.push({ id, body });
    },
    async setPullBase(id, base) {
      recorded.baseSets.push({ id, base });
    },
    async addPullReviewer(id, reviewerId) {
      recorded.reviewersAdded.push({ id, reviewerId });
    },
    async removePullReviewer() {},
    async searchIdentities(query) {
      return query === 'ada' ? [{ id: 'guid-ada', name: 'Ada Lovelace' }] : [];
    },
    async listPullChanges() {
      return { base: null, head: null, files: [] };
    },
    async getFileAtCommit() {
      return '';
    },
    async abandonPullRequest(pullRequestId) {
      recorded.abandoned.push(pullRequestId);
    },
    async deleteBranch(branch) {
      recorded.deletedBranches.push(branch);
      return script.missingBranches?.includes(branch) !== true;
    },
    async getBuildTimeline(buildId) {
      recorded.timelineReads.push(buildId);
      if (script.throwOn === 'getBuildTimeline') throw new Error('boom');
      return script.timeline?.[buildId] ?? [];
    },
    async getBuildLog(buildId, logId) {
      recorded.logReads.push({ buildId, logId });
      return script.buildLogs?.[`${buildId}/${logId}`] ?? [];
    },
    viewerId: async () => '',
    async viewerUniqueName() {
      return script.viewer ?? 'bot@acme.com';
    },
    async listActivePullRequests() {
      if (script.throwOn === 'listActivePullRequests') throw new Error('boom');
      return script.pulls ?? [];
    },
    async listRecentlyClosedPullRequests(since) {
      recorded.closedSince.push(since);
      return (script.closedPulls ?? []).filter((p) => p.closedAt >= since);
    },
    async listPullThreads(prId) {
      return script.threads?.[prId] ?? [];
    },
    async setThreadStatus(pullRequestId, threadId, status) {
      recorded.threadStatuses.push({ pullRequestId, threadId, status });
    },
    async listPolicyEvaluations(prId) {
      return script.policyEvals?.[prId] ?? [];
    },
    async requeuePolicyEvaluation(evaluationId) {
      recorded.requeues.push(evaluationId);
      return { status: 'queued', isExpired: false };
    },
    async listPullLabels(prId) {
      return script.labels?.[prId] ?? [];
    },
    async listOpenWorkItems(tag, assignedTo) {
      recorded.tagQueries.push(tag);
      recorded.assignedToQueries.push(assignedTo);
      if (script.throwOn === 'listOpenWorkItems') throw new Error('boom');
      return script.workItems ?? [];
    },
    async listWorkItemsChangedSince(since, tag, assignedTo) {
      recorded.historySince.push(since);
      recorded.tagQueries.push(tag);
      recorded.assignedToQueries.push(assignedTo);
      return script.historyItems ?? script.workItems ?? [];
    },
    async getWorkItems(ids) {
      recorded.itemReads.push([...ids]);
      const pool = [...(script.workItems ?? []), ...(script.relatedWorkItems ?? [])];
      return ids.map((id) => pool.find((w) => w.id === id)).filter((w): w is AzWorkItem => w !== undefined);
    },
    async listWorkItemUpdates(id) {
      recorded.updateQueries.push(id);
      return script.updates?.[id] ?? [];
    },
    async createThreadReply(prId, threadId, parentCommentId, content): Promise<AzCommentRef> {
      recorded.threadReplies.push({ prId, threadId, parentCommentId, content });
      return { url: `https://dev.azure.com/o/p/_git/r/pullrequest/${prId}` };
    },
    async updateThreadComment(prId, threadId, commentId, content): Promise<AzCommentRef> {
      recorded.threadCommentEdits.push({ prId, threadId, commentId, content });
      return { url: `https://dev.azure.com/o/p/_git/r/pullrequest/${prId}`, id: commentId };
    },
    async createThread(prId, content): Promise<AzCommentRef> {
      recorded.newThreads.push({ prId, content });
      return { url: `https://dev.azure.com/o/p/_git/r/pullrequest/${prId}` };
    },
    async getPullStatus(prId) {
      return script.pullStatuses?.[prId] ?? 'active';
    },
    async completePullRequest(prId, commit, method): Promise<AzMergeResult> {
      recorded.completions.push({ prId, commit, method });
      return { status: 'completed' };
    },
    async setPullLabel(prId, label, present) {
      recorded.labelSets.push({ prId, label, present });
    },
    async setWorkItemState(id, state) {
      recorded.stateSets.push({ id, state });
    },
    async listAreaPaths() {
      return script.areaPaths ?? { root: 'Contoso', paths: [] };
    },
    async setWorkItemParent(id, parentId) {
      recorded.parentSets.push({ id, parentId });
    },
    async setWorkItemAreaPath(id, areaPath) {
      recorded.areaPathSets.push({ id, areaPath });
    },
    async setWorkItemTag(id, tag, present) {
      recorded.tagSets.push({ id, tag, present });
    },
    async linkWorkItemToPull(id, pullRequestId) {
      recorded.workItemLinks.push({ id, pullRequestId });
    },
    async createWorkItem(input) {
      recorded.createdWorkItems.push(input);
      if (script.createThrows) throw new Error(script.createThrows);
      return { id: script.createdWorkItemId ?? 314 };
    },
    async relateWorkItem(id, relatedId) {
      recorded.relations.push({ id, relatedId });
      if (script.relateThrows) throw new Error(script.relateThrows);
    },
    async listWorkItemComments() {
      return [];
    },
    async createWorkItemComment(id, text) {
      recorded.comments.push({ id, commentId: null, text });
      return { id: 5000 + id };
    },
    async updateWorkItemComment(id, commentId, text) {
      recorded.comments.push({ id, commentId, text });
      return { id: commentId };
    },
  };
  return { api, recorded };
}

function pull(over: Partial<AzPull> = {}): AzPull {
  return {
    pullRequestId: 7,
    title: 'X',
    branch: 'feat',
    baseBranch: 'main',
    lastMergeSourceCommit: 'abc123',
    authorUniqueName: 'alice@acme.com',
    authorDisplayName: 'Alice Nkemelu',
    url: 'u',
    isDraft: false,
    mergeStatus: 'succeeded',
    reviewers: [],
    ...over,
  };
}

const buildUnresolvedComments = (threads: AzThread[], ourReplies: ReadonlySet<string>): PrComment[] =>
  threadComments(buildReviewThreads(threads, ourReplies));

test('stripRef removes the refs/heads/ prefix', () => {
  assert.equal(stripRef('refs/heads/feat/widget'), 'feat/widget');
  assert.equal(stripRef('feat'), 'feat');
});

test('normalizeMergeState maps Azure mergeStatus to the harness vocabulary', () => {
  assert.equal(normalizeMergeState('conflicts', false), 'dirty');
  assert.equal(normalizeMergeState('succeeded', false), 'clean');
  assert.equal(normalizeMergeState('rejectedByPolicy', false), 'blocked');
  assert.equal(normalizeMergeState('queued', false), 'unknown');
  assert.equal(normalizeMergeState('notSet', false), 'unknown');
});

test('normalizeMergeState treats a draft PR as blocked regardless of conflicts', () => {
  assert.equal(normalizeMergeState('succeeded', true), 'blocked');
  assert.equal(normalizeMergeState('conflicts', true), 'blocked');
});

test('mergeableFromStatus is tri-state: concrete for succeeded/conflicts, undefined while computing', () => {
  assert.equal(mergeableFromStatus('succeeded'), true);
  assert.equal(mergeableFromStatus('conflicts'), false);
  assert.equal(mergeableFromStatus('queued'), undefined);
  assert.equal(mergeableFromStatus('notSet'), undefined);
});

const BUILD_TYPE = '0609b952-1397-4640-95ec-e00a01b2c241';
const STATUS_TYPE = 'cbdc66da-9728-4af8-aada-9a5a32e4a226';
const REVIEWERS_TYPE = 'fa4e907d-c16b-4a4c-9dfa-4906e5d171dd';
const COMMENTS_TYPE = 'c6a1889d-b943-4856-b76f-9e46bb6b0df2';
const WORK_ITEMS_TYPE = '40e92b44-2fe1-4dd6-b3d8-74a9c21d0c6e';
const MERGE_STRATEGY_TYPE = 'fa4e907d-c16b-4a4c-9dfa-4916e5d171ab';

function evalRec(over: Partial<AzPolicyEvaluation> = {}): AzPolicyEvaluation {
  return {
    typeId: BUILD_TYPE,
    typeName: 'Build',
    displayName: 'build',
    status: 'approved',
    isBlocking: true,
    isEnabled: true,
    ...over,
  };
}

test('policyDisplayName: a build policy with no settings name falls back to its build definition', () => {
  assert.equal(
    policyDisplayName({
      configuration: { type: { id: BUILD_TYPE, displayName: 'Build' }, settings: {} },
      context: { buildDefinitionName: 'Build-dotnet' },
    }),
    'Build-dotnet',
  );
});

test('policyDisplayName: an operator-typed name still wins over the build definition', () => {
  assert.equal(
    policyDisplayName({
      configuration: {
        type: { id: BUILD_TYPE, displayName: 'Build' },
        settings: { displayName: 'Hallway Traffic Light' },
      },
      context: { buildDefinitionName: 'hallway-traffic-light' },
    }),
    'Hallway Traffic Light',
  );
});

test('policyDisplayName: a policy with neither falls back to its type name', () => {
  assert.equal(
    policyDisplayName({ configuration: { type: { id: COMMENTS_TYPE, displayName: 'Comment requirements' } } }),
    'Comment requirements',
  );
});

test('listPolicyCiChecks: a failing build is surfaced with its blocking flag', () => {
  const checks = listPolicyCiChecks([evalRec({ displayName: 'Build-dotnet', status: 'rejected' })]);
  assert.deepEqual(checks, [{ name: 'Build-dotnet', status: 'failing', blocking: true }]);
});

test('listPolicyCiChecks: an Optional build failure is surfaced as a non-blocking check', () => {
  const checks = listPolicyCiChecks([
    evalRec({ displayName: 'Dotnet Code Format Validation', status: 'rejected', isBlocking: false }),
  ]);
  assert.deepEqual(checks, [{ name: 'Dotnet Code Format Validation', status: 'failing', blocking: false }]);
});

test('aggregatePolicyCiStatus: an Optional failure still does not move the aggregate', () => {
  assert.equal(aggregatePolicyCiStatus([evalRec({ status: 'rejected', isBlocking: false })]), 'unknown');
});

test('listPolicyCiChecks: the comment policy is advisory under the defaults', () => {
  const checks = listPolicyCiChecks([
    evalRec({
      typeId: COMMENTS_TYPE,
      typeName: 'Comment requirements',
      displayName: 'Comment requirements',
      status: 'rejected',
    }),
  ]);
  assert.deepEqual(checks, [{ name: 'Comment requirements', status: 'failing', blocking: true, advisory: true }]);
});

test('listPolicyCiChecks: work-item, merge-strategy and reviewer policies are off under the defaults', () => {
  const checks = listPolicyCiChecks([
    evalRec({
      typeId: WORK_ITEMS_TYPE,
      typeName: 'Work item linking',
      displayName: 'Work item linking',
      status: 'rejected',
    }),
    evalRec({
      typeId: MERGE_STRATEGY_TYPE,
      typeName: 'Require a merge strategy',
      displayName: 'Require a merge strategy',
      status: 'rejected',
    }),
    evalRec({
      typeId: REVIEWERS_TYPE,
      typeName: 'Minimum number of reviewers',
      displayName: 'Minimum number of reviewers',
      status: 'rejected',
    }),
  ]);
  assert.deepEqual(checks, []);
});

test('listPolicyCiChecks: an operator can promote work-item linking to an ordinary check', () => {
  const checks = listPolicyCiChecks(
    [
      evalRec({
        typeId: WORK_ITEMS_TYPE,
        typeName: 'Work item linking',
        displayName: 'Work item linking',
        status: 'rejected',
      }),
    ],
    { workItems: 'check' },
  );
  assert.deepEqual(checks, [{ name: 'Work item linking', status: 'failing', blocking: true }]);
});

test('listPolicyCiChecks: a disabled policy is dropped under every mode', () => {
  assert.deepEqual(listPolicyCiChecks([evalRec({ status: 'rejected', isEnabled: false })], { build: 'check' }), []);
  assert.deepEqual(
    listPolicyCiChecks(
      [
        evalRec({
          typeId: COMMENTS_TYPE,
          typeName: 'Comment requirements',
          status: 'rejected',
          isEnabled: false,
        }),
      ],
      { comments: 'advisory' },
    ),
    [],
  );
});

test('validatePolicyCheckModes: an unknown kind or mode is refused at load', () => {
  assert.throws(
    () => validatePolicyCheckModes({ builds: 'check' } as unknown as PolicyCheckModes),
    /"builds" is not a policy kind/,
  );
  assert.throws(
    () => validatePolicyCheckModes({ build: 'dispatch' } as unknown as PolicyCheckModes),
    /is not one of check \| advisory \| off/,
  );
  validatePolicyCheckModes({ comments: 'check', workItems: 'off' });
});

test('aggregatePolicyCiStatus: a rejected required build policy is failing', () => {
  assert.equal(aggregatePolicyCiStatus([evalRec({ status: 'approved' }), evalRec({ status: 'rejected' })]), 'failing');
});

test('aggregatePolicyCiStatus: a broken policy still blocks — treated as failing', () => {
  assert.equal(aggregatePolicyCiStatus([evalRec({ status: 'broken' })]), 'failing');
});

test('aggregatePolicyCiStatus: queued/running with none rejected is pending', () => {
  assert.equal(aggregatePolicyCiStatus([evalRec({ status: 'approved' }), evalRec({ status: 'running' })]), 'pending');
  assert.equal(aggregatePolicyCiStatus([evalRec({ status: 'queued' })]), 'pending');
});

test('aggregatePolicyCiStatus: passing when the required build/status checks are approved', () => {
  assert.equal(
    aggregatePolicyCiStatus([evalRec({ status: 'approved' }), evalRec({ typeId: STATUS_TYPE, status: 'approved' })]),
    'passing',
  );
});

test('aggregatePolicyCiStatus: unknown when no CI policy applies (empty / only notApplicable)', () => {
  assert.equal(aggregatePolicyCiStatus([]), 'unknown');
  assert.equal(aggregatePolicyCiStatus([evalRec({ status: 'notApplicable' }), evalRec({ status: null })]), 'unknown');
});

test('aggregatePolicyCiStatus: non-blocking, disabled, and non-CI policies are ignored', () => {
  assert.equal(aggregatePolicyCiStatus([evalRec({ status: 'rejected', isBlocking: false })]), 'unknown');
  assert.equal(aggregatePolicyCiStatus([evalRec({ status: 'rejected', isEnabled: false })]), 'unknown');
  assert.equal(aggregatePolicyCiStatus([evalRec({ typeId: REVIEWERS_TYPE, status: 'rejected' })]), 'unknown');
});

test('computeApproved: approved on a positive vote with none negative', () => {
  assert.equal(computeApproved([10]), true);
  assert.equal(computeApproved([5]), true);
});

test('computeApproved: a rejecting or waiting vote cancels an approval', () => {
  assert.equal(computeApproved([10, -10]), false);
  assert.equal(computeApproved([10, -5]), false);
});

test('computeApproved: no vote at all is not approved', () => {
  assert.equal(computeApproved([0, 0]), false);
  assert.equal(computeApproved([]), false);
});

test('buildUnresolvedComments: one entry per thread, keyed on the thread id, system comments dropped', () => {
  const threads: AzThread[] = [
    {
      id: 300,
      status: 'active',
      comments: [
        { id: 1, authorUniqueName: 'system', content: 'PR created', parentCommentId: null, commentType: 'system' },
        { id: 2, authorUniqueName: 'bob@acme.com', content: 'why this?', parentCommentId: null, commentType: 'text' },
      ],
    },
  ];
  const out = buildUnresolvedComments(threads, new Set());
  assert.equal(out.length, 1);
  assert.equal(out[0]!.id, '300');
  assert.equal(out[0]!.author, 'bob@acme.com');
  assert.equal(out[0]!.body, 'why this?');
  assert.equal(out[0]!.handled, false);
});

test('buildUnresolvedComments: handled when the latest comment is a reply the harness recorded sending', () => {
  const threads: AzThread[] = [
    {
      id: 300,
      status: 'active',
      comments: [
        { id: 1, authorUniqueName: 'bob@acme.com', content: 'why?', parentCommentId: null, commentType: 'text' },
        { id: 2, authorUniqueName: 'bot@acme.com', content: 'because X', parentCommentId: 1, commentType: 'text' },
      ],
    },
  ];
  assert.equal(buildUnresolvedComments(threads, new Set(['300:2']))[0]!.handled, true);
  assert.equal(buildUnresolvedComments(threads, new Set())[0]!.handled, false);
});

test('buildUnresolvedComments: an unanswered thread the operator opened is not handled', () => {
  const threads: AzThread[] = [
    {
      id: 300,
      status: 'active',
      comments: [
        { id: 1, authorUniqueName: 'bot@acme.com', content: 'rename this', parentCommentId: null, commentType: 'text' },
      ],
    },
  ];
  assert.equal(buildUnresolvedComments(threads, new Set())[0]!.handled, false);
});

test('buildReviewThreads carries Azure’s property bag, and is absent rather than empty without one', () => {
  const stamp = { 'pr-agent-review': '1', 'pr-agent-review.role': 'finding' };
  const threads: AzThread[] = [
    {
      id: 300,
      status: 'fixed',
      properties: stamp,
      comments: [
        { id: 1, authorUniqueName: 'bot@acme.com', content: 'nit', parentCommentId: null, commentType: 'text' },
      ],
    },
    {
      id: 301,
      status: 'active',
      comments: [
        { id: 1, authorUniqueName: 'bob@acme.com', content: 'why?', parentCommentId: null, commentType: 'text' },
      ],
    },
  ];
  const built = buildReviewThreads(threads, new Set());
  assert.deepEqual(built[0]!.properties, stamp);
  assert.equal(built[1]!.properties, undefined, '"carries none" and "this provider does not say" are one answer');
});

test('buildUnresolvedComments: handled when Azure marks the thread resolved', () => {
  const threads: AzThread[] = [
    {
      id: 300,
      status: 'fixed',
      comments: [
        { id: 1, authorUniqueName: 'bob@acme.com', content: 'nit', parentCommentId: null, commentType: 'text' },
      ],
    },
  ];
  assert.equal(buildUnresolvedComments(threads, new Set())[0]!.handled, true);
});

test('buildUnresolvedComments: a purely-system thread contributes nothing', () => {
  const threads: AzThread[] = [
    {
      id: 300,
      status: 'closed',
      comments: [
        { id: 1, authorUniqueName: 'system', content: 'ref updated', parentCommentId: null, commentType: 'system' },
      ],
    },
  ];
  assert.deepEqual(buildUnresolvedComments(threads, new Set()), []);
});

test('mergeStrategyFor maps the domain method onto Azure completion strategies', () => {
  assert.equal(mergeStrategyFor('squash'), 'squash');
  assert.equal(mergeStrategyFor('rebase'), 'rebase');
  assert.equal(mergeStrategyFor('merge'), 'noFastForward');
});

test('normalizeState: done-ish states are closed, everything else open', () => {
  assert.equal(normalizeState('Closed'), 'closed');
  assert.equal(normalizeState('Done'), 'closed');
  assert.equal(normalizeState('Removed'), 'closed');
  assert.equal(normalizeState('Resolved'), 'closed');
  assert.equal(normalizeState('Active'), 'open');
  assert.equal(normalizeState('New'), 'open');
});

test('linkedPrFromRelations: extracts the trailing PR id from a vstfs artifact link', () => {
  const urls = ['vstfs:///Git/PullRequestId/proj%2Frepoguid%2F55'];
  assert.equal(linkedPrFromRelations(urls), 55);
});

test('linkedPrFromRelations: takes the most recent link and ignores non-PR relations', () => {
  const urls = [
    'vstfs:///Git/PullRequestId/proj%2Frepoguid%2F40',
    'vstfs:///Git/Commit/whatever',
    'vstfs:///Git/PullRequestId/proj%2Frepoguid%2F43',
  ];
  assert.equal(linkedPrFromRelations(urls), 43);
});

test('linkedPrFromRelations: null when nothing links a PR', () => {
  assert.equal(linkedPrFromRelations(['vstfs:///Git/Commit/x']), null);
});

test('buildOpenWorkItemQuery: filters to open states and, when set, a tag (single-quote escaped)', () => {
  const base = buildOpenWorkItemQuery();
  assert.match(base, /System\.State] NOT IN \('Closed', 'Done', 'Removed', 'Resolved'\)/);
  assert.doesNotMatch(base, /System\.Tags/);
  const tagged = buildOpenWorkItemQuery("agent's");
  assert.match(tagged, /System\.Tags] CONTAINS 'agent''s'/);
});

test('buildWorkItemHistoryQuery: drops the state clause, dates the read, and keeps the narrowing', () => {
  const q = buildWorkItemHistoryQuery('2026-08-01T09:30:00.123Z', 'team', "o'brien@acme.com");
  assert.ok(!q.includes('System.State'), 'the open-state clause is gone');
  assert.ok(q.includes("[System.ChangedDate] >= '2026-08-01 09:30:00Z'"), q);
  assert.ok(q.includes("[System.Tags] CONTAINS 'team'"), q);
  assert.ok(q.includes("[System.AssignedTo] = 'o''brien@acme.com'"), 'the same escape the open list uses');
});

test('buildOpenWorkItemQuery: narrows to an assignee (single-quote escaped)', () => {
  const base = buildOpenWorkItemQuery();
  assert.doesNotMatch(base, /System\.AssignedTo/);
  const assigned = buildOpenWorkItemQuery(undefined, "o'brien@acme.com");
  assert.match(assigned, /System\.AssignedTo] = 'o''brien@acme\.com'/);
});

test('buildOpenWorkItemQuery: combines tag and assignee as independent AND clauses', () => {
  const both = buildOpenWorkItemQuery('team', 'me@acme.com');
  assert.match(both, /System\.Tags] CONTAINS 'team'/);
  assert.match(both, /System\.AssignedTo] = 'me@acme\.com'/);
  assert.match(both, / AND \[System\.AssignedTo]/);
});

test('isSignInHtml: detects the sign-in page by content-type or a leading doctype/html tag', () => {
  assert.equal(isSignInHtml('text/html; charset=utf-8', 'whatever'), true);
  assert.equal(isSignInHtml(null, '\n\n<!DOCTYPE html><html>...'), true);
  assert.equal(isSignInHtml(null, '  <html lang="en">'), true);
  assert.equal(isSignInHtml('application/json', '{"value":[]}'), false);
  assert.equal(isSignInHtml(null, '{"value":[]}'), false);
});

function fakeAuth(): { auth: AzureAuth; state: { refreshes: number } } {
  const state = { refreshes: 0 };
  const auth: AzureAuth = {
    async header() {
      return 'Bearer fake';
    },
    forceRefresh() {
      state.refreshes++;
    },
  };
  return { auth, state };
}

function scriptedFetch(responses: Array<() => Response>): {
  fetch: typeof fetch;
  state: { calls: number; urls: string[]; bodies: string[] };
} {
  const state = { calls: 0, urls: [] as string[], bodies: [] as string[] };
  const fetchFn = (async (url: string, init?: RequestInit) => {
    const make = responses[Math.min(state.calls, responses.length - 1)]!;
    state.calls++;
    state.urls.push(String(url));
    if (typeof init?.body === 'string') state.bodies.push(init.body);
    return make();
  }) as unknown as typeof fetch;
  return { fetch: fetchFn, state };
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const signInHtml = (status = 203) =>
  new Response('\n\n<!DOCTYPE html><html><body>sign in</body></html>', {
    status,
    headers: { 'content-type': 'text/html' },
  });

function restApi(responses: Array<() => Response>) {
  const { auth, state: authState } = fakeAuth();
  const { fetch: fetchFn, state: fetchState } = scriptedFetch(responses);
  const logs: string[] = [];
  const api = new RestAzureDevOpsApi(
    'org',
    'proj',
    'repo',
    auth,
    fetchFn,
    (m) => logs.push(m),
    () => Promise.resolve(),
  );
  return { api, authState, fetchState, logs };
}

test('runWorkItemQuery: the changed-since read asks for timePrecision in the url, the open list does not', async () => {
  const changed = restApi([() => json({ workItems: [] })]);
  await changed.api.listWorkItemsChangedSince('2026-08-01T09:30:00.123Z');
  assert.match(changed.fetchState.urls[0]!, /[?&]timePrecision=true(&|$)/, changed.fetchState.urls[0]!);
  const changedBody = JSON.parse(changed.fetchState.bodies[0]!) as { query: string };
  assert.deepEqual(Object.keys(changedBody), ['query'], 'the body carries the query and nothing else');
  assert.ok(changedBody.query.includes("[System.ChangedDate] >= '2026-08-01 09:30:00Z'"), changedBody.query);

  const open = restApi([() => json({ workItems: [] })]);
  await open.api.listOpenWorkItems();
  assert.doesNotMatch(open.fetchState.urls[0]!, /timePrecision/);
});

test('linkWorkItemToPull: the artifact link carries both GUIDs, encoded into one vstfs path segment', async () => {
  const { api, fetchState } = restApi([
    () => json({ id: 'proj-guid' }),
    () => json({ id: 'repo-guid' }),
    () => json({ id: 12 }),
  ]);
  await api.linkWorkItemToPull(12, 88);

  assert.equal(fetchState.calls, 3);
  assert.match(fetchState.urls[2]!, /_apis\/wit\/workitems\/12/);
  const patch = JSON.parse(fetchState.bodies.at(-1)!) as Array<{ op: string; path: string; value: unknown }>;
  assert.deepEqual(patch, [
    {
      op: 'add',
      path: '/relations/-',
      value: {
        rel: 'ArtifactLink',
        url: 'vstfs:///Git/PullRequestId/proj-guid%2Frepo-guid%2F88',
        attributes: { name: 'Pull Request' },
      },
    },
  ]);
  assert.equal(linkedPrFromRelations(['vstfs:///Git/PullRequestId/proj-guid%2Frepo-guid%2F88']), 88);
});

test('linkWorkItemToPull: a duplicate relation is a success, and both GUIDs are resolved once', async () => {
  const { api, fetchState } = restApi([
    () => json({ id: 'proj-guid' }),
    () => json({ id: 'repo-guid' }),
    () => json({ message: 'Relation already exists.', typeKey: 'WorkItemRelationAlreadyExistsException' }, 400),
  ]);
  await api.linkWorkItemToPull(12, 88);
  await api.linkWorkItemToPull(13, 88);
  assert.equal(fetchState.calls, 4);
  assert.match(fetchState.urls[3]!, /_apis\/wit\/workitems\/13/);
});

test('linkWorkItemToPull: a permission failure is not swallowed with the duplicate', async () => {
  const { api } = restApi([
    () => json({ id: 'proj-guid' }),
    () => json({ id: 'repo-guid' }),
    () => json({ message: 'TF401027: You need Work Item write permission' }, 403),
  ]);
  await assert.rejects(api.linkWorkItemToPull(12, 88), /TF401027/);
});

test('request: a transient sign-in-HTML 2xx is retried with a fresh token, then succeeds', async () => {
  const { api, authState, fetchState, logs } = restApi([() => signInHtml(), () => json({ value: [] })]);
  const pulls = await api.listActivePullRequests();
  assert.deepEqual(pulls, []);
  assert.equal(fetchState.calls, 2, 'retried once');
  assert.equal(authState.refreshes, 1, 'forced a token refresh before the retry');
  assert.deepEqual(logs, []);
});

test('request: a persistent sign-in page fails with an auth-naming error, not a JSON crash', async () => {
  const { api, authState, fetchState, logs } = restApi([() => signInHtml()]);
  const err = await api.listActivePullRequests().then(
    () => assert.fail('expected the call to reject'),
    (e: Error) => e,
  );
  assert.match(err.message, /HTML sign-in page instead of JSON/);
  assert.match(err.message, /az login/);
  assert.equal(fetchState.calls, 3);
  assert.equal(authState.refreshes, 2);
  assert.equal(logs.length, 1);
  assert.match(logs[0]!, /failed after 3 attempts/);
  assert.match(logs[0]!, /HTML sign-in page instead of JSON/);
});

test('request: malformed (non-HTML) JSON on a 2xx fails fast without retrying', async () => {
  const { api, fetchState, authState } = restApi([
    () => new Response('not json{', { status: 200, headers: { 'content-type': 'application/json' } }),
  ]);
  await assert.rejects(() => api.listActivePullRequests(), /invalid JSON/);
  assert.equal(fetchState.calls, 1, 'a genuine parse error is not retried');
  assert.equal(authState.refreshes, 0);
});

test('request: a 5xx is retried, a 4xx is not', async () => {
  const server = restApi([() => new Response('boom', { status: 503 }), () => json({ value: [] })]);
  await server.api.listActivePullRequests();
  assert.equal(server.fetchState.calls, 2, '5xx retried');

  const client = restApi([() => new Response('nope', { status: 403 })]);
  await assert.rejects(() => client.api.listActivePullRequests(), /-> 403/);
  assert.equal(client.fetchState.calls, 1, '4xx not retried');
});

test('snapshot maps a PR with its CI / approval / mergeability / comments', async () => {
  const { api } = fakeApi({
    viewer: 'bot@acme.com',
    pulls: [
      pull({
        pullRequestId: 7,
        title: 'Add widget',
        branch: 'feat/widget',
        mergeStatus: 'succeeded',
        reviewers: [{ uniqueName: 'reviewer@acme.com', vote: 10, isRequired: true, isContainer: false }],
      }),
    ],
    policyEvals: { 7: [evalRec({ status: 'approved' })] },
    threads: {
      7: [
        {
          id: 300,
          status: 'active',
          comments: [
            { id: 1, authorUniqueName: 'bob@acme.com', content: 'why?', parentCommentId: null, commentType: 'text' },
          ],
        },
      ],
    },
  });
  const store = new Store(':memory:');
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  const pr = (await sc.snapshot()).pullRequests![0]!;
  assert.equal(pr.number, 7);
  assert.equal(pr.title, 'Add widget');
  assert.equal(pr.branch, 'feat/widget');
  assert.equal(pr.baseBranch, 'main');
  assert.equal(pr.ciStatus, 'passing');
  assert.equal(pr.approved, true);
  assert.equal(pr.mergeable, true);
  assert.equal(pr.mergeableState, 'clean');
  assert.equal(pr.merged, false);
  assert.equal(pr.unresolvedComments.length, 1);
  assert.equal(pr.unresolvedComments[0]!.handled, false);
  store.close();
});

test('the body is read whole, because the list truncates it, and read again only when the listed text moves', async () => {
  const script: Script = {
    pulls: [pull({ pullRequestId: 7, description: 'Written on Azure, cut sh' })],
    fullBodies: { 7: 'Written on Azure, cut short by the list.' },
  };
  const { api, recorded } = fakeApi(script);
  const sc = new AzureDevOpsSourceControlIntegration({ api });

  assert.equal((await sc.snapshot()).pullRequests![0]!.body, 'Written on Azure, cut short by the list.');
  await sc.snapshot();
  assert.deepEqual(recorded.bodyReads, [7], 'an unchanged listing reuses the whole body');

  script.pulls = [pull({ pullRequestId: 7, description: 'Rewritten on Azure' })];
  script.fullBodies = { 7: 'Rewritten on Azure, whole.' };
  assert.equal((await sc.snapshot()).pullRequests![0]!.body, 'Rewritten on Azure, whole.');
  assert.deepEqual(recorded.bodyReads, [7, 7]);

  script.pulls = [pull({ pullRequestId: 7, description: '' })];
  assert.equal((await sc.snapshot()).pullRequests![0]!.body, '', 'an empty body needs no second read');
  assert.equal(recorded.bodyReads.length, 2);
});

test('a push drops the cached body, because the listed prefix may not move with it', async () => {
  const script: Script = {
    pulls: [pull({ pullRequestId: 7, description: 'Same first four hundred' })],
    fullBodies: { 7: 'Same first four hundred, then V1.' },
  };
  const { api, recorded } = fakeApi(script);
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  await sc.snapshot();

  await sc.setPullBody({ prNumber: 7, body: 'Same first four hundred, then V2.' });
  script.fullBodies = { 7: 'Same first four hundred, then V2.' };
  assert.equal((await sc.snapshot()).pullRequests![0]!.body, 'Same first four hundred, then V2.');
  assert.deepEqual(recorded.bodyReads, [7, 7]);
});

test('a body that cannot be read costs that body alone, never the read', async () => {
  const { api } = fakeApi({
    pulls: [pull({ pullRequestId: 7, description: 'Written on Azure' })],
    throwOn: 'getPullBody',
  });
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  const slice = await sc.snapshot();
  assert.notEqual(slice.stale, true);
  assert.equal(slice.pullRequests![0]!.body, undefined, 'unread, which is not empty');
});

test('snapshot leaves mergeable undefined while Azure is still computing', async () => {
  const { api } = fakeApi({ pulls: [pull({ pullRequestId: 7, mergeStatus: 'queued' })] });
  const store = new Store(':memory:');
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  const pr = (await sc.snapshot()).pullRequests![0]!;
  assert.equal(pr.mergeable, undefined);
  assert.equal(pr.mergeableState, 'unknown');
  store.close();
});

test('snapshot applies the prAuthor filter client-side', async () => {
  const { api } = fakeApi({
    pulls: [
      pull({ pullRequestId: 7, authorUniqueName: 'alice@acme.com' }),
      pull({ pullRequestId: 8, authorUniqueName: 'bob@acme.com' }),
    ],
  });
  const store = new Store(':memory:');
  const sc = new AzureDevOpsSourceControlIntegration({ api, prAuthor: 'alice@acme.com' });
  const prs = (await sc.snapshot()).pullRequests!;
  assert.deepEqual(
    prs.map((p) => p.number),
    [7],
  );
  store.close();
});

test('a PR that names you as a reviewer is kept by the owner filter and reported as yours', async () => {
  const me = 'alice@acme.com';
  const { api } = fakeApi({
    viewer: me,
    pulls: [
      pull({ pullRequestId: 7, authorUniqueName: me }),
      pull({
        pullRequestId: 8,
        authorUniqueName: 'bob@acme.com',
        reviewers: [{ uniqueName: me, vote: 0, isRequired: true, isContainer: false }],
      }),
      pull({
        pullRequestId: 9,
        authorUniqueName: 'bob@acme.com',
        reviewers: [{ uniqueName: 'Alice@Acme.com', vote: 0, isRequired: false, isContainer: false }],
      }),
      pull({
        pullRequestId: 10,
        authorUniqueName: 'bob@acme.com',
        reviewers: [
          { uniqueName: 'vstfs:///Framework/IdentityDomain/x\\\\Team', vote: 0, isRequired: true, isContainer: true },
        ],
      }),
    ],
  });
  const sc = new AzureDevOpsSourceControlIntegration({ api, prAuthor: me });
  const prs = (await sc.snapshot()).pullRequests!;

  assert.deepEqual(
    prs.map((p) => p.number),
    [7, 8, 9],
  );
  assert.equal(prs.find((p) => p.number === 7)?.viewerAssignment, undefined);
  assert.equal(prs.find((p) => p.number === 8)?.viewerAssignment, 'reviewer-required');
  assert.equal(prs.find((p) => p.number === 9)?.viewerAssignment, 'reviewer-optional');
  assert.equal(prs.find((p) => p.number === 7)?.viewerAuthored, true);
  assert.equal(prs.find((p) => p.number === 8)?.viewerAuthored, false);
});

test('an assignment carries who asked, and your own vote is what ends it', async () => {
  const me = 'alice@acme.com';
  const asked = (over: Partial<AzPull>) =>
    pull({
      pullRequestId: 8,
      authorUniqueName: 'bob@acme.com',
      authorDisplayName: 'Bob Ferreira',
      reviewers: [{ uniqueName: me, vote: 0, isRequired: true, isContainer: false }],
      ...over,
    });
  const snap = async (p: AzPull) => {
    const { api } = fakeApi({ viewer: me, pulls: [p] });
    const prs = (await new AzureDevOpsSourceControlIntegration({ api }).snapshot()).pullRequests!;
    return prs[0]!;
  };

  const open = await snap(asked({}));
  assert.equal(open.author, 'Bob Ferreira');
  assert.equal(open.viewerApproved, undefined);

  assert.equal(
    (await snap(asked({ reviewers: [{ uniqueName: me, vote: 10, isRequired: true, isContainer: false }] })))
      .viewerApproved,
    true,
  );
  assert.equal(
    (await snap(asked({ reviewers: [{ uniqueName: me, vote: 5, isRequired: true, isContainer: false }] })))
      .viewerApproved,
    true,
  );
  const theirs = await snap(
    asked({
      reviewers: [
        { uniqueName: me, vote: 0, isRequired: true, isContainer: false },
        { uniqueName: 'carol@acme.com', vote: 10, isRequired: false, isContainer: false },
      ],
    }),
  );
  assert.equal(theirs.approved, true);
  assert.equal(theirs.viewerApproved, undefined);

  assert.equal((await snap(asked({ authorDisplayName: '' }))).author, 'bob@acme.com');
  assert.equal((await snap(asked({ authorDisplayName: '', authorUniqueName: '' }))).author, undefined);
});

test('a first-read failure rejects rather than serving an empty world', async () => {
  const store = new Store(':memory:');
  const bad = fakeApi({ throwOn: 'listActivePullRequests' });
  const sc = new AzureDevOpsSourceControlIntegration({ api: bad.api });
  await assert.rejects(() => sc.snapshot());
  store.close();
});

test('postPrReply threads under an existing thread when commentId is set', async () => {
  const { api, recorded } = fakeApi();
  const store = new Store(':memory:');
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  const res = await sc.postPrReply({ prNumber: 7, commentId: '300', body: 'because X' });
  assert.equal(res.ok, true);
  assert.deepEqual(recorded.threadReplies, [{ prId: 7, threadId: 300, parentCommentId: 1, content: 'because X' }]);
  assert.equal(recorded.newThreads.length, 0);
  store.close();
});

test('postPrReply opens a new thread when commentId is null', async () => {
  const { api, recorded } = fakeApi();
  const store = new Store(':memory:');
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  const res = await sc.postPrReply({ prNumber: 7, commentId: null, body: 'ping' });
  assert.equal(res.ok, true);
  assert.deepEqual(recorded.newThreads, [{ prId: 7, content: 'ping' }]);
  assert.equal(recorded.threadReplies.length, 0);
  store.close();
});

test('resolvePrThread marks the thread fixed — the status the resolved arm reads back', async () => {
  const { api, recorded } = fakeApi();
  const store = new Store(':memory:');
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  const res = await sc.resolvePrThread({ prNumber: 7, commentId: '300' });
  assert.equal(res.ok, true);
  assert.deepEqual(recorded.threadStatuses, [{ pullRequestId: 7, threadId: 300, status: 'fixed' }]);
  store.close();
});

test('mergePr completes the PR with the snapshotted head commit and requested strategy', async () => {
  const { api, recorded } = fakeApi({ pulls: [pull({ pullRequestId: 7, lastMergeSourceCommit: 'headsha' })] });
  const store = new Store(':memory:');
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  await sc.snapshot();
  const res = await sc.mergePr({ prNumber: 7, method: 'squash' });
  assert.equal(res.ok, true);
  assert.deepEqual(recorded.completions, [{ prId: 7, commit: 'headsha', method: 'squash' }]);
  store.close();
});

test('mergePr on a PR Azure already completed reports it merged and completes nothing', async () => {
  const { api, recorded } = fakeApi({ pullStatuses: { 7: 'completed' } });
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  const res = await sc.mergePr({ prNumber: 7, method: 'squash' });
  assert.deepEqual(res, { ok: true, alreadyMerged: true });
  assert.deepEqual(recorded.completions, []);
});

test('mergePr throws when the PR was never snapshotted (no known head commit)', async () => {
  const { api } = fakeApi();
  const store = new Store(':memory:');
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  await assert.rejects(() => sc.mergePr({ prNumber: 99, method: 'merge' }), /no known merge commit/);
  store.close();
});

test('snapshot maps a PR label through (the exclusion-tag signal)', async () => {
  const { api } = fakeApi({ pulls: [pull({ pullRequestId: 7 })], labels: { 7: ['lubbdubb-ignore'] } });
  const store = new Store(':memory:');
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  const prSlice = (await sc.snapshot()).pullRequests![0]!;
  assert.deepEqual(prSlice.labels, ['lubbdubb-ignore']);
  store.close();
});

test('setPrLabel adds or removes a label through the API', async () => {
  const { api, recorded } = fakeApi();
  const store = new Store(':memory:');
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  await sc.setPrLabel({ prNumber: 7, label: 'lubbdubb-ignore', present: true });
  await sc.setPrLabel({ prNumber: 7, label: 'lubbdubb-ignore', present: false });
  assert.deepEqual(recorded.labelSets, [
    { prId: 7, label: 'lubbdubb-ignore', present: true },
    { prId: 7, label: 'lubbdubb-ignore', present: false },
  ]);
  store.close();
});

function workItem(over: Partial<AzWorkItem> = {}): AzWorkItem {
  return {
    id: 101,
    title: 'Bug',
    body: 'b',
    state: 'Active',
    workItemType: 'Bug',
    areaPath: 'Contoso',
    tags: ['bug'],
    relationUrls: [],
    parentId: null,
    childIds: [],
    dependsOnIds: [],
    createdAt: '2026-01-01T00:00:00Z',
    changedAt: '2026-01-01T00:00:00Z',
    url: 'https://dev.azure.com/o/p/_workitems/edit/101',
    ...over,
  };
}

test('work items snapshot maps state / tags→labels / linked PR', async () => {
  const { api } = fakeApi({
    workItems: [
      workItem({ id: 101, state: 'Active', tags: ['bug'], relationUrls: ['vstfs:///Git/PullRequestId/p%2Fr%2F55'] }),
    ],
  });
  const store = new Store(':memory:');
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  const slice = await issues.snapshot();
  assert.equal(slice.issues!.length, 1);
  const issue = slice.issues![0]!;
  assert.equal(issue.number, 101);
  assert.equal(issue.state, 'open');
  assert.equal(issue.workItemState, 'Active');
  assert.deepEqual(issue.labels, ['bug']);
  assert.equal(issue.linkedPrNumber, 55);
  assert.equal(issue.url, 'https://dev.azure.com/o/p/_workitems/edit/101');
  store.close();
});

test('createIssue creates the work item as its type, tagged and assigned, in one write', async () => {
  const { api, recorded } = fakeApi({ createdWorkItemId: 314 });
  const issues = new AzureDevOpsWorkItemsIntegration({ api });

  const res = await issues.createIssue({
    title: 'Add a rate limiter',
    body: 'it keeps falling over',
    labels: ['lubbdubb-watch'],
    type: 'User Story',
    assignee: 'adam@contoso.com',
    relatedTo: null,
  });

  assert.deepEqual(res, { ok: true, ref: 'issue:314' });
  assert.deepEqual(recorded.createdWorkItems, [
    {
      type: 'User Story',
      title: 'Add a rate limiter',
      description: 'it keeps falling over',
      tags: ['lubbdubb-watch'],
      assignedTo: 'adam@contoso.com',
    },
  ]);
  assert.deepEqual(recorded.relations, [], 'nothing was named to relate it to');
});

test('a related item is linked as a second write the caller never has to remember', async () => {
  const { api, recorded } = fakeApi({ createdWorkItemId: 314 });
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  await issues.createIssue({
    title: 'CSV export 404s',
    body: 'The symptom.',
    labels: [],
    type: 'Bug',
    assignee: null,
    relatedTo: 12,
  });
  assert.deepEqual(recorded.relations, [{ id: 314, relatedId: 12 }]);
  assert.equal(recorded.createdWorkItems[0]!.description, 'The symptom.');
});

test('a parent files the item under it as a second write, and an absent one files it loose', async () => {
  const { api, recorded } = fakeApi({ createdWorkItemId: 314 });
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  const base = { body: 'x', labels: ['ld-lesson'], type: 'Task', assignee: null, relatedTo: null };
  await issues.createIssue({ ...base, title: 'A lesson', parent: 500 });
  await issues.createIssue({ ...base, title: 'A ticket' });
  assert.deepEqual(recorded.parentSets, [{ id: 314, parentId: 500 }]);
});

test('a parent that fails costs only the hierarchy: the item is still returned, and the failure recorded', async () => {
  const { api } = fakeApi({ createdWorkItemId: 314 });
  api.setWorkItemParent = async () => {
    throw new Error('TF401019: no such parent');
  };
  const recorded: string[] = [];
  const errors = { record: (e: { message: string }) => (recorded.push(e.message), e) } as never;
  const issues = new AzureDevOpsWorkItemsIntegration({ api, errors });
  const res = await issues.createIssue({
    title: 'A lesson',
    body: 'x',
    labels: [],
    type: 'Task',
    assignee: null,
    relatedTo: null,
    parent: 500,
  });
  assert.deepEqual(res, { ok: true, ref: 'issue:314' });
  assert.match(recorded.join(), /work item 314 was created but filing it under #500 failed/);
});

test('readWorkItem reads one work item’s tags, and a missing one is null', async () => {
  const { api } = fakeApi({ workItems: [workItem({ id: 500, tags: ['Tech-Debt'] })] });
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  assert.deepEqual(await issues.readWorkItem(500), { number: 500, labels: ['Tech-Debt'] });
  assert.equal(await issues.readWorkItem(501), null);
});

test('a relation that fails does not cost the item, and says which one exists', async () => {
  const { api } = fakeApi({ createdWorkItemId: 314, relateThrows: 'TF401232: work item 12 does not exist' });
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  await assert.rejects(
    () =>
      issues.createIssue({
        title: 'Bug',
        body: 'x',
        labels: [],
        type: 'Bug',
        assignee: null,
        relatedTo: 12,
      }),
    /work item 314 was created but linking it to #12 failed/,
  );
});

test('setWorkItemState transitions the work item and records a connector event', async () => {
  const { api, recorded } = fakeApi();
  const store = new Store(':memory:');
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  const res = await issues.setWorkItemState({ number: 101, state: 'In Review' });
  assert.equal(res.ok, true);
  assert.deepEqual(recorded.stateSets, [{ id: 101, state: 'In Review' }]);
  store.close();
});

test('azure closes a work item into the state the deployment named for the reason', async () => {
  const { api, recorded } = fakeApi();
  const issues = new AzureDevOpsWorkItemsIntegration({ api, completedState: 'Closed', notPlannedState: 'Removed' });
  assert.equal(issues.canCloseIssue(), true);
  assert.equal((await issues.closeIssue({ number: 101, reason: 'completed' })).ok, true);
  assert.equal((await issues.closeIssue({ number: 102, reason: 'not_planned' })).ok, true);
  assert.deepEqual(recorded.stateSets, [
    { id: 101, state: 'Closed' },
    { id: 102, state: 'Removed' },
  ]);
});

test('azure is not close-capable while no closed state is named', async () => {
  const { api } = fakeApi();
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  assert.equal(issues.canCloseIssue(), false);
  assert.equal(isIssueCloseCapable(issues), false);
});

test('a close for the reason whose state is unnamed is refused by name, never the other word', async () => {
  const { api, recorded } = fakeApi();
  const issues = new AzureDevOpsWorkItemsIntegration({ api, completedState: 'Closed' });
  assert.equal(isIssueCloseCapable(issues), true);
  await assert.rejects(
    () => issues.closeIssue({ number: 101, reason: 'not_planned' }),
    /issueNotPlannedState names no state/,
  );
  assert.deepEqual(recorded.stateSets, []);
});

test('work items snapshot passes the tag filter through to the API', async () => {
  const { api, recorded } = fakeApi({ workItems: [] });
  const store = new Store(':memory:');
  const issues = new AzureDevOpsWorkItemsIntegration({ api, workItemTag: 'agent-ready' });
  await issues.snapshot();
  assert.deepEqual(recorded.tagQueries, ['agent-ready']);
  store.close();
});

test('work items snapshot passes the assignee filter through to the API', async () => {
  const { api, recorded } = fakeApi({ workItems: [] });
  const store = new Store(':memory:');
  const issues = new AzureDevOpsWorkItemsIntegration({ api, assignedTo: 'me@acme.com' });
  await issues.snapshot();
  assert.deepEqual(recorded.assignedToQueries, ['me@acme.com']);
  store.close();
});

test('a first-read failure rejects rather than serving an empty work item list', async () => {
  const store = new Store(':memory:');
  const bad = fakeApi({ throwOn: 'listOpenWorkItems' });
  const issues = new AzureDevOpsWorkItemsIntegration({ api: bad.api });
  await assert.rejects(() => issues.snapshot());
  store.close();
});

test('parseTags: splits, trims and drops empties', () => {
  assert.deepEqual(parseTags('bug; agent-ready ;;'), ['bug', 'agent-ready']);
  assert.deepEqual(parseTags(undefined), []);
});

test('viewerAddedTags: attributes each add to the revision author', () => {
  const updates: AzWorkItemUpdate[] = [
    { revisedByUniqueName: 'me@acme.com', tagsOld: '', tagsNew: 'agent-ready' },
    { revisedByUniqueName: 'other@acme.com', tagsOld: 'agent-ready', tagsNew: 'agent-ready; extra' },
  ];
  assert.deepEqual([...viewerAddedTags(updates, 'me@acme.com')], ['agent-ready']);
});

test('viewerAddedTags: the viewer is matched case-insensitively, as a UPN is', () => {
  const updates: AzWorkItemUpdate[] = [{ revisedByUniqueName: 'Me@Acme.com', tagsOld: '', tagsNew: 'agent-ready' }];
  assert.deepEqual([...viewerAddedTags(updates, 'me@acme.com')], ['agent-ready']);
});

test('viewerAddedTags: a re-add by someone else transfers ownership away', () => {
  const updates: AzWorkItemUpdate[] = [
    { revisedByUniqueName: 'me@acme.com', tagsOld: '', tagsNew: 'agent-ready' },
    { revisedByUniqueName: 'other@acme.com', tagsOld: 'agent-ready', tagsNew: '' },
    { revisedByUniqueName: 'other@acme.com', tagsOld: '', tagsNew: 'agent-ready' },
  ];
  assert.deepEqual([...viewerAddedTags(updates, 'me@acme.com')], []);
});

test('viewerAddedTags: a revision that leaves tags untouched preserves ownership', () => {
  const updates: AzWorkItemUpdate[] = [
    { revisedByUniqueName: 'me@acme.com', tagsOld: '', tagsNew: 'agent-ready' },
    { revisedByUniqueName: 'other@acme.com' },
  ];
  assert.deepEqual([...viewerAddedTags(updates, 'me@acme.com')], ['agent-ready']);
});

test('work items snapshot resolves tag ownership only for items carrying the gate tag', async () => {
  const { api, recorded } = fakeApi({
    viewer: 'me@acme.com',
    workItems: [
      workItem({ id: 1, tags: ['agent-ready'] }),
      workItem({ id: 2, tags: ['agent-ready'] }),
      workItem({ id: 3, tags: ['bug'] }),
    ],
    updates: {
      1: [{ revisedByUniqueName: 'me@acme.com', tagsOld: '', tagsNew: 'agent-ready' }],
      2: [{ revisedByUniqueName: 'attacker@acme.com', tagsOld: '', tagsNew: 'agent-ready' }],
    },
  });
  const store = new Store(':memory:');
  const issues = new AzureDevOpsWorkItemsIntegration({ api, ownershipTag: 'agent-ready' });
  const slice = await issues.snapshot();
  const byNumber = new Map(slice.issues!.map((i) => [i.number, i]));
  assert.deepEqual(byNumber.get(1)!.labelsAddedByViewer, ['agent-ready']);
  assert.deepEqual(byNumber.get(2)!.labelsAddedByViewer, []);
  assert.equal(byNumber.get(3)!.labelsAddedByViewer, undefined);
  assert.deepEqual(recorded.updateQueries.sort(), [1, 2]);
  store.close();
});

test('work items snapshot leaves ownership untracked when the gate is off', async () => {
  const { api, recorded } = fakeApi({ workItems: [workItem({ id: 1, tags: ['agent-ready'] })] });
  const store = new Store(':memory:');
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  const slice = await issues.snapshot();
  assert.equal(slice.issues![0]!.labelsAddedByViewer, undefined);
  assert.deepEqual(recorded.updateQueries, []);
  store.close();
});

test('the plan status comment is created once on the work item, then edited in place', async () => {
  const { api, recorded } = fakeApi();
  const store = new Store(':memory:');
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  const created = await issues.upsertIssueComment({ number: 101, body: 'first', commentRef: null });
  assert.equal(created.ref, '5101');
  const edited = await issues.upsertIssueComment({ number: 101, body: 'second', commentRef: created.ref ?? null });
  assert.deepEqual(recorded.comments, [
    { id: 101, commentId: null, text: 'first' },
    { id: 101, commentId: 5101, text: 'second' },
  ]);
  assert.equal(edited.ref, '5101');
  store.close();
});

test('createPullRequest returns the new id (the REST arm adds the refs/heads prefix)', async () => {
  const { api, recorded } = fakeApi({ createdPullNumber: 88 });
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  const res = await sc.createPullRequest({
    branch: 'issue/12/cursor',
    base: 'issue/12/schema',
    title: '#12 [2/2] feat(store): cursor',
    body: 'part of #12',
  });
  assert.deepEqual(res, { ok: true, ref: '88' });
  assert.deepEqual(recorded.createdPulls, [
    { head: 'issue/12/cursor', base: 'issue/12/schema', title: '#12 [2/2] feat(store): cursor', body: 'part of #12' },
  ]);
});

test('linkWorkItem hangs the pull request off the work item, provider-side', async () => {
  const { api, recorded } = fakeApi();
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  const res = await issues.linkWorkItem({ number: 101, prNumber: 88 });
  assert.equal(res.ok, true);
  assert.deepEqual(recorded.workItemLinks, [{ id: 101, pullRequestId: 88 }]);
});

test('closePr abandons a pull request, with no remembered merge commit', async () => {
  const { api, recorded } = fakeApi();
  const sc = new AzureDevOpsSourceControlIntegration({ api });

  assert.deepEqual(await sc.closePr({ prNumber: 88 }), { ok: true, ref: 'pr:88' });
  assert.deepEqual(recorded.abandoned, [88]);
});

test('deleteBranch reaps a merged branch, and an already-absent one is still a success', async () => {
  const { api, recorded } = fakeApi({ missingBranches: ['issue/13'] });
  const sc = new AzureDevOpsSourceControlIntegration({ api });

  assert.deepEqual(await sc.deleteBranch({ branch: 'issue/12' }), { ok: true, ref: 'issue/12' });
  assert.deepEqual(await sc.deleteBranch({ branch: 'issue/13' }), {
    ok: true,
    ref: 'issue/13 (already absent)',
  });
  assert.deepEqual(recorded.deletedBranches, ['issue/12', 'issue/13']);
});

test('setPullBase is the retarget Azure never does itself when a rung merges', async () => {
  const { api, recorded } = fakeApi();
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  await sc.setPullTitle({ prNumber: 42, title: '#12 feat(store): cursor' });
  await sc.setPullBase({ prNumber: 42, base: 'main' });
  assert.deepEqual(recorded.titleSets, [{ id: 42, title: '#12 feat(store): cursor' }]);
  assert.deepEqual(recorded.baseSets, [{ id: 42, base: 'main' }]);
});

test('a PR reports its individually named reviewers, and assignPr adds one by identity id', async () => {
  const { api, recorded } = fakeApi({
    viewer: 'alice@acme.com',
    pulls: [
      pull({
        pullRequestId: 7,
        authorUniqueName: 'alice@acme.com',
        reviewers: [
          {
            id: 'id-bob',
            displayName: 'Bob Ferreira',
            uniqueName: 'bob@acme.com',
            vote: 0,
            isRequired: false,
            isContainer: false,
          },
          { id: 'id-team', uniqueName: 'vstfs:///Team', vote: 0, isRequired: true, isContainer: true },
        ],
      }),
    ],
  });
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  const pr = (await sc.snapshot()).pullRequests![0]!;
  assert.deepEqual(pr.assignees, [{ id: 'id-bob', name: 'Bob Ferreira' }]);
  await sc.assignPr({ prNumber: 7, personId: 'id-bob' });
  assert.deepEqual(recorded.reviewersAdded, [{ id: 7, reviewerId: 'id-bob' }]);
});

test('findAssignees searches the organisation, and a blank search asks nothing', async () => {
  const { api } = fakeApi({ viewer: 'me@acme.com', pulls: [] });
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  assert.deepEqual(await sc.findAssignees(' ada '), [{ id: 'guid-ada', name: 'Ada Lovelace' }]);
  assert.deepEqual(await sc.findAssignees('  '), []);
});

test('attachIssueImage uploads the bytes and holds them against the work item', async () => {
  const { api, recorded } = fakeApi();
  const issues = new AzureDevOpsWorkItemsIntegration({ api });

  const held = await issues.attachIssueImage({
    number: 101,
    fileName: 'capture-confirmation-reads-run-1.png',
    bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  });

  assert.equal(held.ok, true);
  assert.match(held.url, /_apis\/wit\/attachments\/att-1/, 'the URL a comment embeds is the tracker’s own');
  assert.deepEqual(recorded.attachments, [{ fileName: 'capture-confirmation-reads-run-1.png', bytes: 4 }]);

  // Not an optional tidy: Azure DevOps prunes attachments no work item references, so an image
  // embedded by URL alone renders today and is a broken image in the comment later.
  assert.deepEqual(recorded.attachmentLinks, [
    { id: 101, url: held.url, comment: 'capture-confirmation-reads-run-1.png' },
  ]);
});

test('a watch tag stored in the project casing reads in the configured casing, with authorship intact', async () => {
  const { api } = fakeApi({
    viewer: 'bot@acme.com',
    workItems: [workItem({ id: 7, tags: ['LubbDubb-Watch', 'Bug'] })],
    historyItems: [workItem({ id: 7, tags: ['LubbDubb-Watch', 'Bug'] })],
    updates: { 7: [{ revisedByUniqueName: 'bot@acme.com', tagsOld: '', tagsNew: 'LubbDubb-Watch; Bug' }] },
  });
  const issues = new AzureDevOpsWorkItemsIntegration({
    api,
    ownershipTag: 'lubbdubb-watch',
    harnessTags: ['lubbdubb-watch'],
  });
  const issue = (await issues.snapshot()).issues![0]!;
  assert.deepEqual(issue.labels, ['lubbdubb-watch', 'Bug']);
  assert.deepEqual(issue.labelsAddedByViewer, ['lubbdubb-watch', 'Bug']);
  const history = await issues.listTicketHistory('2026-01-01T00:00:00Z');
  assert.deepEqual(history[0]!.labels, ['lubbdubb-watch', 'Bug']);
});

test('harness tags are re-cased on read without an owner filter; other tags are untouched', async () => {
  const { api } = fakeApi({ workItems: [workItem({ tags: ['LUBBDUBB-WATCH', 'Needs-Review'] })] });
  const issues = new AzureDevOpsWorkItemsIntegration({ api, harnessTags: ['lubbdubb-watch'] });
  const issue = (await issues.snapshot()).issues![0]!;
  assert.deepEqual(issue.labels, ['lubbdubb-watch', 'Needs-Review']);
  assert.equal(issue.labelsAddedByViewer, undefined);
});

test('viewerAddedTags: a revision that only re-cases a tag keeps its authorship', () => {
  const updates: AzWorkItemUpdate[] = [
    { revisedByUniqueName: 'me@acme.com', tagsOld: '', tagsNew: 'lubbdubb-watch' },
    { revisedByUniqueName: 'other@acme.com', tagsOld: 'lubbdubb-watch', tagsNew: 'LubbDubb-Watch' },
  ];
  assert.deepEqual([...viewerAddedTags(updates, 'me@acme.com')], ['LubbDubb-Watch']);
});

test('an app error key on a filed item is a tag, the one place Azure DevOps searches exactly', async () => {
  const { api, recorded } = fakeApi({ createdWorkItemId: 314 });
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  await issues.createIssue({
    title: 'live: Orders.Submit threw',
    body: 'frames only',
    labels: ['lubbdubb-watch'],
    type: 'Bug',
    assignee: null,
    relatedTo: null,
    searchKey: 'err:shop:3f9a1c2b',
  });
  assert.deepEqual(recorded.createdWorkItems[0]!.tags, ['lubbdubb-watch', 'err:shop:3f9a1c2b']);
  assert.equal(recorded.createdWorkItems[0]!.description, 'frames only', 'the body carries no key line');
});

test('a key search is one WIQL query per batch, open and closed alike, matched to its tag whatever the case', async () => {
  const keys = Array.from({ length: 51 }, (_, i) => `err:shop:${String(i).padStart(8, '0')}`);
  const { api, recorded } = fakeApi({
    taggedWorkItems: [
      workItem({ id: 7, state: 'Active', tags: ['Err:Shop:00000000'] }),
      workItem({ id: 9, state: 'Closed', tags: ['err:shop:00000050'], closedAt: '2026-10-01T00:00:00Z' }),
    ],
  });
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  const found = await issues.findIssuesByKeys(keys);
  assert.equal(recorded.tagSearches.length, 2, 'fifty keys to a query');
  assert.deepEqual(found.get(keys[0]!), [{ ref: 'issue:7', state: 'open', closedAt: null }]);
  assert.deepEqual(found.get(keys[50]!), [{ ref: 'issue:9', state: 'closed', closedAt: '2026-10-01T00:00:00Z' }]);
  assert.deepEqual(found.get(keys[1]!), []);
});

test('a key search that fails rejects rather than answering nothing found', async () => {
  const { api } = fakeApi({ throwOn: 'queryWorkItemsByTags' });
  const issues = new AzureDevOpsWorkItemsIntegration({ api });
  await assert.rejects(() => issues.findIssuesByKeys(['err:shop:3f9a1c2b']), /TF400898/);
});

test('reopening a work item moves it to the first pickup state, and without one it cannot', async () => {
  const { api, recorded } = fakeApi();
  const unset = new AzureDevOpsWorkItemsIntegration({ api });
  assert.equal(unset.canReopenIssue(), false);
  await assert.rejects(() => unset.reopenIssue(9), /issuePickupStates/);
  assert.equal(
    new AzureDevOpsWorkItemsIntegration({ api, reopenState: '  ' }).canReopenIssue(),
    false,
    'blank is none',
  );
  const named = new AzureDevOpsWorkItemsIntegration({ api, reopenState: 'Active' });
  assert.equal(named.canReopenIssue(), true);
  await named.reopenIssue(9);
  assert.deepEqual(recorded.stateSets.at(-1), { id: 9, state: 'Active' });
});

test('the tag query names every key and spans open and closed items', () => {
  const wiql = buildTagsQuery(['err:shop:1', "err:o'brien:2"]);
  assert.match(wiql, /\[System\.Tags\] CONTAINS 'err:shop:1' OR \[System\.Tags\] CONTAINS 'err:o''brien:2'/);
  assert.doesNotMatch(wiql, /System\.State/);
});

test('postPrReply edits the earlier comment in place when it carries edits', async () => {
  const { api, recorded } = fakeApi();
  const sc = new AzureDevOpsSourceControlIntegration({ api });
  const res = await sc.postPrReply({ prNumber: 7, commentId: '300', body: 'corrected', edits: '4' });
  assert.equal(res.ok, true);
  assert.equal(res.commentRef, '4');
  assert.deepEqual(recorded.threadCommentEdits, [{ prId: 7, threadId: 300, commentId: 4, content: 'corrected' }]);
  assert.equal(recorded.threadReplies.length, 0);
});

test('a comment for a slot with a field writes the field, unsigned, and never comments', async () => {
  const { api, recorded } = fakeApi();
  const written: Array<{ id: number; field: string; value: string | null }> = [];
  api.setWorkItemField = async (id, field, value) => {
    written.push({ id, field, value });
  };
  const issues = new AzureDevOpsWorkItemsIntegration({ api, fields: new Map([['plan', 'Custom.Plan']]) });
  const connector = new CompositeConnector([issues]);
  const res = await connector.upsertIssueComment({ number: 101, body: '**the plan**', commentRef: null, slot: 'plan' });
  assert.deepEqual(res, { ok: true, ref: 'field:Custom.Plan' });
  assert.equal(written.length, 1);
  assert.equal(written[0]!.field, 'Custom.Plan');
  assert.match(written[0]!.value ?? '', /<strong>the plan<\/strong>/);
  assert.doesNotMatch(written[0]!.value ?? '', /lubbdubb:signoff/);
  assert.deepEqual(recorded.comments, []);
});

test('a slot with no field, or no slot at all, stays a comment', async () => {
  const { api, recorded } = fakeApi();
  api.setWorkItemField = async () => assert.fail('no field is configured for this slot');
  const issues = new AzureDevOpsWorkItemsIntegration({ api, fields: new Map([['plan', 'Custom.Plan']]) });
  await issues.upsertIssueComment({ number: 101, body: 'reached', commentRef: null, slot: 'arrival' });
  await issues.upsertIssueComment({ number: 101, body: 'plain', commentRef: null });
  assert.deepEqual(
    recorded.comments.map((c) => c.text),
    ['reached', 'plain'],
  );
});

test('a field the tracker refuses falls back to a signed comment and is recorded', async () => {
  const { api, recorded } = fakeApi();
  api.setWorkItemField = async () => {
    throw new Error('TF51535: Cannot find field Custom.Plan.');
  };
  const store = new Store(':memory:');
  const errors: string[] = [];
  const issues = new AzureDevOpsWorkItemsIntegration({
    api,
    fields: new Map([['plan', 'Custom.Plan']]),
    errors: new ErrorLog(store, (e) => errors.push(e.message)),
  });
  const res = await issues.upsertIssueComment({
    number: 101,
    body: '<p>plan</p>',
    commentRef: 'field:Custom.Plan',
    slot: 'plan',
  });
  assert.equal(res.ref, '5101');
  assert.equal(recorded.comments.length, 1);
  assert.match(recorded.comments[0]!.text, /lubbdubb:signoff/);
  assert.match(errors[0]!, /Custom\.Plan/);
  store.close();
});

test('a value slot writes its field: Markdown slots as HTML, plain slots as given, null clears', async () => {
  const { api } = fakeApi();
  const written: Array<{ field: string; value: string | null }> = [];
  api.setWorkItemField = async (_id, field, value) => {
    written.push({ field, value });
  };
  const issues = new AzureDevOpsWorkItemsIntegration({
    api,
    fields: new Map([
      ['proofPlan', 'Custom.ProofPlan'],
      ['watchStatus', 'Custom.WatchStatus'],
      ['nextReading', 'Custom.NextReading'],
    ]),
  });
  const connector = new CompositeConnector([issues]);
  assert.equal(connector.canSetIssueSlot('proofPlan'), true);
  assert.equal(connector.canSetIssueSlot('planStatus'), false);
  await connector.setIssueSlot({ number: 7, slot: 'proofPlan', value: '**Version 1**' });
  await connector.setIssueSlot({ number: 7, slot: 'watchStatus', value: 'Watching' });
  await connector.setIssueSlot({ number: 7, slot: 'nextReading', value: null });
  assert.match(written[0]!.value ?? '', /<strong>Version 1<\/strong>/);
  assert.deepEqual(written.slice(1), [
    { field: 'Custom.WatchStatus', value: 'Watching' },
    { field: 'Custom.NextReading', value: null },
  ]);
});
