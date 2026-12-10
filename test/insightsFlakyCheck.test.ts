import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { buildSystem } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { FakeWorldStore } from '../src/integrations/fake/fakeWorld.js';
import type { InsightsPagePayload } from '../src/wire.js';
import { countFindings, type FindingsInput } from '../src/insights/findings.js';
import { recordCheckVerdicts } from '../src/insights/checkSightings.js';
import { Store } from '../src/store/store.js';
import type { CheckVerdict, PullRequest, WorldSnapshot } from '../src/types.js';

// → docs/spec/25-insights.md#flaky-checks

const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;
const NOW = Date.parse('2026-12-04T12:00:00.000Z');
const iso = (ms: number): string => new Date(ms).toISOString();
const errors = { record: (): void => assert.fail('nothing fails') } as never;

function input(checkVerdicts: CheckVerdict[]): FindingsInput {
  return {
    now: NOW,
    window: { from: NOW - WEEK, to: NOW },
    before: { from: NOW - 2 * WEEK, to: NOW - WEEK },
    stretches: [],
    events: [],
    goalOfAgent: new Map(),
    asks: [],
    askWait: { now: null, before: null },
    allowance: null,
    facts: {
      title: () => null,
      kind: () => 'feature',
      rank: () => null,
      flagged: () => false,
      module: null,
      moduleSupervised: () => false,
    },
    firstSendBack: new Map(),
    merges: [],
    sendBacks: [],
    mcpCalls: [],
    missingResources: [],
    reviewStacks: [],
    labelUses: [],
    advice: [],
    proof: { inUse: false, arrivals: [], evidence: [] },
    aimed: [],
    checkVerdicts,
    acted: () => null,
  };
}

function pr(number: number, headSha: string, status: 'passing' | 'failing' | 'pending'): PullRequest {
  return {
    id: `pr${number}`,
    number,
    title: 't',
    branch: 'b',
    ciStatus: status,
    ciChecks: [{ name: 'e2e', status }],
    unresolvedComments: [],
    headSha,
  };
}

function world(at: number, pullRequests: PullRequest[]): WorldSnapshot {
  return { takenAt: iso(at), pullRequests, issues: [] };
}

test('a check’s verdict is recorded against its head commit only when it changes; pending is not a verdict', () => {
  const store = new Store(':memory:');
  recordCheckVerdicts(store, world(NOW - 5 * HOUR, [pr(1, 'aaa', 'failing')]), errors);
  recordCheckVerdicts(store, world(NOW - 4 * HOUR, [pr(1, 'aaa', 'failing')]), errors);
  recordCheckVerdicts(store, world(NOW - 3 * HOUR, [pr(1, 'aaa', 'pending')]), errors);
  recordCheckVerdicts(store, world(NOW - 2 * HOUR, [pr(1, 'aaa', 'passing')]), errors);
  recordCheckVerdicts(store, world(NOW - HOUR, [pr(1, 'bbb', 'passing')]), errors);
  assert.deepEqual(
    store.world.checkVerdictsSince(iso(0)).map((v) => [v.pr, v.check, v.headSha, v.status]),
    [
      [1, 'e2e', 'aaa', 'failing'],
      [1, 'e2e', 'aaa', 'passing'],
      [1, 'e2e', 'bbb', 'passing'],
    ],
  );
  store.close();
});

test('a check red then green with no new commit on two pull requests is a finding that hands it to the fleet', () => {
  const store = new Store(':memory:');
  const flip = (n: number, at: number): void => {
    recordCheckVerdicts(store, world(at, [pr(n, `sha${n}`, 'failing')]), errors);
    recordCheckVerdicts(store, world(at + HOUR, [pr(n, `sha${n}`, 'passing')]), errors);
  };
  flip(1, NOW - 10 * HOUR);
  const once = countFindings(input(store.world.checkVerdictsSince(iso(0))));
  assert.deepEqual(once.findings, [], 'one pull request is not enough');
  assert.deepEqual(
    once.fine.map((f) => f.key),
    ['flaky_check'],
  );

  flip(2, NOW - 5 * HOUR);
  const { findings, fine } = countFindings(input(store.world.checkVerdictsSince(iso(0))));
  assert.deepEqual(fine, []);
  assert.equal(findings.length, 1);
  const [f] = findings;
  assert.equal(f!.subject, 'check:e2e');
  assert.equal(f!.lines[0]!.check, 'flaky_check');
  assert.match(f!.lines[0]!.sentence, /e2e check went red then green with no new commit on 2 pull requests/);
  assert.deepEqual(
    f!.actions.map((a) => [a.kind, a.ticket?.title]),
    [['open_goal', 'Make the e2e check reliable']],
  );
  store.close();
});

test('red then green across a new commit is no flip, and a check with no verdict in the window is not counted', () => {
  const verdicts: CheckVerdict[] = [1, 2].flatMap((n) => [
    { pr: n, check: 'e2e', headSha: 'old', status: 'failing' as const, at: iso(NOW - 3 * HOUR) },
    { pr: n, check: 'e2e', headSha: 'new', status: 'passing' as const, at: iso(NOW - 2 * HOUR) },
  ]);
  assert.deepEqual(countFindings(input(verdicts)).findings, []);
  const old = countFindings(input(verdicts.map((v) => ({ ...v, at: iso(NOW - 2 * WEEK) }))));
  assert.deepEqual(old.fine, [], 'nothing counted, nothing called fine');
});

test('a world read records each check against its commit, and /api/insights draws the flaky check', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-flaky-'));
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      maxConcurrentAgents: 0,
    }),
    { worktrees: new FakeWorktreeManager(), gitObserver: new FakeGitObserver(), errorMirror: () => {} },
  );
  const fake = new FakeWorldStore(system.store);
  const setE2e = (status: 'passing' | 'failing'): void =>
    fake.mutate((w) => {
      w.pullRequests = [41, 42].map((n) => ({ ...pr(n, `sha${n}`, status), id: `pr_${n}` }));
    });
  const { app } = await buildApp(system);

  setE2e('failing');
  await system.harness.runCycle('manual');
  setE2e('passing');
  await system.harness.runCycle('manual');

  const page = ((await app.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsPagePayload).page;
  assert.deepEqual(
    page.findings.map((f) => [f.subject, f.lines.map((l) => l.check)]),
    [['check:e2e', ['flaky_check']]],
  );
  await app.close();
  system.store.close();
});
