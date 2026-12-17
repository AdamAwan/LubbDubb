import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { buildSystem } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeStreamSpawner } from './support/fakeStream.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { InsightsPagePayload } from '../src/wire.js';
import type { Issue } from '../src/types.js';
import { fileResourceAsks } from '../src/validation/ask.js';
import { validationGoalDir } from '../src/validation/resources.js';

// → docs/spec/insights.md

const HOUR = 3_600_000;
const GOAL = 12;
const BUG = 13;

function issue(number: number, labels: string[]): Issue {
  return {
    id: `i${number}`,
    number,
    title: `Goal ${number}`,
    body: '',
    labels,
    state: 'open',
    linkedPrNumber: number === GOAL ? 41 : 51,
  };
}

test('GET /api/insights counts agent time, a send-back and a merge on one goal', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-insights-'));
  const spawner = new FakeStreamSpawner();
  const system = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      gitObserver: new FakeGitObserver(),
      streamSpawner: spawner.spawn,
      errorMirror: () => {},
    },
  );
  const { store } = system;
  system.runtimeControl.apply({ paused: true });
  store.world.setWorldBaseline({
    takenAt: new Date().toISOString(),
    pullRequests: [],
    issues: [issue(GOAL, []), issue(BUG, ['bug'])],
  });

  const work = store.tasks.createTask({
    kind: 'code',
    title: 'build it',
    prompt: 'p',
    branch: 'b',
    originRef: 'issue:12',
  });
  const worker = system.agents.spawn(work, join(dir, 'wt', 'a'));
  spawner.last().wait('Which colour should the button be?');
  assert.equal(store.agents.getAgent(worker.id)?.status, 'waiting');
  assert.equal(
    store.agentSpans.listForAgent(worker.id).filter((s) => s.endedAt === null).length,
    0,
    'parked: no open span',
  );
  system.agents.respond(worker.id, 'Blue.');
  spawner.last().finish();
  const spans = store.agentSpans.listForAgent(worker.id);
  assert.equal(spans.length, 2, 'one span before the park, one after');
  assert.ok(spans.every((s) => s.endedAt !== null));

  const now = Date.now();
  const iso = (hoursAgo: number): string => new Date(now - hoursAgo * HOUR).toISOString();
  const earlier = store.tasks.createTask({
    kind: 'code',
    title: 'first try',
    prompt: 'p',
    branch: 'b',
    originRef: 'issue:12',
  });
  const first = store.agents.createAgent({ taskId: earlier.id, cwd: '/wt', pid: null });
  store.agents.updateAgent(first.id, { status: 'done', endedAt: first.startedAt });
  store.agentSpans.open(first.id, iso(30));
  store.agentSpans.close(first.id, iso(27));
  store.agentSpans.open(first.id, iso(10));
  store.agentSpans.close(first.id, iso(8));
  const bugTask = store.tasks.createTask({
    kind: 'code',
    title: 'fix it',
    prompt: 'p',
    branch: 'c',
    originRef: 'issue:13',
  });
  const fixer = store.agents.createAgent({ taskId: bugTask.id, cwd: '/wt', pid: null });
  store.agents.updateAgent(fixer.id, { status: 'done', endedAt: fixer.startedAt });
  store.agentSpans.open(fixer.id, iso(5));
  store.agentSpans.close(fixer.id, iso(4));

  const verdict = store.humanTasks.recordHumanTask({
    kind: 'outcome',
    title: 'Sign off the verdict on #12',
    detail: 'd',
    originRef: 'issue:12',
    agentId: null,
    taskId: null,
  }).task;
  const { app } = await buildApp(system);
  const declined = await app.inject({
    method: 'POST',
    url: `/api/human-tasks/${verdict.id}/decline`,
    payload: { note: 'The button is still red.' },
  });
  assert.equal(declined.statusCode, 200, declined.body);
  const sendBacks = store.sendBacks.listForGoal(GOAL);
  assert.deepEqual(
    sendBacks.map((s) => [s.kind, s.detail]),
    [['verdict', 'The button is still red.']],
  );
  store.sendBacks.record({ goal: GOAL, kind: 'verdict', ref: sendBacks[0]!.ref, detail: 'again' });
  assert.equal(store.sendBacks.listForGoal(GOAL).length, 1, 'a re-read records once');

  store.world.recordWorldEvents([{ kind: 'pr_merged', ref: 'pr:41', summary: 'PR #41 merged' }]);

  const res = await app.inject({ method: 'GET', url: '/api/insights' });
  assert.equal(res.statusCode, 200, res.body);
  const { page } = res.json() as InsightsPagePayload;

  const goal = page.effort.byGoal.find((g) => g.goal === GOAL);
  assert.ok(goal, JSON.stringify(page.effort.byGoal));
  assert.ok(goal.agentMs >= 5 * HOUR && goal.agentMs < 5 * HOUR + 60_000, `goal agent time ${goal.agentMs}`);
  assert.equal(goal.title, 'Goal 12');
  assert.equal(page.effort.byGoal.find((g) => g.goal === BUG)?.agentMs, HOUR);
  assert.equal(page.effort.byModule, null, 'no module extension, no module bar');
  const kind = Object.fromEntries(page.effort.byKind.map((k) => [k.kind, k.agentMs]));
  assert.equal(kind['bug'], HOUR);
  assert.ok(kind['rework']! < 60_000, 'the send-back came last, so almost nothing after it');

  assert.equal(page.vitals.mergedClean.merged, 1);
  assert.equal(page.vitals.mergedClean.clean, 0);
  assert.equal(page.vitals.mergedClean.now, 0);
  assert.equal(page.vitals.agentMsPerShippedGoal.shipped, 1);
  assert.ok(page.vitals.agentMsPerShippedGoal.now! >= 5 * HOUR);
  assert.ok(page.vitals.askWaitMs.answered >= 1, 'the declined verdict is an answered ask');

  const byKind = Object.fromEntries(page.kinds.map((k) => [k.kind, k.now]));
  assert.deepEqual(Object.keys(byKind), ['feature', 'bug', 'tech_debt'], 'a row per kind, every week');
  assert.equal(byKind['feature']?.shipped, 1);
  assert.equal(byKind['feature']?.clean, 0, 'sent back, so not held the first time');
  assert.ok(byKind['feature']!.agentMsPerShipped! >= 5 * HOUR);
  assert.ok(byKind['feature']!.asksSettled >= 1, 'the declined verdict on #12 is an ask about a feature');
  assert.equal(byKind['bug']?.shipped, 0);
  assert.equal(byKind['bug']?.agentMsPerShipped, null, 'nothing shipped is null, never a zero');
  assert.equal(page.rightWork.trace, 'off', 'Outcomes is off: the tree is never read');
  assert.equal(page.rightWork.traced, null);
  assert.deepEqual(page.rightWork.untraced, []);
  assert.ok(page.rightWork.goalMs >= 6 * HOUR);
  assert.ok(
    page.fine.every((f) => ['right_work', 'done_right', 'time', 'capacity'].includes(f.question)),
    'every check is tagged with its question',
  );
  assert.equal(page.fine.find((f) => f.key === 'shipped_not_holding')?.question, 'done_right');

  assert.equal(page.trends.mergedClean.points.length, 12);
  assert.equal(page.trends.mergedClean.points.at(-1)?.value, null, 'one merge is too few to draw');
  assert.equal(page.trends.mergedClean.verdict, 'too_early');
  assert.ok(!page.fine.some((f) => f.key === 'allowance'), 'no allowance reading, so the allowance was not checked');
  assert.ok(
    page.fine.some((f) => f.key === 'shipped_not_holding'),
    'the send-back came before the merge, so the shipped work held',
  );
  const sendBackRecords = page.records.find((r) => r.key === 'send_backs');
  assert.equal(sendBackRecords?.rows.length, 1);

  assert.ok(!page.fine.some((f) => f.key === 'unreachable_tool'), 'no tool was called, so none was checked');
  assert.ok(!page.fine.some((f) => f.key === 'flaky_check'), 'a check nothing counts is never called fine');
  const call = { channel: 'fleet', tool: 'plan_submit', agentId: null, taskId: null, originRef: null } as const;
  store.mcpCalls.recordMcpCall({ ...call, ok: true, error: null, durationMs: 1, args: {} }, 0);
  const called = ((await app.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsPagePayload).page;
  assert.ok(
    called.fine.some((f) => f.key === 'unreachable_tool'),
    'a tool called and not refused is checked and fine',
  );
  store.mcpCalls.recordMcpCall({ ...call, ok: false, error: 'refused', durationMs: 1, args: {} }, 0);
  store.mcpCalls.recordMcpCall({ ...call, ok: false, error: 'refused', durationMs: 1, args: {} }, 0);
  const refused = ((await app.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsPagePayload).page;
  assert.ok(
    !refused.fine.some((f) => f.key === 'unreachable_tool'),
    'a tool refused on two calls of three is not fine',
  );
  assert.equal(
    refused.findings.find((f) => f.subject === 'tool:fleet:plan_submit')?.question,
    'capacity',
    'it is a finding instead, tagged by its first line’s check',
  );

  await app.close();
  store.close();
});

