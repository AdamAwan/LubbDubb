import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from './support/config.js';
import { buildSystem } from './support/system.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeEnvironmentHealthProber } from '../src/environments/fakeHealthProber.js';
import { FakeEnvironmentProber } from '../src/environments/fakeProber.js';
import { ExtensionEnvironmentProber } from '../src/environments/extensionProber.js';
import { validateEnvironments, type EnvironmentConfig } from '../src/environments/policy.js';
import { EnvironmentDesk } from '../src/environments/environmentDesk.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { EXTENSION_SLOTS } from '../src/extensions/slots.js';
import { Store } from '../src/store/store.js';
import type { ActionSink, IssueCommentInput, IssueLabelInput, SendResult } from '../src/sink/actionSink.js';
import type { WorldSnapshot } from '../src/types.js';

// → docs/spec/18-releases.md

function clockAt(start: string): { clock: () => string; set(at: string): void } {
  let now = start;
  return { clock: () => now, set: (at) => (now = at) };
}

test('the first head read is no deploy; each move after it is one, and the same head again adds nothing', () => {
  const time = clockAt('2026-12-01T10:00:00.000Z');
  const store = new Store(':memory:', time.clock);
  const record = (sha: string, release: string | null): void => {
    store.environments.recordEnvironmentHead('live', sha, release);
  };

  record('aaa', '277.1');
  time.set('2026-12-01T11:00:00.000Z');
  record('aaa', '277.1');
  time.set('2026-12-02T09:00:00.000Z');
  record('bbb', '277.1');
  time.set('2026-12-08T09:00:00.000Z');
  record('ccc', '277.2');

  const deploys = store.environments.listEnvironmentDeploys('live');
  assert.deepEqual(
    deploys.map((d) => [d.sha, d.release, d.deployedAt]),
    [
      ['ccc', '277.2', '2026-12-08T09:00:00.000Z'],
      ['bbb', '277.1', '2026-12-02T09:00:00.000Z'],
      ['aaa', '277.1', null],
    ],
    'a hotfix is a second deploy under the same release name; the first head has no deploy time',
  );
  assert.equal(store.environments.deployAt('live', '2026-12-05T00:00:00.000Z')?.sha, 'bbb');
  assert.equal(store.environments.deployAt('live', '2026-11-30T00:00:00.000Z'), null);
});

test('a release name read late fills in the deploy it belongs to rather than adding one', () => {
  const store = new Store(':memory:');
  store.environments.recordEnvironmentHead('live', 'aaa');
  store.environments.recordEnvironmentHead('live', 'aaa', '277.1');
  store.environments.recordEnvironmentHead('live', 'aaa');
  const deploys = store.environments.listEnvironmentDeploys('live');
  assert.equal(deploys.length, 1);
  assert.equal(deploys[0]?.release, '277.1', 'a probe that names nothing does not unname the deploy');
  store.environments.recordEnvironmentHead('live', 'aaa', '277.3');
  assert.equal(
    store.environments.listEnvironmentDeploys('live')[0]?.release,
    '277.1',
    'a deploy keeps the name it went out as, even when the same build is promoted again',
  );
});

test('a harness that held a head before deploys were kept does not count that head as a deploy', () => {
  const store = new Store(':memory:');
  store.environments.recordEnvironmentHead('live', 'aaa');
  (store as unknown as { db: { exec(sql: string): void } }).db.exec('DELETE FROM environment_deploys');
  store.environments.recordEnvironmentHead('live', 'aaa');
  assert.equal(store.environments.listEnvironmentDeploys('live')[0]?.deployedAt, null);
});

