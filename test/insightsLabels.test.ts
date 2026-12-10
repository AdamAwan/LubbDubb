import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import {
  checkChoice,
  checkGap,
  labelList,
  MAX_LABELS,
  recordGapUse,
  settleChoice,
  type LabelDeps,
} from '../src/insights/labels.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import { buildApp } from '../src/server/app.js';
import type { TurnInput } from '../src/supervisor/brain.js';
import type { Agent, Issue } from '../src/types.js';
import type { InsightsPagePayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig, loadConfig } from './support/config.js';
import { ScriptedBrain, type ToolCaller } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/25-insights.md#labels

const FEATURE = 50;
const GOAL = 12;

type Script = (input: TurnInput, call: ToolCaller) => Promise<void>;

function build(over: Partial<Config> = {}): { system: System; brain: ScriptedBrain } {
  const brain = new ScriptedBrain();
  const system = buildSystem(loadSupervisedConfig({ dbPath: ':memory:', ...over }), {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    supervisorBrain: brain,
    errorMirror: () => {},
  });
  return { system, brain };
}

async function world(system: System, feature: boolean): Promise<void> {
  if (feature) system.connector.inject({ kind: 'new_issue', number: FEATURE, title: 'Export', body: 'Export.' });
  system.connector.inject({ kind: 'new_issue', number: GOAL, title: 'Story', body: 'as written' });
  const state = await system.connector.getState();
  for (const issue of state.issues as Issue[]) {
    if (issue.number === FEATURE) issue.issueType = 'Feature';
    else if (feature) {
      issue.issueType = 'User Story';
      issue.parent = { number: FEATURE, title: 'Export', issueType: 'Feature', workItemState: 'Active', state: 'open' };
    }
  }
  system.store.world.setWorldBaseline(state);
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'news', dedupeKey: `news:${GOAL}` });
  system.supervisor.features.run();
  await system.supervisor.features.settled();
}

async function wakeAll(system: System): Promise<void> {
  for (let i = 0; i < 6 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
    system.supervisor.desk.run();
    await system.supervisor.desk.settled();
  }
}

function scripted(brain: ScriptedBrain, byGoal: Record<number, Script>): void {
  brain.set(async (input, call) => {
    const script = byGoal[input.goal];
    if (script !== undefined) await script(input, call);
    else await call('hold', { reason: 'nothing to do' });
  });
}

function askedIn(input: TurnInput): number | null {
  const id = /Question (\d+) from #/.exec(input.message)?.[1];
  return input.message.includes('[goal_question]') && id !== undefined ? Number(id) : null;
}

const asks: Script = async (input, call) => {
  if (input.message.includes('[goal_opened]'))
    await call('ask_operator', {
      prompt: 'Which customers first?\nThe ticket names none.',
      reason: 'ticket silent',
      situation: 'The ticket leaves this open.',
      expected: 'Pick one',
    });
  else await call('hold', { reason: 'waiting' });
};

test('a question a feature passes to the operator carries its gap, recorded against the card', async () => {
  const { system, brain } = build();
  await world(system, true);
  const refused: ToolCallResult[] = [];
  scripted(brain, {
    [GOAL]: asks,
    [FEATURE]: async (input, call) => {
      const asked = askedIn(input);
      if (asked === null) return void (await call('hold', { reason: 'nothing' }));
      assert.match(input.tools.find((t) => t.name === 'forward_question')!.description, /customer, constraint/);
      refused.push(await call('forward_question', { question: asked, reason: 'not mine' }));
      refused.push(
        await call('forward_question', { question: asked, gap: { label: 'pricing', line: 'x' }, reason: 'not mine' }),
      );
      const done = await call('forward_question', {
        question: asked,
        gap: { label: 'customer', line: 'The ticket names no customer to ship to first.' },
        reason: 'not mine',
      });
      assert.equal(done.isError === true, false, done.content[0]?.text);
    },
  });
  await wakeAll(system);

  assert.equal(refused.length, 2);
  assert.ok(refused.every((r) => r.isError === true));
  assert.match(refused[0]!.content[0]!.text, /gap/);
  assert.match(refused[1]!.content[0]!.text, /"pricing" is not a gap label; the list is: requirement,/);

  const [card] = system.store.escalations.listOpenEscalations();
  assert.ok(card);
  const use = system.store.labels.useOf('gap', `escalation:${card.id}`);
  assert.deepEqual(
    { label: use?.label, line: use?.line, goal: use?.goal, by: use?.by },
    {
      label: 'customer',
      line: 'The ticket names no customer to ship to first.',
      goal: GOAL,
      by: `feature #${FEATURE}`,
    },
  );
});

