import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from './support/config.js';
import { buildSystem } from './support/system.js';
import { FakeStreamSpawner } from './support/fakeStream.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { AzureDevOpsSourceControlIntegration } from '../src/integrations/azure/sourceControl.js';
import { RestWorkItemComments } from '../src/integrations/azure/restWorkItemComments.js';
import type { AzPull, AzThread, AzureDevOpsApi } from '../src/integrations/azure/azureDevOpsApi.js';

const OPERATOR = 'operator@acme.com';
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;

function azureApi(threads: AzThread[]): AzureDevOpsApi {
  const pull: AzPull = {
    pullRequestId: 42,
    title: 'A change',
    branch: 'feature/x',
    baseBranch: 'main',
    lastMergeSourceCommit: 'sha42',
    authorUniqueName: OPERATOR,
    authorDisplayName: 'The Operator',
    url: 'u',
    isDraft: false,
    mergeStatus: 'succeeded',
    reviewers: [],
  };
  return {
    viewerUniqueName: async () => OPERATOR,
    listActivePullRequests: async () => [pull],
    listPullThreads: async () => threads,
    listPullLabels: async () => [],
    listPolicyEvaluations: async () => [],
    listWorkItems: async () => [],
  } as unknown as AzureDevOpsApi;
}

const threads: AzThread[] = [
  {
    id: 300,
    status: 'active',
    comments: [
      {
        id: 1,
        authorUniqueName: 'bob@acme.com',
        authorDisplayName: 'Bob Reviewer',
        content: 'rename this',
        parentCommentId: null,
        commentType: 'text',
      },
      {
        id: 2,
        authorUniqueName: 'carol@acme.com',
        authorDisplayName: 'Carol Reviewer',
        content: 'and the caller',
        parentCommentId: 1,
        commentType: 'text',
      },
    ],
  },
];

test('a review dispatch for an Azure pull request names reviewers by display name, never by email', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-azauthors-'));
  const spawner = new FakeStreamSpawner();
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
    }),
    { worktrees: new FakeWorktreeManager(), streamSpawner: spawner.spawn, errorMirror: () => {} },
  );
  const azure = new AzureDevOpsSourceControlIntegration({ api: azureApi(threads) });
  const slice = await azure.snapshot();
  system.connector.getState = async () => ({
    takenAt: new Date().toISOString(),
    issues: [],
    pullRequests: slice.pullRequests ?? [],
  });

  await system.harness.runCycle('manual');

  const prompt = spawner.spawned[0]?.writes[0];
  assert.ok(prompt?.includes('PR #42'), 'the review thread was dispatched for');
  assert.match(prompt!, /Bob Reviewer \(thread 300\)/);
  assert.match(prompt!, /Carol Reviewer replied/);
  assert.doesNotMatch(prompt!, EMAIL, 'no reviewer is named by email address');
  system.store.close();
});

test('an Azure thread author with no display name falls back to the unique name', async () => {
  const bare: AzThread[] = [
    {
      id: 301,
      status: 'active',
      comments: [{ id: 1, authorUniqueName: 'bob@acme.com', content: 'x', parentCommentId: null, commentType: 'text' }],
    },
  ];
  const pr = (await new AzureDevOpsSourceControlIntegration({ api: azureApi(bare) }).snapshot()).pullRequests![0]!;
  assert.equal(pr.reviewThreads![0]!.author, 'bob@acme.com');
});

test('a work item comment reads its author as the display name', async () => {
  const http = {
    request: async () => ({
      comments: [
        { id: 1, text: 'hi', createdDate: '2026-01-01', createdBy: { uniqueName: 'bob@acme.com', displayName: 'Bob' } },
        { id: 2, text: 'yo', createdDate: '2026-01-02', createdBy: { uniqueName: 'carol@acme.com' } },
      ],
    }),
  };
  const comments = await new RestWorkItemComments(http as never, 'https://dev.azure.com/org/proj').list(7);
  assert.deepEqual(
    comments.map((c) => c.author),
    ['Bob', 'carol@acme.com'],
  );
});
