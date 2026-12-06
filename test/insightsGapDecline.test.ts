import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import type { Action, Issue } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/25-insights.md#from-a-declined-plan

const GOAL = 12;
const OTHER = 99;
const DAY_MS = 24 * 3_600_000;

function build(): { system: System; brain: ScriptedBrain } {
  const brain = new ScriptedBrain();
  const system = buildSystem(loadSupervisedConfig({ dbPath: ':memory:' }), {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    supervisorBrain: brain,
    errorMirror: () => {},
  });
  return { system, brain };
}

async function world(system: System): Promise<void> {
  system.connector.inject({ kind: 'new_issue', number: GOAL, title: 'Story', body: 'as written' });
  const state = await system.connector.getState();
  system.store.world.setWorldBaseline({ ...state, issues: state.issues as Issue[] });
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'news', dedupeKey: `news:${GOAL}` });
}

async function wakeAll(system: System): Promise<void> {
  for (let i = 0; i < 6 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
    system.supervisor.desk.run();
    await system.supervisor.desk.settled();
  }
}

function planProposal(system: System, planId: string, goal: number) {
  return system.store.escalations.createProposal({
    kind: 'plan',
    ref: `plan:issue:${goal}:${planId}`,
    action: { type: 'propose_plan', planId, originRef: `issue:${goal}` } as unknown as Action,
    escalationId: null,
  });
}

function refuse(system: System, planId: string, goal: number, note: string): void {
  const proposal = planProposal(system, planId, goal);
  system.store.escalations.decideProposal(proposal.id, 'rejected', note, 'human');
}

function sql(system: System, text: string, ...args: unknown[]): void {
  (system.store as unknown as { db: { prepare(s: string): { run(...a: unknown[]): unknown } } }).db
    .prepare(text)
    .run(...args);
}

function seed(system: System): void {
  refuse(system, 'plan_mine', GOAL, 'You missed that exports go to S3.');
  refuse(system, 'plan_theirs', OTHER, 'Not this goal.');
  refuse(system, 'plan_old', GOAL, 'Long ago.');
  sql(
    system,
    `UPDATE proposals SET decided_at = ? WHERE json_extract(action, '$.planId') = 'plan_old'`,
    new Date(Date.now() - 15 * DAY_MS).toISOString(),
  );
  const withdrawn = planProposal(system, 'plan_withdrawn', GOAL);
  system.store.escalations.withdrawProposal(withdrawn.id, 'replanned');
  system.store.supervisor.writeProofPlan({ goal: GOAL, items: [], doneWhen: 'it ships' });
  system.store.supervisor.setProofPlanStatus(GOAL, 1, 'sent_back', 'No reading of the export queue.');
  system.store.supervisor.writeProofPlan({ goal: GOAL, items: [], doneWhen: 'it ships' });
}

test('the goal’s wake lists its declined plans, and label_gap settles only its own', async () => {
  const { system, brain } = build();
  seed(system);
  const results: ToolCallResult[] = [];
  let listed = '';
  brain.set(async (input, call) => {
    if (input.goal !== GOAL || !input.message.includes('## Declines to label'))
      return void (await call('hold', { reason: 'nothing to label' }));
    listed = input.message;
    results.push(
      await call('label_gap', { subject: 'plan:plan_theirs', label: 'customer', line: 'x', reason: 'r' }),
      await call('label_gap', { subject: 'plan:plan_withdrawn', label: 'customer', line: 'x', reason: 'r' }),
      await call('label_gap', { subject: 'proof_plan:12:2', label: 'customer', line: 'x', reason: 'r' }),
      await call('label_gap', {
        subject: 'proof_plan:12:1',
        label: 'nothing-missing',
        line: 'A judgement call.',
        source: 'ticket',
        reason: 'r',
      }),
      await call('label_gap', {
        subject: 'plan:plan_mine',
        label: 'constraint',
        line: 'Exports go to S3; the ticket never said.',
        source: 'meeting',
        reason: 'r',
      }),
      await call('label_gap', {
        subject: 'proof_plan:12:1',
        label: 'nothing-missing',
        line: 'A judgement call.',
        reason: 'r',
      }),
    );
  });
  await world(system);
  await wakeAll(system);

  assert.match(listed, /## Declines to label \(2\)/);
  assert.match(listed, /- `plan:plan_mine`: work plan declined at .* — You missed that exports go to S3\./);
  assert.match(listed, /- `proof_plan:12:1`: proof plan v1 declined at .* — No reading of the export queue\./);
  assert.match(listed, /requirement, decision, customer, .*nothing-missing/);
  assert.doesNotMatch(listed, /plan_theirs|plan_old|plan_withdrawn|proof_plan:12:2/);

  assert.equal(results.length, 6);
  for (const [i, what] of [
    [0, /plan:plan_theirs is not a declined plan on #12/],
    [1, /plan:plan_withdrawn is not a declined plan on #12/],
    [2, /proof_plan:12:2 is not a declined plan on #12/],
    [3, /"nothing-missing" takes no source/],
  ] as const) {
    assert.equal(results[i]!.isError, true);
    assert.match(results[i]!.content[0]!.text, what);
  }
  for (const r of results.slice(4)) assert.equal(r.isError === true, false, r.content[0]?.text);

  const mine = system.store.labels.useOf('gap', 'plan:plan_mine');
  assert.deepEqual(
    { label: mine?.label, goal: mine?.goal, by: mine?.by },
    { label: 'constraint', goal: GOAL, by: `supervisor of #${GOAL}` },
  );
  assert.equal(system.store.labels.useOf('source', 'plan:plan_mine')?.label, 'meeting');
  assert.equal(system.store.labels.useOf('gap', 'proof_plan:12:1')?.label, 'nothing-missing');
  assert.equal(system.store.labels.useOf('gap', 'plan:plan_theirs'), null);

  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'again', dedupeKey: 'again' });
  await wakeAll(system);
  assert.doesNotMatch(brain.turns.at(-1)!.message, /## Declines to label/, 'a labelled decline is not asked again');
});

test('labelling a decline again replaces its label', async () => {
  const { system, brain } = build();
  refuse(system, 'plan_mine', GOAL, 'Wrong.');
  const results: ToolCallResult[] = [];
  brain.set(async (input, call) => {
    if (input.goal !== GOAL || !input.message.includes('## Declines to label'))
      return void (await call('hold', { reason: 'nothing' }));
    results.push(
      await call('label_gap', { subject: 'plan:plan_mine', label: 'customer', line: 'first', reason: 'r' }),
      await call('label_gap', { subject: 'plan:plan_mine', label: 'decision', line: 'second', reason: 'r' }),
    );
  });
  await world(system);
  await wakeAll(system);
  assert.equal(results.length, 2);
  assert.ok(results.every((r) => r.isError !== true));
  const use = system.store.labels.useOf('gap', 'plan:plan_mine');
  assert.deepEqual({ label: use?.label, line: use?.line }, { label: 'decision', line: 'second' });
});