test('a question forwarded with no supervisor’s judgement records other, with its first line', async () => {
  const { system, brain } = build();
  await world(system, true);
  scripted(brain, { [GOAL]: asks });
  await wakeAll(system);
  const [card] = system.store.escalations.listOpenEscalations();
  assert.ok(card, 'the feature’s turn ended without an answer, so it was passed on');
  const use = system.store.labels.useOf('gap', `escalation:${card.id}`);
  assert.deepEqual(
    { label: use?.label, line: use?.line, by: use?.by },
    { label: 'other', line: 'Which customers first?', by: 'lubbdubb' },
  );
});

test('a goal’s own card, with nobody above it, is not a gap', async () => {
  const { system, brain } = build();
  await world(system, false);
  scripted(brain, { [GOAL]: asks });
  await wakeAll(system);
  assert.equal(system.store.escalations.listOpenEscalations().length, 1);
  assert.deepEqual(system.store.labels.usesSince(new Date(0).toISOString()), []);
});

test('the goal’s wake lists its unlabelled send-backs, and label_send_back labels only its own', async () => {
  const { system, brain } = build();
  system.store.sendBacks.record({ goal: GOAL, kind: 'verdict', ref: 'v1', detail: 'Dates in local time.' });
  system.store.sendBacks.record({ goal: 99, kind: 'verdict', ref: 'v2', detail: 'Not this goal.' });
  const [mine, theirs] = system.store.sendBacks.list();
  const results: ToolCallResult[] = [];
  scripted(brain, {
    [GOAL]: async (input, call) => {
      if (!input.message.includes('## Send-backs to label'))
        return void (await call('hold', { reason: 'nothing to label' }));
      assert.match(input.message, new RegExp(`- send-back ${mine!.id}: verdict at .* — Dates in local time\\.`));
      assert.match(input.message, /misread, incomplete, broken, convention, proof, quality, other/);
      results.push(
        await call('label_send_back', { sendBack: theirs!.id, label: 'broken', line: 'x', reason: 'r' }),
        await call('label_send_back', {
          sendBack: mine!.id,
          label: 'misread',
          line: 'Read the dates as local where the ticket said UTC.',
          reason: 'r',
        }),
      );
    },
  });
  await world(system, false);
  await wakeAll(system);

  assert.equal(results.length, 2);
  assert.equal(results[0]!.isError, true);
  assert.match(results[0]!.content[0]!.text, new RegExp(`send-back ${theirs!.id} is not one on #${GOAL}`));
  assert.equal(results[1]!.isError === true, false, results[1]!.content[0]?.text);
  assert.equal(system.store.labels.useOf('send_back', `send_back:${mine!.id}`)?.label, 'misread');
  assert.equal(system.store.labels.useOf('send_back', `send_back:${theirs!.id}`), null);

  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'again', dedupeKey: 'again' });
  await wakeAll(system);
  assert.doesNotMatch(brain.turns.at(-1)!.message, /## Send-backs to label/, 'a labelled send-back is not asked again');
});

function deps(system: System, projectLabels: LabelDeps['projectLabels'] = {}): LabelDeps {
  return { store: system.store, projectLabels };
}

test('a proposal is used at once; past three provisional or fifteen labels it is refused with the reason', () => {
  const { system } = build();
  const d = deps(system);
  const propose = (name: string) =>
    checkChoice(d, 'send_back', { propose: { name, foldsInto: 'incomplete', line: 'copy was wrong' } }, 'me');
  for (const name of ['copy-text', 'layout', 'units']) {
    const checked = propose(name);
    assert.ok(checked.ok);
    assert.equal(settleChoice(d, checked.value), name);
  }
  assert.deepEqual(
    labelList(d, 'send_back')
      .filter((l) => l.status === 'provisional')
      .map((l) => l.name),
    ['copy-text', 'layout', 'units'],
  );
  const fourth = propose('colour');
  assert.ok(!fourth.ok);
  assert.match(fourth.error, /already hold 3 provisional labels/);

  const crowded = deps(system, { review_comment: ['a1', 'a2', 'a3', 'a4', 'a5'] });
  assert.equal(labelList(crowded, 'review_comment').length, MAX_LABELS);
  const over = checkChoice(
    crowded,
    'review_comment',
    { propose: { name: 'perf', foldsInto: 'other', line: 'slow loop' } },
    'me',
  );
  assert.ok(!over.ok);
  assert.match(over.error, /number 15, the most a question may hold/);

  assert.ok(!checkChoice(d, 'gap', { label: 'decision' }, 'me').ok, 'a label always comes with its line');
  assert.ok(!checkChoice(d, 'gap', { label: 'decision', line: 'two\nlines' }, 'me').ok, 'and the line is one');
  const intoProvisional = checkChoice(
    d,
    'send_back',
    { propose: { name: 'copy-tone', foldsInto: 'copy-text', line: 'x' } },
    'me',
  );
  assert.ok(!intoProvisional.ok, 'a proposal folds into a settled label, never another proposal');
});

