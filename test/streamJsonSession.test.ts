import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { StreamJsonSession, type Spawner, type StreamChild } from '../src/agents/streamJsonSession.js';

class FakeChild extends EventEmitter implements StreamChild {
  pid = 4242;
  writes: string[] = [];
  killed = false;
  private stdoutEmitter = new EventEmitter();
  stdout = {
    on: (ev: string, cb: (d: string) => void) => this.stdoutEmitter.on(ev, cb),
  } as unknown as NodeJS.ReadableStream;
  stderr = null;
  stdin = { write: (d: string) => this.writes.push(d), end: () => {} } as unknown as NodeJS.WritableStream;

  emitLine(obj: unknown): void {
    this.stdoutEmitter.emit('data', JSON.stringify(obj) + '\n');
  }
  override on(event: 'exit', cb: (code: number | null) => void): this {
    return super.on(event, cb);
  }
  kill(): void {
    this.killed = true;
    this.emit('exit', 143);
  }
}

function fakeSpawner(): { spawner: Spawner; child: FakeChild } {
  const child = new FakeChild();
  const spawner: Spawner = () => child;
  return { spawner, child };
}

function assistant(text: string) {
  return { type: 'assistant', message: { content: [{ type: 'text', text }] } };
}
const result = { type: 'result', subtype: 'success' };

test('emits assistant text as output', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  const out: string[] = [];
  s.on('output', (d: string) => out.push(d));
  s.start();
  child.emitLine(assistant('Hello there'));
  assert.deepEqual(out, ['Hello there']);
});

test('DONE sentinel at turn end finishes the session', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  let done = false;
  s.on('done', () => (done = true));
  s.start();
  child.emitLine(assistant('all set @@LUBBDUBB_DONE@@'));
  child.emitLine(result);
  assert.equal(done, true);
  assert.equal(s.status, 'done');
});

test('WAITING sentinel at turn end parks the session with the reason', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  let reason: string | null = null;
  s.on('waiting', (r: string) => (reason = r));
  s.start();
  child.emitLine(assistant('Which DB? @@LUBBDUBB_WAITING:Postgres or MySQL?@@'));
  child.emitLine(result);
  assert.equal(s.status, 'waiting');
  assert.equal(reason, 'Postgres or MySQL?');
});

test('a turn ending with no sentinel is a stall, not a question', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  let waited = false;
  const stalls: string[] = [];
  s.on('waiting', () => (waited = true));
  s.on('stalled', (lastWords: string) => stalls.push(lastWords));
  s.start();
  child.emitLine(assistant('Kicked off the build; waiting for it to go green.'));
  child.emitLine(result);
  assert.equal(waited, false, 'no question was asked, so none is reported');
  assert.deepEqual(stalls, ['Kicked off the build; waiting for it to go green.'], 'its last words ride along');
  assert.equal(s.status, 'waiting', 'the session really has stopped, whatever is done about it');
});

test('send writes a JSON user message and un-parks', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  s.start();
  child.emitLine(assistant('@@LUBBDUBB_WAITING:go?@@'));
  child.emitLine(result);
  assert.equal(s.status, 'waiting');
  s.send('yes, proceed');
  assert.equal(s.status, 'running');
  const sent = JSON.parse(child.writes.at(-1)!.trim());
  assert.equal(sent.type, 'user');
  assert.equal(sent.message.content, 'yes, proceed');
});

test('multi-turn: WAITING then answer then DONE', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  const statuses: string[] = [];
  s.on('status', (st: string) => statuses.push(st));
  s.start();
  child.emitLine(assistant('@@LUBBDUBB_WAITING:lang?@@'));
  child.emitLine(result);
  s.send('typescript');
  child.emitLine(assistant('done now @@LUBBDUBB_DONE@@'));
  child.emitLine(result);
  assert.equal(s.status, 'done');
  assert.deepEqual(statuses, ['running', 'waiting', 'running', 'done']);
});

test('sentinels are stripped from displayed output', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  const out: string[] = [];
  s.on('output', (d: string) => out.push(d));
  s.start();
  child.emitLine(assistant('all set @@LUBBDUBB_DONE@@'));
  const joined = out.join('');
  assert.ok(joined.includes('all set'), 'keeps the prose');
  assert.ok(!joined.includes('@@LUBBDUBB_DONE@@'), 'strips the sentinel');
});

