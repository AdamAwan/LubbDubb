import { computeApproved, namedReviewers, standingApprovals, viewerApproved, viewerAssignment } from './reviewers.js';
import { sameIdentity } from '../../pr/prOwnership.js';
import type { ErrorRecorder } from '../../errorLog.js';
import type {
  BranchDeleteInput,
  CiCheckRequeueInput,
  MergeMethod,
  PrBaseInput,
  PrAssignInput,
  PrBodyInput,
  PrCloseInput,
  PrCreateInput,
  PrLabelInput,
  PrMergeInput,
  PrReplyInput,
  PrThreadResolveInput,
  PrTitleInput,
  SendResult,
} from '../../sink/actionSink.js';
import type { CiCheck, CiStatus, MergeableState, PrPerson, PrReviewThread, PullRequest } from '../../types.js';
import { ourReplyRefs, replyKey, threadComments, threadState, type SentPrReplies } from '../../pr/prThreads.js';
import { EVIDENCE_LOG_TAIL_LINES, type CiEvidenceTarget, type CiFailureEvidence } from '../../ci/ciEvidence.js';
import { azAuthorName, claimAzureBotPr, listAzureBotPulls, readAzureBotPrDetail } from './botPulls.js';
import { listAzureLessonPulls } from './lessonPulls.js';
import { stripLogTimestamp, taskIssueLine } from '../ciLogLines.js';
import type {
  BotPrClaimable,
  BotPrDetailReadable,
  BotPrReadable,
  BranchDeleteCapable,
  WorldCapability,
  CiCheckRequeueCapable,
  CiEvidenceCapable,
  Integration,
  PrBaseCapable,
  PrAssignCapable,
  PrCloseCapable,
  PrCreateCapable,
  PrLabelCapable,
  PrMergeCapable,
  PrReplyCapable,
  PrThreadResolveCapable,
  PrTitleCapable,
  PrBodyCapable,
  RefResolvable,
  WorldSlice,
} from '../integration.js';
import { watchedBots, type WatchedBotOpts } from '../watchedBots.js';
import { isAzBot, scopeToViewer } from './viewerScope.js';
import { closedReadSince, type ClosedPrSweep } from '../closedWindow.js';
import type { AzClosedPull, AzPolicyEvaluation, AzPull, AzThread, AzureDevOpsApi } from './azureDevOpsApi.js';
import { azureRefUrl } from './refUrl.js';
import { policyCheckMode, policyKindOf, type PolicyCheckModes } from './policyKinds.js';
import { HydrationCache } from '../hydrationCache.js';
import { hydrationMaxAgeMs, prReadRef, type ReadPlan } from '../../world/readPlan.js';

// → docs/spec/15-integrations.md

interface AzureSourceControlOpts extends WatchedBotOpts {
  api: AzureDevOpsApi;
  errors?: ErrorRecorder;
  organization?: string;
  project?: string;
  repository?: string;
  prAuthor?: string;
  policyChecks?: PolicyCheckModes;
  closedPrWindowMs?: number;
  closedPrCatchUpMs?: number;
  closedSweep?: ClosedPrSweep;
  now?: () => number;
  sentReplies?: SentPrReplies;
}

