import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import type { Action, Agent, Issue, StepIn } from '../src/types.js';
import type { StepInsPayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { correctGuidance } from '../src/supervisor/guidance/guidance.js';
import { readStepIns } from '../src/supervisor/stepIns/causes.js';
import { leaveNote, typeAsOperator } from '../src/supervisor/stepIns/record.js';
import { buildApp } from '../src/server/app.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { FakeStreamSpawner } from './support/fakeStream.js';
import { ScriptedBrain, type ToolCaller } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// → docs/spec/step-ins.md

const GOAL = 12;
const FEATURE = 10;
const TICKET = { label: 'requirement', source: 'ticket', line: 'The story never says who.' };
const SUGGESTED = { how: 'suggested', line: 'Suggested a criterion on the story.' };

async function bench(): Promise<{ system: System; brain: ScriptedBrain }> {
  const brain = new ScriptedBrain();
  const system = buildSystem(loadConfig({ dbPath: ':memory:', auth: { enabled: false } as never }), {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    streamSpawner: new FakeStreamSpawner().spawn,
    supervisorBrain: brain,
    errorMirror: () => {},
  });
  system.connector.inject({ kind: 'new_issue', number: GOAL, title: 'Story', body: 'as written' });
  const state = await system.connector.getState();
  system.store.world.setWorldBaseline({ ...state, issues: state.issues as Issue[] });
  brain.set(async (_input, call) => void (await call('hold', { reason: 'nothing to do' })));
  await wake(system);
  return { system, brain };
}

let news = 0;
async function wake(system: System): Promise<void> {
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'news', dedupeKey: `news:${++news}` });
  for (let i = 0; i < 6 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
    system.supervisor.desk.run();
    await system.supervisor.desk.settled();
  }
}

function worker(system: System): Agent {
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: 'Work',
    prompt: 'do it',
    branch: `issue/${GOAL}`,
    originRef: `issue:${GOAL}`,
  });
  return system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
}

const all = (system: System): StepIn[] => system.store.stepIns.since('');
const read = (system: System): StepInsPayload => readStepIns(system.supervisor.deps);
const text = (r: ToolCallResult): string => r.content[0]?.text ?? '';

async function explaining(
  system: System,
  brain: ScriptedBrain,
  script: (call: ToolCaller) => Promise<void>,
): Promise<string> {
  let message = '';
  brain.set(async (input, call) => {
    if (input.goal === GOAL && message === '') {
      message = input.message;
      await script(call);
    }
    await call('hold', { reason: 'done' });
  });
  await wake(system);
  return message;
}

function card(system: System, kind: string, prompt = 'Who can save?') {
  return system.escalations.create({
    type: 'answer_question',
    prompt,
    context: { originRef: `issue:${GOAL}`, supervisor: { goal: GOAL, kind } },
  });
}

test('an answer, a note, words typed to an agent and a correction are each a step-in', async () => {
  const { system } = await bench();
  system.escalations.answer(card(system, 'card').id, 'Signed in only.');
  const { app } = await buildApp(system);
  const note = await app.inject({
    method: 'POST',
    url: `/api/issues/${GOAL}/instruction`,
    payload: { text: 'Add a count.' },
  });
  assert.equal(note.statusCode, 200);
  const agent = worker(system);
  assert.equal(typeAsOperator(system.supervisor.deps, system.agents, agent.id, 'Use the sandbox.'), true);
  const said = system.store.guidance.record({
    by: GOAL,
    byName: 'the supervisor of #12',
    goal: GOAL,
    kind: 'answer',
    asked: 'Which bar?',
    said: 'The old one.',
    basis: [{ from: 'judgement', where: null, quote: 'A guess.', checked: false }],
    agentId: null,
  });
  correctGuidance(system.supervisor.deps, said.id, 'The new one.');
  assert.deepEqual(
    all(system)
      .map((s) => [s.kind, s.said, s.owner])
      .sort(),
    [
      ['answered', 'Signed in only.', GOAL],
      ['corrected', 'The new one.', GOAL],
      ['note', 'Add a count.', GOAL],
      ['typed', 'Use the sandbox.', GOAL],
    ],
  );
  const served = await app.inject({ method: 'GET', url: '/api/step-ins' });
  assert.equal((served.json() as StepInsPayload).stepIns.length, 4);
  await system.harness.idle();
  await app.close();
  system.store.close();
});

test('a sign-off is not a step-in, and neither is an agent that has gone', async () => {
  const { system } = await bench();
  for (const kind of ['proof_plan', 'story_change', 'not_waking'])
    system.escalations.answer(card(system, kind, kind).id, 'Accept');
  const plan = system.escalations.create({
    type: 'answer_question',
    prompt: 'Plan?',
    context: { originRef: 'issue:12' },
  });
  system.store.escalations.createProposal({
    kind: 'plan',
    ref: 'plan:issue:12:p',
    action: { type: 'propose_plan', planId: 'p', originRef: 'issue:12' } as unknown as Action,
    escalationId: plan.id,
  });
  system.escalations.answer(plan.id, 'Approved');
  assert.equal(typeAsOperator(system.supervisor.deps, system.agents, 'agent_gone', 'hello'), false);
  assert.deepEqual(all(system), []);
  system.store.close();
});

