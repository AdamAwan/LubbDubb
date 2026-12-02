import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Hub, type HubClock, type ServerEvent } from '../src/server/hub.js';
import type { System } from '../src/system/system.js';
import type { WebSocket } from 'ws';

const OPEN = 1;

function fakeSystem(): {
  system: System;
  agents: EventEmitter;
  localRun: EventEmitter;
  localRunWatch: EventEmitter;
  errors: EventEmitter;
  readying: EventEmitter;
} {
  const agents = new EventEmitter();
  const localRun = new EventEmitter();
  const localRunWatch = new EventEmitter();
  const errors = new EventEmitter();
  const readying = new EventEmitter();
  const system = {
    harness: new EventEmitter(),
    agents,
    escalations: new EventEmitter(),
    errors,
    localRun,
    localRunWatch,
    readying,
    localValidations: new EventEmitter(),
    remoteRuns: new EventEmitter(),
    desktop: new EventEmitter(),
    listener: new EventEmitter(),
  } as unknown as System;
  return { system, agents, localRun, localRunWatch, errors, readying };
}

class FakeHubClock implements HubClock {
  at = 0;
  private timers: { due: number; fn: () => void }[] = [];

  now(): number {
    return this.at;
  }

  after(ms: number, fn: () => void): () => void {
    const timer = { due: this.at + ms, fn };
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((t) => t !== timer);
    };
  }

  pending(): number {
    return this.timers.length;
  }

  advance(ms: number): void {
    this.at += ms;
    const due = this.timers.filter((t) => t.due <= this.at);
    this.timers = this.timers.filter((t) => t.due > this.at);
    for (const t of due) t.fn();
  }
}

function tailsOf(sent: ServerEvent[]): string[] {
  return sent
    .filter((e): e is Extract<ServerEvent, { type: 'agent:tail' }> => e.type === 'agent:tail')
    .map((e) => e.line);
}

function fakeSocket(): { socket: WebSocket; sent: ServerEvent[] } {
  const sent: ServerEvent[] = [];
  const socket = {
    OPEN,
    readyState: OPEN,
    send: (raw: string) => sent.push(JSON.parse(raw) as ServerEvent),
    on: () => {},
  } as unknown as WebSocket;
  return { socket, sent };
}

test('unsubscribed socket gets agent:tail but not agent:output; subscribing unlocks output', () => {
  const { system, agents } = fakeSystem();
  const hub = new Hub(system);
  const { socket, sent } = fakeSocket();
  hub.add(socket);

  const agentId = 'agent_1';

  agents.emit('output', { agentId, delta: 'hello world\n' });
  assert.equal(
    sent.filter((e) => e.type === 'agent:output').length,
    0,
    'unsubscribed socket must not receive agent:output',
  );
  const tail = sent.find((e) => e.type === 'agent:tail');
  assert.ok(tail, 'unsubscribed socket should receive agent:tail');
  assert.equal(tail.type === 'agent:tail' && tail.line, 'hello world');
  assert.equal(tail.type === 'agent:tail' && tail.agentId, agentId);

  hub.handleClientMessage(socket, JSON.stringify({ type: 'subscribe', agentId }));
  sent.length = 0;
  agents.emit('output', { agentId, delta: 'more text' });
  const out = sent.find((e) => e.type === 'agent:output');
  assert.ok(out, 'subscribed socket should receive agent:output');
  assert.equal(out.type === 'agent:output' && out.delta, 'more text');

  hub.handleClientMessage(socket, JSON.stringify({ type: 'unsubscribe', agentId }));
  sent.length = 0;
  agents.emit('output', { agentId, delta: 'silent\n' });
  assert.equal(sent.filter((e) => e.type === 'agent:output').length, 0, 'unsubscribe should stop output frames');
});