export class AzureDevOpsSourceControlIntegration
  implements
    Integration,
    PrReplyCapable,
    PrThreadResolveCapable,
    PrMergeCapable,
    PrCloseCapable,
    PrLabelCapable,
    PrCreateCapable,
    PrTitleCapable,
    PrBodyCapable,
    PrBaseCapable,
    PrAssignCapable,
    BranchDeleteCapable,
    CiEvidenceCapable,
    CiCheckRequeueCapable,
    RefResolvable,
    BotPrReadable,
    BotPrClaimable,
    BotPrDetailReadable
{
  readonly id = 'sourceControl:azure';
  readonly capability: WorldCapability = 'sourceControl';

  private lastGood: PullRequest[] | null = null;
  private lastGoodClosed: PullRequest[] | null = null;
  private readonly botLabels = new Map<number, string[]>();
  private mergeCommits = new Map<number, string>();
  private readonly policyReadings = new HydrationCache<{ token: string; evals: AzPolicyEvaluation[] }>();
  private readonly bodyReadings = new HydrationCache<{ listed: string; body: string }>();

  constructor(private readonly opts: AzureSourceControlOpts) {}

  resolveRefUrl(ref: string): string | null {
    const { organization, project, repository } = this.opts;
    return organization && project && repository ? azureRefUrl(organization, project, repository, ref) : null;
  }

  async snapshot(plan?: ReadPlan): Promise<WorldSlice> {
    try {
      const { api } = this.opts;
      const bots = watchedBots(this.opts);
      const viewer = await api.viewerUniqueName();
      const [active, closedPullRequests] = await Promise.all([
        api.listActivePullRequests(),
        this.recentlyClosed(viewer),
      ]);
      const { pulls, labelsRead } = await scopeToViewer(active, { ...this.opts, bots, knownLabels: this.botLabels });

      const pullRequests = await Promise.all(
        pulls.map(async (p): Promise<PullRequest> => {
          const [threads, labels, body] = await Promise.all([
            api.listPullThreads(p.pullRequestId),
            labelsRead.get(p.pullRequestId) ?? api.listPullLabels(p.pullRequestId),
            this.pullBody(p, hydrationMaxAgeMs(plan, prReadRef(p.pullRequestId))),
          ]);
          const policyEvals = await this.policyEvaluations(
            p,
            threads,
            hydrationMaxAgeMs(plan, prReadRef(p.pullRequestId)),
          );
          this.mergeCommits.set(p.pullRequestId, p.lastMergeSourceCommit);
          const reviewThreads = buildReviewThreads(threads, ourReplyRefs(this.opts.sentReplies, p.pullRequestId));
          const pr: PullRequest = {
            id: `pr_${p.pullRequestId}`,
            number: p.pullRequestId,
            title: p.title,
            branch: p.branch,
            baseBranch: p.baseBranch,
            ...(p.lastMergeSourceCommit ? { headSha: p.lastMergeSourceCommit } : {}),
            ciStatus: aggregatePolicyCiStatus(policyEvals),
            ciChecks: listPolicyCiChecks(policyEvals, this.opts.policyChecks),
            ciChecksWithheld: policyCiDetailWithheld(policyEvals, this.opts.policyChecks),
            unresolvedComments: threadComments(reviewThreads),
            reviewThreads,
            approved: computeApproved(p.reviewers.map((r) => r.vote)),
            approvals: standingApprovals(p.reviewers),
            mergeableState: normalizeMergeState(p.mergeStatus, p.isDraft),
            merged: false,
            state: 'open',
            labels,
            url: p.url,
          };
          if (body !== undefined) pr.body = body;
          const author = azAuthorName(p);
          if (author !== '') pr.author = author;
          if (viewer !== '' && p.authorUniqueName !== '') pr.viewerAuthored = sameIdentity(p.authorUniqueName, viewer);
          if (isAzBot(p, bots)) pr.botAuthored = true;
          const assignment = viewerAssignment(p.reviewers, viewer);
          if (assignment !== undefined) pr.viewerAssignment = assignment;
          if (viewerApproved(p.reviewers, viewer)) pr.viewerApproved = true;
          pr.assignees = namedReviewers(p.reviewers);
          const mergeable = mergeableFromStatus(p.mergeStatus);
          if (mergeable !== undefined) pr.mergeable = mergeable;
          return pr;
        }),
      );

      this.policyReadings.retain(pulls.map((p) => p.pullRequestId));
      this.bodyReadings.retain(pulls.map((p) => p.pullRequestId));
      this.lastGood = pullRequests;
      this.lastGoodClosed = closedPullRequests;
      return { pullRequests, closedPullRequests };
    } catch (err) {
      this.opts.errors?.record({
        source: 'provider',
        message: `${this.id} snapshot failed: ${(err as Error).message}`,
      });
      if (this.lastGood === null) throw err;
      return { pullRequests: this.lastGood!, closedPullRequests: this.lastGoodClosed!, stale: true };
    }
  }

  listBotPullRequests = (authors: readonly RegExp[]) =>
    listAzureBotPulls(this.opts.api, authors, aggregatePolicyCiStatus);
  claimBotPr = (prNumber: number, on?: boolean) => claimAzureBotPr(this.opts.api, prNumber, on);
  readBotPrDetail = (prNumber: number) => readAzureBotPrDetail(this.opts.api, prNumber, this.opts.errors);
  listLessonPullRequests = (since: string) => listAzureLessonPulls(this.opts.api, since);

  private async pullBody(p: AzPull, maxAgeMs: number): Promise<string | undefined> {
    if (p.description === undefined) return undefined;
    if (p.description === '') return '';
    const hit = this.bodyReadings.get(p.pullRequestId, maxAgeMs);
    if (hit !== undefined && hit.listed === p.description) return hit.body;
    try {
      const body = await this.opts.api.getPullBody(p.pullRequestId);
      this.bodyReadings.set(p.pullRequestId, { listed: p.description, body });
      return body;
    } catch (err) {
      this.opts.errors?.record({
        source: 'provider',
        message: `${this.id} could not read the body of PR !${p.pullRequestId}: ${(err as Error).message}`,
      });
      return undefined;
    }
  }

  private async policyEvaluations(p: AzPull, threads: AzThread[], maxAgeMs: number): Promise<AzPolicyEvaluation[]> {
    const token = policyReuseToken(p, threads);
    const hit = this.policyReadings.get(p.pullRequestId, maxAgeMs);
    if (hit !== undefined && hit.token === token && policyEvalsSettled(hit.evals)) return hit.evals;
    const evals = await this.opts.api.listPolicyEvaluations(p.pullRequestId);
    this.policyReadings.set(p.pullRequestId, { token, evals });
    return evals;
  }

  private async recentlyClosed(viewer: string): Promise<PullRequest[]> {
    const { api, prAuthor, closedPrWindowMs, closedSweep } = this.opts;
    if (!closedPrWindowMs || closedPrWindowMs <= 0) return [];
    const now = (this.opts.now ?? Date.now)();
    const since = closedReadSince(
      now,
      closedPrWindowMs,
      closedSweep?.readClosedSweep() ?? null,
      this.opts.closedPrCatchUpMs ?? 0,
    );
    const closed = await api.listRecentlyClosedPullRequests(since);
    closedSweep?.recordClosedSweep(new Date(now).toISOString());
    return closed
      .filter((p) => !prAuthor || sameIdentity(p.authorUniqueName, prAuthor))
      .map((p) => {
        const pr = mapClosedPull(p);
        if (viewer !== '' && p.authorUniqueName !== '') pr.viewerAuthored = sameIdentity(p.authorUniqueName, viewer);
        return pr;
      });
  }

  async postPrReply(input: PrReplyInput): Promise<SendResult> {
    const { api } = this.opts;
    const thread = input.commentId === null ? null : Number(input.commentId);
    const ref =
      thread === null
        ? await api.createThread(input.prNumber, input.body)
        : input.edits !== undefined
          ? await api.updateThreadComment(input.prNumber, thread, Number(input.edits), input.body)
          : await api.createThreadReply(input.prNumber, thread, 1, input.body);
    const threadRef = input.commentId ?? (ref.threadId === undefined ? undefined : String(ref.threadId));
    const commentRef = ref.id === undefined ? {} : { commentRef: String(ref.id) };
    return { ok: true, ref: ref.url, ...commentRef, ...(threadRef === undefined ? {} : { threadRef }) };
  }

  async resolvePrThread(input: PrThreadResolveInput): Promise<SendResult> {
    await this.opts.api.setThreadStatus(input.prNumber, Number(input.commentId), 'fixed');
    return { ok: true, ref: input.commentId };
  }

  async mergePr(input: PrMergeInput): Promise<SendResult> {
    if ((await this.opts.api.getPullStatus(input.prNumber)) === 'completed') return { ok: true, alreadyMerged: true };
    const commit = this.mergeCommits.get(input.prNumber);
    if (!commit) throw new Error(`no known merge commit for PR ${input.prNumber}; snapshot it before merging`);
    const result = await this.opts.api.completePullRequest(input.prNumber, commit, input.method);
    const ok = result.status === 'completed' || result.status === 'queued';
    return { ok, ref: result.status };
  }

  async closePr(input: PrCloseInput): Promise<SendResult> {
    await this.opts.api.abandonPullRequest(input.prNumber);
    return { ok: true, ref: `pr:${input.prNumber}` };
  }

  async setPrLabel(input: PrLabelInput): Promise<SendResult> {
    await this.opts.api.setPullLabel(input.prNumber, input.label, input.present);
    return { ok: true };
  }

  async createPullRequest(input: PrCreateInput): Promise<SendResult> {
    const { pullRequestId } = await this.opts.api.createPull({
      head: input.branch,
      base: input.base,
      title: input.title,
      body: input.body,
    });
    return { ok: true, ref: String(pullRequestId) };
  }

  async setPullTitle(input: PrTitleInput): Promise<SendResult> {
    await this.opts.api.setPullTitle(input.prNumber, input.title);
    return { ok: true };
  }

  async deleteBranch(input: BranchDeleteInput): Promise<SendResult> {
    const deleted = await this.opts.api.deleteBranch(input.branch);
    return { ok: true, ref: deleted ? input.branch : `${input.branch} (already absent)` };
  }

  async setPullBody(input: PrBodyInput): Promise<SendResult> {
    await this.opts.api.setPullBody(input.prNumber, input.body);
    // The listed prefix may not move with the push, and a cached old body reads as an edit.
    this.bodyReadings.delete(input.prNumber);
    return { ok: true };
  }

  async setPullBase(input: PrBaseInput): Promise<SendResult> {
    await this.opts.api.setPullBase(input.prNumber, input.base);
    return { ok: true };
  }

  async assignPr(input: PrAssignInput): Promise<SendResult> {
    await this.opts.api.addPullReviewer(input.prNumber, input.personId);
    return { ok: true, ref: input.personId };
  }

  async findAssignees(query: string): Promise<PrPerson[]> {
    const wanted = query.trim();
    return wanted === '' ? [] : this.opts.api.searchIdentities(wanted);
  }

  async requeueCiCheck(input: CiCheckRequeueInput): Promise<SendResult> {
    const res = await this.opts.api.requeuePolicyEvaluation(input.requeueRef);
    if (res.isExpired === true) return { ok: false };
    return { ok: true, ref: `${input.check} (${res.status ?? 'queued'})` };
  }

  async readCiFailureEvidence(prNumber: number, checks: CiEvidenceTarget[]): Promise<CiFailureEvidence[]> {
    const found: CiFailureEvidence[] = [];
    for (const check of checks) {
      const buildId = Number(check.evidenceRef);
      if (!Number.isInteger(buildId) || buildId <= 0) continue;
      try {
        const timeline = await this.opts.api.getBuildTimeline(buildId);
        const failedTasks = timeline.filter((r) => r.type.toLowerCase() === 'task' && r.result === 'failed');
        const errors = failedTasks.flatMap((r) =>
          r.issues.filter((i) => i.type.toLowerCase() === 'error').map((i) => taskIssueLine(r, i.message)),
        );
        if (errors.length > 0) {
          found.push({ check: check.name, kind: 'errors', lines: errors });
          continue;
        }
        const withLog = failedTasks.find((r) => r.logId !== null);
        if (!withLog?.logId) continue;
        const all = (await this.opts.api.getBuildLog(buildId, withLog.logId)).filter((l) => l.trim() !== '');
        const tail = all.slice(-EVIDENCE_LOG_TAIL_LINES);
        if (tail.length === 0) continue;
        found.push({
          check: check.name,
          kind: 'log',
          lines: tail.map(stripLogTimestamp),
          ...(all.length > tail.length ? { droppedBefore: all.length - tail.length } : {}),
        });
      } catch (err) {
        this.opts.errors?.record({
          source: 'provider',
          message: `${this.id} could not read CI evidence for "${check.name}" on PR #${prNumber}: ${(err as Error).message}`,
          detail:
            'The CI-fix agent was dispatched without the failing output; it will reproduce the failure instead. ' +
            'A 403 here usually means the token lacks Build (read) scope.',
        });
      }
    }
    return found;
  }
}

