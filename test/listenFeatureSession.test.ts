import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { desktopDeps } from './support/desktop.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { FakeListenClock } from '../src/listen/fakeListenClock.js';
import { McpDesktopServer } from '../src/mcp/desktop.js';
import { listenSession, type ListenSessionInputs } from '../src/listen/featureSession.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import type { Issue, ListenItem } from '../src/types.js';

/* → docs/spec/needs-you.md#the-feature-chat */

const NOW = '2026-01-01T00:00:00.000Z';

function issue(number: number, title: string, over: Partial<Issue> = {}): Issue {
  return { id: `i${number}`, number, title, body: '', labels: [], state: 'open', linkedPrNumber: null, ...over };
}

function inputs(over: {
  placed?: Record<number, number | null>;
  features?: number[];
  issues?: Issue[];
  asks?: ListenSessionInputs['asks'];
}): ListenSessionInputs {
  const placed = over.placed ?? {};
  const issues = over.issues ?? [issue(500, 'Export'), issue(11, 'Timezones', { linkedPrNumber: 90 })];
  return {
    asks: over.asks ?? [],
    prs: { world: { issues, pullRequests: [] }, plans: [], planParts: [], archivedPullRequests: [] },
    issues,
    features: {
      featureOf: (goal) => (goal in placed ? { feature: placed[goal] ?? null, askedAt: NOW } : undefined),
      isFeature: (goal) => (over.features ?? [500]).includes(goal),
    },
  };
}

const FEATURE_500 = { feature: 500, title: 'Feature #500 · Export' };

test('an ask goes to the chat of the feature its goal is placed under', () => {
  const asks = [
    { id: 'a1', goalRef: 'issue:11', originRef: 'issue:11:review' },
    { id: 'a2', goalRef: null, originRef: 'issue:11:plan' },
    { id: 'a3', goalRef: null, originRef: null },
  ];
  const at = inputs({ placed: { 11: 500 }, asks });
  assert.deepEqual(listenSession({ kind: 'ask', id: 'a1' }, at), FEATURE_500);
  assert.deepEqual(listenSession({ kind: 'ask', id: 'a2' }, at), FEATURE_500, 'the origin’s subtree, with no goal ref');
  assert.equal(listenSession({ kind: 'ask', id: 'a3' }, at), null, 'an ask on no goal');
  assert.equal(listenSession({ kind: 'ask', id: 'gone' }, at), null, 'an ask no longer standing');
});

test('a pull request goes to the chat of the feature its goal is placed under', () => {
  const at = inputs({ placed: { 11: 500 } });
  assert.deepEqual(listenSession({ kind: 'pr', number: 90 }, at), FEATURE_500);
  assert.equal(listenSession({ kind: 'pr', number: 91 }, at), null, 'a pull request delivering no goal');
});

test('a goal item goes to its feature’s chat, or the feature’s own where it is one', () => {
  const at = inputs({ placed: { 11: 500, 12: null } });
  const goal = (n: number): ListenItem => ({
    kind: 'goal',
    goal: n,
    why: 'w',
    skill: `/lubbdubb:ask ${n}`,
    title: 't',
  });
  assert.deepEqual(listenSession(goal(11), at), FEATURE_500);
  assert.deepEqual(listenSession(goal(500), at), FEATURE_500, 'the feature itself');
  assert.equal(listenSession(goal(12), at), null, 'placed on no feature');
  assert.equal(listenSession(goal(13), at), null, 'never placed');
});

test('a prompt item never goes to a feature chat', () => {
  assert.equal(
    listenSession({ kind: 'prompt', prompt: '/lubbdubb:plan 11', title: 'Plan' }, inputs({ placed: { 11: 500 } })),
    null,
  );
});

test('placement groups, not liveness: a feature with no supervisor row still groups its talk', () => {
  const at = inputs({ placed: { 11: 500 }, features: [] });
  assert.deepEqual(listenSession({ kind: 'pr', number: 90 }, at), FEATURE_500);
});

test('a feature the world does not list reads no chat', () => {
  const at = inputs({ placed: { 11: 500 }, issues: [issue(11, 'Timezones', { linkedPrNumber: 90 })] });
  assert.equal(listenSession({ kind: 'pr', number: 90 }, at), null);
});

function system(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-featurechat-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      gitObserver: new FakeGitObserver(),
      errorMirror: () => {},
      listenClock: new FakeListenClock(),
    },
  );
}

async function askWait(sys: System): Promise<Record<string, unknown>> {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-featurechat-desk-'));
  const server = new McpDesktopServer({
    ...desktopDeps(sys),
    now: () => NOW,
    socketPath: join(dir, 'desktop.sock'),
    credentialPath: join(dir, 'desktop.json'),
  });
  assert.ok(await server.listen());
  try {
    const result = (await server.session('c1')!.call('ask_wait', {})) as ToolCallResult;
    return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
  } finally {
    await server.close();
  }
}

test('ask_wait names the feature chat and routes to it for an item on a feature, and not otherwise', async () => {
  const sys = system();
  try {
    sys.store.world.setWorldBaseline({
      takenAt: NOW,
      pullRequests: [],
      issues: [issue(500, 'Export'), issue(11, 'Timezones'), issue(12, 'Logo')],
    });
    sys.store.features.mark(500);
    sys.store.features.setFeatureOf(11, 500);
    sys.store.features.setFeatureOf(12, null);

    sys.listener.send({
      kind: 'goal',
      goal: 11,
      why: 'Which zones?',
      skill: '/lubbdubb:ask 11',
      title: 'Talk through #11',
    });
    const placed = await askWait(sys);
    assert.deepEqual(placed.session, FEATURE_500);
    assert.equal(placed.skill, '/lubbdubb:ask 11');
    const next = String(placed.next);
    assert.match(next, /ListAgents/);
    assert.match(next, /`Feature #500 ·`/);
    assert.match(next, /SendMessage/);
    assert.match(next, /\/lubbdubb:feature 500 chat/);
    assert.match(next, /goal_instruct/, 'a goal item carries its closing to the chat');
    assert.match(next, /Two: send to neither/);

    sys.listener.send({
      kind: 'goal',
      goal: 12,
      why: 'Which logo?',
      skill: '/lubbdubb:ask 12',
      title: 'Talk through #12',
    });
    const alone = await askWait(sys);
    assert.equal(alone.session, undefined);
    assert.doesNotMatch(String(alone.next), /ListAgents/);

    sys.listener.send({ kind: 'prompt', prompt: '/lubbdubb:plan 11', title: 'Plan #11' });
    const prompt = await askWait(sys);
    assert.equal(prompt.session, undefined, 'a prompt item gets a session of its own, even on a feature’s goal');
  } finally {
    sys.store.close();
  }
});
