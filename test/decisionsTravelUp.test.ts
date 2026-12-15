import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { writeGoalInstruction } from '../src/goalInstructions.js';
import { settleHumanTask } from '../src/humanTaskSettle.js';
import { issueOriginRef } from '../src/issueOrigins.js';
import { McpDesktopServer } from '../src/mcp/desktop.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import { alignmentNoteFor } from '../src/supervisor/feature/alignment.js';
import type { Issue, SupervisorEvent } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { desktopDeps } from './support/desktop.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/feature-supervisor.md#decisions-travel-up

const FEATURE = 50;
const GOAL = 12;
const OTHER = 13;
const LONE = 30;
const MODULE = -1;

function build(supervisor: Partial<Config['supervisor']> = {}): { system: System; brain: ScriptedBrain } {
  const brain = new ScriptedBrain();
  const base = loadConfig({ dbPath: ':memory:' });
  const system = buildSystem(loadConfig({ dbPath: ':memory:', supervisor: { ...base.supervisor, ...supervisor } }), {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    supervisorBrain: brain,
    errorMirror: () => {},
  });
  return { system, brain };
}

async function placed(): Promise<{ system: System; brain: ScriptedBrain }> {
  const bench = build();
  const { system } = bench;
  system.connector.inject({ kind: 'new_issue', number: FEATURE, title: 'Account export', body: 'Export it all.' });
  for (const n of [GOAL, OTHER, LONE])
    system.connector.inject({ kind: 'new_issue', number: n, title: `Story ${n}`, body: `story ${n}` });
  const state = await system.connector.getState();
  for (const issue of state.issues as Issue[]) {
    if (issue.number === FEATURE) issue.issueType = 'Feature';
    else issue.issueType = 'User Story';
    if (issue.number === GOAL || issue.number === OTHER)
      issue.parent = {
        number: FEATURE,
        title: 'Account export',
        issueType: 'Feature',
        workItemState: 'Active',
        state: 'open',
      };
  }
  system.store.world.setWorldBaseline(state);
  for (const goal of [GOAL, OTHER, LONE])
    system.supervisor.events.enqueue({ goal, kind: 'world', summary: `news of #${goal}`, dedupeKey: `news:${goal}` });
  system.supervisor.features.run();
  await system.supervisor.features.settled();
  assert.equal(system.store.features.featureOf(GOAL)?.feature, FEATURE);
  return bench;
}

function decisions(system: System, goal = FEATURE): SupervisorEvent[] {
  return system.store.supervisor.undeliveredEvents(goal).filter((e) => e.kind === 'goal_decision');
}

function card(system: System, goal: number, extra: Record<string, unknown> = {}): string {
  return system.escalations.create({
    type: 'answer_question',
    prompt: 'Which timezone do exports use?',
    context: { originRef: issueOriginRef('root', goal), supervisor: { goal, kind: 'card' }, ...extra },
  }).id;
}

test('every decision with the operator’s words on a goal under a live feature reaches the feature as goal_decision', async () => {
  const { system } = await placed();
  const id = card(system, GOAL);
  system.escalations.answer(id, 'UTC, always');

  writeGoalInstruction(system.store, issueOriginRef('root', GOAL), 'Name the file by date.');

  const { task } = system.store.humanTasks.recordHumanTask({
    title: 'Sign off the verdict',
    detail: null,
    originRef: issueOriginRef('root', GOAL),
    agentId: null,
    taskId: null,
    kind: 'outcome',
  });
  assert.ok(settleHumanTask(system.store, { id: task.id, status: 'done', note: 'Proven on staging' }).ok);

  const worker = system.escalations.create({
    type: 'answer_question',
    prompt: 'Semicolons or commas?',
    context: { originRef: issueOriginRef('part', GOAL, 'writer') },
  });
  system.escalations.answer(worker.id, 'Semicolons');

  const got = decisions(system);
  assert.deepEqual(
    got.map((e) => [e.summary, e.payload.from, e.payload.text, e.payload.part, e.payload.goal]),
    [
      ['#12: card answered: UTC, always', 'card', 'UTC, always', null, GOAL],
      ['#12: note: Name the file by date.', 'note', 'Name the file by date.', null, GOAL],
      ['#12: verdict signed off: Proven on staging', 'outcome', 'Proven on staging', null, GOAL],
      ['#12 part writer: ask answered: "Semicolons or commas?" — Semicolons', 'ask', 'Semicolons', 'writer', GOAL],
    ],
  );
  assert.equal(got[0]?.dedupeKey, `escalation:${id}:answered:decision`);
  const goalAsk = system.store.supervisor
    .undeliveredEvents(GOAL)
    .find((e) => e.kind === 'operator_answered' && e.payload.kind === 'ask');
  assert.equal(goalAsk?.payload.part, 'writer', 'the goal hears which part it was decided on');
  assert.deepEqual(decisions(system, OTHER), [], 'the harness tells no other goal by itself');
});