export function mapClosedPull(p: AzClosedPull): PullRequest {
  const author = azAuthorName(p);
  return {
    id: `pr_${p.pullRequestId}`,
    number: p.pullRequestId,
    title: p.title,
    branch: p.branch,
    baseBranch: p.baseBranch,
    ciStatus: 'unknown',
    unresolvedComments: [],
    state: p.merged ? 'merged' : 'closed',
    merged: p.merged,
    closedAt: p.closedAt,
    ...(author === '' ? {} : { author }),
    ...(p.mergeCommitSha === null ? {} : { mergeCommitSha: p.mergeCommitSha }),
    ...(p.reviewers === undefined ? {} : { assignees: namedReviewers(p.reviewers) }),
    url: p.url,
  };
}

export function stripRef(ref: string): string {
  return ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref;
}

export function normalizeMergeState(mergeStatus: string, isDraft: boolean): MergeableState {
  if (isDraft) return 'blocked';
  switch (mergeStatus) {
    case 'conflicts':
      return 'dirty';
    case 'succeeded':
      return 'clean';
    case 'rejectedByPolicy':
      return 'blocked';
    default:
      return 'unknown';
  }
}

export function mergeableFromStatus(mergeStatus: string): boolean | undefined {
  if (mergeStatus === 'succeeded') return true;
  if (mergeStatus === 'conflicts') return false;
  return undefined;
}

