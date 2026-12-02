import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config/config.js';
import { buildSystem } from '../src/system/system.js';
import { buildApp } from '../src/server/app.js';
import { FakePtyBackend } from '../src/pty/fakeBackend.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import type { WorldSnapshot } from '../src/types.js';

function build() {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-background-cycle-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      agentMode: 'raw',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), backend: new FakePtyBackend(), errorMirror: () => {} },
  );
}

test('a route replies while the cycle it started is still reading the world', async () => {
  const system = build();
  const { app } = await buildApp(system);
  const read = system.connector.getState.bind(system.connector);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  system.connector.getState = async (plan) => {
    await held;
    return read(plan);
  };
  const ended: string[] = [];
  system.harness.on('cycle:end', (r) => ended.push(r.cycleId));
  try {
    const res = await app.inject({ method: 'POST', url: '/api/upnext/order', payload: { origins: [] } });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { ok: true }, 'the reply carries the write, never a cycle report');
    assert.equal(system.harness.inFlightCycle?.where, 'reading the world', 'the cycle is still out');
    assert.deepEqual(ended, []);

    release();
    await system.harness.idle();
    assert.equal(system.harness.inFlightCycle, null);
    assert.equal(ended.length, 1);
    assert.match(ended[0]!, /^cyc_/);
  } finally {
    release();
    await system.harness.idle();
    await app.close();
    system.store.close();
  }
});

test('POST /api/pulse still answers with the cycle it ran', async () => {
  const system = build();
  const { app } = await buildApp(system);
  try {
    const res = await app.inject({ method: 'POST', url: '/api/pulse' });
    assert.equal(res.statusCode, 200);
    assert.match(res.json().report.cycleId, /^cyc_/);
    assert.equal(system.harness.inFlightCycle, null);
  } finally {
    await app.close();
    system.store.close();
  }
});

test('a background cycle that fails is recorded on the error log', async () => {
  const system = build();
  const { app } = await buildApp(system);
  system.connector.getState = async (): Promise<WorldSnapshot> => {
    throw new Error('tracker went away');
  };
  try {
    const res = await app.inject({ method: 'POST', url: '/api/upnext/order', payload: { origins: [] } });
    assert.equal(res.statusCode, 200, 'the route already replied; the failure is the cycle’s');
    await system.harness.idle();
    const logged = system.store.errors.listErrorsSince('1970-01-01T00:00:00.000Z');
    assert.ok(
      logged.some((e) => e.source === 'cycle' && /failed: tracker went away/.test(e.message)),
      logged.map((e) => e.message).join('\n'),
    );
  } finally {
    await app.close();
    system.store.close();
  }
});

test('a cycle that rejects outside its own guard is recorded, not left unhandled', async () => {
  const system = build();
  system.harness.runCycle = async () => {
    throw new Error('rejected before the cycle began');
  };
  try {
    system.harness.startCycle('manual');
    await new Promise((resolve) => setImmediate(resolve));
    const logged = system.store.errors.listErrorsSince('1970-01-01T00:00:00.000Z');
    assert.deepEqual(
      logged.map((e) => [e.source, e.message]),
      [['cycle', 'A manual cycle started in the background failed: rejected before the cycle began']],
    );
  } finally {
    system.store.close();
  }
});

test('a click after the harness has stopped starts no cycle', async () => {
  const system = build();
  const { app } = await buildApp(system);
  const started: string[] = [];
  system.harness.on('cycle:start', (e) => started.push(e.cycleId));
  try {
    system.harness.stop();
    const res = await app.inject({ method: 'POST', url: '/api/upnext/order', payload: { origins: [] } });
    assert.equal(res.statusCode, 200);
    system.harness.startCycle('manual');
    assert.equal(system.harness.inFlightCycle, null);
    await system.harness.idle();
    assert.deepEqual(started, [], 'nothing runs against a store the shutdown is about to close');
    const report = await system.harness.runCycle('manual');
    assert.equal(report.cycleId, 'stopped');
  } finally {
    await app.close();
    system.store.close();
  }
});
