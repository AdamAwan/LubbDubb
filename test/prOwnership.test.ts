import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Config } from '../src/config/config.js';
import { loadConfig } from './support/config.js';
import { buildSystem } from '../src/system/system.js';
import { FakePtyBackend } from '../src/pty/fakeBackend.js';
import { isHarnessBranch, isOurPr, isSomeoneElsesPr } from '../src/pr/prOwnership.js';
import { prsToSeedWatch } from '../src/pr/prWatch.js';
import { prAttentionStatus, type PrAttentionContext } from '../src/pr/prAttention.js';
import { DEFAULT_COOLDOWN } from '../src/dispatcher/dispatchCooldown.js';
import { renamablePrs } from '../src/pr/prRename.js';
import type { PullRequest } from '../src/types.js';
import { gitRepo } from './support/gitRepo.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { GitHubSourceControlIntegration } from '../src/integrations/github/sourceControl.js';
import type { GitHubApi, GhPullSummary } from '../src/integrations/github/githubApi.js';
import type { AzPull, AzureDevOpsApi } from '../src/integrations/azure/azureDevOpsApi.js';
import { scopeToViewer } from '../src/integrations/azure/viewerScope.js';
import { watchedBots } from '../src/integrations/watchedBots.js';

const pr = (over: Partial<PullRequest> = {}): PullRequest => ({
  id: 'p',
  number: 1,
  title: 'X',
  branch: 'feat',
  ciStatus: 'passing',
  unresolvedComments: [],
  ...over,
});

function ctx(over: Partial<PrAttentionContext> = {}): PrAttentionContext {
  return {
    openPrs: [],
    defaultBranch: 'main',
    watchLabel: '',
    tasks: [],
    proposals: [],
    recentDecisions: [],
    cooldown: DEFAULT_COOLDOWN,
    ci: { checks: [] },
    now: '2026-07-26T12:00:00.000Z',
    ...over,
  };
}

function build(overrides: Partial<Config> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-'));
  const config = loadConfig({
    selfUpdate: { enabled: false } as never,
    auth: { enabled: false } as never,
    dbPath: ':memory:',
    agentMode: 'raw',
    deskRoot: join(dir, 'desk'),
    worktreeRoot: join(dir, 'wt'),
    repoRoot: gitRepo(),
    heartbeatIntervalMs: 999_999,
    maxConcurrentAgents: 3,
    ...overrides,
  });
  return buildSystem(config, { backend: new FakePtyBackend() });
}

test('isOurPr: the provider’s answer outranks the filter and the branch shape', () => {
  assert.equal(isOurPr(pr({ viewerAuthored: false }), true), false);
  assert.equal(isOurPr(pr({ branch: 'issue/12', viewerAuthored: false }), true), false, 'even on a dispatch branch');
  assert.equal(isOurPr(pr({ viewerAuthored: true }), false), true);

  assert.equal(isOurPr(pr({}), true), true);
  assert.equal(isOurPr(pr({}), false), false);
  assert.equal(isOurPr(pr({ branch: 'issue/12' }), false), true);
  assert.equal(isHarnessBranch('job/abc'), true);
});

test('isSomeoneElsesPr: only a positive answer hides a pull request', () => {
  assert.equal(isSomeoneElsesPr(pr({ viewerAuthored: false })), true);
  assert.equal(isSomeoneElsesPr(pr({ viewerAuthored: true })), false);
  assert.equal(isSomeoneElsesPr(pr({})), false);
  assert.equal(
    isSomeoneElsesPr(pr({ viewerAuthored: false, botAuthored: true })),
    false,
    'a bot’s is worked once watched',
  );
});