test('the overseer rejects a provisional label and folds it: every use is relabelled, and the label is gone from the list', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-labels-'));
  const system = buildSystem(loadConfig({ auth: { enabled: false } as never, dbPath: ':memory:', repoRoot: dir }), {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    errorMirror: () => {},
  });
  const d = deps(system);
  const checked = checkChoice(
    d,
    'send_back',
    { propose: { name: 'copy-text', foldsInto: 'incomplete', line: 'the wording' } },
    'supervisor of #12',
  );
  assert.ok(checked.ok);
  for (const n of [1, 2, 3])
    system.store.labels.use({
      question: 'send_back',
      label: settleChoice(d, checked.value),
      line: `wording ${n}`,
      goal: 12,
      subject: `send_back:${n}`,
      by: 'supervisor of #12',
    });
  const { app } = await buildApp(system);
  const page = async () =>
    ((await app.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsPagePayload).page;

  const [ask] = (await page()).labels;
  assert.equal(ask?.name, 'copy-text');
  assert.equal(ask?.ask, 'provisional');
  assert.equal(ask?.uses, 3);
  assert.equal(ask?.foldsInto, 'incomplete');
  assert.ok(!ask?.folds.includes('copy-text'));

  const decide = (payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url: '/api/insights/labels/decide', payload });
  assert.equal((await decide({ question: 'send_back', name: 'copy-text', decision: 'reject' })).statusCode, 400);
  assert.equal(
    (await decide({ question: 'send_back', name: 'copy-text', decision: 'reject', into: 'nonsense' })).statusCode,
    400,
  );
  const res = await decide({ question: 'send_back', name: 'copy-text', decision: 'reject', into: 'misread' });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json<{ relabelled: number }>().relabelled, 3);
  assert.deepEqual(
    [1, 2, 3].map((n) => system.store.labels.useOf('send_back', `send_back:${n}`)?.label),
    ['misread', 'misread', 'misread'],
  );
  assert.deepEqual((await page()).labels, []);
  assert.ok(!labelList(d, 'send_back').some((l) => l.name === 'copy-text'));
  system.store.labels.use({
    question: 'send_back',
    label: 'copy-text',
    line: 'late',
    goal: 12,
    subject: 'send_back:4',
    by: 'x',
  });
  assert.equal(system.store.labels.useOf('send_back', 'send_back:4')?.label, 'misread', 'a late use lands on the fold');

  const approved = checkChoice(d, 'gap', { propose: { name: 'pricing', foldsInto: 'decision', line: 'p' } }, 'f');
  assert.ok(approved.ok);
  settleChoice(d, approved.value);
  assert.equal((await decide({ question: 'gap', name: 'pricing', decision: 'approve' })).statusCode, 200);
  assert.equal(labelList(d, 'gap').find((l) => l.name === 'pricing')?.status, 'approved');
  await app.close();
  system.store.close();
});

function reviewAgent(system: System): Agent {
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: 'Address review comments on PR #42',
    prompt: 'answer them',
    branch: 'feature/x',
    originRef: 'pr:42:comments',
    originTitle: 'A pull request',
  });
  return system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
}

