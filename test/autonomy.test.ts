import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import type { ActionSink } from '../src/sink/actionSink.js';
import type { DispatchResult } from '../src/dispatcher/dispatcher.js';
import type { ScriptCall } from '../src/sources/scriptRunner.js';
import type { GoalKind, Issue, Reading, SignOff } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

const GOAL = 12;
const PR = 42;

type Gate = 'gated' | 'ungated' | 'unknown' | 'throws' | 'no script';

interface Bench {
  sys: System;
  sink: ActionSink & { merges: number[] };
  gateCalls: ScriptCall[];
  close(): void;
}

function reading(rows: Reading['rows'], status: Reading['status'] = 'answered'): Reading {
  return {
    status,
    verdict: null,
    seen: null,
    summary: 's',
    rows,
    rowCount: rows?.length ?? 0,
    values: {},
    detail: null,
  };
}

function mergingSink(): ActionSink & { merges: number[] } {
  const merges: number[] = [];
  const ok = async () => ({ ok: true as const });
  const never = (): never => {
    throw new Error('not scripted in this test');
  };
  return {
    merges,
    canCloseIssue: () => false,
    canReopenIssue: () => false,
    reopenIssue: never,
    canClosePr: () => false,
    closePr: never,
    canResolvePrThread: () => false,
    resolvePrThread: never,
    closeIssue: never,
    canSetWorkItemState: () => false,
    canPlaceWorkItem: () => false,
    setWorkItemParent: never,
    setWorkItemAreaPath: never,
    async mergePr({ prNumber }: { prNumber: number }) {
      merges.push(prNumber);
      return { ok: true, ref: `pr:${prNumber}` };
    },
    postPrReply: ok,
    setPrLabel: ok,
    setIssueLabel: ok,
    setWorkItemState: ok,
    linkWorkItem: ok,
    upsertIssueComment: ok,
    createIssue: ok,
    createPullRequest: ok,
    setPullTitle: ok,
    setPullBody: ok,
    setPullBase: ok,
    updatePrBranch: ok,
    requeueCiCheck: ok,
    deleteBranch: ok,
  } as unknown as ActionSink & { merges: number[] };
}

function declareGate(dir: string): void {
  const folder = join(dir, '.claude', 'skills', 'lubbdubb-sources');
  mkdirSync(join(folder, 'scripts'), { recursive: true });
  writeFileSync(join(folder, 'scripts', 'release-gate.mjs'), '');
  writeFileSync(
    join(folder, 'sources.json'),
    JSON.stringify({
      scripts: [
        {
          name: 'release-gate',
          description: 'What holds a goal from customers',
          kind: 'lookup',
          args: [{ name: 'goal', type: 'number', description: 'The goal' }],
        },
      ],
    }),
  );
}