function policyReuseToken(p: AzPull, threads: AzThread[]): string {
  const reviewers = p.reviewers.map((r) => `${r.uniqueName}:${r.vote}:${r.isRequired}`).sort();
  const threadFingerprint = threads.map((t) => `${t.id}:${t.status ?? ''}:${t.comments.length}`).sort();
  return JSON.stringify([p.lastMergeSourceCommit, p.mergeStatus, p.isDraft, reviewers, threadFingerprint]);
}

export function policyEvalsSettled(evals: AzPolicyEvaluation[]): boolean {
  for (const e of evals) {
    if (!e.isEnabled) continue;
    const kind = policyKindOf(e.typeId);
    if (kind !== 'build' && kind !== 'status') continue;
    if (e.isExpired === true) return false;
    if (e.status !== 'approved' && e.status !== 'rejected' && e.status !== 'broken' && e.status !== 'notApplicable') {
      return false;
    }
  }
  return true;
}

export function aggregatePolicyCiStatus(evals: AzPolicyEvaluation[]): CiStatus {
  let failing = false;
  let pending = false;
  let passing = false;

  for (const e of evals) {
    const kind = policyKindOf(e.typeId);
    if (!e.isEnabled || !e.isBlocking || (kind !== 'build' && kind !== 'status')) continue;
    switch (e.status) {
      case 'rejected':
      case 'broken':
        failing = true;
        break;
      case 'queued':
      case 'running':
        pending = true;
        break;
      case 'approved':
        passing = true;
        break;
    }
  }

  if (failing) return 'failing';
  if (pending) return 'pending';
  if (passing) return 'passing';
  return 'unknown';
}