test('a colleague’s pull request is neither renamed nor seeded for watching', () => {
  const theirs = pr({ number: 5, branch: 'issue/12', title: 'wip', viewerAuthored: false });
  assert.deepEqual(
    renamablePrs([theirs], {
      prAuthorConfigured: true,
      template: '{number}: {title}',
      issues: [{ id: 'i12', number: 12, title: 'Widget', body: '', state: 'open', labels: [], linkedPrNumber: 5 }],
    }),
    [],
  );
  assert.deepEqual(
    prsToSeedWatch([theirs], {
      watchLabel: 'lubbdubb-watch',
      legacyIgnoreLabel: 'lubbdubb-ignore',
      seeded: new Set<number>(),
    }),
    [],
  );
});

test('a colleague’s pull request reads as elsewhere, and as yours once they assign it', () => {
  const watched = ctx({ watchLabel: '' });
  const theirs = prAttentionStatus(pr({ viewerAuthored: false, author: 'priya' }), watched);
  assert.equal(theirs.status, 'elsewhere');
  assert.match(theirs.reasons[0]!, /priya opened this/);
  assert.equal(theirs.assignedToYou, undefined);

  const asked = prAttentionStatus(
    pr({ viewerAuthored: false, author: 'priya', viewerAssignment: 'reviewer-required' }),
    watched,
  );
  assert.equal(asked.status, 'you', 'a review they asked you for is still your court');
  assert.equal(asked.assignedToYou, 'reviewer-required');
});

test('no rule fires on a watched pull request somebody else opened', async () => {
  const system = build();
  system.connector.inject({
    kind: 'new_pr',
    number: 42,
    title: 'Their change',
    branch: 'feat',
    labels: ['lubbdubb-watch'],
    author: 'priya',
    viewerAuthored: false,
  });
  system.connector.inject({ kind: 'ci_failed', prNumber: 42 });
  system.connector.inject({ kind: 'pr_comment', prNumber: 42, author: 'priya', body: 'please rename this' });
  await system.harness.runCycle('manual');

  const origins = system.store.tasks.listTasks().map((t) => t.originRef);
  assert.equal(
    origins.some((o) => o?.startsWith('pr:42')),
    false,
    'neither the CI fix nor the review-comment reply is dispatched for a colleague’s PR',
  );

  const world = await system.connector.getState();
  assert.ok(
    world.pullRequests.some((p) => p.number === 42),
    'the pull request is hidden from dispatch, not from the world',
  );
  system.store.close();
});

test('the same pull request is worked once it is the harness’s own', async () => {
  const system = build();
  system.connector.inject({
    kind: 'new_pr',
    number: 42,
    title: 'Our change',
    branch: 'feat',
    labels: ['lubbdubb-watch'],
    viewerAuthored: true,
  });
  system.connector.inject({ kind: 'ci_failed', prNumber: 42 });
  await system.harness.runCycle('manual');

  assert.equal(
    system.store.tasks.listTasks().some((t) => t.originRef === 'pr:42:ci'),
    true,
  );
  system.store.close();
});

test('a watched bot pull request is worked as the fleet’s own', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-'));
  const config = loadConfig({
    selfUpdate: { enabled: false } as never,
    auth: { enabled: false } as never,
    dbPath: ':memory:',
    agentMode: 'raw',
    deskRoot: join(dir, 'desk'),
    worktreeRoot: join(dir, 'wt'),
    repoRoot: gitRepo(),
    heartbeatIntervalMs: 999_999,
    maxConcurrentAgents: 3,
  });
  const system = buildSystem(config, { backend: new FakePtyBackend(), worktrees: new FakeWorktreeManager() });
  system.connector.inject({
    kind: 'new_pr',
    number: 42,
    title: 'Update dependency axios to v1.7.4',
    branch: 'renovate/axios',
    labels: ['lubbdubb-watch'],
    author: 'renovate[bot]',
    viewerAuthored: false,
    botAuthored: true,
  });
  system.connector.inject({ kind: 'ci_failed', prNumber: 42 });
  await system.harness.runCycle('manual');

  assert.equal(
    system.store.tasks.listTasks().some((t) => t.originRef === 'pr:42:ci'),
    true,
  );
  system.store.close();
});

