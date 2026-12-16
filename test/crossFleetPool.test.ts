import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store/store.js';
import { loadConfig } from './support/config.js';
import { FakePoolTransport } from '../src/integrations/fake/fakePool.js';
import { GitPoolTransport } from '../src/integrations/pool/gitPool.js';
import { buildDigestDocument, POOL_RETENTION_DAYS } from '../src/pool/digestArm.js';
import { utcDay } from '../src/primitives.js';
import {
  POOL_SCHEMA_VERSION,
  parsePoolDocument,
  poolContentHash,
  poolDocumentPath,
  serialisePoolDocument,
} from '../src/pool/document.js';
import { PoolDesk } from '../src/pool/poolDesk.js';
import type { PoolDigestDocument } from '../src/types.js';
import { buildSystem } from './support/system.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { gitRepo } from './support/gitRepo.js';

const SCOPED = { pullRequests: true, issues: true };

const NOW = '2026-08-24T12:00:00.000Z';

function store(now = NOW): Store {
  return new Store(':memory:', () => now);
}

function envelopeDoc(over: Partial<PoolDigestDocument> = {}): PoolDigestDocument {
  return {
    pool: POOL_SCHEMA_VERSION,
    kind: 'digest',
    fleetId: 'bob@acme-api',
    project: 'acme-api',
    publishedAt: NOW,
    harnessVersion: '0.1.0',
    byPhase: [],
    byCause: [],
    byCheck: [],
    byFault: [],
    byChoice: [],
    byRule: [],
    byVersion: [],
    lessons: [],
    week: null,
    unaccounted: [],
    unmeasured: [],
    byUsage: [],
    byThroughput: [],
    poolableThroughput: ['reply-sent'],
    ...over,
  };
}

test('a document from a newer harness is skipped per document, not per fetch', () => {
  const ahead = parsePoolDocument(JSON.stringify({ ...envelopeDoc(), pool: POOL_SCHEMA_VERSION + 1 }));
  assert.equal(ahead.ok, false);
  assert.equal(ahead.ok === false && ahead.reason, 'ahead');
  assert.equal(ahead.ok === false && ahead.reason === 'ahead' && ahead.fleetId, 'bob@acme-api');
});

test('a fleet publishing under another fleet’s name is discarded', () => {
  const parsed = parsePoolDocument(serialisePoolDocument(envelopeDoc({ fleetId: 'mallory@acme-api' })), 'bob@acme-api');
  assert.equal(parsed.ok, false);
  assert.equal(parsed.ok === false && parsed.reason, 'mismatched-fleet');
});

test('the content hash ignores publishedAt, so an idle fleet writes nothing', () => {
  const a = envelopeDoc({ publishedAt: '2026-08-24T09:00:00.000Z' });
  const b = envelopeDoc({ publishedAt: '2026-08-24T10:00:00.000Z' });
  assert.equal(poolContentHash(a), poolContentHash(b));
  assert.notEqual(
    poolContentHash(a),
    poolContentHash(
      envelopeDoc({ byPhase: [{ day: '2026-08-24', key: 'code', count: 1, costUsd: 1, partial: false }] }),
    ),
  );
});

test('an address is fleets/<fleetId>/<kind>.json', () => {
  assert.equal(poolDocumentPath('alice@acme-api', 'digest'), 'fleets/alice@acme-api/digest.json');
});

test('the digest buckets by UTC day and marks the current one partial', () => {
  const s = store();
  const document = buildDigestDocument(s, {
    fleetId: 'alice@acme-api',
    project: 'acme-api',
    harnessVersion: '0.1.0',
    now: NOW,
    scope: SCOPED,
  });
  assert.equal(document.kind, 'digest');
  assert.deepEqual(
    Object.keys(document)
      .filter((k) => Array.isArray((document as unknown as Record<string, unknown>)[k]))
      .sort(),
    [
      'byCause',
      'byCheck',
      'byChoice',
      'byFault',
      'byPhase',
      'byRule',
      'byThroughput',
      'byUsage',
      'byVersion',
      'lessons',
      'poolableThroughput',
      'unaccounted',
      'unmeasured',
    ],
  );
  assert.equal(utcDay(NOW), '2026-08-24');
  assert.equal(POOL_RETENTION_DAYS, 90, 'a stated constant, never a config key');
});

