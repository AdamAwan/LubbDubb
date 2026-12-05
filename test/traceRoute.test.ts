import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/server/app.js';
import type { TracePayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem } from './support/system.js';

test('the trace route follows a decision, refuses a malformed subject and answers 404 for an unknown one', async () => {
  const system = buildSystem(loadConfig({ dbPath: ':memory:', auth: { enabled: false } as never }), {
    worktrees: new FakeWorktreeManager(),
  });
  const decision = system.store.decisions.recordDecision({
    cycleId: 'cyc-1',
    action: { type: 'no_op', reason: 'nothing to do', rule: 'idle' },
    outcome: 'executed',
    detail: 'No-op: nothing to do',
  });
  const { app } = await buildApp(system);

  const found = await app.inject({ method: 'GET', url: `/api/trace?of=decision:${decision.id}` });
  assert.equal(found.statusCode, 200);
  const trace = found.json() as TracePayload;
  assert.deepEqual(
    trace.steps.map((s) => [s.actor, s.title]),
    [
      ['rules', 'Rule idle offered it'],
      ['executor', 'Cycle cyc-1 ran it'],
    ],
  );
  assert.equal(trace.pickId, null, 'a pass-through decision has no pick');

  assert.equal((await app.inject({ method: 'GET', url: '/api/trace?of=whatever' })).statusCode, 400);
  assert.equal((await app.inject({ method: 'GET', url: '/api/trace?of=decision:dec_none' })).statusCode, 404);
  await app.close();
  system.store.close();
});