test('a worker’s reply to a review thread must say what kind of comment it was, stored as a label', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-kind-'));
  const system = buildSystem(
    loadConfig({
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      insights: { bugLabels: ['bug'], techDebtLabels: ['tech-debt'], labels: { review_comment: ['i18n'] } },
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
  const agent = reviewAgent(system);
  const session = system.mcp.session(agent.id)!;
  const call = async (args: Record<string, unknown>) =>
    (await session.call('reply_to_review', args)) as { content: { text: string }[]; isError?: boolean };

  const base = { body: 'Renamed it.', about_comment: false, changed_code: true };
  const noThread = await call({ ...base, kind: { label: 'naming', line: 'a vague name' } });
  assert.equal(noThread.isError, true);
  assert.match(noThread.content[0]!.text, /kind needs the thread/);
  const wrong = await call({ ...base, thread: 'c-1', kind: { label: 'grammar', line: 'x' } });
  assert.equal(wrong.isError, true);
  assert.match(wrong.content[0]!.text, /"grammar" is not a review-comment label/);

  const done = await call({ ...base, thread: 'c-1', kind: { label: 'i18n', line: 'the date was not localised' } });
  assert.equal(done.isError === true, false, done.content[0]?.text);
  const use = system.store.labels.useOf('review_comment', 'thread:42:c-1');
  assert.deepEqual(
    { label: use?.label, line: use?.line, by: use?.by },
    { label: 'i18n', line: 'the date was not localised', by: `agent ${agent.id}` },
  );
  const plain = await call({ ...base, thread: 'c-2' });
  assert.equal(plain.isError, true, 'a reply to a thread must say its kind');
  assert.match(
    plain.content[0]!.text,
    /kind is required on a reply to thread c-2 — .*one of: bug, security, performance, naming, style, tests/,
  );
  assert.equal(system.store.labels.useOf('review_comment', 'thread:42:c-2'), null);
  const onPr = await call({ ...base });
  assert.equal(onPr.isError === true, false, 'a reply to the pull request itself takes no kind');
  system.store.close();
});

test('the review-comments trend stacks a labelled thread by its label, and the rising kind is that label', async () => {
  const HOUR = 3_600_000;
  const WEEK = 7 * 24 * HOUR;
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-stacks-'));
  const system = buildSystem(
    loadConfig({ auth: { enabled: false } as never, dbPath: ':memory:', repoRoot: dir, heartbeatIntervalMs: 999_999 }),
    { worktrees: new FakeWorktreeManager(), gitObserver: new FakeGitObserver(), errorMirror: () => {} },
  );
  const { store } = system;
  const now = Date.now();
  const task = store.tasks.createTask({
    kind: 'code',
    title: 'Answer review comments on PR #41',
    prompt: 'p',
    branch: 'b',
    originRef: 'pr:41:comments',
  });
  const agent = store.agents.createAgent({ taskId: task.id, cwd: '/wt', pid: null });
  store.agents.updateAgent(agent.id, { status: 'done', endedAt: new Date(now - HOUR).toISOString() });
  [0.5, 1, 1.5, 2].forEach((hours, i) => {
    const start = now - (4 - i) * WEEK + HOUR;
    store.agentSpans.open(agent.id, new Date(start).toISOString());
    store.agentSpans.close(agent.id, new Date(start + hours * HOUR).toISOString());
  });
  store.prThreadLabels.recordThreadLabel({
    prNumber: 41,
    threadId: 't1',
    aboutComment: false,
    changedCode: true,
    resolved: true,
    path: null,
    author: 'alice',
    authorIsBot: false,
    pointed: null,
    agentId: agent.id,
    taskId: task.id,
  });
  store.labels.use({
    question: 'review_comment',
    label: 'naming',
    line: 'a vague name',
    goal: null,
    subject: 'thread:41:t1',
    by: `agent ${agent.id}`,
  });
  const { app } = await buildApp(system);
  const { page } = (await app.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsPagePayload;
  assert.ok(page.trends.reviewComments.stacks.some((p) => (p.parts['naming · person'] ?? 0) > 0));
  assert.ok(!page.trends.reviewComments.stacks.some((p) => 'area: no file · person' in p.parts));
  assert.deepEqual(
    page.findings.map((f) => f.subject),
    ['review:naming · person'],
  );
  const labels = page.records.find((r) => r.key === 'labels');
  assert.deepEqual(labels?.rows[0]?.slice(0, 3), ['review_comment', 'naming', 'a vague name']);
  await system.harness.idle();
  await app.close();
  store.close();
});

test('a source is checked against its own list and recorded beside its gap, and a gap with none drops it', () => {
  const { system } = build();
  const deps: LabelDeps = { store: system.store, projectLabels: {} };
  const ok = checkGap(deps, { label: 'decision', line: 'agreed on a call', source: 'Meeting' }, 'x', false);
  assert.ok(ok.ok);
  assert.equal(ok.value.source, 'meeting');
  const bad = checkGap(deps, { label: 'decision', line: 'l', source: 'slack' }, 'x', false);
  assert.ok(!bad.ok);
  assert.match(bad.error, /not a source; the list is: ticket, module-doc/);
  assert.ok(!checkGap(deps, { label: 'nothing-missing', line: 'l' }, 'x', false).ok, 'only for a declined plan');
  assert.ok(checkGap(deps, { label: 'nothing-missing', line: 'l' }, 'x', true).ok);
  assert.ok(
    !checkGap(deps, { label: 'nothing-missing', line: 'l', source: 'ticket' }, 'x', true).ok,
    'takes no source',
  );

  recordGapUse(system.store, 'plan:p1', GOAL, { label: 'decision', line: 'l', by: 'x', source: 'meeting' });
  assert.equal(system.store.labels.useOf('source', 'plan:p1')?.label, 'meeting');
  assert.equal(system.store.labels.useOf('source', 'plan:p1')?.goal, GOAL);
  recordGapUse(system.store, 'plan:p1', GOAL, { label: 'design', line: 'l', by: 'x' });
  assert.equal(system.store.labels.useOf('gap', 'plan:p1')?.label, 'design');
  assert.equal(system.store.labels.useOf('source', 'plan:p1'), null, 'labelling again replaces, source included');
});