test('the kind of work is the appraiser’s reading first, and the labels only where there is none', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-insights-'));
  const system = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), gitObserver: new FakeGitObserver(), errorMirror: () => {} },
  );
  const { store } = system;
  store.world.setWorldBaseline({
    takenAt: new Date().toISOString(),
    pullRequests: [],
    issues: [issue(20, ['bug']), issue(21, ['tech-debt']), issue(22, [])],
  });
  store.verdicts.recordAppraisal({
    originRef: 'issue:20',
    verdict: 'workable',
    summary: 'tidy the poller',
    goalRef: 'x',
    by: 'appraiser',
    kind: 'tech_debt',
  });
  const now = Date.now();
  const iso = (hoursAgo: number): string => new Date(now - hoursAgo * HOUR).toISOString();
  for (const [goal, hours] of [
    [20, 1],
    [21, 2],
    [22, 4],
  ] as const) {
    const task = store.tasks.createTask({
      kind: 'code',
      title: 't',
      prompt: 'p',
      branch: 'b',
      originRef: `issue:${goal}`,
    });
    const agent = store.agents.createAgent({ taskId: task.id, cwd: '/wt', pid: null });
    store.agents.updateAgent(agent.id, { status: 'done', endedAt: agent.startedAt });
    store.agentSpans.open(agent.id, iso(10));
    store.agentSpans.close(agent.id, iso(10 - hours));
  }
  const { app } = await buildApp(system);
  const res = await app.inject({ method: 'GET', url: '/api/insights' });
  assert.equal(res.statusCode, 200, res.body);
  const { page } = res.json() as InsightsPagePayload;
  const kind = Object.fromEntries(page.effort.byKind.map((k) => [k.kind, k.agentMs]));
  assert.equal(
    kind['tech_debt'],
    3 * HOUR,
    'the appraised goal outranks its bug label, and the label counts unappraised',
  );
  assert.equal(kind['bug'], 0);
  assert.equal(kind['feature'], 4 * HOUR);
});

