import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { issueOriginRef } from '../src/issueOrigins.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { buildApp } from '../src/server/app.js';
import { proofPlanProblems } from '../src/supervisor/proofPlans.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import { provenShortfalls } from '../src/supervisor/verdict.js';
import type { ProofItem } from '../src/types.js';
import type { SupervisorGoalPayload } from '../src/wire.js';
import { validationGoalDir } from '../src/validation/resources.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { workedAsOnePart } from './support/plans.js';
import { buildSystem, type System } from './support/system.js';

const LOCAL: ProofItem = {
  id: 'branch-shows',
  kind: 'local',
  looksFor: 'effect',
  what: 'w',
  how: '/test-local',
  passWhen: 'p',
};

function supervised(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-local-proof-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      validationRoot: join(dir, 'validation'),
      heartbeatIntervalMs: 999_999,
      auth: { enabled: false } as never,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
}

async function call(
  system: System,
  goal: number,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolCallResult> {
  const tools: McpTool[] = buildSupervisorTools(system.supervisor.deps, { goal, wakeId: 't' });
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    tools,
  );
  return answer?.result as ToolCallResult;
}

test('a local item is refused an environment, and otherwise counts toward proven like a test', () => {
  assert.deepEqual(proofPlanProblems([LOCAL]), []);
  assert.deepEqual(proofPlanProblems([{ ...LOCAL, environment: 'acceptance' }]), [
    "branch-shows: a local item runs on the goal's branch, not in an environment",
  ]);
  const plan = {
    goal: 1,
    version: 1,
    items: [LOCAL],
    doneWhen: 'd',
    cannotCheck: null,
    status: 'accepted' as const,
    note: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const reading = (verdict: 'pass' | 'fail', id: number) => ({
    id,
    goal: 1,
    item: LOCAL.id,
    environment: null,
    verdict,
    seen: 1,
    summary: '',
    detail: '{}',
    capture: null,
    byAgent: null,
    createdAt: '2026-02-01T00:00:00.000Z',
  });
  assert.deepEqual(provenShortfalls({ plan, evidence: [reading('fail', 1)], watchStartedAt: null }), [
    'branch-shows: the newest reading is fail',
  ]);
  assert.deepEqual(
    provenShortfalls({ plan, evidence: [reading('fail', 1), reading('pass', 2)], watchStartedAt: null }),
    [],
  );
});

test('proof_plan_write takes a local item', async () => {
  const system = supervised();
  const written = await call(system, 960, 'proof_plan_write', {
    items: [LOCAL],
    doneWhen: 'd',
    cannotCheck: 'c',
    reason: 'r',
  });
  assert.equal(written.isError, undefined);
  assert.equal(system.store.supervisor.newestProofPlan(960)?.items[0]?.kind, 'local');
  system.store.close();
});

test('a run_agent worker is told where to save captures, in a folder of its own run', async () => {
  const system = supervised();
  system.connector.inject({ kind: 'new_issue', number: 961, title: 'Bug 961' });
  workedAsOnePart(system.store, 961);
  await system.harness.runCycle('manual');
  const ran = await call(system, 961, 'run_agent', {
    kind: 'code',
    readOnly: true,
    title: 'Show it on the branch',
    brief: 'Run the test-local skill.',
    reason: 'see it before merge',
  });
  assert.equal(ran.isError, undefined);
  await system.harness.runCycle('manual');
  const task = system.store.tasks.listTasks().find((t) => t.rule === 'supervisor-run');
  assert.ok(task);
  const runId = /^issue:961:run:(.+)$/.exec(task.originRef ?? '')?.[1];
  assert.ok(runId);
  const dir = validationGoalDir(system.config.validationRoot, issueOriginRef('root', 961));
  const prompt = system.store.tasks.getTask(task.id)!.prompt;
  assert.ok(prompt.includes(join(dir, runId)), prompt);
  assert.ok(prompt.includes(`\`${runId}/<file>\``), prompt);
  system.store.close();
});

test('a capture is served by goal and evidence row, and only one the row names', async () => {
  const system = supervised();
  const dir = validationGoalDir(system.config.validationRoot, issueOriginRef('root', 962));
  mkdirSync(join(dir, 'abc'), { recursive: true });
  writeFileSync(join(dir, 'abc', 'recording.webm'), 'video');
  writeFileSync(join(dir, 'secret.txt'), 'not a capture');
  const base = {
    goal: 962,
    item: 'x',
    environment: null,
    verdict: 'pass' as const,
    seen: 1,
    summary: 's',
    detail: 'd',
  };
  const withCapture = system.store.supervisor.recordEvidence({ ...base, capture: 'abc/recording.webm', byAgent: null });
  const without = system.store.supervisor.recordEvidence({ ...base, capture: null, byAgent: null });
  const { app } = await buildApp(system);

  const payload = (
    await app.inject({ method: 'GET', url: '/api/supervisor/goal/962' })
  ).json() as SupervisorGoalPayload;
  const url = payload.evidence.find((e) => e.id === withCapture.id)?.captureUrl;
  assert.ok(url);
  assert.equal(payload.evidence.find((e) => e.id === without.id)?.captureUrl, null);

  const served = await app.inject({ method: 'GET', url });
  assert.equal(served.statusCode, 200);
  assert.equal(served.body, 'video');

  assert.equal(url, `/validation-captures/evidence/962/${withCapture.id}`, 'no artifact key, so no token');
  const none = await app.inject({ method: 'GET', url: `/validation-captures/evidence/962/${without.id}` });
  assert.equal(none.statusCode, 404, 'a row with no capture serves nothing');
  const elsewhere = await app.inject({ method: 'GET', url: `/validation-captures/evidence/963/${withCapture.id}` });
  assert.equal(elsewhere.statusCode, 404, 'a row is read under its own goal');
  await app.close();
  system.store.close();
});
