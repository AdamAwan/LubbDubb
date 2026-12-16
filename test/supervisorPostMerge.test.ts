import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { buildApp } from '../src/server/app.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { buildSupervisorTools, SUPERVISOR_TOOL_NAMES } from '../src/supervisor/tools.js';
import { buildSystem, type System } from './support/system.js';
import type { Agent, SupervisorEventKind } from '../src/types.js';
import { validationGoalDir } from '../src/validation/resources.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';

const NOW = new Date('2026-12-02T12:00:00.000Z');
const GOAL = 12;

interface Bench {
  sys: System;
  dir: string;
  file: string;
  close(): void;
}

function configFor(dir: string, file: string, overrides: Partial<Config> = {}): Config {
  return loadConfig({
    selfUpdate: { enabled: false } as never,
    auth: { enabled: false } as never,
    dbPath: file,
    repoRoot: dir,
    deskRoot: join(dir, 'desk'),
    worktreeRoot: join(dir, 'wt'),
    validationRoot: join(dir, 'validation'),
    heartbeatIntervalMs: 999_999,
    ...overrides,
  });
}

function open(dir: string, file: string, overrides: Partial<Config> = {}): System {
  const sys = buildSystem(configFor(dir, file, overrides), {
    worktrees: new FakeWorktreeManager(),
    projectConfigFile: join(dir, 'absent.json'),
    errorMirror: () => {},
  });
  sys.supervisor.deps.now = () => NOW;
  return sys;
}

