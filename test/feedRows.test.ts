import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { buildStateSnapshot } from '../src/server/stateSnapshot.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { REPO_ROOT } from './support/paths.js';
import { buildSystem } from './support/system.js';

// → docs/spec/06-feed.md#rows

const GOAL = 7;
const REASONING = 'Thinking it over: the pull request looks risky, so I lean towards holding.';

test('a wake’s rows are the harness’s record of its steps and calls; the turn’s own words are never a row', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('hold', { reason: 'CI is still running' });
    return { kind: 'ok', usage: null, text: REASONING };
  });
  const system = buildSystem(loadConfig({ dbPath: ':memory:', auth: { enabled: false } as never }), {
    worktrees: new FakeWorktreeManager(),
    supervisorBrain: brain,
  });
  assert.equal(
    system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'PR #3 merged', dedupeKey: 'w:3' }),
    true,
  );
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
  assert.equal(brain.turns.length, 1);

  const rows = system.store.supervisor.listFeed({ limit: 50, goal: GOAL }).reverse();
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['woke', 'decided', 'slept'],
    'one row for the wake starting, one for the call, one for the wake ending',
  );
  assert.match(rows[0]!.text, /PR #3 merged/, 'the woke row is the events, written by the harness');
  assert.equal(rows[1]!.text, 'hold: CI is still running', 'the call’s row is the reason it was given');

  const { app } = await buildApp(system);
  try {
    const shipped = [
      (await app.inject({ method: 'GET', url: '/api/supervisor/feed' })).body,
      (await app.inject({ method: 'GET', url: `/api/supervisor/goal/${GOAL}` })).body,
      JSON.stringify(buildStateSnapshot(system)),
    ];
    for (const body of shipped) assert.ok(!body.includes('Thinking it over'), 'the turn’s text is shipped nowhere');
    assert.ok(rows.every((r) => !r.text.includes('Thinking it over')));
  } finally {
    await app.close();
    system.store.close();
  }
});

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : [],
  );
}

test('the feed is append-only: nothing updates a row, and only retention deletes one', () => {
  const root = REPO_ROOT;
  const files = sources(join(root, 'src')).map((f) => ({
    file: relative(root, f).split('\\').join('/'),
    text: readFileSync(f, 'utf8'),
  }));
  const where = (pattern: RegExp): string[] => files.filter((f) => pattern.test(f.text)).map((f) => f.file);

  assert.deepEqual(where(/UPDATE\s+supervisor_feed/i), [], 'no statement edits a feed row');
  assert.deepEqual(where(/DELETE\s+FROM\s+supervisor_feed/i), ['src/store/supervisor.ts']);
  assert.equal(
    (files.find((f) => f.file === 'src/store/supervisor.ts')!.text.match(/DELETE\s+FROM\s+supervisor_feed/gi) ?? [])
      .length,
    1,
    'one delete, deleteFeedBefore',
  );
  assert.deepEqual(
    where(/\.deleteFeedBefore\(/),
    ['src/retention/historyRetention.ts'],
    'and only the retention desk calls it',
  );
});
