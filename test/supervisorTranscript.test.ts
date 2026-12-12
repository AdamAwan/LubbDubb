import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { ClaudeSessionTranscripts, parseTranscript, sessionFile } from '../src/supervisor/transcript.js';
import type { SupervisorTranscripts } from '../src/supervisor/transcript.js';
import { SupervisorMenus } from '../src/supervisor/menus.js';
import type { SupervisorGoalPayload, SupervisorTranscriptPayload, TranscriptEntry } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem } from './support/system.js';

const SESSION_A = '11111111-2222-4333-8444-555555555555';
const SESSION_B = '66666666-7777-4888-9999-aaaaaaaaaaaa';

const line = (o: unknown): string => JSON.stringify(o);

const SAVED = [
  line({ type: 'user', timestamp: 't1', message: { role: 'user', content: '# Goal #12\nthe brief' } }),
  line({
    type: 'assistant',
    timestamp: 't2',
    message: {
      id: 'm1',
      content: [{ type: 'thinking', thinking: 'small step' }],
      usage: { input_tokens: 100, cache_read_input_tokens: 900, cache_creation_input_tokens: 50, output_tokens: 20 },
    },
  }),
  line({
    type: 'assistant',
    timestamp: 't2',
    message: {
      id: 'm1',
      content: [{ type: 'tool_use', name: 'mcp__lubbdubb__hold', input: { reason: 'wait' } }],
      usage: { input_tokens: 100, cache_read_input_tokens: 900, cache_creation_input_tokens: 50, output_tokens: 85 },
    },
  }),
  line({
    type: 'user',
    timestamp: 't3',
    message: { role: 'user', content: [{ type: 'tool_result', content: [{ type: 'text', text: 'Held.' }] }] },
  }),
  line({ type: 'user', isMeta: true, message: { content: 'hidden' } }),
  line({ type: 'system', subtype: 'compact_boundary', timestamp: 't4' }),
  line({ type: 'user', isCompactSummary: true, timestamp: 't4', message: { content: 'what came before' } }),
  '{"type":"assistant","message":{"content":[{"type":"text","text":"half a li',
].join('\n');

test('a saved session reads into entries, with each model call’s usage counted once, as its last line gave it', () => {
  const entries = parseTranscript(SAVED);
  assert.deepEqual(
    entries.map((e) => e.role),
    ['wake', 'thinking', 'tool_call', 'tool_result', 'compaction', 'compaction'],
    'meta lines and a half-written line are skipped',
  );
  assert.deepEqual(entries[1]?.usage, { input: 1050, cacheRead: 900, cacheCreation: 50, output: 85 });
  assert.equal(entries[2]?.usage, undefined);
  assert.equal(entries[2]?.usage, undefined, 'the second block of one message repeats its usage and is not counted');
  assert.equal(entries[2]?.tool, 'mcp__lubbdubb__hold');
  assert.equal(entries[3]?.text, 'Held.');
  assert.equal(entries[5]?.text, 'what came before');
  const long = parseTranscript(line({ type: 'user', message: { content: 'x'.repeat(9000) } }))[0];
  assert.equal(long?.text.length, 8000);
  assert.equal(long?.truncated, true);
});

test('the session file is read from Claude Code’s folder for the project, and a missing or odd id reads as none', async () => {
  const config = mkdtempSync(join(tmpdir(), 'claude-config-'));
  const cwd = '/work/my.repo';
  const file = sessionFile(config, cwd, SESSION_A);
  assert.equal(file, join(config, 'projects', '-work-my-repo', `${SESSION_A}.jsonl`));
  mkdirSync(join(config, 'projects', '-work-my-repo'), { recursive: true });
  writeFileSync(file, SAVED);
  const recorded: string[] = [];
  const errors = { record: (e: { message: string }) => (recorded.push(e.message), e) as never };
  const reader = new ClaudeSessionTranscripts(cwd, errors, config);
  assert.equal((await reader.read(SESSION_A))?.length, 6);
  assert.deepEqual(recorded, [], 'a last line still being written is not a fault');
  assert.equal(await reader.read(SESSION_B), null);
  assert.equal(await reader.read('../../etc/passwd'), null);

  writeFileSync(file, ['{broken', SAVED, '{broken again'].join('\n'));
  assert.equal((await reader.read(SESSION_A))?.length, 6);
  assert.equal(await reader.read(SESSION_A), await reader.read(SESSION_A), 'an unchanged file is not parsed again');
  assert.equal(recorded.length, 1, 'a corrupt session is recorded once');
  assert.match(recorded[0] ?? '', /line 1 does not parse/);
});