test('agent:tail carries the last non-empty line across delta boundaries and caps at 200 chars', () => {
  const { system, agents } = fakeSystem();
  const clock = new FakeHubClock();
  const hub = new Hub(system, clock);
  const { socket, sent } = fakeSocket();
  hub.add(socket);
  const agentId = 'agent_2';

  agents.emit('output', { agentId, delta: 'first line\nsecond ' });
  clock.advance(1_000);
  agents.emit('output', { agentId, delta: 'half\n' });
  clock.advance(1_000);
  assert.equal(tailsOf(sent).at(-1), 'second half');

  sent.length = 0;
  agents.emit('output', { agentId, delta: 'x'.repeat(500) + '\n' });
  assert.equal(tailsOf(sent).at(-1)!.length, 200);
});

test('agent:tail is not sent again for a line that has not changed', () => {
  const { system, agents } = fakeSystem();
  const clock = new FakeHubClock();
  const hub = new Hub(system, clock);
  const { socket, sent } = fakeSocket();
  hub.add(socket);
  const agentId = 'agent_same';

  agents.emit('output', { agentId, delta: 'building\n' });
  clock.advance(5_000);
  agents.emit('output', { agentId, delta: '\n' });
  agents.emit('output', { agentId, delta: '   \n' });
  clock.advance(5_000);
  assert.deepEqual(tailsOf(sent), ['building'], 'blank output leaves the line as it was, so nothing goes out');
  assert.equal(clock.pending(), 0);
});

test('agent:tail goes out at most once a second per agent, and the last line always arrives', () => {
  const { system, agents } = fakeSystem();
  const clock = new FakeHubClock();
  const hub = new Hub(system, clock);
  const { socket, sent } = fakeSocket();
  hub.add(socket);

  for (let i = 1; i <= 30; i++) {
    agents.emit('output', { agentId: 'a', delta: `step ${i}\n` });
    agents.emit('output', { agentId: 'b', delta: `other ${i}\n` });
    clock.advance(20);
  }
  assert.deepEqual(tailsOf(sent), ['step 1', 'other 1'], 'the first line of each goes out at once');

  clock.advance(1_000);
  assert.deepEqual(tailsOf(sent).slice(2), ['step 30', 'other 30'], 'the trailing edge carries the latest line');
  assert.equal(clock.pending(), 0);
});

test('an agent finishing sends its held line and clears its timer; closing the hub clears the rest', () => {
  const { system, agents } = fakeSystem();
  const clock = new FakeHubClock();
  const hub = new Hub(system, clock);
  const { socket, sent } = fakeSocket();
  hub.add(socket);

  agents.emit('output', { agentId: 'a', delta: 'one\n' });
  agents.emit('output', { agentId: 'a', delta: 'final\n' });
  agents.emit('output', { agentId: 'b', delta: 'one\n' });
  agents.emit('output', { agentId: 'b', delta: 'two\n' });
  assert.equal(clock.pending(), 2);

  agents.emit('done', { agentId: 'a', taskId: 't', status: 'done' });
  assert.deepEqual(tailsOf(sent), ['one', 'one', 'final']);
  assert.equal(clock.pending(), 1);

  hub.close();
  assert.equal(clock.pending(), 0, 'nothing is left armed once the hub is closed');
  clock.advance(5_000);
  assert.deepEqual(tailsOf(sent), ['one', 'one', 'final']);
});

test('agent:tail strips ANSI escape codes so the fleet-card preview stays clean', () => {
  const { system, agents } = fakeSystem();
  const hub = new Hub(system);
  const { socket, sent } = fakeSocket();
  hub.add(socket);
  const agentId = 'agent_ansi';

  agents.emit('output', { agentId, delta: '\x1b[36m⚙ Bash\x1b[0m npm run check\n' });
  const tail = sent.filter((e): e is Extract<ServerEvent, { type: 'agent:tail' }> => e.type === 'agent:tail').at(-1)!;
  assert.ok(!tail.line.includes('\x1b['), 'no raw escape sequences in the preview line');
  assert.ok(tail.line.includes('⚙ Bash'), 'keeps the visible label text');
  assert.ok(tail.line.includes('npm run check'));
});

