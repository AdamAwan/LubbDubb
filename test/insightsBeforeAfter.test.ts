import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { readInsightsPage } from '../src/insights/readInsights.js';
import { buildApp } from '../src/server/app.js';
import type { FindingActedPayload, InsightsPagePayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/25-insights.md#after-you-act

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FIRST = 14;
const OVER = 12;
const SUBJECT = `goal:${OVER}`;

function bench(): { system: System; brain: ScriptedBrain } {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-before-after-'));
  const base = loadSupervisedConfig({});
  const brain = new ScriptedBrain(async (_input, call) => void (await call('hold', { reason: 'quiet' })));
  const system = buildSystem(
    loadSupervisedConfig({
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      supervisor: { ...base.supervisor, fleet: true },
    }),
    {
      worktrees: new FakeWorktreeManager(),
      gitObserver: new FakeGitObserver(),
      projectConfigFile: join(dir, 'absent.json'),
      supervisorBrain: brain,
      errorMirror: () => {},
    },
  );
  system.store.rankings.startRanking('r1', 2);
  system.store.rankings.endRanking('r1', {
    status: 'ok',
    summary: 's',
    costUsd: null,
    entries: [
      { origin: `issue:${FIRST}`, rank: 1, reason: 'first' },
      { origin: `issue:${OVER}`, rank: 2, reason: 'second' },
    ],
  });
  return { system, brain };
}

/** Goal 12 holds five hours to goal 14's one, ranked below it, in the ten hours before `at`: it trips over its rank. */
function overRank(system: System, at: number): void {
  const { store } = system;
  for (const [goal, hours] of [
    [FIRST, 1],
    [OVER, 5],
  ] as const) {
    const task = store.tasks.createTask({
      kind: 'code',
      title: 't',
      prompt: 'p',
      branch: 'b',
      originRef: `issue:${goal}`,
    });
    const agent = store.agents.createAgent({ taskId: task.id, cwd: '/wt', pid: null });
    store.agents.updateAgent(agent.id, { status: 'done', endedAt: new Date(at - HOUR).toISOString() });
    store.agentSpans.open(agent.id, new Date(at - 10 * HOUR).toISOString());
    store.agentSpans.close(agent.id, new Date(at - (10 - hours) * HOUR).toISOString());
  }
}

async function act(system: System): Promise<void> {
  const { app } = await buildApp(system);
  const res = await app.inject({
    method: 'POST',
    url: '/api/insights/findings/act',
    payload: { subject: SUBJECT, action: `pause:${OVER}` },
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal((res.json() as FindingActedPayload).acted.action, `pause:${OVER}`);
  const { page } = (await app.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsPagePayload;
  assert.equal(page.beforeAfter.length, 1, 'acting opens a before-and-after check');
  const [open] = page.beforeAfter;
  assert.equal(open!.status, 'open');
  assert.equal(open!.subject, SUBJECT);
  assert.match(open!.line, /^Since pause on \d+ \w+: 0m vs 5h the week before, 0 goals counted since\.$/);
  await app.close();
}

function closeAt(system: System, at: number): void {
  system.supervisor.deps.now = () => new Date(at);
  system.supervisor.checks.run();
  system.supervisor.checks.run();
}

function ended(system: System, goal: number): number {
  return system.store.supervisor.undeliveredEvents(goal).filter((e) => e.kind === 'check_ended').length;
}

test('acting on a finding opens a check; a fortnight with the count fixed holds it, a week later it is dropped, and a LubbDubb check wakes nobody', async () => {
  const { system } = bench();
  const now = Date.now();
  overRank(system, now);
  await act(system);
  const check = system.store.findings.latestChecks()[0]!;
  assert.equal(check.owner, null, 'nobody filed it: LubbDubb owns it');
  assert.equal(check.before, 5 * HOUR);

  const later = Date.parse(check.endsAt) + HOUR;
  closeAt(system, later);
  assert.equal(system.store.findings.latestChecks()[0]!.status, 'held');
  assert.equal(ended(system, 0), 0, 'a LubbDubb check wakes nobody');
  const page = readInsightsPage(system.store, system.config, later);
  assert.equal(page.beforeAfter[0]?.status, 'held');
  assert.match(page.beforeAfter[0]!.line, /^Held after pause on .*: 0m over the fortnight vs 5h the week before\.$/);
  assert.equal(page.beforeAfter[0]!.owner, 'LubbDubb');
  assert.deepEqual(
    readInsightsPage(system.store, system.config, later + 7 * DAY).beforeAfter,
    [],
    'a week on, dropped',
  );
  await system.harness.idle();
  system.store.close();
});

test('a check whose count still trips returns: the finding is drawn again, and its filer hears check_ended once', async () => {
  const { system } = bench();
  const now = Date.now();
  overRank(system, now);
  system.store.findings.recordFiling({ filer: 0, subject: SUBJECT, why: 'Pause it.', actions: [] });
  await act(system);
  const check = system.store.findings.latestChecks()[0]!;
  assert.equal(check.owner, 0, 'the fleet supervisor filed it, so it owns the check');

  overRank(system, Date.parse(check.startedAt) + 12 * DAY);
  const later = Date.parse(check.endsAt) + HOUR;
  closeAt(system, later);
  assert.equal(system.store.findings.latestChecks()[0]!.status, 'returned');
  assert.equal(ended(system, 0), 1, 'the filer hears it once');
  const event = system.store.supervisor.undeliveredEvents(0).find((e) => e.kind === 'check_ended')!;
  assert.equal(event.payload.result, 'returned');
  assert.equal(event.payload.before, '5h');
  assert.equal(event.payload.after, '5h');

  const page = readInsightsPage(system.store, system.config, later);
  assert.deepEqual(page.beforeAfter, [], 'a returned check is not fine');
  const finding = page.findings.find((f) => f.subject === SUBJECT)!;
  assert.ok(finding, 'the finding is drawn again');
  assert.match(finding.lines.at(-1)!.sentence, /^Came back after pause on /);
  await system.harness.idle();
  system.store.close();
});

test('the filer of a check that held writes one line on it with finding_write, drawn beside it', async () => {
  const { system, brain } = bench();
  overRank(system, Date.now());
  system.store.findings.recordFiling({ filer: 0, subject: SUBJECT, why: 'Pause it.', actions: [] });
  await act(system);
  const check = system.store.findings.latestChecks()[0]!;
  const later = Date.parse(check.endsAt) + HOUR;
  closeAt(system, later);
  assert.equal(ended(system, 0), 1);

  let message = '';
  brain.set(async (input, call) => {
    message = input.message;
    const result = await call('finding_write', {
      subject: SUBJECT,
      why: 'Pausing it freed the slot for the first goal.',
    });
    assert.notEqual(result.isError, true, result.content[0]?.text);
  });
  for (let i = 0; i < 4 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
    system.supervisor.desk.run();
    await system.supervisor.desk.settled();
  }
  assert.match(message, /check_ended/);
  const page = readInsightsPage(system.store, system.config, later);
  assert.equal(page.beforeAfter[0]?.note, 'Pausing it freed the slot for the first goal.');
  await system.harness.idle();
  system.store.close();
});
