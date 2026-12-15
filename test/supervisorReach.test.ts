import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { writeGoalInstruction } from '../src/goalInstructions.js';
import { settleHumanTask } from '../src/humanTaskSettle.js';
import { FakeListenClock } from '../src/listen/fakeListenClock.js';
import { sameItem } from '../src/listen/sameItem.js';
import { McpDesktopServer } from '../src/mcp/desktop.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { askQueue } from '../src/server/askReads.js';
import { buildApp } from '../src/server/app.js';
import { buildStateSnapshot } from '../src/server/stateSnapshot.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import { buildSystem, type System } from './support/system.js';
import type { Config } from '../src/config/config.js';
import type { ListenItem, SupervisorEvent } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { desktopDeps } from './support/desktop.js';

/* → docs/spec/reaching-the-operator.md */

const GOAL = 12;

function build(over: Partial<Config> = {}, clock = new FakeListenClock()): System {
  return buildSystem(loadConfig({ dbPath: ':memory:', ...over }), {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    errorMirror: () => {},
    listenClock: clock,
  });
}

function tools(system: System, goal = GOAL): McpTool[] {
  return buildSupervisorTools(system.supervisor.deps, { goal, wakeId: 't' });
}

async function call(system: System, name: string, args: Record<string, unknown>) {
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    tools(system),
  );
  const result = answer?.result as ToolCallResult;
  const text = result.content[0]?.text ?? '';
  return { isError: result.isError === true, text, json: result.isError === true ? {} : JSON.parse(text) };
}

function answeredEvents(system: System, goal = GOAL): SupervisorEvent[] {
  return system.store.supervisor.undeliveredEvents(goal).filter((e) => e.kind === 'operator_answered');
}

function feedTexts(system: System, kind: string): string[] {
  return system.store.supervisor
    .listFeed({ limit: 50, goal: GOAL })
    .filter((r) => r.kind === kind)
    .map((r) => r.text);
}

test('ask_operator raises one card with the supervisor mark, one-tap options, and a place in the ask queue', async () => {
  const system = build();
  const raised = await call(system, 'ask_operator', {
    prompt: 'Should an empty account export an empty file?',
    options: ['Empty file', 'No file'],
    recommend: 'Empty file',
    recommend_why: 'an empty file is what the importer already reads as no rows',
    reason: 'the ticket does not say',
    situation: 'Exporting an account with no rows: the ticket does not say what to produce.',
    expected: 'Pick one',
  });
  assert.equal(raised.isError, false, raised.text);

  const card = system.store.escalations.getEscalation(raised.json.card);
  assert.ok(card);
  assert.equal(card.type, 'answer_question');
  assert.equal(card.agentId, null);
  assert.equal(card.prompt, 'Should an empty account export an empty file?', 'the buttons are the options list');
  assert.deepEqual(card.context, {
    originRef: 'issue:12',
    supervisor: { goal: GOAL, kind: 'card' },
    options: ['Empty file', 'No file'],
    recommend: 'Empty file',
    recommendWhy: 'an empty file is what the importer already reads as no rows',
    whyYou: 'the ticket does not say',
    situation: 'Exporting an account with no rows: the ticket does not say what to produce.',
    expected: 'Pick one',
  });
  const row = askQueue(system).find((r) => r.id === card.id && r.goalRef === 'issue:12');
  assert.ok(row);
  assert.equal(row.frame.why, 'the ticket does not say', 'the reason is the card’s why, not only the feed’s');
  assert.equal(row.frame.issue, 'Exporting an account with no rows: the ticket does not say what to produce.');
  assert.equal(row.frame.expected, 'Pick one');
  assert.deepEqual(feedTexts(system, 'asked'), [
    'card: Should an empty account export an empty file? — the ticket does not say',
  ]);
});

test('a goal holds at most three open supervisor cards; a fourth is refused, naming the three', async () => {
  const system = build();
  const ids: string[] = [];
  for (const n of [1, 2, 3]) {
    const r = await call(system, 'ask_operator', {
      prompt: `Question ${n}?`,
      reason: 'r',
      situation: 'The ticket leaves this open.',
      expected: 'Pick one',
    });
    ids.push(r.json.card);
  }
  const fourth = await call(system, 'ask_operator', {
    prompt: 'Question 4?',
    reason: 'r',
    situation: 'The ticket leaves this open.',
    expected: 'Pick one',
  });
  assert.equal(fourth.isError, true);
  for (const id of ids) assert.match(fourth.text, new RegExp(id));
  assert.equal(system.store.escalations.listOpenEscalations().length, 3);

  const bad = await call(system, 'ask_operator', {
    prompt: 'Q?',
    options: ['a'],
    recommend: 'b',
    recommend_why: 'w',
    reason: 'r',
    situation: 'The ticket leaves this open.',
    expected: 'Pick one',
  });
  assert.equal(bad.isError, true);

  const unexplained = await call(system, 'ask_operator', {
    prompt: 'Q?',
    options: ['a', 'b'],
    recommend: 'a',
    reason: 'r',
    situation: 'The ticket leaves this open.',
    expected: 'Pick one',
  });
  assert.equal(unexplained.isError, true);
  assert.match(unexplained.text, /recommend_why/, 'a recommendation without a reason is refused');

  const other = buildSupervisorTools(system.supervisor.deps, { goal: 13, wakeId: 't' });
  const answer = await handleRequest(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'ask_operator',
        arguments: { prompt: 'Q?', reason: 'r', situation: 'The ticket leaves this open.', expected: 'Pick one' },
      },
    },
    other,
  );
  assert.equal((answer?.result as ToolCallResult).isError, undefined, 'another goal has its own three');
});