test('renders tool calls with a label instead of dropping them', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  const out: string[] = [];
  s.on('output', (d: string) => out.push(d));
  s.start();
  child.emitLine({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls -la' } }] },
  });
  const joined = out.join('');
  assert.ok(joined.includes('Bash'), 'shows the tool name');
  assert.ok(joined.includes('ls -la'), 'shows the command');
});

test('renders tool results delivered as user events', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  const out: string[] = [];
  s.on('output', (d: string) => out.push(d));
  s.start();
  child.emitLine({
    type: 'user',
    message: { content: [{ type: 'tool_result', content: 'file-a\nfile-b' }] },
  });
  const joined = out.join('');
  assert.ok(joined.includes('file-a'), 'shows tool output');
});

test('does not echo our own typed input back into the transcript', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  const out: string[] = [];
  s.on('output', (d: string) => out.push(d));
  s.start();
  child.emitLine({ type: 'user', message: { content: 'go build the thing' } });
  assert.equal(out.join(''), '');
});

test('non-zero exit without done is a failure', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  let failed = false;
  s.on('failed', () => (failed = true));
  s.start();
  child.emit('exit', 1);
  assert.equal(failed, true);
  assert.equal(s.status, 'failed');
});

function rejected() {
  return {
    type: 'rate_limit_event',
    rate_limit_info: {
      status: 'rejected',
      resetsAt: Math.floor((Date.now() + 3_600_000) / 1000),
      rateLimitType: 'five_hour',
      overageStatus: 'allowed',
      isUsingOverage: false,
    },
  };
}

test('a second usage limit after a resume parks the session again', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  let limited = 0;
  s.on('limited', () => (limited += 1));
  s.start();
  child.emitLine(rejected());
  child.emitLine({ type: 'result', subtype: 'error_during_execution', is_error: true });
  assert.equal(limited, 1);
  s.send('carry on');
  assert.equal(s.status, 'running');
  child.emitLine(rejected());
  child.emitLine({ type: 'result', subtype: 'error_during_execution', is_error: true });
  assert.equal(limited, 2);
  assert.equal(s.status, 'waiting');
});

test('a launch error from the child is a failure carrying the reason, not an unhandled throw', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  const out: string[] = [];
  const exits: number[] = [];
  s.on('output', (d: string) => out.push(d));
  s.on('exit', (code: number) => exits.push(code));
  s.start();
  child.emit('error', new Error('spawn claude ENOENT'));
  assert.equal(s.status, 'failed');
  assert.deepEqual(exits, [1]);
  assert.match(out.join(''), /Failed to launch claude: spawn claude ENOENT/);
});

test('an error from a child that has already exited announces nothing further', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  const exits: number[] = [];
  s.on('exit', (code: number) => exits.push(code));
  s.start();
  child.emit('exit', 0);
  child.emit('error', new Error('kill EPERM'));
  assert.equal(s.status, 'done');
  assert.deepEqual(exits, [0]);
});

test('a write to a child that has gone is reported on the transcript, not thrown, and its exit still decides', () => {
  const { spawner, child } = fakeSpawner();
  const stdin = new EventEmitter();
  child.stdin = Object.assign(stdin, { write: () => true, end: () => {} }) as unknown as NodeJS.WritableStream;
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  const out: string[] = [];
  const exits: number[] = [];
  s.on('output', (d: string) => out.push(d));
  s.on('exit', (code: number) => exits.push(code));
  s.start();
  stdin.emit('error', new Error('write EPIPE'));
  assert.match(out.join(''), /Could not write to claude: write EPIPE/);
  assert.equal(s.status, 'running');
  child.emit('exit', 127);
  assert.equal(s.status, 'failed');
  assert.deepEqual(exits, [127]);
});

test('a launch error followed by an exit announces one exit', () => {
  const { spawner, child } = fakeSpawner();
  const s = new StreamJsonSession({ command: 'claude', args: [], cwd: '/tmp' }, spawner);
  const exits: number[] = [];
  s.on('exit', (code: number) => exits.push(code));
  s.start();
  child.emit('error', new Error('spawn claude ENOENT'));
  child.emit('exit', -4058);
  assert.deepEqual(exits, [1]);
});
