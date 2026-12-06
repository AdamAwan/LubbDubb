import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from './support/config.js';
import { buildSystem } from './support/system.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';

// → docs/spec/08-runtime.md#fakes

test('a test that brings no spawner launches its agent on the fake transport, never a real binary', () => {
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      heartbeatIntervalMs: 999_999,
      claudeCommand: join(tmpdir(), 'no-such-dir', 'claude'),
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: 'anything',
    prompt: 'anything',
    branch: 'feature/x',
    originRef: 'issue:1',
    originTitle: 'An issue',
  });
  const agent = system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
  const row = system.store.agents.getAgent(agent.id)!;
  assert.equal(row.status, 'running', 'a binary that does not exist was not run, so nothing failed to start');
  assert.equal(row.pid, 4000, "the fake transport's first child");
  system.store.close();
});

// Builds the product system with no transport faked, to show a supervisor still refuses a real
// claude under a test runner; it dispatches no worker.
const NOTHING_FAKED_ON_PURPOSE = new Set(['supervisorGaps.test.ts']);

test('every test builds its system through the test door, which brings the fake transport', () => {
  const offenders = readdirSync('test').filter(
    (name) =>
      name.endsWith('.ts') &&
      !NOTHING_FAKED_ON_PURPOSE.has(name) &&
      /\bbuildSystem\b[^;]*'\.\.\/src\/system\/system\.js'/.test(readFileSync(join('test', name), 'utf8')),
  );
  assert.deepEqual(
    offenders,
    [],
    'these import buildSystem from src/system/system.js, whose default launches a real claude. ' +
      "Import it from './support/system.js' instead.",
  );
});
