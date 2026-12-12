import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Hub, type ServerEvent } from '../src/server/hub.js';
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
    supervisor: { feed: new EventEmitter(), events: new EventEmitter() },
  } as unknown as System;
  return { system, agents, localRun, localRunWatch, errors, readying };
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

test('agent output goes only to sockets subscribed to that agent, and nothing goes out for anyone else', () => {
  const { system, agents } = fakeSystem();
  const hub = new Hub(system);
  const watching = fakeSocket();
  const idle = fakeSocket();
  hub.add(watching.socket);
  hub.add(idle.socket);
  const agentId = 'agent_1';

  agents.emit('output', { agentId, delta: 'hello world\n' });
  assert.deepEqual(watching.sent, [], 'no frame of any kind before a subscription');
  assert.deepEqual(idle.sent, []);

  hub.handleClientMessage(watching.socket, JSON.stringify({ type: 'subscribe', agentId }));
  agents.emit('output', { agentId, delta: 'more text' });
  agents.emit('output', { agentId: 'agent_other', delta: 'elsewhere\n' });
  assert.deepEqual(watching.sent, [{ type: 'agent:output', agentId, delta: 'more text' }]);
  assert.deepEqual(idle.sent, [], 'an unsubscribed socket is sent nothing for output');

  hub.handleClientMessage(watching.socket, JSON.stringify({ type: 'unsubscribe', agentId }));
  watching.sent.length = 0;
  agents.emit('output', { agentId, delta: 'silent\n' });
  assert.deepEqual(watching.sent, [], 'unsubscribe should stop output frames');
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