test('the digest counts faults by fault code per day, and carries no cost for one', () => {
  const s = store();
  s.errors.recordError({ source: 'provider', message: 'github snapshot failed: API rate limit exceeded' });
  s.errors.recordError({ source: 'provider', message: 'listing PR 12 failed', detail: 'HTTP 429 Too Many Requests' });
  s.errors.recordError({ source: 'agent', message: 'spawn failed' });

  const document = buildDigestDocument(s, {
    fleetId: 'alice@acme-api',
    project: 'acme-api',
    harnessVersion: '0.1.0',
    now: NOW,
    scope: SCOPED,
  });

  assert.deepEqual(
    document.byFault.map((r) => [r.key, r.count, r.costUsd]),
    [
      ['agent.agent-exit', 1, null],
      ['provider.rate-limit', 2, null],
    ],
  );
  assert.ok(document.byFault.every((r) => r.day === utcDay(NOW) && r.partial));

  s.errors.clearErrors();
  assert.deepEqual(
    buildDigestDocument(s, {
      fleetId: 'alice@acme-api',
      project: 'acme-api',
      harnessVersion: '0.1.0',
      now: NOW,
      scope: SCOPED,
    }).byFault,
    [],
  );
});

test('a fleet’s faults are mirrored by fault code, and a key that is no code is dropped', () => {
  const s = store();
  s.pool.replaceFleetDigest(
    'bob@acme-api',
    'acme-api',
    envelopeDoc({
      byFault: [
        { day: '2026-08-23', key: 'provider.rate-limit', count: 40, costUsd: null, partial: false },
        { day: '2026-08-23', key: 'provider', count: 7, costUsd: null, partial: false },
      ],
    }),
  );

  const faults = s.pool.listDigestRows('acme-api').filter((r) => r.section === 'fault');
  assert.deepEqual(
    faults.map((r) => [r.key, r.count]),
    [['provider.rate-limit', 40]],
  );
});

function desk(s: Store, transport: FakePoolTransport, now = () => NOW): PoolDesk {
  return new PoolDesk({
    store: s,
    transport,
    fleetId: 'alice@acme-api',
    project: 'acme-api',
    harnessVersion: '0.1.0',
    now,
    digestIntervalMs: 60 * 60 * 1000,
    worldScope: SCOPED,
  });
}

test('the first pass publishes the digest, and an idle fleet then writes nothing', async () => {
  const s = store();
  const transport = new FakePoolTransport();
  const d = desk(s, transport);

  await d.run();
  assert.deepEqual(
    transport.published.map((p) => p.kind),
    ['digest'],
    'boot publishes rather than waiting an hour',
  );

  await d.run();
  await d.run();
  assert.equal(transport.published.length, 1);
});

test('a failed publish leaves the document dirty and nothing else stops', async () => {
  const s = store();
  const transport = new FakePoolTransport();
  transport.publishError = new Error('the remote refused the push');
  const errors: string[] = [];
  const d = new PoolDesk({
    store: s,
    transport,
    fleetId: 'alice@acme-api',
    project: 'acme-api',
    harnessVersion: '0.1.0',
    now: () => NOW,
    digestIntervalMs: 60 * 60 * 1000,
    worldScope: SCOPED,
    errors: { record: (e: { message: string }) => void errors.push(e.message) } as never,
  });

  await d.run();
  assert.equal(s.pool.getPublication('digest').dirty, true, 'there is nothing to queue — it simply stays dirty');
  assert.equal(s.pool.getPublication('digest').contentHash, null);
  assert.ok(
    errors.some((m) => /Could not publish/.test(m)),
    'recorded, never swallowed',
  );

  transport.publishError = null;
  await d.run();
  assert.equal(s.pool.getPublication('digest').dirty, false);
});

test('a failed fetch leaves the last-known-good mirror in place', async () => {
  const s = store();
  const transport = new FakePoolTransport();
  transport.seed(envelopeDoc({ byPhase: [{ day: '2026-08-24', key: 'code', count: 2, costUsd: 3, partial: false }] }));
  const d = desk(s, transport);
  await d.run();
  assert.equal(s.pool.listDigestRows('acme-api').length, 1);

  transport.fetchError = new Error('the pool is unreachable');
  await d.run();
  assert.equal(
    s.pool.listDigestRows('acme-api').length,
    1,
    'an outage is never folded into "nobody has published anything"',
  );
  assert.equal(s.pool.listPoolFleets().length, 1);
});

