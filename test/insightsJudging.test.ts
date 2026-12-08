import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXTENSION_SLOTS } from '../src/extensions/slots.js';
import { loadExtensions } from '../src/extensions/load.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import { actOnFinding } from '../src/insights/findingActs.js';
import { buildApp } from '../src/server/app.js';
import type { TurnInput } from '../src/supervisor/brain.js';
import { CountTripDesk } from '../src/supervisor/findings/tripDesk.js';
import type { Finding, Issue } from '../src/types.js';
import type { InsightsPagePayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { gitRepo } from './support/gitRepo.js';
import { ScriptedBrain, type ToolCaller } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/25-insights.md#who-counts-and-who-judges, docs/spec/24-module-supervisor.md#one-more-supervisor

const FEATURE = 50;
const LONE = 60;
const GOAL = 12;
const LONE_GOAL = 14;
const ORPHAN = 99;
const MODULE = -1;
const HOUR = 3_600_000;

const EXTENSION =
  "export default { apiVersion: 1, name: 'modules', slots: { moduleOf(input) { " +
  `return input.item.number === ${FEATURE} ? { module: 'billing', doc: 'docs/billing.md' } : { module: null }; } } };`;

type Script = (input: TurnInput, call: ToolCaller) => Promise<void>;

async function bench(): Promise<{ system: System; brain: ScriptedBrain }> {
  const repoRoot = gitRepo();
  writeFileSync(join(repoRoot, 'ext.mjs'), EXTENSION);
  mkdirSync(join(repoRoot, 'docs'), { recursive: true });
  writeFileSync(join(repoRoot, 'docs/billing.md'), '# Billing\n');
  const base = loadConfig({});
  const config = loadConfig({
    auth: { enabled: false } as never,
    dbPath: ':memory:',
    repoRoot,
    heartbeatIntervalMs: 999_999,
    extensions: ['ext.mjs'],
    supervisor: { ...base.supervisor, moduleExtension: true },
  });
  const brain = new ScriptedBrain();
  const system = buildSystem(config, {
    extensions: await loadExtensions({ paths: config.extensions, book: EXTENSION_SLOTS }),
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    projectConfigFile: join(repoRoot, 'absent.json'),
    supervisorBrain: brain,
    errorMirror: () => {},
  });
  for (const n of [FEATURE, LONE])
    system.connector.inject({ kind: 'new_issue', number: n, title: `Feature ${n}`, body: 'a feature' });
  for (const n of [GOAL, LONE_GOAL])
    system.connector.inject({ kind: 'new_issue', number: n, title: `Story ${n}`, body: `story ${n}` });
  const state = await system.connector.getState();
  for (const issue of state.issues as Issue[]) {
    if (issue.number === FEATURE || issue.number === LONE) issue.issueType = 'Feature';
    else {
      issue.issueType = 'User Story';
      issue.parent = {
        number: issue.number === GOAL ? FEATURE : LONE,
        title: 'Feature',
        issueType: 'Feature',
        workItemState: 'Active',
        state: 'open',
      };
    }
  }
  system.store.world.setWorldBaseline(state);
  for (const goal of [GOAL, LONE_GOAL])
    system.supervisor.events.enqueue({ goal, kind: 'world', summary: 'news', dedupeKey: `news:${goal}` });
  system.supervisor.features.run();
  await system.supervisor.features.settled();
  system.supervisor.modules.run();
  await system.supervisor.modules.settled();
  scripted(brain, {});
  await wakeAll(system);
  assert.equal(system.store.supervisor.get(MODULE)?.status, 'idle', 'the module supervisor was born');
  return { system, brain };
}

async function wakeAll(system: System): Promise<void> {
  for (let i = 0; i < 8 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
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

function refused(result: ToolCallResult): string {
  assert.equal(result.isError, true, result.content[0]?.text);
  return result.content[0]?.text ?? '';
}

function ok(result: ToolCallResult): void {
  assert.notEqual(result.isError, true, result.content[0]?.text);
}

/** Ranked 14, 12, 99; goal 12 and goal 99 each hold five hours to 14's one, so each trips over its rank. */
function overRank(system: System): void {
  const { store } = system;
  const now = Date.now();
  store.rankings.startRanking('r1', 3);
  store.rankings.endRanking('r1', {
    status: 'ok',
    summary: 's',
    costUsd: null,
    entries: [
      { origin: `issue:${LONE_GOAL}`, rank: 1, reason: 'first' },
      { origin: `issue:${GOAL}`, rank: 2, reason: 'second' },
      { origin: `issue:${ORPHAN}`, rank: 3, reason: 'third' },
    ],
  });
  for (const [goal, hours] of [
    [LONE_GOAL, 1],
    [GOAL, 5],
    [ORPHAN, 5],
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
}

function tripped(system: System, goal: number): number {
  return system.store.supervisor.undeliveredEvents(goal).filter((e) => e.kind === 'count_tripped').length;
}

test('a module supervisor whose last feature goes is retired, its open question passed to the operator first', async () => {
  const { system } = await bench();
  const { store } = system;
  const question = store.modules.ask({
    module: 1,
    feature: FEATURE,
    goal: GOAL,
    note: null,
    prompt: 'Which payment client?',
    options: null,
    recommend: null,
    reason: 'the module document is silent',
  });
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
  assert.equal(store.supervisor.get(MODULE)?.status, 'idle', 'not while a live feature is in it');

  store.supervisor.retire(FEATURE);
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
  assert.equal(store.supervisor.get(MODULE)?.status, 'retired');
  assert.equal(store.modules.question(question.id)?.status === 'open', false, 'the question is not left open');
  assert.ok(
    store.escalations.listOpenEscalations().some((e) => e.prompt.includes('Which payment client?')),
    'it reached the operator',
  );
  assert.ok(
    store.supervisor.listFeed({ limit: 50, goal: MODULE }).some((r) => /^retired: no live feature/.test(r.text)),
  );

  store.supervisor.setStatus(FEATURE, 'idle');
  system.supervisor.deps.now = () => new Date(Date.now() + 2 * HOUR);
  system.supervisor.modules.run();
  await system.supervisor.modules.settled();
  assert.equal(store.supervisor.get(MODULE)?.status, 'idle', 'a later feature_joined brings it back');
  assert.deepEqual(
    store.supervisor.undeliveredEvents(MODULE).map((e) => e.kind),
    ['feature_joined'],
  );
  await system.harness.idle();
  store.close();
});

test('a tripped count is told to its owner once; finding_write from the owner is drawn, from anyone else refused', async () => {
  const { system, brain } = await bench();
  const { store } = system;
  overRank(system);
  const desk = new CountTripDesk({ deps: system.supervisor.deps, errors: system.errors });
  desk.run();
  new CountTripDesk({ deps: system.supervisor.deps, errors: system.errors }).run();
  assert.equal(tripped(system, FEATURE), 1, "goal 12's feature hears it, once");
  assert.equal(tripped(system, 0), 1, 'a goal with no feature is the fleet’s');
  assert.equal(tripped(system, MODULE), 0);
  const event = store.supervisor.undeliveredEvents(FEATURE).find((e) => e.kind === 'count_tripped')!;
  assert.equal(event.payload.subject, `goal:${GOAL}`);
  assert.deepEqual(
    (event.payload.actions as { id: string }[]).map((a) => a.id),
    [`put_first:${LONE_GOAL}`, `pause:${GOAL}`, `split:${GOAL}`],
  );

  const refusals: string[] = [];
  scripted(brain, {
    [FEATURE]: async (input, call) => {
      if (!input.message.includes('[count_tripped]')) return void (await call('hold', { reason: 'quiet' }));
      refusals.push(refused(await call('finding_write', { subject: `goal:${ORPHAN}`, why: 'not mine' })));
      refusals.push(
        refused(await call('finding_write', { subject: `goal:${GOAL}`, why: 'x', actions: ['setup:mcp'] })),
      );
      ok(
        await call('finding_write', {
          subject: `goal:${GOAL}`,
          why: 'The export story grew a second format nobody asked for; pause it until the requirement is settled.',
          actions: [`pause:${GOAL}`],
        }),
      );
    },
    [LONE]: async (_input, call) => {
      refusals.push(refused(await call('finding_write', { subject: `goal:${GOAL}`, why: 'not mine either' })));
      await call('hold', { reason: 'tried' });
    },
  });
  system.supervisor.events.enqueue({ goal: LONE, kind: 'timer', summary: 'look', dedupeKey: 'look:lone' });
  await wakeAll(system);
  assert.equal(refusals.length, 3, refusals.join('\n'));
  assert.match(refusals[0]!, /not yours to judge/);
  assert.match(refusals[1]!, /offers no action setup:mcp/);
  assert.match(refusals[2]!, /not yours to judge/);

  const { app } = await buildApp(system);
  const { page } = (await app.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsPagePayload;
  const finding = page.findings.find((f) => f.subject === `goal:${GOAL}`)!;
  assert.deepEqual(
    finding.lines.map((l) => l.filedBy),
    ['lubbdubb', 'feature'],
  );
  assert.match(finding.lines[0]!.sentence, /Holds \d+% of agent time/, "LubbDubb's line keeps the numbers");
  assert.deepEqual(finding.lines[1]!.filer, { name: `feature #${FEATURE} Feature ${FEATURE}`, goal: FEATURE });
  assert.match(finding.lines[1]!.sentence, /second format/);
  assert.deepEqual(
    finding.actions.map((a) => a.id),
    [`pause:${GOAL}`],
    'the actions it chose',
  );
  await app.close();
  await system.harness.idle();
  store.close();
});

test('the weekly look carries the module’s counts, and what it files on its own module is drawn with LubbDubb’s numbers', async () => {
  const { system, brain } = await bench();
  const { store } = system;
  overRank(system);
  let message = '';
  scripted(brain, {
    [MODULE]: async (input, call) => {
      message = input.message;
      ok(
        await call('finding_write', {
          subject: 'module:billing',
          why: 'Export keeps growing formats that no feature asked for. Settle one format in the document.',
          actions: ['open_goal'],
        }),
      );
      refused(await call('finding_write', { subject: 'module:payments', why: 'not my module' }));
    },
  });
  system.supervisor.events.enqueue({
    goal: MODULE,
    kind: 'timer',
    summary: 'the weekly look',
    payload: { weekly: true },
    dedupeKey: 'weekly:test',
  });
  await wakeAll(system);
  assert.match(message, /## Your module’s counts/);
  assert.match(message, /- #12 Story 12 \(feature\): 5h this week, 0m the week before/);
  assert.match(message, /### Send-backs by label/);
  assert.match(message, /### Gaps by label/);

  const { app } = await buildApp(system);
  const { page } = (await app.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsPagePayload;
  const finding = page.findings.find((f) => f.subject === 'module:billing')!;
  assert.ok(finding, JSON.stringify(page.findings.map((f) => f.subject)));
  assert.equal(finding.lines[0]!.filedBy, 'lubbdubb');
  assert.match(finding.lines[0]!.sentence, /billing held 5h of agent time this week/);
  assert.equal(finding.lines[1]!.filedBy, 'module');
  assert.equal(finding.cost.agentMs, 5 * HOUR);
  assert.deepEqual(
    finding.actions.map((a) => a.kind),
    ['open_goal'],
  );
  await app.close();
  await system.harness.idle();
  store.close();
});

test("adding it to the module's document wakes the module's supervisor to suggest the text, and refuses a module with none", async () => {
  const { system, brain } = await bench();
  const { store } = system;
  const finding = (subject: string): Finding => ({
    subject,
    goal: null,
    lines: [
      {
        check: 'module_bugs',
        filedBy: 'lubbdubb',
        filer: null,
        sentence: 'Bug fixes in billing rose from 1h to 4h.',
        detail: '2 bug goals this week.',
        goals: [GOAL],
      },
    ],
    cost: { agentMs: 4 * HOUR, costUsd: null, kind: 'agent', note: null },
    actions: [
      {
        id: 'module_doc',
        kind: 'module_doc',
        label: "Add it to billing's document",
        goal: null,
        configTab: null,
        ticket: null,
      },
    ],
    acted: null,
  });
  const deps = {
    store,
    events: system.supervisor.events,
    filing: async () => 'never',
    watchLabel: '',
    config: system.config,
    now: Date.now(),
  };

  const done = await actOnFinding(deps, [finding('module:billing')], 'module:billing', 'module_doc');
  assert.ok(done.ok, JSON.stringify(done));
  assert.equal(done.steered, true);
  assert.equal(done.ticketRef, null, 'nothing is filed');
  await wakeAll(system);
  const turn = brain.turns.find((t) => t.goal === MODULE && t.message.includes('[doc_change_asked]'));
  assert.ok(turn, 'the module supervisor heard the ask');
  assert.match(turn.message, /Bug fixes in billing rose from 1h to 4h\./);
  assert.equal(store.findings.latestActs().get('module:billing')?.action, 'module_doc');

  const none = await actOnFinding(deps, [finding('module:payments')], 'module:payments', 'module_doc');
  assert.deepEqual(none, { ok: false, status: 409, error: "the module's supervisor is not running" });

  await system.harness.idle();
  store.close();
});