function policyCiDetailWithheld(evals: AzPolicyEvaluation[], modes?: PolicyCheckModes): boolean {
  let dropped = false;
  for (const e of evals) {
    if (!e.isEnabled) continue;
    if (!checkStatusOf(e.status)) continue;
    if (policyCheckMode(policyKindOf(e.typeId), modes) === 'off') dropped = true;
    else return false;
  }
  return dropped;
}

export function listPolicyCiChecks(evals: AzPolicyEvaluation[], modes?: PolicyCheckModes): CiCheck[] {
  const checks: CiCheck[] = [];
  for (const e of evals) {
    if (!e.isEnabled) continue;
    const mode = policyCheckMode(policyKindOf(e.typeId), modes);
    if (mode === 'off') continue;
    const status = checkStatusOf(e.status);
    if (!status) continue;
    const check: CiCheck = { name: e.displayName, status, blocking: e.isBlocking };
    if (status === 'failing' && e.buildId !== undefined) check.evidenceRef = String(e.buildId);
    if (e.displayAliases && e.displayAliases.length > 0) check.aliases = [...e.displayAliases];
    if (mode === 'advisory') check.advisory = true;
    if (status === 'pending' && e.isExpired) {
      check.expired = true;
      if (e.evaluationId) check.requeueRef = e.evaluationId;
    }
    checks.push(check);
  }
  return checks;
}

function checkStatusOf(status: string | null): CiCheck['status'] | null {
  if (status === 'rejected' || status === 'broken') return 'failing';
  if (status === 'queued' || status === 'running') return 'pending';
  if (status === 'approved') return 'passing';
  return null;
}

export function buildReviewThreads(threads: AzThread[], ourReplies: ReadonlySet<string> = new Set()): PrReviewThread[] {
  const RESOLVED: ReadonlySet<string> = new Set(['fixed', 'closed', 'wontFix', 'byDesign']);
  const out: PrReviewThread[] = [];
  for (const thread of threads) {
    const comments = thread.comments.filter((c) => c.commentType !== 'system');
    const root = comments[0];
    if (!root) continue;
    const replies = comments.slice(1);
    const lastReply = replies.length > 0 ? replies[replies.length - 1]! : null;
    const threadId = String(thread.id);
    const built: PrReviewThread = {
      id: threadId,
      author: root.authorUniqueName,
      body: root.content,
      state: threadState({
        resolved: thread.status !== null && RESOLVED.has(thread.status),
        answered: lastReply !== null && ourReplies.has(replyKey(threadId, String(lastReply.id))),
      }),
      replies: replies.map((c) => ({
        id: String(c.id),
        author: c.authorUniqueName,
        body: c.content,
        ours: ourReplies.has(replyKey(threadId, String(c.id))),
      })),
    };
    if (thread.filePath !== undefined && thread.filePath !== null) built.path = thread.filePath.replace(/^\//, '');
    if (thread.line !== undefined && thread.line !== null) built.line = thread.line;
    if (thread.properties !== undefined && thread.properties !== null && Object.keys(thread.properties).length > 0) {
      built.properties = thread.properties;
    }
    out.push(built);
  }
  return out;
}

export function mergeStrategyFor(method: MergeMethod): string {
  switch (method) {
    case 'squash':
      return 'squash';
    case 'rebase':
      return 'rebase';
    default:
      return 'noFastForward';
  }
}