test('every probe of an environment records its deploys, at the buildSystem seam', async () => {
  const prober = new FakeEnvironmentProber().deploy('live', ['aaa'], '277.1');
  const config = loadConfig({
    selfUpdate: { enabled: false } as never,
    dbPath: ':memory:',
    heartbeatIntervalMs: 60_000,
    environments: [{ name: 'live', at: 'unused' }],
    environmentProbeIntervalMs: 0,
  });
  const system = buildSystem(config, {
    worktrees: new FakeWorktreeManager(),
    environmentProber: prober,
    gitObserver: new FakeGitObserver(),
  });

  system.connector.inject({ kind: 'new_issue', number: 7, title: 'the goal' });
  system.connector.inject({ kind: 'new_pr', number: 7, title: 'PR 7', branch: 'issue/7' });
  system.connector.inject({ kind: 'pr_closed', prNumber: 7, merged: true });

  await system.harness.runCycle();
  prober.deploy('live', ['bbb'], '277.1');
  await system.harness.runCycle();
  prober.deploy('live', ['ccc'], '277.2');
  await system.harness.runCycle();

  const deploys = system.store.environments.listEnvironmentDeploys('live');
  assert.deepEqual(
    deploys.map((d) => [d.sha, d.release]),
    [
      ['ccc', '277.2'],
      ['bbb', '277.1'],
      ['aaa', '277.1'],
    ],
  );
});

test('the extension names the release beside the commits, and a malformed name is refused', async () => {
  const check = EXTENSION_SLOTS.deployedCommits.check;
  assert.equal(check({ commits: ['aaa'] }), null, 'a release is optional');
  assert.equal(check({ commits: ['aaa'], release: '277.2' }), null);
  assert.match(check({ commits: ['aaa'], release: '  ' }) ?? '', /name of the release/);
  assert.match(check({ commits: ['aaa'], release: '277\n2' }) ?? '', /name of the release/);
  assert.match(check({ commits: ['aaa'], release: 277 }) ?? '', /name of the release/);
  for (const bad of [' 277.2', '277.2;hotfix', '277,2', 'x'.repeat(51)])
    assert.match(check({ commits: ['aaa'], release: bad }) ?? '', /name of the release/, bad);

  const host = {
    call: async () => ({ ok: true as const, value: { commits: ['aaa'], release: '277.2' } }),
  } as unknown as ConstructorParameters<typeof ExtensionEnvironmentProber>[0];
  const head = await new ExtensionEnvironmentProber(host).at('live');
  assert.deepEqual(head, { commits: ['aaa'], detail: null, release: '277.2' });
});

test('tagging a release needs the extension, since only it names one', () => {
  const env = (over: Partial<EnvironmentConfig>): EnvironmentConfig[] => [
    { name: 'live', atExtension: true, arrival: { tagRelease: true }, ...over } as EnvironmentConfig,
  ];
  assert.doesNotThrow(() => validateEnvironments(env({})), 'tagRelease alone is something an arrival does');
  assert.throws(
    () => validateEnvironments(env({ atExtension: undefined, at: 'git rev-parse origin/live' })),
    /"arrival.tagRelease" needs "atExtension": true/,
  );
  assert.throws(
    () => validateEnvironments(env({ arrival: { tagRelease: 'yes' as unknown as boolean } })),
    /must be true or false/,
  );
});

const LIVE: EnvironmentConfig[] = [{ name: 'live', atExtension: true, arrival: { tagRelease: true, comment: true } }];
const NO_WORLD = { issues: [], pullRequests: [], closedPullRequests: [] } as unknown as WorldSnapshot;

function taggingDesk(label: (input: IssueLabelInput) => Promise<SendResult>) {
  const time = clockAt('2026-12-08T09:00:00.000Z');
  const store = new Store(':memory:', time.clock);
  const labels: IssueLabelInput[] = [];
  const comments: IssueCommentInput[] = [];
  const sink = {
    async setIssueLabel(input: IssueLabelInput): Promise<SendResult> {
      labels.push(input);
      return label(input);
    },
    async upsertIssueComment(input: IssueCommentInput): Promise<SendResult> {
      comments.push(input);
      return { ok: true, ref: `comment_${comments.length}` };
    },
  } as unknown as ActionSink;
  const errors: string[] = [];
  const desk = new EnvironmentDesk({
    store,
    environments: LIVE,
    healthProber: new FakeEnvironmentHealthProber(),
    healthIntervalMs: 60_000,
    prober: new FakeEnvironmentProber(),
    git: new FakeGitObserver(),
    sink,
    integrationBranch: 'main',
    probeIntervalMs: 60_000,
    errors: { record: (e: { message: string }) => errors.push(e.message) } as never,
    now: () => Date.parse('2026-12-08T09:00:30.000Z'),
  });
  return { store, desk, labels, comments, errors, time };
}