test('a publish-only substrate runs no poller and holds no mirror', async () => {
  const s = store();
  const transport = new FakePoolTransport(false);
  transport.seed(envelopeDoc({ byPhase: [{ day: '2026-08-24', key: 'code', count: 2, costUsd: 3, partial: false }] }));
  await desk(s, transport).run();
  assert.equal(
    s.pool.listDigestRows(null).length,
    0,
    'degraded explicitly, and never a fleet that believes it is reading',
  );
  assert.ok(transport.published.length > 0, 'it still contributes');
});

test('the pool is off by default and refuses an incomplete target when it is on', () => {
  assert.equal(loadConfig().integrations.pool, 'fake');

  assert.throws(
    () => loadConfig({ integrations: { sourceControl: 'fake', issues: 'fake', pool: 'git' } }),
    /no pool\.project is set/,
    'there is no derivation fallback — a silent one would be a second source of truth for one string',
  );
  assert.throws(
    () =>
      loadConfig({
        integrations: { sourceControl: 'fake', issues: 'fake', pool: 'git' },
        pool: { project: 'acme-api' },
        fleetId: 'alice@acme-api',
      }),
    /pool\.remote/,
  );
});

test('a pool selected before the fleet is named boots, and publishes nothing until it is', () => {
  const selected = {
    integrations: { sourceControl: 'fake' as const, issues: 'fake' as const, pool: 'git' as const },
    pool: { project: 'acme-api', remote: 'https://git.example/eng/wiki.git', branch: 'main' },
    dbPath: ':memory:',
  };
  const unnamed = loadConfig(selected);
  assert.equal(unnamed.fleetId, undefined);
  const opts = { worktrees: new FakeWorktreeManager() };
  assert.equal(buildSystem(unnamed, opts).pool, undefined, 'no desk, so nothing is published under an empty address');

  const named = loadConfig({ ...selected, fleetId: 'alice@acme-api' });
  assert.equal(buildSystem(named, opts).pool?.status().fleetId, 'alice@acme-api');
});