test('ask_operator holds reason and blocking to one line of at most 200 characters, as every tool does', async () => {
  const system = build();
  const ask = { prompt: 'Q?', situation: 'The ticket leaves this open.', expected: 'Pick one' };
  const cases: [Record<string, unknown>, string][] = [
    [{ reason: 'first line\nsecond line' }, 'reason must be one line'],
    [{ reason: 'x'.repeat(201) }, 'reason must be at most 200 characters'],
    [{ reason: 'r', blocking: 'a\nb' }, 'blocking must be one line'],
    [{ reason: 'r', blocking: 'x'.repeat(201) }, 'blocking must be at most 200 characters'],
  ];
  for (const [frame, refusal] of cases) {
    const r = await call(system, 'ask_operator', { ...ask, ...frame });
    assert.equal(r.isError, true, refusal);
    assert.match(r.text, new RegExp(`^ask_operator refused: ${refusal}`));
  }
  assert.equal(system.store.escalations.listOpenEscalations().length, 0);
  const fine = await call(system, 'ask_operator', { ...ask, reason: 'x'.repeat(200), blocking: 'the release' });
  assert.equal(fine.isError, false, fine.text);
});

test('answering a supervisor card is an operator_answered event, never typed into an agent or queued', async () => {
  const system = build();
  const typed: string[] = [];
  system.agents.respond = (agentId: string, text: string) => {
    typed.push(`${agentId}:${text}`);
    return true;
  };
  system.agents.isLive = () => true;
  const raised = await call(system, 'ask_operator', {
    prompt: 'Empty file?',
    options: ['Yes', 'No'],
    reason: 'r',
    situation: 'The ticket leaves this open.',
    expected: 'Pick one',
  });
  const result = system.escalations.answer(raised.json.card, 'Yes');
  assert.equal(result.routing, 'settled_by_event');

  const marked = system.escalations.create({
    type: 'answer_question',
    prompt: 'Not waking',
    context: { supervisor: { goal: GOAL, kind: 'not_waking' } },
    agentId: 'agent-1',
  });
  assert.equal(system.escalations.answer(marked.id, 'Restarted it').routing, 'settled_by_event');
  assert.deepEqual(typed, [], 'nothing reached an agent');

  const events = answeredEvents(system);
  assert.deepEqual(
    events.map((e) => [e.summary, e.dedupeKey]),
    [
      ['card answered: Yes', `escalation:${raised.json.card}:answered`],
      ['not_waking answered: Restarted it', `escalation:${marked.id}:answered`],
    ],
  );
  assert.equal(events[0]?.payload.kind, 'card');
  assert.equal(events[0]?.payload.response, 'Yes');
});

test('dismissing a supervisor card is an operator_answered event too', async () => {
  const system = build();
  const raised = await call(system, 'ask_operator', {
    prompt: 'Empty file?',
    reason: 'r',
    situation: 'The ticket leaves this open.',
    expected: 'Pick one',
  });
  system.escalations.dismiss(raised.json.card, 'not now');
  assert.deepEqual(
    answeredEvents(system).map((e) => [e.summary, e.dedupeKey]),
    [['card dismissed', `escalation:${raised.json.card}:dismissed`]],
  );
});

test('open_conversation with no chat listening raises a card instead, and says so', async () => {
  const system = build();
  const r = await call(system, 'open_conversation', { why: 'The release test failed twice.', reason: 'needs talk' });
  assert.equal(r.isError, false, r.text);
  assert.equal(r.json.opened, 'card');
  assert.match(r.json.means, /no chat was listening/i);
  const card = system.store.escalations.getEscalation(r.json.card);
  assert.deepEqual(card?.context.supervisor, { goal: GOAL, kind: 'conversation_fallback' });
  assert.match(card?.prompt ?? '', /^The release test failed twice\.\n\n.*wanted to talk this through/);
  assert.equal(system.listener.view(() => true).queue.length, 0, 'nothing was sent');
  assert.equal(feedTexts(system, 'asked').length, 1);
});