test('GitHub’s viewer filter admits a bot’s pull request only once it carries the watch label', async () => {
  const summary = (number: number, authorLogin: string, labels: string[]): GhPullSummary => ({
    number,
    title: 'Update dependency axios to v1.7.4',
    branch: `renovate/axios-${number}`,
    baseBranch: 'main',
    headSha: `sha${number}`,
    authorLogin,
    url: `https://github.com/o/r/pull/${number}`,
    labels,
    assigneeLogins: [],
  });
  const api = {
    viewerLogin: async () => 'me',
    listOpenPulls: async () => [
      summary(1, 'renovate[bot]', ['lubbdubb-watch']),
      summary(2, 'renovate[bot]', []),
      summary(3, 'someone', ['lubbdubb-watch']),
      summary(4, 'me', []),
    ],
    getPull: async () => ({ mergeable: true, mergeableState: 'clean', merged: false, changedFiles: 1 }),
    listPullReviews: async () => [],
    listPullReviewComments: async () => [],
    listPullReviewThreads: async () => [],
    getCombinedStatus: async () => ({ state: 'success', totalCount: 0, statuses: [] }),
    listCheckRuns: async () => [],
  } as unknown as GitHubApi;
  const sc = new GitHubSourceControlIntegration({
    api,
    prAuthor: 'me',
    botAuthors: () => [/\[bot\]$/],
    watchLabel: 'lubbdubb-watch',
  });

  const { pullRequests } = await sc.snapshot();
  assert.deepEqual(
    pullRequests!.map((p) => [p.number, p.botAuthored ?? false]),
    [
      [1, true],
      [4, false],
    ],
  );
});

test('Azure’s viewer filter reads a bot’s labels once, and a failed read drops only that pull request', async () => {
  const pull = (pullRequestId: number, authorUniqueName: string): AzPull => ({
    pullRequestId,
    title: 'Update dependency axios',
    branch: `renovate/axios-${pullRequestId}`,
    baseBranch: 'main',
    lastMergeSourceCommit: `sha${pullRequestId}`,
    authorUniqueName,
    authorDisplayName: authorUniqueName,
    url: '',
    isDraft: false,
    mergeStatus: 'succeeded',
    reviewers: [],
  });
  const labels: Record<number, string[]> = { 1: ['lubbdubb-watch'], 2: [] };
  const asked: number[] = [];
  const api = {
    listPullLabels: async (id: number) => {
      asked.push(id);
      if (!(id in labels)) throw new Error('503');
      return labels[id]!;
    },
  } as unknown as AzureDevOpsApi;
  const recorded: string[] = [];
  const bots = watchedBots({ botAuthors: () => [/^Renovate/], watchLabel: 'lubbdubb-watch' });

  const errors = { record: (e: { message: string }) => void recorded.push(e.message) } as never;
  const knownLabels = new Map<number, string[]>();
  const active = [pull(1, 'Renovate Bot'), pull(2, 'Renovate Bot'), pull(3, 'Renovate Bot'), pull(4, 'me@acme.com')];
  const scope = () => scopeToViewer(active, { api, prAuthor: 'me@acme.com', bots, knownLabels, errors });

  const { pulls, labelsRead } = await scope();
  assert.deepEqual(
    pulls.map((p) => p.pullRequestId),
    [1, 4],
  );
  assert.deepEqual(labelsRead.get(1), ['lubbdubb-watch'], 'hydration reuses the read');
  assert.deepEqual(asked.sort(), [1, 2, 3], 'the viewer’s own pull request costs no label read here');
  assert.equal(recorded.length, 1);

  delete labels[1];
  const blip = await scope();
  assert.deepEqual(
    blip.pulls.map((p) => p.pullRequestId),
    [1, 4],
    'a failed read on a watched bot PR keeps it open on its last known labels',
  );
});