test('a pool path that escapes the clone is refused at config load, not at write time', () => {
  for (const path of ['/etc', '../../elsewhere', 'engineering/../../..', 'C:\\\\wiki']) {
    assert.throws(() => loadConfig({ pool: { path } }), /escapes the pool's clone/, path);
  }
  assert.equal(loadConfig({ pool: { path: 'engineering/fleet-pool' } }).pool?.path, 'engineering/fleet-pool');
  assert.equal(loadConfig().pool?.path, undefined, 'empty is the repository root');
});

process.env.GIT_AUTHOR_NAME ??= 'Test';
process.env.GIT_AUTHOR_EMAIL ??= 'test@example.com';
process.env.GIT_COMMITTER_NAME ??= 'Test';
process.env.GIT_COMMITTER_EMAIL ??= 'test@example.com';

function poolRemote(): string {
  const bare = mkdtempSync(join(tmpdir(), 'lubbdubb-pool-remote-'));
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main'], { cwd: bare });
  const seed = gitRepo('lubbdubb-pool-seed-');
  execFileSync('git', ['push', '-q', bare, 'main'], { cwd: seed });
  return bare;
}

function remoteFile(remote: string, path: string): string | null {
  const reader = mkdtempSync(join(tmpdir(), 'lubbdubb-pool-read-'));
  execFileSync('git', ['clone', '-q', '--branch', 'main', remote, reader]);
  try {
    return readFileSync(join(reader, ...path.split('/')), 'utf8');
  } catch {
    return null;
  }
}

function gitOut(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

test('the git transport clones its own root even when that root sits inside another repository', async () => {
  const remote = poolRemote();
  const enclosing = gitRepo('lubbdubb-pool-enclosing-');
  const root = join(enclosing, '.lubbdubb', 'desk', 'pool');
  mkdirSync(root, { recursive: true });

  const transport = new GitPoolTransport({ root, remote, branch: 'main', path: '', fleetId: 'alice@acme-api' });
  await transport.publish(envelopeDoc({ fleetId: 'alice@acme-api' }));

  assert.equal(gitOut(root, ['rev-parse', '--show-toplevel']), realpathSync(root), 'the pool root is its own clone');
  assert.notEqual(remoteFile(remote, 'fleets/alice@acme-api/digest.json'), null, 'the document reached the pool');
  assert.equal(gitOut(enclosing, ['rev-list', '--count', 'HEAD']), '1', 'nothing was committed to the enclosing repo');
  assert.equal(gitOut(enclosing, ['diff', '--cached', '--name-only']), '', 'nothing was staged there either');
});

test('a stray document tree left by the unsound guard is cleared when the clone is made', async () => {
  const remote = poolRemote();
  const enclosing = gitRepo('lubbdubb-pool-stray-');
  const root = join(enclosing, '.lubbdubb', 'desk', 'pool');
  const stray = join(root, 'fleets', 'alice@acme-api');
  mkdirSync(stray, { recursive: true });
  writeFileSync(join(stray, 'digest.json'), '{"stray":true}', 'utf8');

  const transport = new GitPoolTransport({ root, remote, branch: 'main', path: '', fleetId: 'alice@acme-api' });
  await transport.publish(envelopeDoc({ fleetId: 'alice@acme-api' }));

  assert.notEqual(readFileSync(join(stray, 'digest.json'), 'utf8'), '{"stray":true}');
  assert.notEqual(remoteFile(remote, 'fleets/alice@acme-api/digest.json'), null);
});

test('a clone whose origin is not the configured remote is refused rather than written to', async () => {
  const configured = poolRemote();
  const other = poolRemote();
  const root = join(mkdtempSync(join(tmpdir(), 'lubbdubb-pool-wrong-')), 'pool');
  execFileSync('git', ['clone', '-q', '--branch', 'main', other, root]);

  const transport = new GitPoolTransport({
    root,
    remote: configured,
    branch: 'main',
    path: '',
    fleetId: 'alice@acme-api',
  });
  await assert.rejects(
    () => transport.publish(envelopeDoc({ fleetId: 'alice@acme-api' })),
    /not the configured remote/,
  );
  assert.equal(remoteFile(other, 'fleets/alice@acme-api/digest.json'), null, 'and nothing reached the wrong pool');
});

test('a document from a retired kind is not fetched, and reads as no document at all', async () => {
  const remote = poolRemote();
  const writer = mkdtempSync(join(tmpdir(), 'lubbdubb-pool-retired-'));
  execFileSync('git', ['clone', '-q', '--branch', 'main', remote, writer]);
  const namespace = join(writer, 'fleets', 'alice@acme-api');
  mkdirSync(namespace, { recursive: true });
  writeFileSync(join(namespace, 'claims.json'), '{"pool":1,"kind":"claims","fleetId":"alice@acme-api"}', 'utf8');
  writeFileSync(
    join(namespace, 'digest.json'),
    serialisePoolDocument(envelopeDoc({ fleetId: 'alice@acme-api' })),
    'utf8',
  );
  execFileSync('git', ['add', '-A'], { cwd: writer });
  execFileSync('git', ['commit', '-q', '-m', 'seed'], { cwd: writer });
  execFileSync('git', ['push', '-q', 'origin', 'main'], { cwd: writer });

  const root = join(mkdtempSync(join(tmpdir(), 'lubbdubb-pool-retired-read-')), 'pool');
  const transport = new GitPoolTransport({ root, remote, branch: 'main', path: '', fleetId: 'bob@acme-api' });
  const fetched = await transport.fetch();

  assert.equal(fetched.length, 1, 'the stale file is not a document and is not handed up to be refused');
  assert.match(fetched[0]!.text, /"kind": "digest"/);
});

test("a publish clears what a retired kind left in this fleet's own namespace, and only its own", async () => {
  const remote = poolRemote();
  const writer = mkdtempSync(join(tmpdir(), 'lubbdubb-pool-prune-'));
  execFileSync('git', ['clone', '-q', '--branch', 'main', remote, writer]);
  for (const fleet of ['alice@acme-api', 'bob@acme-api']) {
    mkdirSync(join(writer, 'fleets', fleet), { recursive: true });
    writeFileSync(join(writer, 'fleets', fleet, 'claims.json'), '{"pool":1,"kind":"claims"}', 'utf8');
    writeFileSync(join(writer, 'fleets', fleet, 'claims.md'), '# claims\n', 'utf8');
    mkdirSync(join(writer, 'fleets', fleet, 'packs'), { recursive: true });
    writeFileSync(join(writer, 'fleets', fleet, 'packs', 'pr-7.json'), '{"pool":1,"kind":"pack"}', 'utf8');
    writeFileSync(join(writer, 'fleets', fleet, 'packs', 'pr-7.html'), '<p>pack</p>', 'utf8');
  }
  execFileSync('git', ['add', '-A'], { cwd: writer });
  execFileSync('git', ['commit', '-q', '-m', 'seed'], { cwd: writer });
  execFileSync('git', ['push', '-q', 'origin', 'main'], { cwd: writer });

  const root = join(mkdtempSync(join(tmpdir(), 'lubbdubb-pool-prune-clone-')), 'pool');
  const transport = new GitPoolTransport({ root, remote, branch: 'main', path: '', fleetId: 'alice@acme-api' });
  await transport.publish(envelopeDoc({ fleetId: 'alice@acme-api' }));

  assert.equal(remoteFile(remote, 'fleets/alice@acme-api/claims.json'), null);
  assert.equal(remoteFile(remote, 'fleets/alice@acme-api/claims.md'), null, 'the wiki page goes with the document');
  assert.equal(remoteFile(remote, 'fleets/alice@acme-api/packs/pr-7.json'), null, 'a shared review pack goes');
  assert.equal(remoteFile(remote, 'fleets/alice@acme-api/packs/pr-7.html'), null, 'and its page with it');
  assert.notEqual(
    remoteFile(remote, 'fleets/bob@acme-api/packs/pr-7.json'),
    null,
    "another fleet's pack is not this fleet's to delete",
  );
  assert.notEqual(remoteFile(remote, 'fleets/alice@acme-api/digest.json'), null, 'the publish still published');
  assert.notEqual(
    remoteFile(remote, 'fleets/bob@acme-api/claims.json'),
    null,
    "another fleet's is not this fleet's to delete",
  );

  await transport.publish(envelopeDoc({ fleetId: 'alice@acme-api', publishedAt: '2026-01-02T00:00:00.000Z' }));
});

test('a publish clears whatever an older build left in this fleet’s own directory, and nobody else’s', async () => {
  const remote = poolRemote();
  const writer = mkdtempSync(join(tmpdir(), 'lubbdubb-pool-leftover-'));
  execFileSync('git', ['clone', '-q', '--branch', 'main', remote, writer]);
  for (const [fleet, file] of [
    ['alice@acme-api', 'claims.json'],
    ['alice@acme-api', 'packs/old.json'],
    ['bob@acme-api', 'claims.json'],
  ] as const) {
    mkdirSync(join(writer, 'fleets', fleet, 'packs'), { recursive: true });
    writeFileSync(join(writer, 'fleets', fleet, ...file.split('/')), '{}', 'utf8');
  }
  execFileSync('git', ['add', '-A'], { cwd: writer });
  execFileSync('git', ['commit', '-q', '-m', 'old layout'], { cwd: writer });
  execFileSync('git', ['push', '-q', 'origin', 'main'], { cwd: writer });

  const root = join(mkdtempSync(join(tmpdir(), 'lubbdubb-pool-own-')), 'pool');
  const transport = new GitPoolTransport({ root, remote, branch: 'main', path: '', fleetId: 'alice@acme-api' });
  await transport.publish(envelopeDoc({ fleetId: 'alice@acme-api' }));

  assert.equal(remoteFile(remote, 'fleets/alice@acme-api/claims.json'), null);
  assert.equal(remoteFile(remote, 'fleets/alice@acme-api/packs/old.json'), null);
  assert.notEqual(remoteFile(remote, 'fleets/alice@acme-api/digest.json'), null);
  assert.notEqual(remoteFile(remote, 'fleets/alice@acme-api/digest.md'), null);
  assert.equal(
    remoteFile(remote, 'fleets/bob@acme-api/claims.json'),
    '{}',
    'another fleet’s files are its own to clear',
  );
});

test('a document on an older schema is listed as behind, and nothing of it is mirrored', async () => {
  const s = store();
  s.pool.replaceFleetDigest('bob@acme-api', 'acme-api', envelopeDoc());
  const transport = new FakePoolTransport().seedText('bob@acme-api', poolDocumentPath('bob@acme-api', 'digest'), {
    addressedTo: 'bob@acme-api',
    text: JSON.stringify({ ...envelopeDoc(), pool: POOL_SCHEMA_VERSION - 1 }),
  });

  await desk(s, transport).run();

  const bob = s.pool.listPoolFleets().find((f) => f.fleetId === 'bob@acme-api');
  assert.equal(bob?.behind, true);
  assert.equal(bob?.project, 'acme-api');
  assert.deepEqual(s.pool.listDigestRows(null), [], 'the rows its last current document left are gone');
});
