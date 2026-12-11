import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localQueueRun } from '../src/dispatcher/rules/localQueueRun.js';
import type { StageContext } from '../src/dispatcher/rules/context.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { supervisorGoal } from '../src/server/stateSupervisor.js';
import { briefLines, goalBrief } from '../src/supervisor/goalBrief.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import type { Issue, PullRequest } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/42-previews.md

const GOAL = 12;
const PR = 40;

function issue(): Issue {
  return {
    id: 'i12',
    number: GOAL,
    title: 'A new settings page',
    body: '',
    labels: [],
    state: 'open',
    linkedPrNumber: PR,
  };
}

function pr(over: Partial<PullRequest> = {}): PullRequest {
  return {
    id: 'p40',
    number: PR,
    title: 'Settings page',
    branch: 'issue/12/settings',
    ciStatus: 'success',
    unresolvedComments: [],
    headSha: 'aaaaaaa1111111',
    ...over,
  } as PullRequest;
}

interface Bench {
  sys: System;
  tools: McpTool[];
  close(): void;
}

function bench(queueOn = true): Bench {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-preview-'));
  const sys = buildSystem(
    loadConfig({
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      validationRoot: join(dir, 'validation'),
      localQueue: {
        on: queueOn,
        url: '',
        startLimitMs: 300_000,
        runLimitMs: 1_200_000,
        stallLimitMs: 300_000,
        skill: 'test-local',
      },
    }),
    { worktrees: new FakeWorktreeManager(), projectConfigFile: join(dir, 'absent.json'), errorMirror: () => {} },
  );
  sys.store.world.setWorldBaseline({ takenAt: new Date().toISOString(), pullRequests: [pr()], issues: [issue()] });
  sys.store.supervisor.ensure(GOAL);
  return {
    sys,
    tools: buildSupervisorTools(sys.supervisor.deps, { goal: GOAL, wakeId: 'w1' }),
    close: () => {
      sys.store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function call(tools: McpTool[], args: Record<string, unknown>): Promise<ToolCallResult> {
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'preview_decide', arguments: args } },
    tools,
  );
  return answer?.result as ToolCallResult;
}

const text = (r: ToolCallResult) => r.content[0]?.text ?? '';
const lines = (b: Bench) => briefLines(GOAL, goalBrief(b.sys.store, GOAL)).join('\n');