test('the local run gets one coalesced refetch, however much it says', async () => {
  const { system, localRun } = fakeSystem();
  const hub = new Hub(system);
  const { socket, sent } = fakeSocket();
  hub.add(socket);

  for (let i = 0; i < 50; i++) localRun.emit('changed');
  assert.deepEqual(sent, [], 'nothing goes out while the window is open');

  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.deepEqual(sent, [{ type: 'dirty', sections: ['harness'] }]);
});

test('the watch’s readings ride the local run’s coalescer, not a second one', async () => {
  const { system, localRun, localRunWatch } = fakeSystem();
  const hub = new Hub(system);
  const { socket, sent } = fakeSocket();
  hub.add(socket);

  for (let i = 0; i < 50; i++) localRun.emit('changed');
  for (let i = 0; i < 50; i++) localRunWatch.emit('changed');
  assert.deepEqual(sent, []);
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.deepEqual(sent, [{ type: 'dirty', sections: ['harness'] }]);
});

test('a dirty is scoped only where the signal provably touches one section', () => {
  const { system, agents, errors, readying } = fakeSystem();
  const hub = new Hub(system);
  const { socket, sent } = fakeSocket();
  hub.add(socket);

  const dirtyFor = (emit: () => void): (readonly string[] | undefined)[] => {
    sent.length = 0;
    emit();
    return sent.filter((e): e is Extract<ServerEvent, { type: 'dirty' }> => e.type === 'dirty').map((e) => e.sections);
  };

  assert.deepEqual(
    dirtyFor(() => agents.emit('files', {})),
    [['fleet']],
  );
  assert.deepEqual(
    dirtyFor(() => agents.emit('usage', {})),
    [['fleet']],
  );
  assert.deepEqual(
    dirtyFor(() => agents.emit('progress', {})),
    [['fleet']],
  );
  assert.deepEqual(
    dirtyFor(() => readying.emit('changed')),
    [['fleet']],
  );
  assert.deepEqual(
    dirtyFor(() => agents.emit('conclusion', {})),
    [['goals', 'asks', 'listener']],
  );
  assert.deepEqual(
    dirtyFor(() => agents.emit('retrospective', {})),
    [['goals', 'asks', 'listener']],
  );
  assert.deepEqual(
    dirtyFor(() => errors.emit('logged', { message: 'x' })),
    [['activity']],
  );

  assert.deepEqual(
    dirtyFor(() => agents.emit('done', { agentId: 'a', taskId: 't', status: 'done' })),
    [undefined],
  );
  assert.deepEqual(
    dirtyFor(() => agents.emit('status', { agentId: 'a', taskId: 't', status: 'running' })),
    [undefined],
  );
});

test('malformed and unknown client frames are ignored', () => {
  const { system, agents } = fakeSystem();
  const hub = new Hub(system);
  const { socket, sent } = fakeSocket();
  hub.add(socket);
  const agentId = 'agent_3';

  hub.handleClientMessage(socket, 'not json');
  hub.handleClientMessage(socket, JSON.stringify({ type: 'subscribe' }));
  hub.handleClientMessage(socket, JSON.stringify({ type: 'bogus', agentId }));

  agents.emit('output', { agentId, delta: 'data' });
  assert.equal(sent.filter((e) => e.type === 'agent:output').length, 0, 'no subscription should have been recorded');
});

test('a write on the desktop channel reaches the cockpit as the matching route’s broadcast', () => {
  const { system } = fakeSystem();
  const hub = new Hub(system);
  const { socket, sent } = fakeSocket();
  hub.add(socket);

  (system.desktop as unknown as EventEmitter).emit('changed', { type: 'world:changed' });
  (system.desktop as unknown as EventEmitter).emit('changed', { type: 'dirty', sections: ['plans'] });
  assert.deepEqual(sent, [{ type: 'world:changed' }, { type: 'dirty', sections: ['plans', 'asks', 'listener'] }]);
});

test('a change in the listen loop refreshes its own section and not the asks', () => {
  const { system } = fakeSystem();
  const hub = new Hub(system);
  const { socket, sent } = fakeSocket();
  hub.add(socket);

  (system.listener as unknown as EventEmitter).emit('changed');
  assert.deepEqual(sent, [{ type: 'dirty', sections: ['listener'] }]);
});