test('a dismissal, a goal with no live feature, the feature’s own note and a question the feature passed on send none', async () => {
  const { system } = await placed();
  system.escalations.dismiss(card(system, GOAL), 'not now');
  system.escalations.answer(card(system, LONE), 'UTC');
  writeGoalInstruction(system.store, issueOriginRef('root', FEATURE), 'Exports are UTC.');
  system.escalations.answer(card(system, GOAL, { feature: FEATURE }), 'UTC');
  assert.deepEqual(decisions(system), []);
  const heard = system.store.supervisor.undeliveredEvents(FEATURE).filter((e) => e.kind === 'operator_answered');
  assert.equal(heard.length, 2, 'the feature hears its own note and the passed-on answer, each once');

  system.store.supervisor.retire(FEATURE);
  system.escalations.answer(card(system, GOAL), 'UTC');
  assert.deepEqual(decisions(system), [], 'a retired feature is not live');
});

test('a decision stops at the feature: a module never hears it', async () => {
  const { system } = await placed();
  system.store.supervisor.ensure(MODULE);
  system.escalations.answer(card(system, GOAL, { module: MODULE }), 'UTC');
  assert.deepEqual(decisions(system, MODULE), []);
  assert.equal(
    system.supervisor.events.enqueue({ goal: MODULE, kind: 'goal_decision', summary: 'x' }),
    false,
    'goal_decision is not among a module’s kinds',
  );
});

test('goal_instruct on a feature’s own number reaches the feature supervisor as operator_answered', async () => {
  const { system } = await placed();
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-decisions-'));
  const server = new McpDesktopServer({
    ...desktopDeps(system),
    now: () => '2026-12-15T12:00:00.000Z',
    socketPath: process.platform === 'win32' ? `\\\\.\\pipe\\lubbdubb-decisions-${Date.now()}` : join(dir, 'd.sock'),
    credentialPath: join(dir, 'desktop.json'),
  });
  assert.ok(await server.listen());
  try {
    const result = (await server.session('c1')!.call('goal_instruct', {
      issue: FEATURE,
      text: 'Every export is UTC.',
    })) as ToolCallResult;
    assert.notEqual(result.isError, true, result.content[0]?.text);
    const id = (JSON.parse(result.content[0]?.text ?? '{}') as { instruction: { id: string } }).instruction.id;
    const heard = system.store.supervisor.eventByDedupe(`instruction:${id}`);
    assert.equal(heard?.goal, FEATURE);
    assert.equal(heard?.kind, 'operator_answered');
    assert.equal(heard?.summary, 'note: Every export is UTC.');
    assert.equal(system.store.supervisor.eventByDedupe(`instruction:${id}:decision`), null);
  } finally {
    await server.close();
  }
});

test('the feature’s wake asks who else needs the decision, after keeping what the operator told it', async () => {
  const { system, brain } = await placed();
  brain.set(async (_input, call) => void (await call('hold', { reason: 'nothing' })));
  system.escalations.answer(card(system, GOAL), 'UTC, always');
  for (let i = 0; i < 6 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
    system.supervisor.desk.run();
    await system.supervisor.desk.settled();
  }
  const turn = brain.turns.find((t) => t.goal === FEATURE && t.message.includes('[goal_decision]'));
  assert.ok(turn, 'the feature woke on the decision');
  const message = turn.message;
  assert.match(message, /\[goal_decision\] #12: card answered: UTC, always/);
  const keep = message.indexOf('## Keep what the operator told you');
  const decide = message.indexOf('## Decide who else needs this');
  assert.ok(keep >= 0 && decide > keep, 'keep-told comes first, then the decision lines');
  assert.match(message, /1 goal_decision/);
  for (const answer of [/notes_write/, /notify_goal/, /hold/]) assert.match(message.slice(decide), answer);
  const goalTurn = brain.turns.find((t) => t.goal === GOAL && t.message.includes('card answered'));
  assert.ok(goalTurn);
  assert.doesNotMatch(goalTurn.message, /Decide who else needs this/);
});

test('the builder and reviewer are told the goal’s own supervisor’s notes, under a feature or not', async () => {
  const { system } = await placed();
  system.store.supervisor.setNotes(GOAL, 'Operator: exports are UTC.');
  system.store.supervisor.setNotes(FEATURE, 'Exports use the shared writer.');
  system.store.supervisor.setNotes(LONE, 'Operator: keep the old endpoint.');
  const note = alignmentNoteFor(system.supervisor.deps);
  const goal = note(GOAL, 'build');
  assert.match(goal, /\*\*Goal #12’s supervisor’s notes:\*\*\n\nOperator: exports are UTC\./);
  assert.match(goal, /Feature #50’s supervisor’s notes/);
  assert.ok(goal.indexOf('Goal #12') < goal.indexOf('Feature #50'));
  const lone = note(LONE, 'review');
  assert.match(lone, /## What this work must line up with/);
  assert.match(lone, /\*\*Goal #30’s supervisor’s notes:\*\*\n\nOperator: keep the old endpoint\./);
  assert.match(lone, /`departures`/);
  assert.doesNotMatch(note(OTHER, 'build'), /Goal #13/, 'a goal with no notes adds no line');
  assert.match(note(OTHER, 'build'), /Feature #50’s supervisor’s notes/);
});