function bench(overrides: Partial<Config> = {}): Bench {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-post-merge-'));
  const file = join(dir, 'harness.db');
  const b: Bench = {
    sys: open(dir, file, overrides),
    dir,
    file,
    close: () => {
      b.sys.store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
  return b;
}

async function call(sys: System, name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
  const list: McpTool[] = buildSupervisorTools(sys.supervisor.deps, { goal: GOAL, wakeId: 't' });
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    list,
  );
  return answer?.result as ToolCallResult;
}

function text(result: ToolCallResult): string {
  return result.content[0]?.text ?? '';
}

function events(sys: System, kind: SupervisorEventKind, goal = GOAL) {
  return sys.store.supervisor.undeliveredEvents(goal).filter((e) => e.kind === kind);
}

function lastFeed(sys: System): string {
  return sys.store.supervisor.listFeed({ limit: 1, goal: GOAL })[0]?.text ?? '';
}

const PLAN = {
  cannotCheck: 'Nothing project-specific: this repo has no proof-plan skill',
  items: [
    {
      id: 'smoke',
      kind: 'test',
      looksFor: 'effect',
      what: 'The export downloads',
      how: 'test-release',
      passWhen: 'a 200 with a file',
    },
    {
      id: 'exports',
      kind: 'watch',
      looksFor: 'harm',
      what: 'Exports keep succeeding',
      how: 'watch-release',
      passWhen: 'no new errors',
      seenWhen: 'an export ran',
    },
  ],
  doneWhen: 'Both hold for a week',
  reason: 'what proves the export fix',
};

/* ── timers ─────────────────────────────────────────────────────────────────────────────────── */

test('timer_set holds every guard, and a kept timer is written with a decided row', async () => {
  const b = bench();
  try {
    b.sys.store.supervisor.ensure(GOAL);
    const tooSoon = await call(b.sys, 'timer_set', { inMinutes: 4, note: 'x', reason: 'r' });
    assert.equal(tooSoon.isError, true);
    const tooLate = await call(b.sys, 'timer_set', { inMinutes: 14 * 24 * 60 + 1, note: 'x', reason: 'r' });
    assert.equal(tooLate.isError, true);

    const kept = await call(b.sys, 'timer_set', { inMinutes: 60, note: 'read the exports', reason: 'hourly path' });
    assert.equal(kept.isError, undefined, text(kept));
    assert.equal(lastFeed(b.sys), 'timer in 60 min: read the exports — hourly path');
    assert.equal(b.sys.store.supervisor.pendingTimers(GOAL)[0]?.dueAt, '2026-12-02T13:00:00.000Z');

    for (let i = 0; i < 4; i++) await call(b.sys, 'timer_set', { inMinutes: 60 + i, note: 'n', reason: 'r' });
    const sixth = await call(b.sys, 'timer_set', { inMinutes: 90, note: 'n', reason: 'r' });
    assert.equal(sixth.isError, true);
    assert.match(text(sixth), /5 pending timers; the most is 5/);
    assert.equal(b.sys.store.supervisor.pendingTimers(GOAL).length, 5);
  } finally {
    b.close();
  }
});

test('a timer past the maximum watch is refused naming the limit, and every timer once it is reached', async () => {
  const b = bench();
  try {
    b.sys.store.supervisor.ensure(GOAL);
    b.sys.store.supervisor.setWatch(GOAL, '2026-11-20T12:00:00.000Z', '2026-12-02T14:00:00.000Z');
    const past = await call(b.sys, 'timer_set', { inMinutes: 180, note: 'n', reason: 'r' });
    assert.equal(past.isError, true);
    assert.match(text(past), /maximum watch, which ends at 2026-12-02T14:00:00.000Z/);
    assert.equal((await call(b.sys, 'timer_set', { inMinutes: 60, note: 'n', reason: 'r' })).isError, undefined);

    b.sys.supervisor.deps.now = () => new Date('2026-12-02T14:00:00.000Z');
    await b.sys.harness.runCycle();
    await b.sys.harness.runCycle();
    assert.equal(events(b.sys, 'watch_limit').length, 1, 'the limit is raised once');

    const after = await call(b.sys, 'timer_set', { inMinutes: 5, note: 'n', reason: 'r' });
    assert.equal(after.isError, true);
    assert.match(text(after), /maximum watch ended/);
  } finally {
    b.close();
  }
});

test('a due timer fires once, and one that came due while the harness was down fires after boot', async () => {
  const b = bench();
  try {
    b.sys.store.supervisor.ensure(GOAL);
    const timer = b.sys.store.supervisor.addTimer({ goal: GOAL, dueAt: '2026-12-02T11:00:00.000Z', note: 'look' });
    b.sys.store.supervisor.addTimer({ goal: GOAL, dueAt: '2026-12-02T18:00:00.000Z', note: 'later' });
    b.sys.store.close();

    const sys = open(b.dir, b.file);
    b.sys = sys;
    await sys.harness.runCycle();
    await sys.harness.runCycle();
    const fired = events(sys, 'timer');
    assert.deepEqual(
      fired.map((e) => [e.summary, e.dedupeKey]),
      [['look', `timer:${timer.id}`]],
    );
    assert.deepEqual(
      sys.store.supervisor.pendingTimers(GOAL).map((t) => t.note),
      ['later'],
    );
  } finally {
    b.close();
  }
});

/* ── arrival and the watch ──────────────────────────────────────────────────────────────────── */

test('an arrival enqueues one arrived event, starts the watch, and writes no WorldEvent', async () => {
  const b = bench({ environments: [{ name: 'prod', at: 'unused' }] });
  try {
    b.sys.store.supervisor.ensure(GOAL);
    await b.sys.harness.runCycle();
    const worldBefore = b.sys.store.world.listWorldEvents().length;
    b.sys.store.environments.recordGoalLanding({ prNumber: 5, goalRef: 'issue:12', sha: 'abc', mergedAt: null });
    b.sys.store.environments.recordGoalArrival({
      goalRef: 'issue:12',
      environment: 'prod',
      arrivedAt: '2026-12-01T12:00:00.000Z',
    });
    b.sys.store.environments.recordGoalArrival({
      goalRef: 'issue:40',
      environment: 'prod',
      arrivedAt: '2026-12-01T12:00:00.000Z',
    });
    await b.sys.harness.runCycle();
    await b.sys.harness.runCycle();

    const arrived = events(b.sys, 'arrived');
    assert.equal(arrived.length, 1);
    assert.equal(arrived[0]?.summary, 'reached prod');
    assert.equal(arrived[0]?.dedupeKey, 'arrived:12:prod');
    assert.deepEqual(arrived[0]?.payload.commits, ['abc']);
    assert.equal(b.sys.store.supervisor.get(40), null, 'a goal with no supervisor is not woken by history');
    assert.equal(b.sys.store.world.listWorldEvents().length, worldBefore);

    const sup = b.sys.store.supervisor.get(GOAL);
    assert.equal(sup?.watchStartedAt, '2026-12-01T12:00:00.000Z');
    assert.equal(sup?.watchLimitAt, '2026-12-22T12:00:00.000Z');
  } finally {
    b.close();
  }
});

test('a delivered, merged goal waiting on its first arrival is refused a timer, and given one once it arrives', async () => {
  const b = bench({ environments: [{ name: 'prod', at: 'unused' }] });
  try {
    b.sys.store.supervisor.ensure(GOAL);
    b.sys.store.environments.recordGoalLanding({ prNumber: 5, goalRef: 'issue:12', sha: 'abc', mergedAt: null });
    assert.equal(
      (await call(b.sys, 'timer_set', { inMinutes: 60, note: 'n', reason: 'r' })).isError,
      undefined,
      'merged but not delivered: more work may be coming',
    );

    b.sys.store.verdicts.recordDelivery({ originRef: 'issue:12', summary: 'done', by: 'assessor' });
    const waiting = await call(b.sys, 'timer_set', { inMinutes: 60, note: 'is 278.1 out?', reason: 'r' });
    assert.equal(waiting.isError, true);
    assert.match(text(waiting), /`arrived` event/);

    b.sys.store.environments.recordGoalArrival({
      goalRef: 'issue:12',
      environment: 'prod',
      arrivedAt: '2026-12-02T11:00:00.000Z',
    });
    await b.sys.harness.runCycle();
    assert.equal((await call(b.sys, 'timer_set', { inMinutes: 60, note: 'n', reason: 'r' })).isError, undefined);
  } finally {
    b.close();
  }
});

test('goal_read says which release each environment is on, and whether it has deployed since the merge', async () => {
  const b = bench({ environments: [{ name: 'prod', at: 'unused' }] });
  const prod = async () => {
    const read = JSON.parse(text(await call(b.sys, 'goal_read', {}))) as {
      goal: { environments: Record<string, unknown>[] };
    };
    return read.goal.environments[0];
  };
  try {
    b.sys.store.supervisor.ensure(GOAL);
    b.sys.store.world.setWorldBaseline({
      takenAt: NOW.toISOString(),
      pullRequests: [],
      issues: [
        { id: 'i12', number: GOAL, title: 'Exports', body: '', state: 'open', labels: [], linkedPrNumber: null },
      ],
    });
    b.sys.store.environments.recordGoalLanding({
      prNumber: 5,
      goalRef: 'issue:12',
      sha: 'abc',
      mergedAt: '2026-01-01T00:00:00.000Z',
    });
    assert.deepEqual((await prod())?.deployedSinceMerge, null, 'no head read yet');

    b.sys.store.environments.recordEnvironmentHead('prod', 'old', '277.4');
    const first = await prod();
    assert.equal(first?.release, '277.4');
    assert.equal(first?.deployedAt, null);
    assert.equal(first?.deployedSinceMerge, null, 'the first head read after the merge could hold it or not');

    b.sys.store.environments.recordEnvironmentHead('prod', 'abc', '278.1');
    const moved = await prod();
    assert.equal(moved?.release, '278.1');
    assert.equal(moved?.deployedSinceMerge, true);

    b.sys.store.environments.recordGoalLanding({
      prNumber: 6,
      goalRef: 'issue:12',
      sha: 'def',
      mergedAt: '2999-01-01T00:00:00.000Z',
    });
    assert.equal((await prod())?.deployedSinceMerge, false, 'nothing has gone out since the last merge');
  } finally {
    b.close();
  }
});

test('with no environments the watch starts at the merge, and is set once', async () => {
  const b = bench();
  try {
    b.sys.store.supervisor.ensure(GOAL);
    b.sys.store.environments.recordGoalLanding({
      prNumber: 5,
      goalRef: 'issue:12',
      sha: 'abc',
      mergedAt: '2026-12-01T09:00:00.000Z',
    });
    await b.sys.harness.runCycle();
    assert.equal(b.sys.store.supervisor.get(GOAL)?.watchStartedAt, '2026-12-01T09:00:00.000Z');
    b.sys.store.environments.recordGoalArrival({
      goalRef: 'issue:12',
      environment: 'late',
      arrivedAt: '2026-12-01T10:00:00.000Z',
    });
    await b.sys.harness.runCycle();
    assert.equal(b.sys.store.supervisor.get(GOAL)?.watchStartedAt, '2026-12-01T09:00:00.000Z');
  } finally {
    b.close();
  }
});

/* ── the proof plan ─────────────────────────────────────────────────────────────────────────── */

test('proof_plan_write validates, versions, raises one card, and a newer one supersedes it', async () => {
  const b = bench();
  try {
    const dup = await call(b.sys, 'proof_plan_write', {
      ...PLAN,
      items: [PLAN.items[0], PLAN.items[0]],
    });
    assert.equal(dup.isError, true);
    assert.match(text(dup), /used twice/);
    const unseen = await call(b.sys, 'proof_plan_write', {
      ...PLAN,
      items: [{ ...PLAN.items[1], seenWhen: ' ' }],
    });
    assert.match(text(unseen), /watch item needs seenWhen/);
    assert.equal((await call(b.sys, 'proof_plan_write', { ...PLAN, items: [] })).isError, true);
    const harmOnly = await call(b.sys, 'proof_plan_write', { ...PLAN, items: [PLAN.items[1]] });
    assert.match(text(harmOnly), /every item looks for harm/);
    assert.equal(b.sys.store.supervisor.newestProofPlan(GOAL), null);

    const first = await call(b.sys, 'proof_plan_write', PLAN);
    assert.equal(first.isError, undefined, text(first));
    const cards = b.sys.store.escalations.listOpenEscalations();
    assert.equal(cards.length, 1);
    assert.equal(cards[0]?.type, 'approve_change');
    assert.deepEqual(cards[0]?.context.supervisor, { goal: GOAL, kind: 'proof_plan', version: 1 });
    assert.equal(cards[0]?.context.originRef, 'issue:12');
    assert.match(cards[0]?.prompt ?? '', /^Accept the proof plan for #12 \(version 1\)\?/);
    assert.match(cards[0]?.prompt ?? '', /- watch exports, for harm: Exports keep succeeding/);
    assert.match(cards[0]?.prompt ?? '', /Done when: Both hold for a week/);
    assert.equal(lastFeed(b.sys), 'proof plan v1 proposed, 2 items: what proves the export fix');

    await call(b.sys, 'proof_plan_write', PLAN);
    const open = b.sys.store.escalations.listOpenEscalations();
    assert.equal(open.length, 1);
    assert.deepEqual(open[0]?.context.supervisor, { goal: GOAL, kind: 'proof_plan', version: 2 });
    assert.equal(b.sys.store.escalations.getEscalation(cards[0]!.id)?.status, 'dismissed');
    assert.equal(b.sys.store.supervisor.newestProofPlan(GOAL)?.status, 'proposed', 'superseding answers nothing');
  } finally {
    b.close();
  }
});

test('the operator accepts a proof plan, or sends it back with a note', async () => {
  const b = bench();
  try {
    await call(b.sys, 'proof_plan_write', PLAN);
    const card = b.sys.store.escalations.listOpenEscalations()[0]!;
    b.sys.escalations.answer(card.id, 'Send back: also watch the CSV path');
    const back = b.sys.store.supervisor.newestProofPlan(GOAL);
    assert.equal(back?.status, 'sent_back');
    assert.equal(back?.note, 'Send back: also watch the CSV path');

    await call(b.sys, 'proof_plan_write', PLAN);
    b.sys.escalations.answer(b.sys.store.escalations.listOpenEscalations()[0]!.id, 'Accept');
    const accepted = b.sys.store.supervisor.newestProofPlan(GOAL);
    assert.equal(accepted?.version, 2);
    assert.equal(accepted?.status, 'accepted');
    assert.equal(accepted?.note, null);

    await call(b.sys, 'proof_plan_write', PLAN);
    b.sys.escalations.dismiss(b.sys.store.escalations.listOpenEscalations()[0]!.id, 'not now');
    assert.deepEqual(
      [b.sys.store.supervisor.newestProofPlan(GOAL)?.status, b.sys.store.supervisor.newestProofPlan(GOAL)?.note],
      ['sent_back', 'not now'],
    );
  } finally {
    b.close();
  }
});

/* ── evidence ───────────────────────────────────────────────────────────────────────────────── */

function agentOn(sys: System, originRef: string): Agent {
  const task = sys.store.tasks.createTask({
    kind: 'code',
    title: 'Read the exports',
    prompt: 'run watch-release',
    branch: 'run/issue/12/a',
    originRef,
    originTitle: 'Fix the export',
  });
  return sys.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
}

const READING = { item: 'exports', verdict: 'pass', seen: 3, summary: 'three exports ran clean', detail: '{"ok":1}' };

test('evidence_record records for the worker’s own goal, enqueues one event, and says when the item is unknown', async () => {
  const b = bench();
  try {
    await call(b.sys, 'proof_plan_write', PLAN);
    const agent = agentOn(b.sys, 'issue:12:run:a1');
    const session = b.sys.mcp.session(agent.id)!;

    const recorded = await session.call('evidence_record', { ...READING, goal: 99 });
    assert.equal(recorded.isError, undefined, text(recorded));
    const evidence = b.sys.store.supervisor.listEvidence(GOAL);
    assert.equal(evidence.length, 1);
    assert.equal(evidence[0]?.byAgent, agent.id);
    assert.deepEqual(b.sys.store.supervisor.listEvidence(99), [], 'the goal is never an argument');
    const evs = events(b.sys, 'evidence');
    assert.deepEqual(
      evs.map((e) => [e.summary, e.dedupeKey]),
      [['exports: pass, seen 3 — three exports ran clean', `evidence:${evidence[0]!.id}`]],
    );
    assert.doesNotMatch(text(recorded), /has no item/);

    const unknown = await session.call('evidence_record', { ...READING, item: 'nothing' });
    assert.equal(unknown.isError, undefined);
    assert.match(text(unknown), /version 1 of the proof plan has no item \\"nothing\\"/);

    const empty = await session.call('evidence_record', { ...READING, detail: '   ' });
    assert.equal(empty.isError, true);
    const missing = await session.call('evidence_record', { ...READING, detail: '' });
    assert.equal(missing.isError, true);
    const negative = await session.call('evidence_record', { ...READING, seen: -1 });
    assert.equal(negative.isError, true);
    assert.deepEqual(
      b.sys.store.supervisor.listEvidence(GOAL).map((e) => e.item),
      ['exports', 'nothing'],
      'append-only: a later reading sits beside the earlier one',
    );
    assert.equal(
      SUPERVISOR_TOOL_NAMES.some((name) => name.includes('evidence')),
      false,
      'the supervisor has no tool that writes evidence',
    );

    const stray = agentOn(b.sys, 'obstacle:x1');
    const refused = await b.sys.mcp.session(stray.id)!.call('evidence_record', READING);
    assert.equal(refused.isError, true);
    assert.match(text(refused), /belongs to no goal/);
  } finally {
    b.close();
  }
});

test('a capture must already be a file inside the goal’s validation directory', async () => {
  const b = bench();
  try {
    const dir = validationGoalDir(join(b.dir, 'validation'), 'issue:12');
    mkdirSync(join(dir, 'shots'), { recursive: true });
    writeFileSync(join(dir, 'shots', 'export.png'), 'png');
    writeFileSync(join(b.dir, 'secret.txt'), 'no');
    symlinkSync(join(b.dir, 'secret.txt'), join(dir, 'link.txt'));
    const session = b.sys.mcp.session(agentOn(b.sys, 'issue:12:run:a2').id)!;

    for (const capture of ['../../secret.txt', join(b.dir, 'secret.txt'), 'link.txt', 'shots', 'absent.png']) {
      const refused = await session.call('evidence_record', { ...READING, capture });
      assert.equal(refused.isError, true, capture);
    }
    assert.equal(b.sys.store.supervisor.listEvidence(GOAL).length, 0);

    const kept = await session.call('evidence_record', { ...READING, capture: 'shots/export.png' });
    assert.equal(kept.isError, undefined, text(kept));
    assert.equal(b.sys.store.supervisor.listEvidence(GOAL)[0]?.capture, join('shots', 'export.png'));
  } finally {
    b.close();
  }
});

/* ── the verdict ────────────────────────────────────────────────────────────────────────────── */

function record(sys: System, item: string, verdict: 'pass' | 'fail', seen: number): void {
  sys.store.supervisor.recordEvidence({
    goal: GOAL,
    item,
    environment: null,
    verdict,
    seen,
    summary: `${item} ${verdict}`,
    detail: '{}',
    capture: null,
    byAgent: 'a',
  });
}

test('proven is refused until the plan is accepted and every item holds, and then raises one task that closes nothing', async () => {
  const b = bench();
  try {
    const proven = { outcome: 'proven', summary: 'the export works', reason: 'all readings pass' };
    assert.match(text(await call(b.sys, 'verdict_propose', proven)), /no proof plan/);

    await call(b.sys, 'proof_plan_write', PLAN);
    assert.match(text(await call(b.sys, 'verdict_propose', proven)), /v1 is proposed, not accepted/);
    b.sys.escalations.answer(b.sys.store.escalations.listOpenEscalations()[0]!.id, 'Accept');

    b.sys.store.supervisor.ensure(GOAL);
    b.sys.store.supervisor.setWatch(GOAL, '2000-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z');
    record(b.sys, 'smoke', 'fail', 1);
    record(b.sys, 'exports', 'pass', 0);
    const short = await call(b.sys, 'verdict_propose', proven);
    assert.equal(short.isError, true);
    assert.match(text(short), /smoke: the newest reading is fail/);
    assert.match(text(short), /exports: the changed path was never seen running/);
    assert.equal(b.sys.store.humanTasks.listHumanTasksOfKind('outcome').length, 0);

    record(b.sys, 'smoke', 'pass', 1);
    record(b.sys, 'exports', 'pass', 4);
    const ok = await call(b.sys, 'verdict_propose', proven);
    assert.equal(ok.isError, undefined, text(ok));
    const tasks = b.sys.store.humanTasks.listHumanTasksOfKind('outcome');
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0]?.title, 'Sign off the verdict on #12: proven, usage not measured');
    assert.equal(tasks[0]?.originRef, 'issue:12');
    assert.match(tasks[0]?.detail ?? '', /the export works/);
    assert.equal((tasks[0]?.detail ?? '').split('\n').filter((l) => l.startsWith('- ')).length, 4);
    assert.match(lastFeed(b.sys), /^verdict proven, usage not measured: the export works — all readings pass$/);
    assert.equal(b.sys.store.supervisor.get(GOAL)?.status, 'idle', 'the supervisor is not retired');

    const regressed = await call(b.sys, 'verdict_propose', { outcome: 'regressed', summary: 's', reason: 'r' });
    assert.equal(regressed.isError, undefined);
    const after = b.sys.store.humanTasks.listHumanTasksOfKind('outcome');
    assert.deepEqual(
      after.filter((t) => t.status === 'open').map((t) => t.title),
      ['Sign off the verdict on #12: regressed, usage not measured'],
    );
  } finally {
    b.close();
  }
});

