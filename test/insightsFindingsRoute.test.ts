import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { buildSystem } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { CockpitState, FindingActedPayload, InsightsPagePayload } from '../src/wire.js';
import type { IssueCreateInput, SendResult } from '../src/sink/actionSink.js';

// → docs/spec/insights.md#findings

const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;
const SUBJECT = 'review:area: no file · person';

test('a tripped count is a finding on /api/insights, raises no Needs-you card, and opening a goal files it watched', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-findings-'));
  const system = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      labelPrefix: 'ld',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), gitObserver: new FakeGitObserver(), errorMirror: () => {} },
  );
  const { store } = system;
  const filed: IssueCreateInput[] = [];
  const createIssue = system.connector.createIssue.bind(system.connector);
  system.connector.createIssue = (input: IssueCreateInput): Promise<SendResult> => {
    filed.push(input);
    return createIssue(input);
  };
  const { app } = await buildApp(system);
  const read = async () =>
    ((await app.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsPagePayload).page;
  const asks = async () =>
    (await app.inject({ method: 'GET', url: '/api/state?sections=asks' })).json<CockpitState>().asks.map((r) => r.id);

  const quiet = await read();
  assert.deepEqual(quiet.findings, []);
  assert.ok(!quiet.fine.some((f) => f.key === 'review_kind'), 'no review time, nothing counted, nothing called fine');
  const asksBefore = await asks();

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

  const tripped = await read();
  assert.deepEqual(
    tripped.findings.map((f) => f.subject),
    [SUBJECT],
  );
  const [finding] = tripped.findings;
  assert.equal(finding!.cost.agentMs, 2 * HOUR);
  assert.equal(finding!.lines[0]!.filedBy, 'lubbdubb');
  assert.equal(finding!.acted, null);
  const open = finding!.actions.find((a) => a.kind === 'open_goal');
  assert.ok(open, JSON.stringify(finding!.actions));
  assert.deepEqual(await asks(), asksBefore, 'a finding raises no card on Needs you');

  const refused = await app.inject({
    method: 'POST',
    url: '/api/insights/findings/act',
    payload: { subject: SUBJECT, action: 'pause:1' },
  });
  assert.equal(refused.statusCode, 400, 'only an action the finding offers');
  const gone = await app.inject({
    method: 'POST',
    url: '/api/insights/findings/act',
    payload: { subject: 'asks', action: 'needs_you' },
  });
  assert.equal(gone.statusCode, 409, 'a finding that does not hold now cannot be acted on');
  assert.equal(filed.length, 0);

  const res = await app.inject({
    method: 'POST',
    url: '/api/insights/findings/act',
    payload: { subject: SUBJECT, action: open.id },
  });
  assert.equal(res.statusCode, 200, res.body);
  const acted = res.json() as FindingActedPayload;
  assert.ok(acted.ticketRef);
  assert.equal(filed.length, 1);
  assert.deepEqual(filed[0]!.labels, ['ld-watch'], 'filed with the watch label, so the fleet dispatches for it');
  assert.equal(filed[0]!.title, open.ticket!.title);

  const [act] = [...store.findings.latestActs().values()];
  assert.equal(act?.subject, SUBJECT);
  assert.equal(act?.action, open.id);
  assert.deepEqual(act?.checks, ['review_kind']);
  const after = await read();
  assert.equal(after.findings[0]?.acted?.action, open.id, 'the act is drawn on the finding');

  const checks = store.findings.latestChecks().length;
  const dismissed = await app.inject({
    method: 'POST',
    url: '/api/insights/findings/act',
    payload: { subject: SUBJECT, action: 'dismiss' },
  });
  assert.equal(dismissed.statusCode, 200, dismissed.body);
  assert.equal(filed.length, 1, 'dismissing files nothing');
  assert.equal(store.findings.latestChecks().length, checks, 'and opens no before and after');
  assert.deepEqual((await read()).findings, [], 'a dismissed finding is off the page');
  const again = await app.inject({
    method: 'POST',
    url: '/api/insights/findings/act',
    payload: { subject: SUBJECT, action: 'dismiss' },
  });
  assert.equal(again.statusCode, 409, 'and cannot be acted on while it is hidden');
  const { ctx } = store.findings as unknown as {
    ctx: { db: { prepare: (sql: string) => { run: (...a: unknown[]) => void } } };
  };
  ctx.db
    .prepare(`UPDATE findings SET acted_at = ? WHERE action = 'dismiss'`)
    .run(new Date(now - 5 * WEEK).toISOString());
  assert.deepEqual(
    (await read()).findings.map((f) => f.subject),
    [SUBJECT],
    'four weeks on, a finding that still holds is back',
  );

  await system.harness.idle();
  await app.close();
  store.close();
});

test('putting a goal first, pausing one and splitting it from a finding steer through the controls the goal page has', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-findings-'));
  const system = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), gitObserver: new FakeGitObserver(), errorMirror: () => {} },
  );
  const { store } = system;
  const now = Date.now();
  store.rankings.startRanking('r1', 2);
  store.rankings.endRanking('r1', {
    status: 'ok',
    summary: 's',
    costUsd: null,
    entries: [
      { origin: 'issue:1', rank: 1, reason: 'first' },
      { origin: 'issue:2', rank: 2, reason: 'second' },
    ],
  });
  for (const [goal, hours] of [
    [1, 1],
    [2, 5],
  ] as const) {
    const task = store.tasks.createTask({
      kind: 'code',
      title: 't',
      prompt: 'p',
      branch: 'b',
      originRef: `issue:${goal}`,
    });
    const agent = store.agents.createAgent({ taskId: task.id, cwd: '/wt', pid: null });
    store.agents.updateAgent(agent.id, { status: 'done', endedAt: new Date(now - HOUR).toISOString() });
    store.agentSpans.open(agent.id, new Date(now - 10 * HOUR).toISOString());
    store.agentSpans.close(agent.id, new Date(now - (10 - hours) * HOUR).toISOString());
  }
  const { app } = await buildApp(system);
  const { page } = (await app.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsPagePayload;
  const finding = page.findings.find((f) => f.subject === 'goal:2');
  assert.ok(finding, JSON.stringify(page.findings));
  assert.deepEqual(
    finding.actions.map((a) => a.id),
    ['put_first:1', 'pause:2', 'split:2'],
  );

  for (const action of ['put_first:1', 'pause:2', 'split:2']) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/insights/findings/act',
      payload: { subject: 'goal:2', action },
    });
    assert.equal(res.statusCode, 200, res.body);
  }
  assert.deepEqual(
    store.priority.listGoalPriorities().map((p) => p.originRef),
    ['issue:1'],
  );
  assert.deepEqual(
    store.pauses.listGoalPauses().map((p) => p.originRef),
    ['issue:2'],
  );
  const [split] = store.instructions.listStandingInstructions('issue:2');
  assert.match(
    split!.text,
    /^Split this goal\. Insights found: Holds /,
    'told to its supervisor as a goal instruction',
  );

  await system.harness.idle();
  await app.close();
  store.close();
});
