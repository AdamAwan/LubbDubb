import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blockedGoals, blocksWithSupervisor } from '../src/escalation/blocked.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import { buildApp } from '../src/server/app.js';
import type { TurnInput } from '../src/supervisor/brain.js';
import { operatorInstructionsNote } from '../src/goalInstructions.js';
import { correctGuidance } from '../src/supervisor/guidance/guidance.js';
import { checkBasis } from '../src/supervisor/guidance/basis.js';
import { QUESTION_WAIT_MS } from '../src/supervisor/feature/features.js';
import type { Agent, Issue } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { FakeStreamSpawner } from './support/fakeStream.js';
import { ScriptedBrain, type ToolCaller } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/guidance.md

const FEATURE = 50;
const GOAL = 12;
const LONE = 30;
const QUESTION = 'Reuse the shared bar, or make a new one?';
const RULING = { from: 'feature', where: '#50', quote: 'moving off the shared bar' };
const ESCALATE = {
  question: QUESTION,
  situation: 'The shared bar lives in the old filters.',
  expected: 'Pick one.',
  why_you: 'The ticket does not say.',
  options: ['Reuse it', 'Make a new one'],
};

type Script = (input: TurnInput, call: ToolCaller) => Promise<void>;

interface Bench {
  system: System;
  brain: ScriptedBrain;
  backend: FakeStreamSpawner;
  clock: { ahead: number };
}

async function bench(): Promise<Bench> {
  const repoRoot = mkdtempSync(join(tmpdir(), 'lubbdubb-guidance-'));
  mkdirSync(join(repoRoot, 'docs'));
  writeFileSync(join(repoRoot, 'docs', 'filters.md'), '# Filters\n\nEach page owns **its own** filter bar.\n');
  const brain = new ScriptedBrain();
  const backend = new FakeStreamSpawner();
  const clock = { ahead: 0 };
  const system = buildSystem(loadConfig({ dbPath: ':memory:', repoRoot, auth: { enabled: false } as never }), {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    streamSpawner: backend.spawn,
    supervisorBrain: brain,
    errorMirror: () => {},
  });
  system.supervisor.deps.now = () => new Date(Date.now() + clock.ahead);
  const inject = (number: number, title: string, body: string) =>
    system.connector.inject({ kind: 'new_issue', number, title, body });
  inject(FEATURE, 'One filter bar', '<p>We are <b>moving off</b> the shared bar&nbsp;this year.</p>');
  inject(GOAL, 'Filter returns', 'Staff can filter returns by date.');
  inject(LONE, 'A lone fix', 'The export drops its last row.');
  const state = await system.connector.getState();
  for (const issue of state.issues as Issue[]) {
    issue.issueType = issue.number === FEATURE ? 'Feature' : 'User Story';
    if (issue.number === GOAL)
      issue.parent = {
        number: FEATURE,
        title: 'One filter bar',
        issueType: 'Feature',
        workItemState: 'Active',
        state: 'open',
      };
  }
  system.store.world.setWorldBaseline(state);
  for (const goal of [GOAL, LONE])
    system.supervisor.events.enqueue({ goal, kind: 'world', summary: `news of #${goal}`, dedupeKey: `news:${goal}` });
  await desk(system);
  brain.set(async (_input, call) => void (await call('hold', { reason: 'nothing to do' })));
  await wakeAll(system);
  return { system, brain, backend, clock };
}

async function desk(system: System): Promise<void> {
  system.supervisor.features.run();
  await system.supervisor.features.settled();
}

async function wakeAll(system: System): Promise<void> {
  for (let i = 0; i < 6 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
    system.supervisor.desk.run();
    await system.supervisor.desk.settled();
  }
}

function as(brain: ScriptedBrain, goal: number, script: Script): void {
  brain.set(async (input, call) => {
    if (input.goal === goal) await script(input, call);
    else await call('hold', { reason: 'nothing to do' });
  });
}

function ok(result: ToolCallResult): void {
  assert.equal(result.isError === true, false, result.content[0]?.text);
}

function worker(system: System, goal: number): Agent {
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: `Work on ${goal}`,
    prompt: 'do it',
    branch: `issue/${goal}`,
    originRef: `issue:${goal}`,
  });
  return system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
}

