import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { modelArgs } from '../src/agents/agentProtocol.js';
import { readingTurnArgs } from '../src/agents/readingTurn.js';
import type { Spawner, StreamChild } from '../src/agents/streamJsonSession.js';
import { loadConfig } from '../src/config/config.js';
import { ClaudeInboxBrain } from '../src/inbox/runner.js';
import { ClaudeTeamsScanner, teamsSettings } from '../src/inbox/teams.js';
import { ClaudeSupervisorBrain } from '../src/supervisor/runner.js';
import type { Config } from '../src/config/config.js';

class SilentChild extends EventEmitter implements StreamChild {
  pid = 1;
  stdout = { on: () => undefined } as unknown as NodeJS.ReadableStream;
  stderr = null;
  stdin = { write: () => true, end: () => undefined } as unknown as NodeJS.WritableStream;
  override on(event: 'exit', cb: (code: number | null) => void): this {
    return super.on(event, cb);
  }
  kill(): void {
    this.emit('exit', null);
  }
}

function recording(): { spawn: Spawner; args: string[][] } {
  const args: string[][] = [];
  return {
    args,
    spawn: (_command, a) => {
      args.push(a);
      return new SilentChild();
    },
  };
}

function flag(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

test('an empty effort carries no --effort flag; a set one carries it', () => {
  assert.deepEqual(modelArgs('haiku', ''), ['--model', 'haiku']);
  assert.deepEqual(modelArgs('haiku', '  '), ['--model', 'haiku']);
  assert.deepEqual(modelArgs('sonnet', 'low'), ['--model', 'sonnet', '--effort', 'low']);
});

test('a reading turn with an empty effort passes the model alone', () => {
  const args = readingTurnArgs({
    cwd: '/repo',
    systemPrompt: () => 'p',
    policy: () => ({ model: 'haiku', effort: '', mcpConfig: '' }),
  });
  assert.equal(flag(args, '--model'), 'haiku');
  assert.ok(!args.includes('--effort'));
});

test('a supervisor turn with an empty effort passes the model alone', async () => {
  const rec = recording();
  const brain = new ClaudeSupervisorBrain({
    command: 'claude',
    cwd: '/repo',
    model: 'haiku',
    effort: '',
    systemPrompt: () => 's',
    channel: { open: () => ({ token: 't', configPath: '/tmp/t.json', why: null }), release: () => undefined },
    spawn: rec.spawn,
    reap: () => undefined,
    turnLimitMs: 20,
    exitGraceMs: 5,
  });
  await brain.runTurn({ goal: 1, wakeId: 'w', message: 'm', sessionId: 's', resume: false, tools: [] });
  assert.equal(flag(rec.args[0]!, '--model'), 'haiku');
  assert.ok(!rec.args[0]!.includes('--effort'));
});

test('every fleet-wide turn accepts an empty effort, and refuses one that is not a string', () => {
  const config = loadConfig({
    supervisor: { effort: '' },
    priorities: { effort: '' },
    standup: { effort: '' },
    signals: { effort: '' },
    inbox: { effort: '' },
  } as unknown as Partial<Config>);
  assert.equal(config.supervisor.effort, '');
  assert.equal(config.inbox.effort, '');
  for (const block of ['supervisor', 'priorities', 'standup', 'signals', 'inbox'])
    assert.throws(
      () => loadConfig({ [block]: { effort: 3 } } as unknown as Partial<Config>),
      new RegExp(`${block}\\.effort`),
    );
  for (const block of ['supervisor', 'priorities', 'standup', 'signals', 'inbox'])
    assert.throws(
      () => loadConfig({ [block]: { effort: 'hgih' } } as unknown as Partial<Config>),
      new RegExp(`${block}\\.effort`),
    );
  assert.throws(() => loadConfig({ inbox: { model: '' } } as unknown as Partial<Config>), /inbox\.model/);
});

test('the inbox sort runs on the configured model and effort, sonnet at low by default', () => {
  assert.deepEqual(loadConfig().inbox, { model: 'sonnet', effort: 'low' });
  const rec = recording();
  const brain = new ClaudeInboxBrain({
    command: 'claude',
    cwd: '/repo',
    systemPrompt: () => 'sort',
    matchPrompt: () => 'match',
    policy: loadConfig({ inbox: { model: 'haiku', effort: '' } }).inbox,
    spawn: rec.spawn,
    reap: () => undefined,
  });
  void brain.sort({ message: 'm', readable: '/drops' });
  brain.stop();
  assert.equal(flag(rec.args[0]!, '--model'), 'haiku');
  assert.ok(!rec.args[0]!.includes('--effort'));
});

test('the Teams scan runs on inboxTeams.model and .effort, sonnet at low by default', () => {
  const base = { mcpConfig: 'x', readTools: ['mcp__t__read'], chats: ['a'] };
  const plain = teamsSettings(base);
  assert.ok(plain !== null && 'ok' in plain);
  assert.equal(plain.ok.model, 'sonnet');
  assert.equal(plain.ok.effort, 'low');
  for (const bad of [{ effort: 'hgih' }, { effort: 3 }, { model: 3 }]) {
    const off = teamsSettings({ ...base, ...bad } as unknown as typeof base);
    assert.ok(off !== null && 'off' in off, JSON.stringify(bad));
  }
  const set = teamsSettings({ ...base, model: 'haiku', effort: '' });
  assert.ok(set !== null && 'ok' in set);
  const rec = recording();
  const scanner = new ClaudeTeamsScanner({
    command: 'claude',
    cwd: '/repo',
    systemPrompt: () => 'scan',
    settings: set.ok,
    spawn: rec.spawn,
    reap: () => undefined,
  });
  void scanner.scan({ message: 'm' });
  scanner.stop?.();
  assert.equal(flag(rec.args[0]!, '--model'), 'haiku');
  assert.ok(!rec.args[0]!.includes('--effort'));
});