async function desktop(system: System) {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-reach-desk-'));
  const server = new McpDesktopServer({
    ...desktopDeps(system),
    now: () => '2026-12-01T12:00:00.000Z',
    socketPath: process.platform === 'win32' ? `\\\\.\\pipe\\lubbdubb-reach-${Date.now()}` : join(dir, 'r.sock'),
    credentialPath: join(dir, 'desktop.json'),
  });
  assert.ok(await server.listen());
  return {
    wait: async () => {
      const session = server.session('c1');
      assert.ok(session);
      const result = (await session.call('ask_wait', {})) as ToolCallResult;
      return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
    },
    close: () => server.close(),
  };
}

test('open_conversation hands a listening chat the goal, once, until its supervisor retires', async () => {
  const system = build({
    supervisor: { ...loadConfig().supervisor, conversationSkill: '/acme:talk' },
  });
  system.store.supervisor.ensure(GOAL);
  const d = await desktop(system);
  try {
    const waiting = d.wait();
    await new Promise((resolve) => setImmediate(resolve));
    const r = await call(system, 'open_conversation', { why: 'The watch regressed.', reason: 'talk it through' });
    assert.equal(r.isError, false, r.text);
    assert.equal(r.json.opened, 'conversation');

    const got = await waiting;
    const item: ListenItem = {
      kind: 'goal',
      goal: GOAL,
      why: 'The watch regressed.',
      skill: '/acme:talk 12',
      title: 'Talk through #12',
    };
    assert.deepEqual(got.item, item);
    assert.equal(got.skill, '/acme:talk 12');
    assert.equal(got.title, 'Talk through #12');
    assert.equal(got.why, 'The watch regressed.');
    assert.match(String(got.next), /goal_instruct/);

    const again = await call(system, 'open_conversation', { why: 'Still.', reason: 'again' });
    assert.equal(again.isError, true);
    assert.match(again.text, /already open/);

    assert.deepEqual(
      buildStateSnapshot(system).listener.sent.map((s) => s.item),
      [item],
    );
    system.store.supervisor.retire(GOAL);
    assert.deepEqual(buildStateSnapshot(system).listener.sent, [], 'pruned once the supervisor retires');
  } finally {
    await d.close();
    system.store.close();
  }
});

test('open_conversation runs its own skill when given one, and /lubbdubb:ask by default', async () => {
  const system = build();
  void system.listener.wait();
  const own = await call(system, 'open_conversation', { why: 'w', skill: '/acme:release-test', reason: 'r' });
  assert.equal(own.json.skill, '/acme:release-test');
  const other = build();
  void other.listener.wait();
  const plain = await call(other, 'open_conversation', { why: 'w', reason: 'r' });
  assert.equal(plain.json.skill, '/lubbdubb:ask 12');
});

test('sameItem tells the three kinds apart, and a goal by its number', () => {
  const ask: ListenItem = { kind: 'ask', id: 'a1' };
  const pr: ListenItem = { kind: 'pr', number: 12 };
  const goal: ListenItem = { kind: 'goal', goal: 12, why: 'w', skill: 's', title: 't' };
  const sameGoal: ListenItem = { kind: 'goal', goal: 12, why: 'other', skill: 'x', title: 'y' };
  assert.equal(sameItem(goal, sameGoal), true);
  assert.equal(sameItem(goal, { ...goal, goal: 13 }), false);
  for (const [a, b] of [
    [ask, pr],
    [ask, goal],
    [pr, goal],
  ] as const) {
    assert.equal(sameItem(a, b), false);
    assert.equal(sameItem(b, a), false);
  }
  assert.equal(sameItem(pr, { kind: 'pr', number: 12, why: 'ready' }), true);
});

test('the page cannot send a goal item', async () => {
  const system = build({ auth: { enabled: false } as never });
  const { app } = await buildApp(system);
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/api/listen/send',
      payload: { item: { kind: 'goal', goal: 12, why: 'w', skill: 's', title: 't' } },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(system.listener.view(() => true).queue.length, 0);
  } finally {
    await app.close();
  }
});

