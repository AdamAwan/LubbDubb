import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Spawner, StreamChild } from '../src/agents/streamJsonSession.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import { buildSystem, type System } from './support/system.js';
import type { Agent, FeedKind, MenuItem } from '../src/types.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { ScriptedBrain, type ToolCaller } from './support/scriptedBrain.js';
import { proposedCaveats } from '../src/plans/planCaveats.js';

// One goal walked the whole way, at the buildSystem seam: the fake
// provider for the tracker, fake worker processes at the streamSpawner seam, and a scripted brain for
// the supervisor. Each step names what wakes the supervisor, what it chooses, and what that does.
// → docs/spec/supervisor.md, docs/spec/moves.md, docs/spec/post-merge.md

const GOAL = 12;

class FakeWorkerProcess extends EventEmitter implements StreamChild {
  private readonly out = new EventEmitter();
  stdout = { on: (ev: string, cb: (d: string) => void) => this.out.on(ev, cb) } as unknown as NodeJS.ReadableStream;
  stderr = null;
  stdin = { write: () => true, end: () => {} } as unknown as NodeJS.WritableStream;
  constructor(readonly pid: number) {
    super();
  }
  override on(event: 'exit', cb: (code: number | null) => void): this {
    return super.on(event, cb);
  }
  kill(): void {}
  /** The worker ends its run cleanly, as a real one does when its brief is done. */
  endCleanly(): void {
    this.emit('exit', 0);
  }
}

interface Walk {
  system: System;
  brain: ScriptedBrain;
  /** Cycles the supervisor's own picks asked for, which the walk runs itself. */
  requested: { count: number };
  clock: { now: number };
  workers: FakeWorkerProcess[];
}

function walk(): Walk {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-walk-'));
  const workers: FakeWorkerProcess[] = [];
  const spawner: Spawner = () => {
    const worker = new FakeWorkerProcess(4000 + workers.length);
    workers.push(worker);
    return worker;
  };
  const brain = new ScriptedBrain();
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      validationRoot: join(dir, 'validation'),
      heartbeatIntervalMs: 999_999,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      gitObserver: new FakeGitObserver(),
      streamSpawner: spawner,
      supervisorBrain: brain,
      errorMirror: () => {},
    },
  );
  system.localCycles.stop();
  const requested = { count: 0 };
  system.supervisor.deps.triggerCycle = () => {
    requested.count += 1;
  };
  const clock = { now: Date.now() };
  system.supervisor.deps.now = () => new Date(clock.now);
  return { system, brain, requested, clock, workers };
}

/** A script's failed assertion fails the wake; surface it here rather than as a quiet `error` row. */
function noFailedWake(w: Walk): void {
  const failed = feed(w).filter((r) => r.startsWith('error:'));
  assert.deepEqual(failed, [], 'no wake failed');
}

async function cycle(w: Walk): Promise<void> {
  await w.system.harness.runCycle('manual');
  await w.system.supervisor.desk.settled();
  noFailedWake(w);
}

async function wake(w: Walk): Promise<void> {
  w.system.supervisor.desk.run();
  await w.system.supervisor.desk.settled();
  noFailedWake(w);
}

function menu(w: Walk): MenuItem[] {
  return w.system.supervisor.deps.menu.menuFor(GOAL);
}

function offered(w: Walk, rule: string): MenuItem {
  const item = menu(w).find((m) => m.rule === rule);
  assert.ok(item, `a ${rule} move is offered: ${JSON.stringify(menu(w))}`);
  return item;
}

async function pick(w: Walk, call: ToolCaller, rule: string, reason: string, note?: string): Promise<void> {
  const answer = await call('menu_pick', { key: offered(w, rule).key, reason, ...(note ? { note } : {}) });
  assert.equal(answer.isError, undefined, text(answer));
}

function text(result: ToolCallResult): string {
  return result.content.map((c) => ('text' in c ? c.text : '')).join('');
}