test('GET /api/insights finds a resource a delivered goal asked for and never got, until its file is there', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-insights-resource-'));
  const system = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      gitObserver: new FakeGitObserver(),
      streamSpawner: new FakeStreamSpawner().spawn,
      errorMirror: () => {},
    },
  );
  const { store, config } = system;
  const ref = `issue:${GOAL}`;
  const resource = (name: string, kind: 'fixture' | 'access') => ({ name, kind, note: null, provided: false });
  store.validation.ingestValidation(ref, {
    checks: [],
    resources: [resource('dump.sql', 'fixture'), resource('staging login', 'access')],
    supersededReason: 'r',
    amendNote: 'n',
  });
  const { app } = await buildApp(system);
  const read = async () =>
    ((await app.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsPagePayload).page;

  const planned = await read();
  assert.ok(
    !planned.findings.some((f) => f.subject === `resource:${ref}`),
    'nothing is asked for before delivery, so nothing is missing yet',
  );
  assert.ok(!planned.fine.some((f) => f.key === 'unreachable_tool'), 'and nothing was there to count');

  fileResourceAsks(store, ref);
  const asked = await read();
  const finding = asked.findings.find((f) => f.subject === `resource:${ref}`);
  assert.ok(finding, JSON.stringify(asked.findings));
  assert.match(finding.lines[0]!.sentence, /dump\.sql/);
  assert.doesNotMatch(finding.lines[0]!.sentence, /staging login/, 'an access resource is a precondition, not a file');
  assert.deepEqual(
    finding.actions.map((a) => a.id),
    ['needs_you', `proof:${GOAL}`],
  );

  mkdirSync(validationGoalDir(config.validationRoot, ref), { recursive: true });
  writeFileSync(join(validationGoalDir(config.validationRoot, ref), 'dump.sql'), '-- data');
  const provided = await read();
  assert.ok(
    !provided.findings.some((f) => f.subject === `resource:${ref}`),
    'the file is there, so it is no longer missing',
  );
});