test('the supervisor is asked why until it says, with what was missing and what it did', async () => {
  const { system, brain } = await bench();
  system.escalations.answer(card(system, 'card').id, 'Signed in only.');
  const id = all(system)[0]!.id;
  assert.equal(read(system).stepIns[0]!.cause, null);
  const answers: string[] = [];
  const message = await explaining(system, brain, async (call) => {
    const say = async (args: Record<string, unknown>) =>
      void answers.push(text(await call('explain_step_in', { step_in: id, reason: 'r', ...args })));
    await say(TICKET);
    await say({ label: 'nothing-missing', line: 'x', fix: SUGGESTED });
    await say({ ...TICKET, step_in: 999, fix: SUGGESTED });
    await say({ ...TICKET, fix: SUGGESTED });
  });
  assert.match(message, /## The operator had to step in \(1\)/);
  assert.match(message, /answered a question that got past you — "Who can save\?"\. They said: "Signed in only\."/);
  assert.match(answers[0]!, /say with `fix`/);
  assert.match(answers[1]!, /takes no fix/);
  assert.match(answers[2]!, /not one of yours/);
  const [shown] = read(system).stepIns;
  assert.deepEqual(
    [shown!.cause?.label, shown!.cause?.source, shown!.fix?.how],
    ['requirement', 'ticket', 'suggested'],
  );
  const later = await explaining(system, brain, async () => {});
  assert.doesNotMatch(later, /had to step in/);
  system.store.close();
});

test('a cause that comes back after it was said to be fixed is marked, and its supervisor is told', async () => {
  const { system, brain } = await bench();
  const explain = async (answer: string, args: Record<string, unknown>): Promise<string> => {
    system.escalations.answer(card(system, 'card', answer).id, answer);
    await new Promise((r) => setTimeout(r, 5));
    const id = all(system)[0]!.id;
    let result = '';
    await explaining(system, brain, async (call) => {
      result = text(await call('explain_step_in', { step_in: id, reason: 'r', fix: SUGGESTED, ...args }));
    });
    return result;
  };
  assert.doesNotMatch(await explain('one', TICKET), /did not hold/);
  assert.doesNotMatch(await explain('two', { ...TICKET, label: 'design' }), /did not hold/);
  assert.match(await explain('three', TICKET), /did not hold/);
  assert.deepEqual(
    read(system).stepIns.map((s) => [s.said, s.cameBackAfter !== null]),
    [
      ['three', true],
      ['two', false],
      ['one', false],
    ],
  );
  system.store.close();
});

test('a plan turned down is listed with the step-ins', async () => {
  const { system } = await bench();
  const proposal = system.store.escalations.createProposal({
    kind: 'plan',
    ref: 'plan:issue:12:p',
    action: { type: 'propose_plan', planId: 'p', originRef: 'issue:12' } as unknown as Action,
    escalationId: null,
  });
  system.store.escalations.decideProposal(proposal.id, 'rejected', 'Wrong direction.', 'human');
  assert.deepEqual(
    read(system).stepIns.map((s) => [s.kind, s.goal, s.said]),
    [['declined', GOAL, 'Wrong direction.']],
  );
  system.store.close();
});

test('words typed while a card is open answer that card, once, and each correction is its own', async () => {
  const { system } = await bench();
  const agent = worker(system);
  const asked = system.escalations.create({
    type: 'answer_question',
    prompt: 'Which account?',
    context: { originRef: `issue:${GOAL}` },
    agentId: agent.id,
    taskId: agent.taskId,
  });
  typeAsOperator(system.supervisor.deps, system.agents, agent.id, 'The sandbox one.');
  system.escalations.answer(asked.id, 'Sandbox.');
  assert.deepEqual(
    all(system).map((s) => [s.kind, s.subject, s.said]),
    [['answered', `escalation:${asked.id}`, 'The sandbox one.']],
  );
  const said = system.store.guidance.record({
    by: GOAL,
    byName: 'the supervisor of #12',
    goal: GOAL,
    kind: 'answer',
    asked: 'Which bar?',
    said: 'The old one.',
    basis: [{ from: 'judgement', where: null, quote: 'A guess.', checked: false }],
    agentId: null,
  });
  correctGuidance(system.supervisor.deps, said.id, 'The new one.');
  await new Promise((r) => setTimeout(r, 5));
  correctGuidance(system.supervisor.deps, said.id, 'The new one, on returns only.');
  assert.equal(all(system).filter((s) => s.kind === 'corrected').length, 2);
  system.store.close();
});

test('a note on a goal under a live feature is for the feature to explain', async () => {
  const { system } = await bench();
  const { store } = system;
  assert.equal(leaveNote(system.supervisor.deps, GOAL, 'one').text, 'one');
  store.features.mark(FEATURE);
  store.features.setFeatureOf(GOAL, FEATURE);
  store.supervisor.ensure(FEATURE);
  leaveNote(system.supervisor.deps, GOAL, 'two');
  assert.deepEqual(
    all(system).map((s) => [s.said, s.owner, s.goal]),
    [
      ['two', FEATURE, GOAL],
      ['one', GOAL, GOAL],
    ],
  );
  store.close();
});

test('a cause left to the operator was never fixed, and one fixed long ago still counts', async () => {
  const { system, brain } = await bench();
  const { store } = system;
  const step = async (said: string, fix: Record<string, string>) => {
    system.escalations.answer(card(system, 'card', said).id, said);
    const id = all(system)[0]!.id;
    await explaining(system, brain, async (call) => {
      await call('explain_step_in', { step_in: id, reason: 'r', ...TICKET, fix });
    });
    await new Promise((r) => setTimeout(r, 5));
  };
  await step('one', { how: 'operator', line: 'Connect it.' });
  await step('two', SUGGESTED);
  assert.equal(read(system).stepIns[0]!.cameBackAfter, null);
  const old = new Date(Date.now() - 40 * 24 * 3_600_000).toISOString();
  const db = (store as unknown as { db: { prepare(sql: string): { run(...a: unknown[]): void } } }).db;
  db.prepare(`UPDATE step_ins SET at = ?, fixed_at = ? WHERE said = 'two'`).run(old, old);
  await step('three', SUGGESTED);
  assert.equal(read(system).stepIns[0]!.cameBackAfter, old);
  store.close();
});