test('a verdict tells the operator whether usage met expectations, with the evidence grouped by what it looks for', async () => {
  const b = bench();
  try {
    const usage = {
      id: 'exports-used',
      kind: 'watch',
      looksFor: 'usage',
      what: 'People export',
      how: 'watch-release',
      passWhen: 'at least 20 distinct users a day',
      seenWhen: 'an export ran',
    };
    await call(b.sys, 'proof_plan_write', { ...PLAN, items: [...PLAN.items, usage] });
    b.sys.escalations.answer(b.sys.store.escalations.listOpenEscalations()[0]!.id, 'Accept');
    b.sys.store.supervisor.ensure(GOAL);
    b.sys.store.supervisor.setWatch(GOAL, '2000-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z');
    record(b.sys, 'smoke', 'pass', 1);
    record(b.sys, 'exports', 'pass', 4);
    record(b.sys, 'exports-used', 'fail', 3);
    const ok = await call(b.sys, 'verdict_propose', { outcome: 'proven', summary: 'works', reason: 'r' });
    assert.equal(ok.isError, undefined, text(ok));
    const task = b.sys.store.humanTasks.listHumanTasksOfKind('outcome')[0];
    assert.equal(task?.title, 'Sign off the verdict on #12: proven, usage below expectations');
    assert.match(
      task?.detail ?? '',
      /Effect — [^\n]*\n- smoke[\s\S]*Usage — [^\n]*\n- exports-used[\s\S]*Harm — [^\n]*\n- exports/,
    );
  } finally {
    b.close();
  }
});