function arrive(store: Store, release: string | null): void {
  store.environments.recordEnvironmentHead('live', 'old', '277.1');
  store.environments.recordEnvironmentHead('live', 'new', release);
  store.environments.recordGoalLanding({ prNumber: 4, goalRef: 'issue:12', sha: 'abc', mergedAt: null });
  store.environments.recordGoalArrival({
    goalRef: 'issue:12',
    environment: 'live',
    arrivedAt: '2026-12-08T09:00:10.000Z',
  });
}

test('an arrival tags its work item with the release it went out in, once', async () => {
  const { store, desk, labels, comments } = taggingDesk(async () => ({ ok: true }));
  arrive(store, '277.2');

  await desk.run(NO_WORLD);
  await desk.run(NO_WORLD);

  assert.deepEqual(labels, [{ number: 12, label: '277.2', present: true }]);
  assert.equal(comments.length, 1);
  assert.notEqual(store.environments.listGoalArrivals()[0]?.announcedAt, null);
});

test('a deploy with no release name tags nothing and the arrival is still announced', async () => {
  const { store, desk, labels, comments } = taggingDesk(async () => ({ ok: true }));
  arrive(store, null);

  await desk.run(NO_WORLD);

  assert.equal(labels.length, 0);
  assert.equal(comments.length, 1);
  assert.notEqual(store.environments.listGoalArrivals()[0]?.announcedAt, null);
});

test('a tag that does not land is recorded, and holds back neither the comment nor the stamp', async () => {
  const { store, desk, labels, comments, errors } = taggingDesk(async () => ({ ok: false }));
  arrive(store, '277.2');

  await desk.run(NO_WORLD);
  await desk.run(NO_WORLD);

  assert.equal(labels.length, 1, 'tried once, with the announcement');
  assert.equal(comments.length, 1);
  assert.notEqual(store.environments.listGoalArrivals()[0]?.announcedAt, null);
  assert.match(errors.join('\n'), /tagging issue:12 with release 277.2 on reaching live was refused/);
});

test('a throwing tracker is recorded the same way', async () => {
  const { store, desk, comments, errors } = taggingDesk(async () => {
    throw new Error('no integration can label issues');
  });
  arrive(store, '277.2');

  await desk.run(NO_WORLD);

  assert.equal(comments.length, 1);
  assert.match(errors.join('\n'), /failed: no integration can label issues/);
});

test('an arrival the harness merely discovered is stamped without a tag', async () => {
  const { store, desk, labels } = taggingDesk(async () => ({ ok: true }));
  arrive(store, '277.2');
  store.environments.markArrivalAnnounced('issue:12', 'live');
  store.environments.recordGoalArrival({
    goalRef: 'issue:13',
    environment: 'live',
    arrivedAt: '2026-11-01T00:00:00.000Z',
  });

  await desk.run(NO_WORLD);

  assert.equal(labels.length, 0, 'the freshness guard covers the tag as it covers the comment');
});

test('an environment that tags releases is read for its head with nothing pending, so no deploy is missed', async () => {
  const prober = new FakeEnvironmentProber().deploy('live', ['aaa'], '277.1');
  const store = new Store(':memory:');
  let now = Date.parse('2026-12-08T09:00:00.000Z');
  const desk = new EnvironmentDesk({
    store,
    environments: LIVE,
    healthProber: new FakeEnvironmentHealthProber(),
    healthIntervalMs: 60_000,
    prober,
    git: new FakeGitObserver(),
    sink: {} as ActionSink,
    integrationBranch: 'main',
    probeIntervalMs: 60_000,
    now: () => now,
  });

  await desk.run(NO_WORLD);
  prober.deploy('live', ['bbb'], '277.2');
  await desk.run(NO_WORLD);
  assert.equal(prober.asked.length, 1, 'asked once an interval, not once a pulse');
  now += 60_000;
  await desk.run(NO_WORLD);

  assert.deepEqual(
    store.environments.listEnvironmentDeploys('live').map((d) => d.release),
    ['277.2', '277.1'],
  );
});