test('an open pull request with no decision is named in the wake as waiting for one', () => {
  const b = bench();
  try {
    assert.match(lines(b), /Preview of #40: not decided\. Call preview_decide/);
  } finally {
    b.close();
  }
});

test('a no is recorded with its reason and written to the feed, and queues nothing', async () => {
  const b = bench();
  try {
    const r = await call(b.tools, { pr: PR, worth: false, reason: 'needs a real Azure queue' });
    assert.equal(r.isError, undefined, text(r));
    const [decision] = b.sys.store.localQueue.previews.newestForGoal(GOAL);
    assert.equal(decision?.worth, false);
    assert.equal(decision?.why, 'needs a real Azure queue');
    assert.equal(decision?.head, 'aaaaaaa1111111');
    assert.equal(b.sys.store.localQueue.queued().length, 0);
    const feed = b.sys.store.supervisor.listFeed({ limit: 10, goal: GOAL }).map((f) => f.text);
    assert.ok(
      feed.some((t) => t === 'preview #40: no — needs a real Azure queue'),
      feed.join('\n'),
    );
    assert.match(lines(b), /Preview of #40: no — needs a real Azure queue/);
  } finally {
    b.close();
  }
});

test('a yes queues a preview on the branch beside a test entry, and its run records no evidence', async () => {
  const b = bench();
  try {
    b.sys.localQueue.request({ goal: GOAL, kind: 'test', items: [], ref: 'x', askedBy: 'operator', why: 't' });
    const r = await call(b.tools, { pr: PR, worth: true, reason: 'a new page', show: 'Settings, empty then saved' });
    assert.equal(r.isError, undefined, text(r));
    const queued = b.sys.store.localQueue.queued();
    assert.deepEqual(
      queued.map((e) => e.kind),
      ['test', 'preview'],
      'one open entry of each kind',
    );
    const entry = queued[1]!;
    assert.equal(entry.ref, 'issue/12/settings');
    assert.equal(b.sys.store.localQueue.previews.forEntry(entry.id)?.show, 'Settings, empty then saved');

    b.sys.store.localQueue.start(entry.id, { commit: 'c1', head: 'c1', integration: 'c1' });
    const started = b.sys.store.localQueue.get(entry.id)!;
    const candidates: { action: { prompt?: string } }[] = [];
    localQueueRun({
      localQueueRun: {
        entry: started,
        items: [],
        title: 'x',
        show: 'Settings, empty then saved',
        skill: 'acme-skills:drive',
        prs: [],
        landings: [],
      },
      activeOrigins: new Set(),
      candidates,
      validationRoot: b.sys.config.validationRoot,
    } as unknown as StageContext);
    const prompt = candidates[0]?.action.prompt ?? '';
    assert.match(prompt, /previewing goal #12/);
    assert.match(prompt, /Settings, empty then saved/);
    assert.match(prompt, /Do not call `evidence_record`/);
    assert.match(prompt, /the project's `acme-skills:drive` skill/, 'the brief names localQueue.skill');
    assert.doesNotMatch(prompt, /test-local/);

    const origin = `issue:${GOAL}:local:${started.runId ?? ''}`;
    const task = b.sys.store.tasks.createTask({
      kind: 'code',
      title: 'Preview',
      prompt,
      branch: 'run/issue/12/preview',
      originRef: origin,
      originTitle: 'A new settings page',
    });
    const worker = b.sys.mcp.session(b.sys.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-'))).id)!;
    const reading = { item: 'settings', verdict: 'pass', seen: 1, summary: 'shown', detail: '{"ok":1}' };
    const refused = await worker.call('evidence_record', reading);
    assert.equal(refused.isError, true);
    assert.match(text(refused), /a preview records no evidence/);
    assert.ok(b.sys.localQueue.report(origin, 'passed', 'showed the page'));
    assert.equal((await worker.call('evidence_record', reading)).isError, true, 'nor once its run has ended');
    assert.equal(b.sys.store.supervisor.listEvidence(GOAL).length, 0, 'a preview is never evidence');
    const told = b.sys.store.supervisor.undeliveredEvents(GOAL).filter((e) => e.kind === 'local_queue');
    assert.match(told.at(-1)?.summary ?? '', /Your preview passed: showed the page\. It proves nothing/);

    const view = supervisorGoal(b.sys.store, GOAL).previews;
    assert.equal(view[0]?.decision?.worth, true);
    assert.equal(view[0]?.run?.status, 'passed');
  } finally {
    b.close();
  }
});

test('with the queue off a yes is recorded as not run, and says so', async () => {
  const b = bench(false);
  try {
    const r = await call(b.tools, { pr: PR, worth: true, reason: 'a new page' });
    assert.match(text(r), /notRun/);
    const [decision] = b.sys.store.localQueue.previews.newestForGoal(GOAL);
    assert.equal(decision?.entry, null);
    assert.match(decision?.skipped ?? '', /local queue is off/);
    assert.match(lines(b), /yes — a new page \(not run: the local queue is off/);
  } finally {
    b.close();
  }
});

test('a decision on an older head says the branch has moved', async () => {
  const b = bench();
  try {
    await call(b.tools, { pr: PR, worth: false, reason: 'server only' });
    b.sys.store.world.setWorldBaseline({
      takenAt: new Date().toISOString(),
      pullRequests: [pr({ headSha: 'bbbbbbb2222222' })],
      issues: [issue()],
    });
    assert.match(lines(b), /decided on aaaaaaa, the branch is now at bbbbbbb/);
  } finally {
    b.close();
  }
});

test('a pull request that is not one of the goal’s open ones is refused', async () => {
  const b = bench();
  try {
    const r = await call(b.tools, { pr: 99, worth: false, reason: 'x' });
    assert.equal(r.isError, true);
    assert.match(text(r), /not one of your goal’s open pull requests/);
    assert.equal(b.sys.store.localQueue.previews.newestForGoal(GOAL).length, 0);
  } finally {
    b.close();
  }
});