/** The feed rows written since `from` (a count of rows), oldest first, as `kind: text`. */
function feed(w: Walk, from = 0): string[] {
  return w.system.store.supervisor
    .listFeed({ limit: 200, goal: GOAL })
    .reverse()
    .slice(from)
    .map((r) => `${r.kind}: ${r.text}`);
}

function kinds(rows: readonly string[]): FeedKind[] {
  return rows.map((r) => r.slice(0, r.indexOf(':')) as FeedKind);
}

function liveWorker(w: Walk, rule: string): Agent {
  const live = w.system.store.agents
    .listAgentsByStatus('starting', 'running')
    .filter((a) => w.system.store.tasks.getTask(a.taskId)?.rule === rule);
  assert.equal(live.length, 1, `one ${rule} worker is running`);
  return live[0]!;
}

function endWorker(w: Walk, agent: Agent): void {
  const worker = w.workers.find((p) => p.pid === agent.pid) ?? w.workers.at(-1);
  worker!.endCleanly();
}

async function workerCalls(w: Walk, agent: Agent, tool: string, args: Record<string, unknown>): Promise<string> {
  const answer = await w.system.mcp.session(agent.id)!.call(tool, args);
  assert.notEqual(answer.isError, true, `${tool}: ${text(answer)}`);
  return text(answer);
}

const PROOF_PLAN = {
  cannotCheck: 'Nothing project-specific: this repo has no proof-plan skill',
  items: [
    {
      id: 'export-opens',
      kind: 'test',
      looksFor: 'effect',
      what: 'An exported CSV opens in Excel with every column intact.',
      how: 'the test-release skill, export step',
      passWhen: 'the columns in Excel match the account fields',
    },
    {
      id: 'exports-in-use',
      kind: 'watch',
      looksFor: 'harm',
      what: 'Real exports run without the column error.',
      how: 'the watch-release skill, export errors',
      passWhen: 'no column errors in the export log',
      seenWhen: 'at least one export ran since the release',
    },
  ],
  doneWhen: 'the release test passes and real exports ran clean',
  reason: 'the change is merged; this is what would show it works',
};