function bench(gate: Gate = 'gated', kind: GoalKind | null = 'bug'): Bench {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-autonomy-'));
  if (gate !== 'no script') declareGate(dir);
  const gateCalls: ScriptCall[] = [];
  const sink = mergingSink();
  const sys = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      selfUpdate: { enabled: false } as never,
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      validationRoot: join(dir, 'validation'),
      heartbeatIntervalMs: 999_999,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      projectConfigFile: join(dir, 'absent.json'),
      errorMirror: () => {},
      sink,
      scriptRunner: {
        run: async (call) => {
          gateCalls.push(call);
          if (gate === 'throws') throw new Error('the gate script crashed');
          if (gate === 'unknown') return reading(null, 'unknown');
          return reading([{ gate, by: 'flag invoice-import' }]);
        },
      },
    },
  );
  const issue: Issue = {
    id: 'i12',
    number: GOAL,
    title: 'Import invoices',
    body: '',
    labels: [],
    state: 'open',
    linkedPrNumber: PR,
  } as Issue;
  sys.store.world.setWorldBaseline({ takenAt: new Date().toISOString(), pullRequests: [], issues: [issue] });
  if (kind !== null)
    sys.store.verdicts.recordAppraisal({
      originRef: `issue:${GOAL}`,
      verdict: 'workable',
      summary: 's',
      goalRef: 'x',
      by: 'appraiser',
      kind,
    });
  return {
    sys,
    sink,
    gateCalls,
    close: () => {
      sys.store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function letGo(sys: System, signOff: SignOff, kind: GoalKind = 'bug'): void {
  sys.supervisor.deps.autonomy.setSwitch(kind, signOff, 'let_go');
}

function mergePlan(): DispatchResult {
  return {
    rationale: 'test',
    rejected: [],
    actions: [{ type: 'merge_pr', prNumber: PR, method: 'squash', reason: 'green, approved and mergeable' }],
  } as unknown as DispatchResult;
}

async function call(sys: System, name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
  const list: McpTool[] = buildSupervisorTools(sys.supervisor.deps, { goal: GOAL, wakeId: 't' });
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    list,
  );
  return answer?.result as ToolCallResult;
}

const PLAN = {
  cannotCheck: 'Nothing project-specific',
  items: [
    {
      id: 'smoke',
      kind: 'test',
      looksFor: 'effect',
      what: 'The import works',
      how: 'test-release',
      passWhen: 'a 200',
    },
  ],
  doneWhen: 'It holds',
  reason: 'what proves the import',
};

function passEvidence(sys: System): void {
  sys.store.supervisor.recordEvidence({
    goal: GOAL,
    item: 'smoke',
    environment: null,
    verdict: 'pass',
    seen: 1,
    summary: 'ok',
    detail: '{}',
    capture: null,
    byAgent: 'a',
  });
}

function state(sys: System, signOff: SignOff, kind: GoalKind = 'bug') {
  return sys.supervisor.deps.autonomy.switchOf(kind, signOff);
}

/* ── the merge ──────────────────────────────────────────────────────────────────────────────── */

test('a merge goes through without a click only when its kind lets it go and the release gate holds it', async () => {
  const b = bench('gated');
  try {
    letGo(b.sys, 'merge');
    await b.sys.executor.execute('cyc', mergePlan());
    assert.deepEqual(b.sink.merges, [PR]);
    assert.equal(b.sys.store.escalations.listOpenEscalations().length, 0);
    const [proposal] = b.sys.store.escalations.listProposals();
    assert.equal(proposal?.decidedBy, 'autonomy');
    assert.match(
      proposal?.note ?? '',
      /^merge let go for bug fixes by you on \d+ \w{3}; gated by flag invoice-import$/,
    );
    assert.deepEqual(b.gateCalls[0]?.args, { goal: GOAL });
    const [pass] = b.sys.store.autonomy.listPassesSince(null);
    assert.deepEqual([pass?.signOff, pass?.goal, pass?.ref], ['merge', GOAL, `pr:${PR}:merge`]);
  } finally {
    b.close();
  }
});

for (const gate of ['ungated', 'unknown', 'throws', 'no script'] as const)
  test(`a let-go merge still asks when the release gate answers ${gate}`, async () => {
    const b = bench(gate);
    try {
      letGo(b.sys, 'merge');
      await b.sys.executor.execute('cyc', mergePlan());
      assert.deepEqual(b.sink.merges, []);
      assert.equal(b.sys.store.escalations.listProposals()[0]?.status, 'pending');
      assert.equal(b.sys.store.autonomy.listPassesSince(null).length, 0);
    } finally {
      b.close();
    }
  });

test('a merge asks when its kind still asks, or its goal has no kind', async () => {
  for (const kind of ['bug', null] as const) {
    const b = bench('gated', kind);
    try {
      letGo(b.sys, 'merge', 'feature');
      await b.sys.executor.execute('cyc', mergePlan());
      assert.deepEqual(b.sink.merges, []);
      assert.equal(b.gateCalls.length, 0, 'the gate is not read for a merge that asks anyway');
    } finally {
      b.close();
    }
  }
});

test('a stack landing and a standing proposal still govern a let-go merge', async () => {
  const b = bench('gated');
  try {
    letGo(b.sys, 'merge');
    b.sys.store.landings.recordStackLanding('stack:feat', [PR]);
    await b.sys.executor.execute('cyc', mergePlan());
    assert.equal(b.sys.store.escalations.listProposals()[0]?.decidedBy, 'stack_landing');
    assert.equal(b.sys.store.autonomy.listPassesSince(null).length, 0);
  } finally {
    b.close();
  }
  const held = bench('gated');
  try {
    await held.sys.executor.execute('cyc-1', mergePlan());
    letGo(held.sys, 'merge');
    await held.sys.executor.execute('cyc-2', mergePlan());
    assert.deepEqual(held.sink.merges, [], 'the pending ask holds it');
    assert.equal(held.sys.store.escalations.listProposals().length, 1);
  } finally {
    held.close();
  }
});

/* ── the proof plan and the verdict ─────────────────────────────────────────────────────────── */

test('a proof plan is accepted as written where its kind lets it go, and asks where it does not', async () => {
  const asks = bench();
  try {
    const result = await call(asks.sys, 'proof_plan_write', PLAN);
    assert.equal(result.isError, undefined);
    assert.equal(asks.sys.store.supervisor.newestProofPlan(GOAL)?.status, 'proposed');
    assert.equal(asks.sys.store.escalations.listOpenEscalations().length, 1);
  } finally {
    asks.close();
  }
  const b = bench();
  try {
    letGo(b.sys, 'proof_plan');
    const result = await call(b.sys, 'proof_plan_write', PLAN);
    assert.match(result.content[0]?.text ?? '', /"status": "accepted"/);
    assert.match(result.content[0]?.text ?? '', /proof plan let go for bug fixes by you/);
    const plan = b.sys.store.supervisor.newestProofPlan(GOAL);
    assert.equal(plan?.status, 'accepted');
    assert.match(plan?.note ?? '', /^proof plan let go for bug fixes by you on /);
    assert.equal(b.sys.store.escalations.listOpenEscalations().length, 0, 'no card is raised');
    assert.equal(b.sys.store.autonomy.listPassesSince(null)[0]?.ref, `proof_plan:${GOAL}:1`);
  } finally {
    b.close();
  }
});

test('a proven verdict signs itself off where let go; not proven asks; regressed asks and takes the switch back', async () => {
  const b = bench();
  try {
    letGo(b.sys, 'proof_plan');
    letGo(b.sys, 'verdict');
    await call(b.sys, 'proof_plan_write', PLAN);
    passEvidence(b.sys);
    const proven = await call(b.sys, 'verdict_propose', { outcome: 'proven', summary: 'works', reason: 'r' });
    assert.equal(proven.isError, undefined, proven.content[0]?.text);
    const [task] = b.sys.store.humanTasks.listHumanTasksOfKind('outcome');
    assert.equal(task?.status, 'done');
    assert.match(task?.resolution ?? '', /^verdict let go for bug fixes by you on /);
    assert.ok(
      b.sys.store.autonomy.listPassesSince(null).some((p) => p.ref === `human_task:${task?.id}:${task?.resolvedAt}`),
    );

    await call(b.sys, 'verdict_propose', { outcome: 'not_proven', summary: 'unclear', reason: 'r' });
    assert.equal(b.sys.store.humanTasks.listHumanTasksOfKind('outcome').filter((t) => t.status === 'open').length, 1);
    assert.equal(state(b.sys, 'verdict').state, 'let_go', 'not proven asks, and leaves the switch be');

    await call(b.sys, 'verdict_propose', { outcome: 'regressed', summary: 'worse', reason: 'r' });
    assert.equal(b.sys.store.humanTasks.listHumanTasksOfKind('outcome').filter((t) => t.status === 'open').length, 1);
    const back = state(b.sys, 'verdict');
    assert.deepEqual([back.state, back.by], ['ask', 'harness']);
    assert.match(back.reason ?? '', /#12's verdict is regressed/);
  } finally {
    b.close();
  }
});

/* ── taking it back ─────────────────────────────────────────────────────────────────────────── */

test('work of a kind sent back after it merged takes that kind’s merge and verdict switches back, once', () => {
  const b = bench();
  try {
    letGo(b.sys, 'merge');
    letGo(b.sys, 'verdict');
    letGo(b.sys, 'proof_plan');
    const autonomy = b.sys.supervisor.deps.autonomy;
    autonomy.run();
    assert.equal(state(b.sys, 'merge').state, 'let_go', 'nothing on the record yet');

    b.sys.store.world.recordWorldEvents([{ kind: 'pr_merged', ref: `pr:${PR}`, summary: 'merged' }]);
    b.sys.store.sendBacks.record({ goal: GOAL, kind: 'verdict', ref: 'human_task:x:1', detail: 'broke exports' });
    autonomy.run();
    for (const signOff of ['merge', 'verdict'] as const) {
      const s = state(b.sys, signOff);
      assert.deepEqual([s.state, s.by], ['ask', 'harness']);
      assert.match(s.reason ?? '', /#12 was sent back after it merged \(verdict\): broke exports/);
    }
    assert.equal(state(b.sys, 'proof_plan').state, 'let_go');
    const changes = b.sys.store.autonomy.listSwitchChanges().length;
    autonomy.run();
    assert.equal(b.sys.store.autonomy.listSwitchChanges().length, changes, 'idempotent');

    letGo(b.sys, 'merge');
    autonomy.run();
    assert.equal(state(b.sys, 'merge').state, 'let_go', 'a send-back from before it was let go again does not count');
  } finally {
    b.close();
  }
});

/* ── the spot-check ─────────────────────────────────────────────────────────────────────────── */

test('the spot-check card is raised once a day there were passes, and not on a day with none', () => {
  const b = bench();
  try {
    const autonomy = b.sys.supervisor.deps.autonomy;
    const day = (d: number, h: number) => new Date(2026, 11, d, h);
    autonomy.run(day(10, 10));
    assert.equal(b.sys.store.humanTasks.listHumanTasksOfKind('spot_check').length, 0, 'nothing went through');

    autonomy.recordPass({ kind: 'bug', signOff: 'merge', goal: GOAL, ref: 'pr:42:merge', note: 'merge let go' });
    autonomy.run(day(11, 8));
    assert.equal(b.sys.store.humanTasks.listHumanTasksOfKind('spot_check').length, 0, 'not before its hour');
    autonomy.run(day(11, 10));
    autonomy.run(day(11, 15));
    const tasks = b.sys.store.humanTasks.listHumanTasksOfKind('spot_check');
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0]?.title, 'Spot-check what went through for you');
    assert.match(tasks[0]?.detail ?? '', /Bug fixes:\n- merge on #12 \(pr:42:merge\)/);

    autonomy.spotChecked();
    assert.equal(b.sys.store.humanTasks.listHumanTasksOfKind('spot_check')[0]?.status, 'done');
    assert.equal(autonomy.reading().sinceSpotCheck.length, 0);
    autonomy.run(day(12, 10));
    assert.equal(b.sys.store.humanTasks.listHumanTasksOfKind('spot_check')[0]?.status, 'done', 'an empty day');
  } finally {
    b.close();
  }
});

test('a pass recorded after the operator read the spot-check stays to be checked', () => {
  const b = bench();
  try {
    const autonomy = b.sys.supervisor.deps.autonomy;
    const seen = b.sys.store.autonomy.recordPass({
      kind: 'bug',
      signOff: 'merge',
      goal: GOAL,
      ref: 'pr:42:merge',
      note: 'seen',
    });
    autonomy.recordPass({ kind: 'bug', signOff: 'merge', goal: GOAL, ref: 'pr:43:merge', note: 'after the read' });
    autonomy.spotChecked(seen?.id ?? null);
    assert.ok(autonomy.reading().sinceSpotCheck.some((p) => p.ref === 'pr:43:merge'));
  } finally {
    b.close();
  }
});

test('a spot-check card is raised once a day, kept across a restart, until the passes are checked', () => {
  const b = bench();
  try {
    const autonomy = b.sys.supervisor.deps.autonomy;
    const open = () => b.sys.store.humanTasks.listHumanTasksOfKind('spot_check').filter((t) => t.status === 'open');
    autonomy.recordPass({ kind: 'bug', signOff: 'merge', goal: GOAL, ref: 'pr:42:merge', note: 'n' });
    autonomy.run(new Date(2026, 11, 11, 10));
    const [task] = open();
    b.sys.store.humanTasks.settleHumanTask(task!.id, 'declined', 'not now');
    autonomy.run(new Date(2026, 11, 11, 16));
    assert.equal(open().length, 0, 'raised already today, whatever became of it');
    autonomy.run(new Date(2026, 11, 12, 10));
    assert.equal(open().length, 1, 'the passes are still unchecked the next day');
    assert.equal(b.sys.store.humanTasks.listHumanTasksOfKind('spot_check').length, 1, 'one card, raised again');
  } finally {
    b.close();
  }
});

test('a merge pass sent back from the spot-check records a send-back, tells the supervisor and asks again', async () => {
  const b = bench('gated');
  try {
    b.sys.store.supervisor.ensure(GOAL);
    letGo(b.sys, 'merge');
    await b.sys.executor.execute('cyc', mergePlan());
    const [pass] = b.sys.store.autonomy.listPassesSince(null);
    assert.deepEqual(b.sys.supervisor.deps.autonomy.sendBackPass(pass!.id, 'that flag was on'), { ok: true });
    assert.equal(b.sys.store.autonomy.getPass(pass!.id)?.sentBackAt !== null, true);
    const s = state(b.sys, 'merge');
    assert.deepEqual([s.state, s.by, s.reason], ['ask', 'harness', 'sent back from the spot-check: that flag was on']);
    assert.deepEqual(
      b.sys.store.sendBacks.listForGoal(GOAL).map((x) => [x.kind, x.detail]),
      [['spot_check', 'that flag was on']],
    );
    const told = b.sys.store.supervisor.undeliveredEvents(GOAL).filter((e) => e.kind === 'operator_answered');
    assert.match(told[0]?.summary ?? '', /sent back from the spot-check: that flag was on/);
    assert.equal(b.sys.supervisor.deps.autonomy.sendBackPass(pass!.id, 'again').ok, false);
  } finally {
    b.close();
  }
});

test('a proof plan pass sent back goes back as a sent-back plan', async () => {
  const b = bench();
  try {
    b.sys.store.supervisor.ensure(GOAL);
    letGo(b.sys, 'proof_plan');
    await call(b.sys, 'proof_plan_write', PLAN);
    const [pass] = b.sys.store.autonomy.listPassesSince(null);
    b.sys.supervisor.deps.autonomy.sendBackPass(pass!.id, 'checks too thin');
    const plan = b.sys.store.supervisor.newestProofPlan(GOAL);
    assert.deepEqual([plan?.status, plan?.note], ['sent_back', 'checks too thin']);
    assert.deepEqual(
      b.sys.store.sendBacks.listForGoal(GOAL).map((x) => [x.kind, x.ref]),
      [['proof_plan', `proof_plan:${GOAL}:1`]],
    );
    assert.equal(state(b.sys, 'proof_plan').state, 'ask');
    const told = b.sys.store.supervisor.undeliveredEvents(GOAL).filter((e) => e.kind === 'operator_answered');
    assert.match(told[0]?.summary ?? '', /proof plan v1 sent back from the spot-check: checks too thin/);
  } finally {
    b.close();
  }
});

test('a verdict pass sent back reopens the verdict and declines it, as a send-back would', async () => {
  const b = bench();
  try {
    b.sys.store.supervisor.ensure(GOAL);
    letGo(b.sys, 'proof_plan');
    letGo(b.sys, 'verdict');
    await call(b.sys, 'proof_plan_write', PLAN);
    passEvidence(b.sys);
    await call(b.sys, 'verdict_propose', { outcome: 'proven', summary: 'works', reason: 'r' });
    const pass = b.sys.store.autonomy.listPassesSince(null).find((p) => p.signOff === 'verdict');
    b.sys.supervisor.deps.autonomy.sendBackPass(pass!.id, 'not really proven');
    const [task] = b.sys.store.humanTasks.listHumanTasksOfKind('outcome');
    assert.equal(task?.status, 'declined');
    assert.match(task?.resolution ?? '', /not really proven/);
    assert.ok(b.sys.store.sendBacks.listForGoal(GOAL).some((s) => s.kind === 'verdict'));
    assert.equal(state(b.sys, 'verdict').state, 'ask');
  } finally {
    b.close();
  }
});

/* ── the routes ─────────────────────────────────────────────────────────────────────────────── */

test('the autonomy routes read, turn, spot-check and send back, refusing a bad body with a 400', async () => {
  const b = bench();
  const { app } = await buildApp(b.sys);
  try {
    const read = await app.inject({ method: 'GET', url: '/api/autonomy' });
    assert.equal(read.statusCode, 200);
    const reading = read.json();
    assert.deepEqual(
      reading.kinds.map((k: { kind: string }) => k.kind),
      ['feature', 'bug', 'tech_debt'],
    );
    assert.equal(reading.releaseGate, true);
    assert.equal(reading.kinds[1].switches[1].state, 'ask');

    const turned = await app.inject({
      method: 'POST',
      url: '/api/autonomy/switch',
      payload: { kind: 'bug', signOff: 'merge', state: 'let_go' },
    });
    assert.equal(turned.statusCode, 200);
    assert.equal(turned.json().kinds[1].switches[1].state, 'let_go');
    assert.equal(turned.json().kinds[1].switches[1].by, 'operator');

    for (const payload of [
      { kind: 'chore', signOff: 'merge', state: 'let_go' },
      { kind: 'bug', signOff: 'plan', state: 'let_go' },
      { kind: 'bug', signOff: 'merge', state: 'maybe' },
    ])
      assert.equal((await app.inject({ method: 'POST', url: '/api/autonomy/switch', payload })).statusCode, 400);

    b.sys.supervisor.deps.autonomy.recordPass({
      kind: 'bug',
      signOff: 'merge',
      goal: GOAL,
      ref: 'pr:9:merge',
      note: 'n',
    });
    const id = b.sys.store.autonomy.listPassesSince(null)[0]!.id;
    const noNote = await app.inject({ method: 'POST', url: `/api/autonomy/passes/${id}/send-back`, payload: {} });
    assert.equal(noNote.statusCode, 400);
    const missing = await app.inject({
      method: 'POST',
      url: '/api/autonomy/passes/999/send-back',
      payload: { note: 'x' },
    });
    assert.equal(missing.statusCode, 404);
    const sent = await app.inject({
      method: 'POST',
      url: `/api/autonomy/passes/${id}/send-back`,
      payload: { note: 'x' },
    });
    assert.equal(sent.statusCode, 200);
    assert.equal(sent.json().kinds[1].switches[1].state, 'ask');

    const checked = await app.inject({ method: 'POST', url: '/api/autonomy/spot-check' });
    assert.equal(checked.statusCode, 200);
    assert.notEqual(checked.json().lastSpotCheckAt, null);
    assert.deepEqual(checked.json().sinceSpotCheck, []);
  } finally {
    await app.close();
    b.close();
  }
});
