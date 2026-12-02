import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Spawner } from '../src/agents/streamJsonSession.js';
import type { Config } from '../src/config/config.js';
import { defaultSupervisorConfigDir, defaultSupervisorSocketPath } from '../src/mcp/supervisorChannel.js';
import { defaultConfigDir, defaultSocketPath } from '../src/mcp/server.js';
import { buildSystem, type System } from '../src/system/system.js';
import type { BuildOptions } from '../src/system/systemFoundation.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { FakeStreamSpawner } from './support/fakeStream.js';

// Where the parts of the supervisor runtime meet the rest of the harness.

function supervised(opts: BuildOptions, overrides: Partial<Config> = {}): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-gaps-'));
  return buildSystem(
    loadConfig({
      decider: 'supervisor',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      claudeCommand: 'claude',
      ...overrides,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {}, ...opts },
  );
}

async function wakeOnce(system: System): Promise<string[]> {
  system.supervisor.events.enqueue({ goal: 5, kind: 'world', summary: 'news', dedupeKey: 'news' });
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
  return system.store.supervisor
    .listFeed({ limit: 20, goal: 5 })
    .filter((r) => r.kind === 'error')
    .map((r) => r.text);
}

test('a test that injects no brain cannot launch a real claude for a supervisor, faked transport or not', async () => {
  for (const opts of [{}, { streamSpawner: new FakeStreamSpawner().spawn }] satisfies BuildOptions[]) {
    const system = supervised(opts);
    assert.equal(await system.supervisor.channel.listen(), true, 'the channel is up, so only the spawner stands');
    try {
      const errors = await wakeOnce(system);
      assert.equal(errors.length, 1);
      assert.match(errors[0]!, /could not launch: refused to launch claude for a supervisor/);
    } finally {
      await system.supervisor.channel.close();
      system.store.close();
    }
  }
});

test('a supervisorSpawner named by the caller is the one the real brain launches with', async () => {
  const launched: string[][] = [];
  const spawner: Spawner = (_command, args) => {
    launched.push(args);
    throw new Error('stop here');
  };
  const system = supervised({ supervisorSpawner: spawner });
  await system.supervisor.channel.listen();
  try {
    const errors = await wakeOnce(system);
    assert.equal(launched.length, 1);
    assert.ok(launched[0]!.includes('--strict-mcp-config'));
    assert.match(errors[0]!, /could not launch: stop here/);
  } finally {
    await system.supervisor.channel.close();
    system.store.close();
  }
});

test('the supervisor channel picks its socket the way the worker channel does, a named pipe on Windows', () => {
  assert.equal(defaultSupervisorSocketPath(42, 'win32'), '\\\\.\\pipe\\lubbdubb-supervisor-42');
  assert.equal(defaultSocketPath(42).startsWith('\\\\.\\pipe\\'), process.platform === 'win32');
  assert.match(defaultSupervisorSocketPath(42, 'linux'), /lubbdubb[/\\]supervisor-42\.sock$/);
  assert.equal(join(defaultSupervisorConfigDir(), '..'), join(defaultConfigDir(), '..'));
});