async function escalate(system: System, agent: Agent, args: Record<string, unknown> = ESCALATE): Promise<string> {
  const result = (await system.mcp.session(agent.id)!.call('escalate', args)) as ToolCallResult;
  ok(result);
  return result.content[0]?.text ?? '';
}

const cards = (system: System) => system.store.escalations.listOpenEscalations();
const statusOf = (system: System, agent: Agent) => system.store.agents.getAgent(agent.id)?.status;
const heardBy = (backend: FakeStreamSpawner) => backend.last().writes.slice(1).join(' ').replace(/\s+/g, ' ');
const asked = (input: TurnInput): number => Number(/Question (\d+): an agent/.exec(input.message)?.[1]);

const answer = (extra: Record<string, unknown> = {}): Script => {
  return async (input, call) => {
    if (Number.isNaN(asked(input))) return void (await call('hold', { reason: 'nothing asked' }));
    ok(
      await call('answer_question', {
        question: asked(input),
        answer: 'Make a new one.',
        basis: [RULING],
        reason: 'the feature says so',
        ...extra,
      }),
    );
  };
};

test('an agent’s question goes to its feature’s supervisor, whose answer it is typed with what it rests on', async () => {
  const { system, brain, backend } = await bench();
  const agent = worker(system, GOAL);
  assert.match(await escalate(system, agent), /supervisor/);
  assert.equal(cards(system).length, 0, 'the operator is not asked');
  assert.equal(statusOf(system, agent), 'waiting');

  let message = '';
  as(brain, FEATURE, async (input, call) => {
    message = input.message;
    await answer()(input, call);
  });
  await wakeAll(system);
  assert.match(message, /an agent working on #12 asks, and is stopped until you answer: Reuse the shared bar/);
  assert.match(message, /The shared bar lives in the old filters/);

  assert.equal(statusOf(system, agent), 'running');
  assert.match(
    heardBy(backend),
    /From the supervisor of feature #50:.*Make a new one\..*feature #50.*moving off the shared bar/,
  );
  const [said] = system.store.guidance.ofGoal(GOAL, 10);
  assert.equal(said?.asked, QUESTION);
  assert.equal(said?.said, 'Make a new one.');
  assert.deepEqual(said?.basis, [{ ...RULING, checked: true }]);
  assert.equal(cards(system).length, 0);
  system.store.close();
});

test('a goal with no feature has its agents’ questions answered by its own supervisor', async () => {
  const { system, brain } = await bench();
  const agent = worker(system, LONE);
  await escalate(system, agent);
  let message = '';
  as(brain, LONE, async (input, call) => {
    message = input.message;
    await answer({ basis: [{ from: 'story', where: '30', quote: 'drops its last row' }] })(input, call);
  });
  await wakeAll(system);
  assert.match(message, /## Questions from your agents/);
  assert.equal(statusOf(system, agent), 'running');
  assert.equal(system.store.guidance.ofGoal(LONE, 10)[0]?.byName, 'the supervisor of #30');
  assert.equal(cards(system).length, 0);
  system.store.close();
});

test('a question no supervisor settles is the agent’s own card, and the operator’s answer reaches the agent', async () => {
  const { system, brain, backend } = await bench();
  const agent = worker(system, GOAL);
  await escalate(system, agent);
  as(brain, FEATURE, async (input, call) => {
    ok(
      await call('forward_question', {
        question: asked(input),
        note: 'the feature leaves this open',
        gap: { label: 'requirement', line: 'no ruling on the bar' },
        reason: 'not written down',
      }),
    );
  });
  await wakeAll(system);
  const [card] = cards(system);
  assert.equal(card?.agentId, agent.id);
  assert.deepEqual(card?.context.options, ESCALATE.options);
  assert.match(card?.prompt ?? '', /From the supervisor of feature #50: the feature leaves this open/);
  assert.equal(statusOf(system, agent), 'waiting');
  system.escalations.answer(card!.id, 'Reuse it');
  assert.equal(statusOf(system, agent), 'running');
  assert.match(heardBy(backend), /Reuse it/);
  assert.equal(system.store.guidance.recent(10).length, 0, 'the operator’s word is not a supervisor’s');
  system.store.close();
});

test('a turn that ends without an answer, or one that never comes, passes the question to the operator', async () => {
  for (const wake of [true, false]) {
    const { system, clock } = await bench();
    const agent = worker(system, LONE);
    await escalate(system, agent);
    if (wake) await wakeAll(system);
    else {
      await desk(system);
      assert.equal(cards(system).length, 0);
      clock.ahead = QUESTION_WAIT_MS + 60_000;
      await desk(system);
    }
    assert.equal(cards(system)[0]?.agentId, agent.id, `woken: ${wake}`);
    system.store.close();
  }
});

test('the operator still gets approvals, and a goal nobody supervises still asks them', async () => {
  const { system } = await bench();
  await escalate(system, worker(system, GOAL), { ...ESCALATE, kind: 'approve' });
  assert.equal(cards(system).length, 1);
  await escalate(system, worker(system, 77));
  assert.equal(cards(system).length, 2);
  system.store.close();
});

test('a question whose agent has ended is taken down everywhere', async () => {
  const { system } = await bench();
  const agent = worker(system, GOAL);
  await escalate(system, agent);
  system.agents.kill(agent.id);
  await desk(system);
  assert.equal(system.store.features.openWorkerQuestions().length, 0);
  assert.equal(system.store.features.openQuestions(FEATURE).length, 0);
  assert.equal(cards(system).length, 0);
  system.store.close();
});

test('a block parks its goal with its supervisor, whose answer releases it to the next agent', async () => {
  const { system, brain } = await bench();
  const parked = () => blockedGoals(cards(system), blocksWithSupervisor(system.store)).has(`issue:${GOAL}`);
  const block = (): void => {
    const task = worker(system, GOAL).taskId;
    system.agents.emit('blocked', {
      taskId: task,
      block: { originRef: `issue:${GOAL}`, reason: 'Two bars exist.', note: 'Nothing pushed.', branch: null },
    } as never);
  };
  as(brain, FEATURE, answer());
  for (const release of [1, 2]) {
    block();
    assert.ok(parked());
    assert.equal(cards(system).length, 0);
    await wakeAll(system);
    assert.equal(parked(), false);
    assert.equal(system.store.guidance.releasesOf(GOAL), release);
  }
  const told = system.store.instructions.listStandingInstructions(`issue:${GOAL}`);
  assert.equal(told.at(-1)?.by, 'the supervisor of feature #50');
  assert.match(told.at(-1)?.text ?? '', /Make a new one\./);

  block();
  assert.equal(cards(system).length, 1, 'a goal its supervisors have released twice is the operator’s');
  system.store.close();
});

test('a basis must be where it is said to be: tickets and files are read, judgement is allowed and marked', async () => {
  const { system } = await bench();
  const { deps } = system.supervisor;
  const check = (from: string, quote: string, where?: string) => checkBasis(deps, [{ from, quote, where } as never]);
  assert.ok(check('feature', 'We are moving off the shared bar this year', '#50').ok, 'markup is read through');
  assert.ok(check('docs', 'each page owns its own filter bar', 'docs/filters.md:3').ok);
  assert.ok(check('feature', 'We are … the shared bar this year', '#50').ok);
  assert.ok(check('feature', 'We are <b>moving off</b> the shared bar', '#50').ok, 'copied with its markup');
  const invented = check('feature', 'always reuse the shared bar', '#50');
  assert.match(invented.ok ? '' : invented.error, /does not say "always reuse/);
  assert.equal(check('feature', 'bar', '#50').ok, false, 'a word is not a quote');
  assert.equal(check('docs', 'anything at all here', '../outside.md').ok, false);
  assert.equal(check('docs', 'anything at all here').ok, false, 'where is required');
  assert.deepEqual(check('judgement', 'it is easy to undo'), {
    ok: true,
    basis: [{ from: 'judgement', where: null, quote: 'it is easy to undo', checked: false }],
  });
  system.store.close();
});

test('a correction reaches the agent that asked, the goal’s later agents and the supervisor that said it', async () => {
  const { system, brain, backend } = await bench();
  const agent = worker(system, GOAL);
  await escalate(system, agent);
  as(brain, FEATURE, answer());
  await wakeAll(system);
  const { app } = await buildApp(system);
  const read = await app.inject({ method: 'GET', url: `/api/guidance?goal=${GOAL}` });
  assert.equal(read.statusCode, 200, read.body);
  const id = (read.json() as { guidance: { id: number }[] }).guidance[0]!.id;
  const post = (to: number, correction: string) =>
    app.inject({ method: 'POST', url: `/api/guidance/${to}/correct`, payload: { correction } });
  let message = '';
  as(brain, FEATURE, async (input, call) => {
    message += input.message;
    await call('hold', { reason: 'read' });
  });
  assert.equal((await post(id, ' ')).statusCode, 400);
  assert.equal((await post(999, 'x')).statusCode, 404);
  assert.equal((await post(id, 'Reuse it: the plan changed.')).statusCode, 200);
  await system.harness.idle();

  assert.equal(system.store.guidance.get(id)?.correction, 'Reuse it: the plan changed.');
  assert.match(heardBy(backend), /From the operator:.*That was wrong\. Reuse it: the plan changed\./);
  const told = system.store.instructions.listStandingInstructions(`issue:${GOAL}`).at(-1);
  assert.match(told?.text ?? '', /That was wrong\. Reuse it/);
  await wakeAll(system);
  assert.match(
    message,
    /the operator corrected what you told #12\. .*feature #50 \("moving off the shared bar"\).*Reuse it.*suggest a change/,
  );
  await app.close();
  system.store.close();
});

test('an agent answered by hand can ask again, and its first question is taken down', async () => {
  const { system } = await bench();
  const agent = worker(system, GOAL);
  await escalate(system, agent);
  system.agents.respond(agent.id, 'Reuse it.');
  assert.equal(system.store.features.openWorkerQuestions().length, 0);
  await escalate(system, agent, { ...ESCALATE, question: 'And the date picker?' });
  assert.deepEqual(
    system.store.features.openWorkerQuestions().map((q) => q.prompt),
    ['And the date picker?'],
  );
  system.store.close();
});

test('a second reason a goal is blocked wakes the supervisor to answer both', async () => {
  const { system, brain } = await bench();
  const block = (reason: string): void => {
    system.agents.emit('blocked', {
      taskId: worker(system, GOAL).taskId,
      block: { originRef: `issue:${GOAL}`, reason, note: 'Nothing pushed.' },
    } as never);
  };
  block('Two bars exist.');
  block('The API key is missing.');
  let message = '';
  as(brain, FEATURE, async (input, call) => {
    message = input.message;
    await answer()(input, call);
  });
  await wakeAll(system);
  assert.match(message, /Question \d+: an agent concluded #12 blocked.*Two bars exist\..*The API key is missing\./);
  system.store.close();
});

test('a supervisor’s release is not shown to the next agent as the operator’s word', () => {
  const at = { id: 'i', originRef: 'issue:12', createdAt: 'now', settledAt: null };
  const note = operatorInstructionsNote(
    [{ ...at, text: 'Make a new one.', by: 'the supervisor of feature #50' }],
    'gh',
  );
  assert.match(note, /What a supervisor above this goal has settled/);
  assert.doesNotMatch(note, /they win|Update the ticket/);
  const both = operatorInstructionsNote(
    [
      { ...at, text: 'A', by: 'x' },
      { ...at, text: 'B' },
    ],
    'gh',
  );
  assert.match(both, /What the operator has asked for[\s\S]*they win[\s\S]*What a supervisor/);
});

test('correcting a decision on a delivered goal leaves it delivered, and a parked agent hears it with its answer', async () => {
  const { system, brain, backend } = await bench();
  const agent = worker(system, GOAL);
  await escalate(system, agent);
  as(brain, FEATURE, answer());
  await wakeAll(system);
  await escalate(system, agent, { ...ESCALATE, question: 'And the date picker?' });
  const originRef = `issue:${GOAL}`;
  system.store.verdicts.recordDelivery({ originRef, by: 'operator', summary: 'done' } as never);
  const [said] = system.store.guidance.ofGoal(GOAL, 1);
  correctGuidance(system.supervisor.deps, said!.id, 'Reuse it.');
  assert.notEqual(system.store.verdicts.getDelivery(originRef), null);
  assert.equal(statusOf(system, agent), 'waiting', 'its own question still stands');
  assert.doesNotMatch(heardBy(backend), /That was wrong/);
  system.agents.respond(agent.id, 'Any will do.');
  assert.match(heardBy(backend), /That was wrong\. Reuse it\. Any will do\./);
  system.store.close();
});
