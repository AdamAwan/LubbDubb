import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { buildSystem, type System } from './support/system.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { workedAsOnePart } from './support/plans.js';

function supervised(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-lift-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      auth: { enabled: false } as never,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
}

function partMove(system: System, goal: number) {
  const item = system.supervisor.deps.menu.menuFor(goal).find((m) => m.rule === 'plan-part');
  assert.ok(item, `a plan-part move is offered for #${goal}`);
  return item;
}

function menuEvents(system: System, goal: number) {
  return system.store.supervisor.undeliveredEvents(goal).filter((e) => e.kind === 'menu_changed');
}

test('lifting a cooldown frees the move and wakes the supervisor', async () => {
  const system = supervised();
  const goal = 961;
  system.connector.inject({ kind: 'new_issue', number: goal, title: `Bug ${goal}` });
  workedAsOnePart(system.store, goal);
  await system.harness.runCycle('manual');
  const origin = partMove(system, goal).origin;
  assert.ok(origin, 'a queued move carries its origin');

  system.store.decisions.recordDecision({
    cycleId: 'earlier',
    action: { type: 'dispatch_code_agent', reason: 'tried', originRef: origin },
    outcome: 'executed',
    detail: 'an earlier attempt',
  });
  await system.harness.runCycle('manual');
  assert.equal(partMove(system, goal).held, 'cooldown');
  const before = menuEvents(system, goal).length;

  const { app } = await buildApp(system);
  const refused = await app.inject({
    method: 'POST',
    url: `/api/issues/${goal}/lift-cooldown`,
    payload: { origins: ['issue:1:nothing'] },
  });
  assert.equal(refused.statusCode, 400, 'an origin not on cooldown is refused');

  const ok = await app.inject({
    method: 'POST',
    url: `/api/issues/${goal}/lift-cooldown`,
    payload: { origins: [origin] },
  });
  assert.equal(ok.statusCode, 200, ok.body);
  await system.harness.idle();
  assert.equal(partMove(system, goal).held, undefined, 'the lift ends the cooldown');
  assert.equal(menuEvents(system, goal).length, before + 1, 'the hold ending is announced, so the supervisor wakes');

  await app.close();
  system.store.close();
});
