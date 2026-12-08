import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BRIDGE_PATH } from '../src/mcp/server.js';

type Frame = { id?: unknown; method?: string; result?: { isError?: boolean; tools?: unknown }; error?: unknown };

function pipePath(dir: string): string {
  return process.platform === 'win32' ? `\\\\.\\pipe\\lubbdubb-bridge-test-${randomUUID()}` : join(dir, 'h.sock');
}

function fakeHarness(path: string, token: string, answer: (frame: Frame) => Frame | null): Promise<Server> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.setEncoding('utf8');
    let buffer = '';
    let identified = false;
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const frame = JSON.parse(buffer.slice(0, nl)) as Frame & { token?: string };
        buffer = buffer.slice(nl + 1);
        if (!identified) {
          identified = frame.token === token;
          if (!identified) socket.destroy();
          continue;
        }
        const reply = answer(frame);
        if (reply) socket.write(JSON.stringify(reply) + '\n');
      }
    });
  });
  const close = server.close.bind(server);
  server.close = ((cb?: (err?: Error) => void) => {
    for (const socket of sockets) socket.destroy();
    return close(cb);
  }) as Server['close'];
  return new Promise((resolve) => server.listen(path, () => resolve(server)));
}

test('a desktop bridge outlives a harness restart: the waiting call is refused, the next one reaches the new harness', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-bridge-'));
  const credentialPath = join(dir, 'desktop.json');
  const writeCredential = (socket: string, token: string): void =>
    writeFileSync(credentialPath, JSON.stringify({ lubbdubb: 1, socket, token }));

  const first = pipePath(dir);
  writeCredential(first, 'one');
  const harnessOne = await fakeHarness(first, 'one', (frame) =>
    frame.method === 'tools/call' ? null : { id: frame.id, result: {} },
  );

  const bridge = spawn(process.execPath, [BRIDGE_PATH, '--desktop'], {
    env: { ...process.env, LUBBDUBB_DESKTOP_CREDENTIAL: credentialPath },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const frames: Frame[] = [];
  let waiting: { until: (f: Frame) => boolean; resolve: (f: Frame) => void } | null = null;
  let buffer = '';
  bridge.stdout.setEncoding('utf8');
  bridge.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const frame = JSON.parse(buffer.slice(0, nl)) as Frame;
      buffer = buffer.slice(nl + 1);
      frames.push(frame);
      if (waiting?.until(frame)) waiting.resolve(frame);
    }
  });
  const next = (until: (f: Frame) => boolean): Promise<Frame> =>
    new Promise((resolve, reject) => {
      const seen = frames.find(until);
      if (seen) return resolve(seen);
      const timer = setTimeout(() => reject(new Error('no frame in time')), 10_000);
      waiting = {
        until,
        resolve: (f) => {
          clearTimeout(timer);
          resolve(f);
        },
      };
    });
  const send = (frame: unknown): void => void bridge.stdin.write(JSON.stringify(frame) + '\n');

  try {
    send({ jsonrpc: '2.0', id: 1, method: 'initialize' });
    await next((f) => f.id === 1);

    send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'ask_wait', arguments: {} } });
    await new Promise((r) => setTimeout(r, 200));
    await new Promise<void>((resolve) => harnessOne.close(() => resolve()));

    const refused = await next((f) => f.id === 2);
    assert.equal(refused.result?.isError, true, 'the call that was waiting is answered, not left hanging');

    const second = pipePath(dir);
    writeCredential(second, 'two');
    const harnessTwo = await fakeHarness(second, 'two', (frame) => ({ id: frame.id, result: { tools: 'new' } }));
    try {
      send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ask_wait', arguments: {} } });
      const answered = await next((f) => f.id === 3);
      assert.equal(answered.result?.tools, 'new', 'the next call reaches the restarted harness on its new token');
      assert.ok(
        frames.some((f) => f.method === 'notifications/tools/list_changed'),
        'claude is told to re-list, since an update may change the tools',
      );
      assert.equal(bridge.exitCode, null, 'the bridge is still running');
    } finally {
      await new Promise<void>((resolve) => harnessTwo.close(() => resolve()));
    }
  } finally {
    bridge.kill();
  }
});

test('a desktop bridge with no harness to reach still exits quietly at spawn', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-bridge-'));
  const bridge = spawn(process.execPath, [BRIDGE_PATH, '--desktop'], {
    env: { ...process.env, LUBBDUBB_DESKTOP_CREDENTIAL: join(dir, 'missing.json') },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const code = await new Promise<number | null>((resolve) => bridge.on('exit', resolve));
  assert.equal(code, 0);
});
