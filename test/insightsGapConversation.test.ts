import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { McpDesktopServer } from '../src/mcp/desktop.js';
import { desktopDeps } from './support/desktop.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';

// → docs/spec/25-insights.md#from-a-conversation

const NOW = '2025-01-01T00:00:00.000Z';

interface Deck {
  system: System;
  call(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ isError: boolean; text: string; json: Record<string, unknown> }>;
  close(): Promise<void>;
}

async function deck(): Promise<Deck> {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-gapconv-'));
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), gitObserver: new FakeGitObserver(), errorMirror: () => {} },
  );
  const server = new McpDesktopServer({
    ...desktopDeps(system),
    now: () => NOW,
    socketPath: process.platform === 'win32' ? `\\\\.\\pipe\\lubbdubb-gapconv-${Date.now()}` : join(dir, 'g.sock'),
    credentialPath: join(dir, 'desktop.json'),
  });
  assert.ok(await server.listen());
  return {
    system,
    call: async (name, args) => {
      const session = server.session('c1');
      assert.ok(session);
      const result = (await session.call(name, args)) as ToolCallResult;
      const text = result.content[0]?.text ?? '';
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        // A refusal is prose.
      }
      return { isError: result.isError === true, text, json };
    },
    close: async () => {
      await server.close();
      system.store.close();
    },
  };
}

test('a goal_instruct note with a gap records the gap and its source on the instruction', async () => {
  const d = await deck();
  try {
    const got = await d.call('goal_instruct', {
      issue: 42,
      text: 'the export is CSV, not Excel',
      gap: { label: 'requirement', line: 'nobody wrote down the export format', source: 'meeting' },
    });
    assert.equal(got.isError, false, got.text);
    const id = (got.json.instruction as { id: string }).id;
    const subject = `instruct:${id}`;
    const gap = d.system.store.labels.useOf('gap', subject);
    assert.equal(gap?.label, 'requirement');
    assert.equal(gap?.line, 'nobody wrote down the export format');
    assert.equal(gap?.goal, 42);
    assert.equal(gap?.by, 'conversation');
    const source = d.system.store.labels.useOf('source', subject);
    assert.equal(source?.label, 'meeting');
    assert.equal(source?.goal, 42);
    assert.equal(source?.by, 'conversation');
  } finally {
    await d.close();
  }
});

test('a goal_instruct note with no gap records no label use', async () => {
  const d = await deck();
  try {
    const got = await d.call('goal_instruct', { issue: 42, text: 'ship it on Friday' });
    assert.equal(got.isError, false, got.text);
    const id = (got.json.instruction as { id: string }).id;
    assert.equal(d.system.store.labels.useOf('gap', `instruct:${id}`), null);
    assert.equal(d.system.store.labels.useOf('source', `instruct:${id}`), null);
    assert.equal(d.system.store.labels.usesSince('1970-01-01T00:00:00.000Z').length, 0);
  } finally {
    await d.close();
  }
});

test('a refused gap refuses the whole note', async () => {
  const d = await deck();
  try {
    const badSource = await d.call('goal_instruct', {
      issue: 42,
      text: 'the export is CSV',
      gap: { label: 'requirement', line: 'missing', source: 'carrier-pigeon' },
    });
    assert.ok(badSource.isError);
    assert.match(badSource.text, /not a source/);
    const nothingMissing = await d.call('goal_instruct', {
      issue: 42,
      text: 'the export is CSV',
      gap: { label: 'nothing-missing', line: 'fine' },
    });
    assert.ok(nothingMissing.isError);
    assert.equal(d.system.store.instructions.listStandingInstructions('issue:42').length, 0, 'no note was written');
    assert.equal(d.system.store.labels.usesSince('1970-01-01T00:00:00.000Z').length, 0);
  } finally {
    await d.close();
  }
});