/** From a new ticket to a merged pull request: appraisal, plan, plan approval, the part. */
async function deliver(w: Walk): Promise<void> {
  const { system, brain } = w;

  // A watched issue appears. The cycle offers an appraisal; `menu_changed` wakes the supervisor.
  brain.set(async (input, call) => {
    assert.match(input.message, /\[goal_opened\]/);
    assert.match(input.message, /\[menu_changed\]/);
    assert.match(input.message, /"Exports keep their columns" — open/, 'the wake carries the goal itself');
    assert.match(input.message, /key in backticks/);
    await pick(
      w,
      call,
      'issue-appraisal',
      'a new ticket: check it can be worked before planning',
      'Mind the CSV writer.',
    );
  });
  system.connector.inject({
    kind: 'new_issue',
    number: GOAL,
    title: 'Exports keep their columns',
    body: 'The account export should open in Excel with its columns intact.',
  });
  await cycle(w);
  assert.equal(brain.turns.length, 1);
  assert.deepEqual(kinds(feed(w)), ['woke', 'action', 'slept']);
  assert.match(feed(w)[1]!, /^action: Appraise issue #12 — a new ticket: check it can be worked before planning$/);
  assert.ok(w.requested.count > 0, 'a pick asks for a local cycle');
  assert.equal(system.store.tasks.listTasks().length, 0, 'nothing ran before the cycle that admits the pick');

  // The next cycle admits the pick: the appraiser runs with the supervisor's note in its prompt.
  await cycle(w);
  const appraiser = liveWorker(w, 'issue-appraisal');
  assert.match(
    system.store.tasks.getTask(appraiser.taskId)!.prompt,
    /## Guidance from the goal's supervisor\n\nMind the CSV writer\.\n$/,
  );

  // The appraiser reports and ends. `agent_finished` wakes the supervisor, which picks the plan.
  await workerCalls(w, appraiser, 'appraise_issue', { status: 'workable', summary: 'Keep every column on export.' });
  brain.set(async (input, call) => {
    assert.match(input.message, /\[move_outcome\] Appraise issue #12: started/);
    assert.match(input.message, /\[agent_finished\] Appraise issue #12 finished/);
    await pick(w, call, 'issue-plan', 'the ticket is workable; plan it');
  });
  endWorker(w, appraiser);
  await cycle(w);
  assert.equal(brain.turns.length, 2);

  // The planner runs, submits one part and ends. The plan goes to the operator without waiting for a
  // pick, marked as not yet signed off by the supervisor, which is then asked for its view and endorses it.
  await cycle(w);
  const planner = liveWorker(w, 'issue-plan');
  await workerCalls(w, planner, 'plan_submit', {
    purpose: 'What this goal is for, in a sentence.',
    reason: 'one change',
    parts: [{ slug: 'whole', title: 'Keep the columns', scope: 'src/export' }],
  });
  let unsignedSeen: string[] = [];
  brain.set(async (input, call) => {
    assert.doesNotMatch(input.message, /plan-approval/, 'the approval is never a move on the menu');
    if (!/waiting on your sign-off/.test(input.message)) {
      await call('hold', { reason: 'the plan is in; it goes to the operator' });
      return;
    }
    unsignedSeen = proposedCaveats(system.store.escalations.listPendingProposals().find((p) => p.kind === 'plan')!).map(
      (c) => c.id,
    );
    const answer = await call('plan_signoff', { verdict: 'endorse', reason: 'one part, the right scope' });
    assert.equal(answer.isError, undefined, text(answer));
  });
  endWorker(w, planner);
  await cycle(w);
  await cycle(w);
  const proposal = system.store.escalations.listPendingProposals().find((p) => p.kind === 'plan');
  assert.ok(proposal, 'the plan reached the operator as a proposal without a pick');
  assert.ok(unsignedSeen.includes('supervisor'), 'until it signs off, the card says so');
  assert.deepEqual(
    proposedCaveats(proposal).map((c) => c.id),
    [],
    'its endorsement takes the warning off',
  );
  const turnsBeforeAccept = brain.turns.length;

  // The operator accepts the plan. Their answer wakes the supervisor, which picks the part.
  brain.set(async (input, call) => {
    assert.match(input.message, /\[operator_answered\] ask answered: .*Accepted/);
    await pick(w, call, 'plan-part', 'the plan is approved; build its one part', 'Keep the header row.');
  });
  await system.proposals.accept(proposal.id, 'looks right');
  await cycle(w);
  assert.equal(brain.turns.length, turnsBeforeAccept + 1);
  await cycle(w);
  const builder = liveWorker(w, 'plan-part');
  assert.match(
    system.store.tasks.getTask(builder.taskId)!.prompt,
    /## Guidance from the goal.s supervisor\n\nKeep the header row\.\n/,
  );

  // The builder opens its pull request and ends. Its end wakes the supervisor during the cycle, and the
  // pull request's `world` event, sorted when the cycle ends, is delivered as the wake right after it.
  // Nothing is on offer while the pull request is reviewed, so each time it holds.
  system.connector.inject({ kind: 'new_pr', number: 40, title: 'Keep CSV columns', branch: `issue/${GOAL}/whole` });
  brain.set(async (input, call) => {
    assert.match(input.message, /Pull requests: #40 open/);
    await call('hold', { reason: 'PR #40 is open and in review; nothing to do until it moves' });
  });
  endWorker(w, builder);
  await cycle(w);
  const step = brain.turns
    .slice(4)
    .map((t) => t.message)
    .join('\n');
  assert.match(step, /\[agent_finished\] Issue #12 part: Keep the columns finished/);
  assert.match(step, /\[world\] PR #40 opened/);
  assert.match(feed(w).at(-2)!, /^decided: hold: PR #40 is open and in review/);
}

/** The merge, then the proof plan proposed and accepted. No environments: the watch starts at the merge. */
async function mergeAndPlanProof(w: Walk): Promise<void> {
  const { system, brain } = w;
  // The merge changes the menu (v1's assessment is offered) during the cycle and is a `world` event
  // when it ends: two wakes. The first that sees the merge writes the proof plan.
  const from = brain.turns.length;
  brain.set(async (input, call) => {
    assert.match(input.message, /Pull requests: #40 merged/);
    if (system.store.supervisor.newestProofPlan(GOAL) !== null) {
      await call('hold', { reason: 'the proof plan is with the operator' });
      return;
    }
    const written = await call('proof_plan_write', PROOF_PLAN);
    assert.equal(written.isError, undefined, text(written));
  });
  system.connector.inject({ kind: 'pr_closed', prNumber: 40, merged: true, mergeCommitSha: 'c0ffee' });
  await cycle(w);
  assert.match(
    brain.turns
      .slice(from)
      .map((t) => t.message)
      .join('\n'),
    /\[world\] PR #40 merged/,
  );
  assert.ok(system.store.supervisor.get(GOAL)!.watchStartedAt, 'the watch started at the merge');
  const card = system.store.escalations
    .listOpenEscalations()
    .find((e) => (e.context as { supervisor?: { kind?: string } }).supervisor?.kind === 'proof_plan');
  assert.ok(card, 'the proof plan is a card for the operator');
  assert.ok(feed(w).some((r) => /^decided: proof plan v1 proposed, 2 items/.test(r)));

  // The operator accepts. `operator_answered` wakes the supervisor, which has the release tested.
  brain.set(async (input, call) => {
    assert.match(input.message, /\[operator_answered\] proof_plan answered: Accept/);
    assert.match(input.message, /Proof plan: v1, accepted, 2 item\(s\)/);
    const ran = await call('run_agent', {
      kind: 'desk',
      title: 'Test the export release',
      brief: 'Run the test-release skill for the export, and read the export log.',
      reason: 'the proof plan is accepted; test the release and take a first reading',
    });
    assert.equal(ran.isError, undefined, text(ran));
  });
  system.escalations.answer(card.id, 'Accept');
  await wake(w);
  assert.equal(system.store.supervisor.newestProofPlan(GOAL)!.status, 'accepted');
}

test('one goal, walked from a new ticket to a proven verdict', async () => {
  const w = walk();
  const { system, brain } = w;
  try {
    await deliver(w);
    await mergeAndPlanProof(w);

    // The run is dispatched under supervisor-run, records evidence, and ends. `evidence` wakes the
    // supervisor; the watch item has not seen the changed path yet, so it sets a timer.
    await cycle(w);
    const tester = liveWorker(w, 'supervisor-run');
    assert.match(system.store.tasks.getTask(tester.taskId)!.originRef ?? '', /^issue:12:run:/);
    await workerCalls(w, tester, 'evidence_record', {
      item: 'export-opens',
      verdict: 'pass',
      seen: 1,
      summary: 'the export opened with 14 columns',
      detail: 'columns: 14/14',
    });
    await workerCalls(w, tester, 'evidence_record', {
      item: 'exports-in-use',
      verdict: 'pass',
      seen: 0,
      summary: 'no exports have run since the release',
      detail: 'export log: empty',
    });
    brain.set(async (input, call) => {
      assert.match(input.message, /\[evidence\] export-opens: pass, seen 1/);
      assert.match(input.message, /\[evidence\] exports-in-use: pass, seen 0/);
      const early = await call('verdict_propose', { outcome: 'proven', summary: 'x', reason: 'too soon' });
      assert.equal(early.isError, true, 'nothing has seen the changed path run yet');
      const timer = await call('timer_set', {
        inMinutes: 60,
        note: 'read the export log again',
        reason: 'no export has run yet; look again in an hour',
      });
      assert.equal(timer.isError, undefined, text(timer));
    });
    endWorker(w, tester);
    await cycle(w);
    assert.ok(feed(w).some((r) => /^refused: verdict_propose: proven needs evidence: .*exports-in-use/.test(r)));
    assert.match(feed(w).at(-1)!, /^slept: next look at .*read the export log again/);

    // An hour on, the timer fires and wakes the supervisor, which takes another reading.
    const turnsBefore = brain.turns.length;
    brain.set(async (input, call) => {
      assert.match(input.message, /\[timer\] read the export log again/);
      const ran = await call('run_agent', {
        kind: 'desk',
        title: 'Read the export log',
        brief: 'Run the watch-release skill for exports.',
        reason: 'the hour is up: read the export log again',
      });
      assert.equal(ran.isError, undefined, text(ran));
    });
    w.clock.now += 61 * 60_000;
    await cycle(w);
    assert.equal(brain.turns.length, turnsBefore + 1);
    await cycle(w);
    const reader = liveWorker(w, 'supervisor-run');
    await workerCalls(w, reader, 'evidence_record', {
      item: 'exports-in-use',
      verdict: 'pass',
      seen: 3,
      summary: 'three exports ran clean',
      detail: 'export log: 3 runs, 0 column errors',
    });

    // The reading saw the path run. The supervisor proposes `proven`, which raises one outcome task.
    brain.set(async (input, call) => {
      assert.match(input.message, /\[evidence\] exports-in-use: pass, seen 3/);
      const verdict = await call('verdict_propose', {
        outcome: 'proven',
        summary: 'The release test passed and three real exports ran clean.',
        reason: 'every item of the accepted plan has passing evidence that saw the change run',
      });
      assert.equal(verdict.isError, undefined, text(verdict));
    });
    endWorker(w, reader);
    await cycle(w);
    const outcome = system.store.humanTasks.listHumanTasksOfKind('outcome').filter((t) => t.status === 'open');
    assert.deepEqual(
      outcome.map((t) => t.title),
      ['Sign off the verdict on #12 “Exports keep their columns”: proven, usage not measured'],
    );
    assert.ok(feed(w).some((r) => /^decided: verdict proven, usage not measured: The release test passed/.test(r)));
    assert.equal(system.store.supervisor.get(GOAL)!.status, 'idle', 'a verdict closes nothing');
    assert.deepEqual(
      system.store.errors.listErrors(20).map((e) => e.message),
      [],
      'the walk recorded no errors',
    );
  } finally {
    system.store.close();
  }
});

test('the same walk, where no reading ever saw the changed path run: proven is refused and not_proven stands', async () => {
  const w = walk();
  const { system, brain } = w;
  try {
    await deliver(w);
    await mergeAndPlanProof(w);
    await cycle(w);
    const tester = liveWorker(w, 'supervisor-run');
    for (const item of ['export-opens', 'exports-in-use'])
      await workerCalls(w, tester, 'evidence_record', {
        item,
        verdict: 'pass',
        seen: 0,
        summary: 'nothing ran',
        detail: 'log: empty',
      });
    let refusal = '';
    brain.set(async (_input, call) => {
      const proven = await call('verdict_propose', { outcome: 'proven', summary: 'all pass', reason: 'all green' });
      assert.equal(proven.isError, true);
      refusal = text(proven);
      const honest = await call('verdict_propose', {
        outcome: 'not_proven',
        summary: 'The test passed, but no export has run since the release.',
        reason: 'the changed path was never seen to run',
      });
      assert.equal(honest.isError, undefined, text(honest));
    });
    endWorker(w, tester);
    await cycle(w);
    assert.match(refusal, /exports-in-use/);
    assert.deepEqual(
      system.store.humanTasks
        .listHumanTasksOfKind('outcome')
        .filter((t) => t.status === 'open')
        .map((t) => t.title),
      ['Sign off the verdict on #12 “Exports keep their columns”: not proven, usage not measured'],
    );
  } finally {
    system.store.close();
  }
});