test('a settled outcome task and a note on the goal each reach the supervisor', () => {
  const system = build();
  const { task } = system.store.humanTasks.recordHumanTask({
    title: 'Sign off the verdict',
    detail: null,
    originRef: 'issue:12',
    agentId: null,
    taskId: null,
    kind: 'outcome',
  });
  const settled = settleHumanTask(system.store, { id: task.id, status: 'done', note: 'Looks proven' });
  assert.ok(settled.ok);
  writeGoalInstruction(system.store, 'issue:12', 'Ship it with the empty file.');

  const events = answeredEvents(system);
  assert.deepEqual(
    events.map((e) => [e.summary, e.dedupeKey?.split(':')[0]]),
    [
      ['verdict signed off: Looks proven', 'human_task'],
      ['note: Ship it with the empty file.', 'instruction'],
    ],
  );
  assert.equal(events[1]?.payload.text, 'Ship it with the empty file.');

  const { task: ask } = system.store.humanTasks.recordHumanTask({
    title: 'Do a thing',
    detail: null,
    originRef: 'issue:12',
    agentId: null,
    taskId: null,
  });
  settleHumanTask(system.store, { id: ask.id, status: 'done', note: 'done' });
  assert.equal(answeredEvents(system).length, 2, 'only an outcome task is a verdict');
});

test('a conversation decides nothing by itself: opening one changes nothing, and only the operator’s note is heard', async () => {
  const system = build();
  system.store.supervisor.ensure(GOAL);
  const d = await desktop(system);
  try {
    const waiting = d.wait();
    await new Promise((resolve) => setImmediate(resolve));
    const r = await call(system, 'open_conversation', { why: 'The watch regressed.', reason: 'talk it through' });
    assert.equal(r.json.opened, 'conversation');
    const got = await waiting;
    assert.match(String(got.next), /decides nothing on its own/);
    assert.match(String(got.next), /goal_instruct/);

    assert.deepEqual(answeredEvents(system), [], 'opening and taking the conversation tells the supervisor nothing');
    assert.deepEqual(system.store.tasks.listTasks(), [], 'and starts no work');
    assert.deepEqual(system.store.escalations.listOpenEscalations(), [], 'and raises no ask');

    writeGoalInstruction(system.store, `issue:${GOAL}`, 'Roll the watch back.');
    assert.deepEqual(
      answeredEvents(system).map((e) => e.summary),
      ['note: Roll the watch back.'],
      'the operator’s word, left as a note, is what reaches the supervisor',
    );
  } finally {
    await d.close();
    system.store.close();
  }
});

function workerQuestion(system: System, prompt: string, goal = GOAL) {
  return system.store.escalations.createEscalation({
    type: 'answer_question',
    prompt,
    context: { originRef: `issue:${goal}` },
    agentId: null,
    taskId: null,
  });
}

const CARD = {
  options: ['Yes', 'No'],
  reason: 'work is waiting on them',
  situation: 'Two questions are open on the goal.',
  expected: 'Pick one',
};

test('no ask chases another: a card naming an open ask by id is refused, and says what to do instead', async () => {
  const system = build();
  const open = workerQuestion(system, 'Which date format does the export use?');
  const r = await call(system, 'ask_operator', { ...CARD, prompt: `Could you answer ${open.id}?` });
  assert.equal(r.isError, true);
  assert.match(r.text, new RegExp(open.id));
  assert.match(r.text, /shelve_worker/);
  assert.equal(feedTexts(system, 'asked').length, 0, 'nothing was asked');
  assert.equal(feedTexts(system, 'refused').length, 1);
});

test('no ask chases another: quoting an open ask’s question is refused, whatever the case', async () => {
  const system = build();
  workerQuestion(system, 'Which date format does the export use?');
  const r = await call(system, 'ask_operator', {
    ...CARD,
    prompt: 'Please settle the worker’s "which date format does the export use?" so it can go on',
  });
  assert.equal(r.isError, true, r.text);
});

test('no ask chases another: a conversation naming an open ask is refused before it is sent', async () => {
  const system = build();
  const open = workerQuestion(system, 'Which date format does the export use?');
  const r = await call(system, 'open_conversation', { why: `Get ${open.id} answered`, reason: 'it blocks' });
  assert.equal(r.isError, true);
  assert.equal(system.listener.view(() => true).queue.length, 0, 'nothing was sent');
});

test('no ask chases another: a new question beside an open ask is raised', async () => {
  const system = build();
  workerQuestion(system, 'Which date format does the export use?');
  workerQuestion(system, 'Yes');
  const r = await call(system, 'ask_operator', { ...CARD, prompt: 'Should an empty account export an empty file?' });
  assert.equal(r.isError, false, r.text);
});

test('no ask chases another: an id in the reason, or an ask on another goal, does not refuse a new question', async () => {
  const system = build();
  const mine = workerQuestion(system, 'Which date format does the export use?');
  const theirs = workerQuestion(system, 'Which date format does the import use?', 99);
  const cited = await call(system, 'ask_operator', {
    ...CARD,
    prompt: 'Should we vendor libfoo or wait for upstream?',
    reason: `the worker question ${mine.id} showed libfoo is absent`,
  });
  assert.equal(cited.isError, false, cited.text);
  const other = await call(system, 'ask_operator', { ...CARD, prompt: `Can ${theirs.id} be answered first?` });
  assert.equal(other.isError, false, other.text);
});