test('a supervisor whose wakes predate the session column still shows its session', async () => {
  const system = buildSystem(loadConfig({ dbPath: ':memory:', auth: { enabled: false } as never }), {
    worktrees: new FakeWorktreeManager(),
    supervisorTranscripts: new FakeTranscripts(),
  });
  const store = system.store.supervisor;
  store.ensure(14);
  store.setSession(14, SESSION_A);
  store.startWake(14, 'old-1');
  store.endWake('old-1', 'ok', null);
  const { app } = await buildApp(system);
  const goal = (await app.inject({ method: 'GET', url: '/api/supervisor/goal/14' })).json() as SupervisorGoalPayload;
  const talk = (
    await app.inject({ method: 'GET', url: '/api/supervisor/goal/14/transcript' })
  ).json() as SupervisorTranscriptPayload;
  await app.close();
  system.store.close();
  assert.deepEqual(
    goal.sessions.map((x) => x.sessionId),
    [SESSION_A],
  );
  assert.equal(talk.session, SESSION_A);
});

class FakeTranscripts implements SupervisorTranscripts {
  readonly asked: string[] = [];
  read(sessionId: string): Promise<TranscriptEntry[] | null> {
    this.asked.push(sessionId);
    return Promise.resolve(sessionId === SESSION_A ? [{ at: 't', role: 'wake', text: 'hello' }] : null);
  }
}

test('the transcript route reads only the goal’s own sessions, and each wake records its session and cache use', async () => {
  const transcripts = new FakeTranscripts();
  const system = buildSystem(loadConfig({ dbPath: ':memory:', auth: { enabled: false } as never }), {
    worktrees: new FakeWorktreeManager(),
    supervisorTranscripts: transcripts,
  });
  const store = system.store.supervisor;
  store.ensure(12);
  store.startWake(12, 'w1', SESSION_B);
  store.endWake('w1', 'ok', {
    costUsd: 0.1,
    inputTokens: 1000,
    outputTokens: 10,
    cacheReadTokens: 800,
    cacheCreationTokens: 50,
  });
  store.startWake(12, 'w2', SESSION_A);
  store.setNotes(12, 'remember this');
  const { app } = await buildApp(system);

  const goal = (await app.inject({ method: 'GET', url: '/api/supervisor/goal/12' })).json() as SupervisorGoalPayload;
  assert.equal(goal.notes, 'remember this');
  assert.deepEqual(
    goal.sessions.map((s) => [s.sessionId, s.wakes]),
    [
      [SESSION_A, 1],
      [SESSION_B, 1],
    ],
  );
  assert.deepEqual(
    goal.wakes.map((w) => [w.wakeId, w.sessionId, w.cacheReadTokens]),
    [
      ['w2', SESSION_A, null],
      ['w1', SESSION_B, 800],
    ],
  );

  const newest = (
    await app.inject({ method: 'GET', url: '/api/supervisor/goal/12/transcript' })
  ).json() as SupervisorTranscriptPayload;
  assert.equal(newest.session, SESSION_A, 'the session in use when none is named');
  assert.equal(newest.entries?.length, 1);

  const older = (
    await app.inject({ method: 'GET', url: `/api/supervisor/goal/12/transcript?session=${SESSION_B}` })
  ).json() as SupervisorTranscriptPayload;
  assert.equal(older.entries, null, 'a session with nothing saved on this machine');

  const foreign = await app.inject({ method: 'GET', url: '/api/supervisor/goal/13/transcript?session=' + SESSION_A });
  assert.equal(foreign.statusCode, 400);
  assert.deepEqual(transcripts.asked, [SESSION_A, SESSION_B], 'a session not the goal’s is never read');
  await app.close();
  system.store.close();
});

test('an offered move keeps the time it was first offered while it stays on the menu', () => {
  const menus = new SupervisorMenus();
  const item = { key: 'k', rule: 'r', type: 'no_op', summary: 's' };
  menus.replace(new Map([[7, [item]]]), '2026-01-01T00:00:00.000Z');
  menus.replace(new Map([[7, [item]]]), '2026-01-01T00:05:00.000Z');
  assert.equal(menus.offered([])[0]?.since, '2026-01-01T00:00:00.000Z');
  menus.replace(new Map(), '2026-01-01T00:06:00.000Z');
  menus.replace(new Map([[7, [item]]]), '2026-01-01T00:07:00.000Z');
  assert.equal(menus.offered([])[0]?.since, '2026-01-01T00:07:00.000Z', 'a move that left and came back starts again');
});