test('not_proven is never refused, with no plan at all', async () => {
  const b = bench();
  try {
    const r = await call(b.sys, 'verdict_propose', { outcome: 'not_proven', summary: 's', reason: 'r' });
    assert.equal(r.isError, undefined, text(r));
    assert.equal(b.sys.store.humanTasks.listHumanTasksOfKind('outcome').length, 1);
  } finally {
    b.close();
  }
});

test('the verdict card names the ticket, even once it has closed and left the world', async () => {
  const b = bench();
  try {
    b.sys.store.tickets.recordSweep('2000-01-01T00:00:00.000Z', [
      {
        number: 12,
        title: 'Export the account',
        labels: [],
        state: 'closed',
        workItemState: null,
        url: null,
        createdAt: '2000-01-01T00:00:00.000Z',
        changedAt: '2000-01-01T00:00:00.000Z',
      },
    ]);
    await call(b.sys, 'verdict_propose', { outcome: 'not_proven', summary: 's', reason: 'r' });
    const task = b.sys.store.humanTasks.listHumanTasksOfKind('outcome')[0];
    assert.equal(task?.title, 'Sign off the verdict on #12 “Export the account”: not proven, usage not measured');
    assert.match(task?.detail ?? '', /^The supervisor proposes that #12 “Export the account” is not proven/);
  } finally {
    b.close();
  }
});

/* ── extending the maximum watch ───────────────────────────────────────────────────────────── */

test('the operator extends a goal’s maximum watch with a note, and the limit is raised again at the new end', async () => {
  const b = bench();
  const { app } = await buildApp(b.sys);
  try {
    b.sys.store.supervisor.ensure(GOAL);
    b.sys.store.supervisor.setWatch(GOAL, '2026-11-20T12:00:00.000Z', '2026-12-02T12:00:00.000Z');
    await b.sys.harness.runCycle();
    assert.equal(events(b.sys, 'watch_limit').length, 1);

    const url = `/api/issues/${GOAL}/watch-limit/extend`;
    const noNote = await app.inject({ method: 'POST', url, payload: { note: ' ' } });
    assert.equal(noNote.statusCode, 400);
    const notArrived = await app.inject({
      method: 'POST',
      url,
      payload: { note: 'missed the cut', environment: 'prod' },
    });
    assert.equal(notArrived.statusCode, 404);

    const ok = await app.inject({ method: 'POST', url, payload: { note: 'missed the release cut' } });
    assert.equal(ok.statusCode, 200, ok.body);
    const limitAt = new Date(NOW.getTime() + b.sys.config.supervisor.maxWatchMs).toISOString();
    assert.equal(ok.json().watchLimitAt, limitAt);
    const row = b.sys.store.supervisor.get(GOAL);
    assert.equal(row?.watchLimitAt, limitAt);
    assert.equal(row?.watchExtensionNote, 'missed the release cut');
    assert.equal(events(b.sys, 'watch_limit').length, 0, 'the undelivered limit event is dropped');
    assert.match(events(b.sys, 'watch_extended')[0]?.summary ?? '', /missed the release cut/);
    const shorter = await app.inject({ method: 'POST', url, payload: { note: 'again' } });
    assert.equal(shorter.statusCode, 409, 'an extend never brings the limit forward');
    assert.equal((await call(b.sys, 'timer_set', { inMinutes: 60, note: 'n', reason: 'r' })).isError, undefined);

    b.sys.supervisor.deps.now = () => new Date(limitAt);
    await b.sys.harness.runCycle();
    await b.sys.harness.runCycle();
    assert.equal(events(b.sys, 'watch_limit').length, 1, 'raised once more, at the new limit');
  } finally {
    await app.close();
    b.close();
  }
});

test('a goal whose watch has not started has no limit to extend', async () => {
  const b = bench();
  const { app } = await buildApp(b.sys);
  try {
    b.sys.store.supervisor.ensure(GOAL);
    const res = await app.inject({
      method: 'POST',
      url: `/api/issues/${GOAL}/watch-limit/extend`,
      payload: { note: 'more time' },
    });
    assert.equal(res.statusCode, 409);
  } finally {
    await app.close();
    b.close();
  }
});
