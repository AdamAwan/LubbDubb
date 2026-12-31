import { test } from 'node:test';
import { buildApp } from '../src/server/app.js';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { EXTENSION_SLOTS } from '../src/extensions/slots.js';
import { loadExtensions } from '../src/extensions/load.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import { supervisorSection } from '../src/server/stateSupervisor.js';
import { sourcesFor } from '../src/sources/sources.js';
import type { TurnInput } from '../src/supervisor/brain.js';
import { QUESTION_WAIT_MS } from '../src/supervisor/feature/features.js';
import { MODULE_TOOL_NAMES } from '../src/supervisor/module/moduleTools.js';
import { renderModuleWakeMessage } from '../src/supervisor/module/moduleWake.js';
import { DOC_MAX, tellModuleOfGoal } from '../src/supervisor/module/modules.js';
import { TimerDesk } from '../src/supervisor/timers.js';
import type { Issue } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { gitRepo } from './support/gitRepo.js';
import { ScriptedBrain, type ToolCaller } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/module-supervisor.md

const FEATURE = 50;
const LONE = 60;
const GOAL = 12;
const LONE_GOAL = 14;
const MODULE = -1;
const DOC = 'docs/billing.md';

const EXTENSION =
  "export default { apiVersion: 1, name: 'modules', slots: { moduleOf(input) { " +
  `return input.item.number === ${FEATURE} ? { module: 'billing', doc: '${DOC}' } : { module: null }; } } };`;

type Script = (input: TurnInput, call: ToolCaller) => Promise<void>;

interface Bench {
  system: System;
  brain: ScriptedBrain;
  logged: string[];
}

async function build(
  opts: { source?: string | null; moduleExtension?: boolean; supervisor?: Partial<Config['supervisor']> } = {},
): Promise<Bench> {
  const source = opts.source === undefined ? EXTENSION : opts.source;
  const repoRoot = gitRepo();
  if (source !== null) writeFileSync(join(repoRoot, 'ext.mjs'), source);
  mkdirSync(join(repoRoot, 'docs'), { recursive: true });
  writeFileSync(join(repoRoot, DOC), '# Billing\n\nEvery provider call goes through the payment client.\n');
  const base = loadConfig({});
  const config = loadConfig({
    dbPath: ':memory:',
    auth: { enabled: false } as never,
    repoRoot,
    extensions: source === null ? [] : ['ext.mjs'],
    supervisor: { ...base.supervisor, moduleExtension: opts.moduleExtension ?? true, ...opts.supervisor },
  });
  const brain = new ScriptedBrain();
  const logged: string[] = [];
  const system = buildSystem(config, {
    extensions: await loadExtensions({ paths: config.extensions, book: EXTENSION_SLOTS }),
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    projectConfigFile: join(repoRoot, 'absent.json'),
    supervisorBrain: brain,
    errorMirror: (entry) => logged.push(entry.message),
  });
  return { system, brain, logged };
}

function relative(number: number) {
  return { number, title: `Feature ${number}`, issueType: 'Feature', workItemState: 'Active', state: 'open' as const };
}

async function world(system: System): Promise<void> {
  for (const n of [FEATURE, LONE])
    system.connector.inject({ kind: 'new_issue', number: n, title: `Feature ${n}`, body: 'a feature' });
  for (const n of [GOAL, LONE_GOAL])
    system.connector.inject({ kind: 'new_issue', number: n, title: `Story ${n}`, body: `story ${n}` });
  const state = await system.connector.getState();
  for (const issue of state.issues as Issue[]) {
    if (issue.number === FEATURE || issue.number === LONE) issue.issueType = 'Feature';
    else {
      issue.issueType = 'User Story';
      issue.parent = relative(issue.number === GOAL ? FEATURE : LONE);
    }
  }
  system.store.world.setWorldBaseline(state);
}

/** Two goals, each under its own feature: #50 in module billing, #60 in none. */
async function placed(opts: Parameters<typeof build>[0] = {}): Promise<Bench> {
  const bench = await build(opts);
  const { system } = bench;
  await world(system);
  for (const goal of [GOAL, LONE_GOAL])
    system.supervisor.events.enqueue({ goal, kind: 'world', summary: 'news', dedupeKey: `news:${goal}` });
  system.supervisor.features.run();
  await system.supervisor.features.settled();
  system.supervisor.modules.run();
  await system.supervisor.modules.settled();
  return bench;
}

async function wakeAll(system: System): Promise<void> {
  for (let i = 0; i < 8 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
    system.supervisor.desk.run();
    await system.supervisor.desk.settled();
  }
}

function heard(input: TurnInput, kind: string): boolean {
  return input.message.includes(`[${kind}]`);
}

function json(result: ToolCallResult): Record<string, unknown> {
  assert.equal(result.isError === true, false, result.content[0]?.text);
  return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
}

function scripted(brain: ScriptedBrain, byGoal: Record<number, Script>): void {
  brain.set(async (input, call) => {
    const script = byGoal[input.goal];
    if (script !== undefined) await script(input, call);
    else await call('hold', { reason: 'nothing to do' });
  });
}

function questionId(input: TurnInput, pattern: RegExp): number | null {
  const id = pattern.exec(input.message)?.[1];
  return id === undefined ? null : Number(id);
}

const featureAsked = (input: TurnInput) =>
  heard(input, 'goal_question') ? questionId(input, /Question (\d+) from #/) : null;
const moduleAsked = (input: TurnInput) =>
  heard(input, 'feature_question') ? questionId(input, /Question (\d+) from /) : null;

/** The goal asks; its feature passes it up. */
function askAndPassUp(): Record<number, Script> {
  return {
    [GOAL]: async (input, call) => {
      if (heard(input, 'goal_opened'))
        json(
          await call('ask_operator', {
            prompt: 'Retry a failed charge?',
            reason: 'ticket silent',
            situation: 'The ticket leaves this open.',
            expected: 'Pick one',
          }),
        );
      else await call('hold', { reason: 'waiting' });
    },
    [FEATURE]: async (input, call) => {
      const asked = featureAsked(input);
      if (asked === null) return void (await call('hold', { reason: 'nothing asked' }));
      const passed = json(
        await call('forward_question', {
          question: asked,
          note: 'requirements say nothing',
          gap: { label: 'requirement', line: 'the requirements say nothing' },
          reason: 'a convention',
        }),
      );
      assert.equal(passed.to, 'module');
    },
  };
}

test('without supervisor.moduleExtension there are no modules, and everything is as it was', async () => {
  const { system, brain } = await placed({ source: null, moduleExtension: false });
  assert.deepEqual(system.store.modules.list(), []);
  assert.equal(system.store.modules.moduleOf(FEATURE), undefined);
  scripted(brain, {});
  await wakeAll(system);
  const feature = brain.turns.find((t) => t.goal === FEATURE)!;
  assert.doesNotMatch(feature.message, /Your module/);
  assert.ok(!brain.turns.some((t) => t.goal < 0));
  assert.deepEqual(supervisorSection(system.store, system.config).modules, []);
});

test('a feature placed in a module gives it one supervisor, under its own key, with its own wake and tools', async () => {
  const { system, brain } = await placed();
  const module = system.store.modules.byName('billing');
  assert.equal(module?.id, 1);
  assert.equal(module?.doc, DOC);
  assert.equal(system.store.modules.moduleOf(FEATURE)?.module, 1);
  assert.equal(system.store.modules.moduleOf(LONE)?.module, null);
  assert.deepEqual(
    system.store.supervisor.undeliveredEvents(MODULE).map((e) => e.kind),
    ['goal_opened', 'feature_joined'],
  );

  scripted(brain, {});
  await wakeAll(system);
  const turn = brain.turns.find((t) => t.goal === MODULE)!;
  assert.match(turn.message, /^# Wake: module billing/);
  assert.match(turn.message, /As `docs\/billing\.md` reads in the repository now:/);
  assert.match(turn.message, /Every provider call goes through the payment client/);
  assert.match(turn.message, /### #50 Feature 50/);
  assert.deepEqual(
    turn.tools.map((t) => t.name),
    [...MODULE_TOOL_NAMES],
  );
  for (const forbidden of ['menu_pick', 'run_agent', 'goal_read', 'feature_read'])
    assert.ok(!turn.tools.some((t) => t.name === forbidden), `a module supervisor is never served ${forbidden}`);

  const section = supervisorSection(system.store, system.config);
  assert.deepEqual(
    section.modules.map((m) => [m.goal, m.name, m.doc, m.features]),
    [[MODULE, 'billing', DOC, [FEATURE]]],
  );
  assert.ok(!section.supervisors.some((s) => s.goal < 0), 'a module is not listed as a goal');
});

test('a feature in no module, and a goal under it, say so; one in a module, or with modules off, does not', async () => {
  const { system } = await placed();
  const section = supervisorSection(system.store, system.config);
  assert.deepEqual(
    section.features.map((f) => [f.goal, f.noModule]),
    [
      [FEATURE, false],
      [LONE, true],
    ],
  );
  assert.deepEqual(
    section.supervisors.map((s) => [s.goal, s.noModule]),
    [
      [GOAL, false],
      [LONE_GOAL, true],
    ],
  );
  const off = supervisorSection(system.store, { supervisor: { ...system.config.supervisor, module: false } });
  assert.ok(![...off.features, ...off.supervisors].some((l) => l.noModule), 'modules off: no line says it');

  const bare = await placed({ source: null, moduleExtension: false });
  const none = supervisorSection(bare.system.store, bare.system.config);
  assert.ok(![...none.features, ...none.supervisors].some((l) => l.noModule), 'never asked: no line says it');
});

test('a module supervisor hears only its own kinds of news', async () => {
  const { system } = await placed();
  const before = system.store.supervisor.undeliveredEvents(MODULE).length;
  for (const kind of ['agent_finished', 'world', 'watch_limit', 'app_error'] as const)
    assert.equal(system.supervisor.events.enqueue({ goal: MODULE, kind, summary: kind }), false, kind);
  assert.equal(system.store.supervisor.undeliveredEvents(MODULE).length, before);
});

test('a merge or an arrival of a goal’s work reaches its module through its feature, and no other', async () => {
  const { system } = await placed();
  const event = { kind: 'pr_merged' as const, summary: 'PR #7 merged', payload: { ref: 'pr:7' }, dedupeKey: 'w:1' };
  tellModuleOfGoal(system.supervisor.deps, GOAL, event);
  tellModuleOfGoal(system.supervisor.deps, LONE_GOAL, { ...event, dedupeKey: 'w:2' });
  const merged = system.store.supervisor.undeliveredEvents(MODULE).filter((e) => e.kind === 'pr_merged');
  assert.equal(merged.length, 1);
  assert.match(merged[0]!.summary, /#12 \(feature #50\): PR #7 merged/);
});

test('the module’s notes reach its features’ wakes, and a change wakes them; a feature’s notes wake the module', async () => {
  const { system, brain } = await placed();
  scripted(brain, {
    [MODULE]: async (input, call) => {
      if (heard(input, 'feature_joined'))
        json(await call('notes_write', { notes: 'One retry policy for the module.', reason: 'settled' }));
      else await call('hold', { reason: 'nothing' });
    },
    [FEATURE]: async (input, call) => {
      if (heard(input, 'module_note'))
        json(await call('notes_write', { notes: 'Export retries once.', reason: 'module convention' }));
      else await call('hold', { reason: 'nothing' });
    },
  });
  await wakeAll(system);

  const featureTurns = brain.turns.filter((t) => t.goal === FEATURE);
  const told = featureTurns.find((t) => heard(t, 'module_note'))!;
  assert.match(told.message, /## Your module: billing/);
  assert.match(told.message, /`docs\/billing\.md`/);
  assert.match(told.message, /One retry policy for the module\./);
  assert.ok(!brain.turns.some((t) => t.goal === LONE && heard(t, 'module_note')), 'a feature in no module is not told');
  assert.ok(brain.turns.some((t) => t.goal === MODULE && heard(t, 'feature_changed')));
});

test('a goal’s question its feature cannot answer goes to the module, whose answer reaches the goal and the feature', async () => {
  const { system, brain } = await placed();
  scripted(brain, {
    ...askAndPassUp(),
    [GOAL]: async (input, call) => {
      if (heard(input, 'goal_opened'))
        json(
          await call('ask_operator', {
            prompt: 'Retry a failed charge?',
            reason: 'ticket silent',
            situation: 'The ticket leaves this open.',
            expected: 'Pick one',
          }),
        );
      else await call('hold', { reason: 'heard' });
    },
    [MODULE]: async (input, call) => {
      const asked = moduleAsked(input);
      if (asked === null) return void (await call('hold', { reason: 'nothing' }));
      assert.match(input.message, /Question \d+ from #12 via feature #50: Retry a failed charge\?/);
      assert.match(input.message, /The feature adds: requirements say nothing/);
      json(
        await call('answer_question', {
          basis: [{ from: 'judgement', quote: 'nothing written says it' }],
          question: asked,
          answer: 'Once, never twice',
          reason: 'the doc says',
        }),
      );
    },
  });
  await wakeAll(system);

  assert.equal(system.store.escalations.listOpenEscalations().length, 0, 'no card reached the operator');
  const [passed] = system.store.modules.recentQuestions(10);
  assert.equal(
    system.store.features.question(passed!.fromQuestion!)?.status,
    'passed_up',
    'the module’s question names the goal’s question it was passed up from',
  );
  const goalTurns = brain.turns.filter((t) => t.goal === GOAL);
  assert.match(
    goalTurns.at(-1)!.message,
    /\[feature_answered\] module billing answered "Retry a failed charge\?": Once/,
  );
  assert.ok(brain.turns.some((t) => t.goal === FEATURE && heard(t, 'module_answered')));
});

test('a question the module passes on, or leaves open, is the goal’s card, and every level hears the answer', async () => {
  const { system, brain } = await placed();
  scripted(brain, askAndPassUp());
  await wakeAll(system);

  const [card] = system.store.escalations.listOpenEscalations();
  assert.ok(card, 'the module’s turn ended without an answer, so the question was passed on');
  assert.equal(card.context.originRef, 'issue:12');
  assert.deepEqual(card.context.supervisor, { goal: GOAL, kind: 'card' });
  assert.equal(card.context.feature, FEATURE);
  assert.equal(card.context.module, MODULE);
  assert.match(card.prompt, /From the supervisor of feature #50: requirements say nothing/);
  assert.equal(card.context.situation, 'The ticket leaves this open.', 'the asker’s brief survives the pass-on');
  assert.equal(card.context.expected, 'Pick one');
  const gap = system.store.labels.useOf('gap', `escalation:${card.id}`);
  assert.deepEqual(
    [gap?.label, gap?.by],
    ['requirement', 'feature #50'],
    'the module left it open, so the gap the feature passed it up with is the one recorded',
  );

  system.escalations.answer(card.id, 'Twice');
  for (const who of [GOAL, FEATURE, MODULE])
    assert.ok(
      system.store.supervisor.undeliveredEvents(who).some((e) => e.kind === 'operator_answered'),
      `${who} hears the answer`,
    );
});

test('a question left with the module too long, or with module supervisors off, reaches the operator', async () => {
  const { system } = await placed();
  const ask = (prompt: string) =>
    system.store.modules.ask({
      module: 1,
      feature: FEATURE,
      goal: GOAL,
      prompt,
      options: null,
      recommend: null,
      reason: 'r',
      note: null,
    });
  const old = ask('Old question?');
  const later = Date.now() + QUESTION_WAIT_MS + 60_000;
  system.supervisor.deps.now = () => new Date(later);
  system.supervisor.modules.run();
  assert.equal(system.store.modules.question(old.id)?.status, 'forwarded');

  system.supervisor.deps.now = () => new Date();
  const fresh = ask('Fresh question?');
  system.supervisor.modules.run();
  assert.equal(system.store.modules.question(fresh.id)?.status, 'open');
  system.config.supervisor.module = false;
  system.supervisor.modules.run();
  assert.equal(system.store.modules.question(fresh.id)?.status, 'forwarded');
  assert.equal(system.store.escalations.listOpenEscalations().length, 2);
});

test('a feature in no module passes a goal’s question straight to the operator, as before', async () => {
  const { system, brain } = await placed();
  scripted(brain, {
    [LONE_GOAL]: async (input, call) => {
      if (heard(input, 'goal_opened'))
        json(
          await call('ask_operator', {
            prompt: 'Which format?',
            reason: 'unclear',
            situation: 'The ticket leaves this open.',
            expected: 'Pick one',
          }),
        );
      else await call('hold', { reason: 'waiting' });
    },
    [LONE]: async (input, call) => {
      const asked = featureAsked(input);
      if (asked === null) return void (await call('hold', { reason: 'nothing' }));
      assert.equal(
        json(
          await call('forward_question', {
            question: asked,
            gap: { label: 'decision', line: 'nobody decided' },
            reason: 'not mine',
          }),
        ).to,
        'operator',
      );
    },
  });
  await wakeAll(system);
  const [card] = system.store.escalations.listOpenEscalations();
  assert.equal(card?.context.originRef, 'issue:14');
  assert.equal(card?.context.module, undefined);
  assert.deepEqual(system.store.modules.allOpenQuestions(), []);
});

test('a feature’s own question goes to its module first', async () => {
  const { system, brain } = await placed();
  scripted(brain, {
    [FEATURE]: async (input, call) => {
      if (heard(input, 'goal_opened'))
        assert.ok(
          json(
            await call('ask_operator', {
              prompt: 'Split refunds out?',
              reason: 'scope',
              situation: 'The ticket leaves this open.',
              expected: 'Pick one',
            }),
          ).question,
        );
      else await call('hold', { reason: 'nothing' });
    },
  });
  await wakeAll(system);
  const card = system.store.escalations.listOpenEscalations().find((e) => /Split refunds out\?/.test(e.prompt));
  assert.ok(card, 'the module held, so its turn end passed the question on');
  assert.equal(card.context.originRef, 'issue:50');
  assert.deepEqual(card.context.supervisor, { goal: FEATURE, kind: 'card' });
  assert.equal(card.context.situation, 'The ticket leaves this open.', 'the asker’s brief survives the pass-on');
  assert.equal(card.context.expected, 'Pick one');
  assert.ok(
    brain.turns.some((t) => t.goal === MODULE && /Question \d+ from feature #50: Split refunds out\?/.test(t.message)),
  );
});

test('the module’s tools refuse a feature or question outside its module, and a suggested document change writes nothing', async () => {
  const { system, brain } = await placed();
  const results: Record<string, ToolCallResult> = {};
  scripted(brain, {
    [MODULE]: async (input, call) => {
      if (!heard(input, 'feature_joined')) return void (await call('hold', { reason: 'nothing' }));
      results.lone = await call('notify_feature', { feature: LONE, note: 'x', reason: 'r' });
      results.own = await call('notify_feature', { feature: FEATURE, note: 'Use the client', reason: 'r' });
      results.answer = await call('answer_question', {
        basis: [{ from: 'judgement', quote: 'nothing written says it' }],
        question: 999,
        answer: 'x',
        reason: 'r',
      });
      results.same = await call('suggest_doc_change', {
        text: readFileSync(join(system.config.repoRoot, DOC), 'utf8'),
        source: 'nothing',
        reason: 'r',
      });
      results.doc = await call('suggest_doc_change', {
        text: '# Billing\n\nRetry once.',
        source: 'card 3',
        reason: 'r',
      });
    },
  });
  await wakeAll(system);

  assert.match(results.lone!.content[0]!.text, /#60 is not a live feature in module billing/);
  json(results.own!);
  assert.match(results.answer!.content[0]!.text, /question 999 is not one put to this module/);
  assert.match(results.same!.content[0]!.text, /already reads that way/);
  const card = system.store.escalations.listOpenEscalations().find((e) => e.id === json(results.doc!).card);
  assert.ok(card);
  assert.equal(card.context.originRef, undefined, 'a module is not a tracker item');
  assert.deepEqual(card.context.options, ['Accept', 'Decline']);
  assert.match(
    String((card.context.docChange as { before: string }).before),
    /payment client/,
    'the card keeps the text as it reads now',
  );
  system.escalations.answer(card.id, 'Accept');
  assert.match(readFileSync(join(system.config.repoRoot, DOC), 'utf8'), /payment client/, 'nothing was written');
  assert.ok(system.store.supervisor.undeliveredEvents(MODULE).some((e) => e.kind === 'operator_answered'));
});

test('a module supervisor tells a goal in its module directly, and the goal’s feature hears it; one outside is refused', async () => {
  const { system, brain } = await placed();
  const results: Record<string, ToolCallResult> = {};
  const told: Record<number, TurnInput> = {};
  const listen: Script = async (input, call) => {
    if (heard(input, 'module_note')) told[input.goal] = input;
    await call('hold', { reason: 'nothing' });
  };
  scripted(brain, {
    [MODULE]: async (input, call) => {
      if (!heard(input, 'feature_joined')) return void (await call('hold', { reason: 'nothing' }));
      results.lone = await call('notify_goal', {
        basis: [{ from: 'judgement', quote: 'nothing written says it' }],
        goal: LONE_GOAL,
        note: 'x',
        reason: 'r',
      });
      results.own = await call('notify_goal', {
        basis: [{ from: 'judgement', quote: 'nothing written says it' }],
        goal: GOAL,
        note: 'Use the payment client',
        reason: 'drift',
      });
    },
    [GOAL]: listen,
    [FEATURE]: listen,
    [LONE_GOAL]: listen,
  });
  await wakeAll(system);

  assert.match(results.lone!.content[0]!.text, /#14 is not a live goal under a feature in module billing/);
  assert.deepEqual(json(results.own!), { told: GOAL, feature: FEATURE });
  assert.match(told[GOAL]!.message, /module billing: Use the payment client/);
  assert.match(
    told[FEATURE]!.message,
    /module billing told #12: Use the payment client/,
    'the feature is not bypassed',
  );
  assert.equal(told[LONE_GOAL], undefined);
});

test('a module supervisor is budgeted by supervisor.moduleWakesPerHour, and woken at least weekly', async () => {
  const { system, brain } = await placed({ supervisor: { moduleWakesPerHour: 1 } });
  scripted(brain, {});
  await wakeAll(system);
  system.supervisor.events.enqueue({ goal: MODULE, kind: 'timer', summary: 'again' });
  await wakeAll(system);
  assert.equal(brain.turns.filter((t) => t.goal === MODULE).length, 1);

  const week = Date.now() + 8 * 24 * 60 * 60_000;
  system.supervisor.deps.now = () => new Date(week);
  system.supervisor.modules.run();
  assert.ok(system.store.supervisor.undeliveredEvents(MODULE).some((e) => e.payload.weekly === true));
});

test('with supervisor.module turned off, a module supervisor already born hears nothing more, its timers included', async () => {
  const { system, brain } = await placed();
  scripted(brain, {});
  await wakeAll(system);
  assert.equal(brain.turns.filter((t) => t.goal === MODULE).length, 1);
  const { deps } = system.supervisor;
  const due = new Date(deps.now().getTime() - 60_000).toISOString();
  system.store.supervisor.addTimer({ goal: MODULE, dueAt: due, note: 'look again' });
  assert.ok(system.supervisor.events.enqueue({ goal: MODULE, kind: 'timer', summary: 'before', dedupeKey: 'before' }));

  system.config.supervisor.module = false;
  new TimerDesk(deps, system.errors).run();
  assert.equal(system.supervisor.events.enqueue({ goal: MODULE, kind: 'timer', summary: 'after' }), false);
  assert.deepEqual(
    system.store.supervisor.undeliveredEvents(MODULE).map((e) => e.dedupeKey),
    ['before'],
  );
  await wakeAll(system);
  assert.equal(brain.turns.filter((t) => t.goal === MODULE).length, 1);
  assert.notEqual(system.store.supervisor.get(MODULE), null);
});

test('the module’s document is read fresh each wake: cut where long, and said where missing', () => {
  const base = {
    name: 'billing',
    doc: DOC,
    features: [],
    questions: [],
    events: [],
    cards: [],
    timers: [],
    notes: '',
    renewed: false,
    sources: null,
  };
  assert.match(renderModuleWakeMessage({ ...base, document: { kind: 'missing' } }), /is not in the repository/);
  const cut = renderModuleWakeMessage({ ...base, document: { kind: 'read', text: 'x'.repeat(DOC_MAX), cut: true } });
  assert.match(cut, new RegExp(`cut at ${DOC_MAX} characters`));
});

test('a module supervisor reads the project’s sources, as a feature’s does; a goal’s does not', () => {
  const policy = { mcpConfig: 'sources.mcp.json', tools: ['mcp__crm__search'] };
  assert.ok(sourcesFor('module', policy, '/repo'));
  assert.equal(sourcesFor('goal', policy, '/repo'), null);
  const message = renderModuleWakeMessage({
    name: 'billing',
    doc: DOC,
    document: { kind: 'missing' },
    features: [],
    questions: [],
    events: [],
    cards: [],
    timers: [],
    notes: '',
    renewed: false,
    sources: { tools: policy.tools, skill: 'lubbdubb-signals' },
  });
  assert.match(message, /## Sources you may read/);
  assert.match(message, /narrow a query to one module/);
  assert.match(message, /Never copy a person’s details/);
});

test('a wrong answer from moduleOf is recorded and places nothing; opted in with no extension, the harness refuses to start', async () => {
  const bad =
    "export default { apiVersion: 1, name: 'modules', slots: { moduleOf() { return { module: 'x', doc: '../out.md' }; } } };";
  const { system, logged } = await placed({ source: bad });
  assert.equal(system.store.modules.moduleOf(FEATURE), undefined);
  assert.ok(logged.some((m) => /could not say which module #50 belongs to/.test(m)));

  await assert.rejects(
    build({ source: null }),
    /supervisor\.moduleExtension" is set and no extension fills the "moduleOf" slot/,
  );
});

test('the operator corrects a module’s notes from the cockpit: its features are told, and so is the module', async () => {
  const { system, brain } = await placed();
  scripted(brain, {});
  await wakeAll(system);
  const { app } = await buildApp(system);
  const res = await app.inject({
    method: 'PUT',
    url: `/api/supervisor/${MODULE}/notes`,
    payload: { notes: 'Retries live in the client.', reason: 'architecture call' },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { written: true, told: [FEATURE] });

  await wakeAll(system);
  const told = brain.turns.find((t) => t.goal === FEATURE && heard(t, 'module_note'))!;
  assert.match(told.message, /Retries live in the client\./);
  assert.ok(brain.turns.some((t) => t.goal === MODULE && heard(t, 'notes_corrected')));
  await app.close();
});

test('the operator sees each question waiting on a feature or module, and answers it there before it is passed on', async () => {
  const { system, brain } = await placed();
  scripted(brain, {});
  await wakeAll(system);
  const atFeature = system.store.features.ask({
    feature: FEATURE,
    goal: GOAL,
    prompt: 'Refund to the card?',
    options: ['Card', 'Credit'],
    recommend: 'Card',
    reason: 'story silent',
  });
  const atModule = system.store.modules.ask({
    module: 1,
    feature: FEATURE,
    goal: GOAL,
    prompt: 'Retry a failed charge?',
    options: null,
    recommend: null,
    reason: 'ticket silent',
    note: 'requirements say nothing',
  });

  const section = supervisorSection(system.store, system.config);
  const feature = section.features.find((l) => l.goal === FEATURE)!;
  const module = section.modules.find((l) => l.goal === MODULE)!;
  assert.deepEqual(
    feature.questions.map((q) => [q.id, q.goal, q.prompt, q.options]),
    [[atFeature.id, GOAL, 'Refund to the card?', ['Card', 'Credit']]],
  );
  assert.deepEqual(
    module.questions.map((q) => [q.id, q.feature, q.note]),
    [[atModule.id, FEATURE, 'requirements say nothing']],
  );
  assert.equal(
    Date.parse(module.questions[0]!.passesOnAt) - Date.parse(atModule.createdAt),
    QUESTION_WAIT_MS,
    'it says when it is passed on',
  );

  const { app } = await buildApp(system);
  const wrong = await app.inject({
    method: 'POST',
    url: `/api/supervisor/${LONE}/questions/${atFeature.id}/answer`,
    payload: { answer: 'Card' },
  });
  assert.equal(wrong.statusCode, 409, 'a question is answered only where it waits');

  const res = await app.inject({
    method: 'POST',
    url: `/api/supervisor/${MODULE}/questions/${atModule.id}/answer`,
    payload: { answer: 'Once, never twice' },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(system.store.modules.question(atModule.id)?.status, 'answered');
  for (const who of [GOAL, FEATURE, MODULE])
    assert.ok(
      system.store.supervisor
        .undeliveredEvents(who)
        .some((e) => e.kind === 'operator_answered' && e.summary.includes('Once, never twice')),
      `${who} hears the answer`,
    );

  const featureAnswer = await app.inject({
    method: 'POST',
    url: `/api/supervisor/${FEATURE}/questions/${atFeature.id}/answer`,
    payload: { answer: 'Card' },
  });
  assert.equal(featureAnswer.statusCode, 200);
  assert.equal(system.store.features.question(atFeature.id)?.status, 'answered');
  assert.equal(
    system.store.supervisor.undeliveredEvents(MODULE).filter((e) => e.summary.includes('Card')).length,
    0,
    'a question answered at its feature never reached the module, so the module does not hear it',
  );

  const again = await app.inject({
    method: 'POST',
    url: `/api/supervisor/${FEATURE}/questions/${atFeature.id}/answer`,
    payload: { answer: 'Credit' },
  });
  assert.equal(again.statusCode, 409, 'an answered question is not answered twice');

  const after = supervisorSection(system.store, system.config);
  assert.equal(after.features.find((l) => l.goal === FEATURE)!.questions.length, 0);
  assert.equal(after.modules.find((l) => l.goal === MODULE)!.questions.length, 0);
  system.supervisor.features.run();
  system.supervisor.modules.run();
  assert.equal(system.store.escalations.listOpenEscalations().length, 0, 'nothing answered reaches the operator again');
  await app.close();
});

const ORPHAN = 16;
const NOWHERE = 18;
const UNSUPERVISED = 20;

/** #12 under feature #50 in billing; #16, #18 and #20 with no parent Feature, the extension placing #16 and #20 in billing and #18 in none; #20 has no supervisor. */
async function orphans(): Promise<Bench> {
  const bench = await build({
    source:
      "export default { apiVersion: 1, name: 'modules', slots: { moduleOf(input) { " +
      `return [${FEATURE}, ${ORPHAN}, ${UNSUPERVISED}].includes(input.item.number) ? { module: 'billing', doc: '${DOC}' } : { module: null }; } } };`,
  });
  const { system } = bench;
  for (const n of [ORPHAN, NOWHERE, UNSUPERVISED])
    system.connector.inject({ kind: 'new_issue', number: n, title: `Story ${n}`, body: `story ${n}` });
  await world(system);
  const state = system.store.world.getWorldBaseline()!;
  for (const issue of state.issues) if ([ORPHAN, NOWHERE, UNSUPERVISED].includes(issue.number)) issue.parent = null;
  system.store.world.setWorldBaseline(state);
  for (const goal of [GOAL, ORPHAN, NOWHERE])
    system.supervisor.events.enqueue({ goal, kind: 'world', summary: 'news', dedupeKey: `news:${goal}` });
  system.supervisor.features.run();
  await system.supervisor.features.settled();
  system.supervisor.modules.run();
  await system.supervisor.modules.settled();
  return bench;
}

test('a goal with no Feature is placed in its module for the line alone; none or unknown leaves it in no module', async () => {
  const { system } = await orphans();
  assert.equal(system.store.modules.goalModuleOf(ORPHAN)?.module, 'billing');
  assert.equal(system.store.modules.goalModuleOf(NOWHERE)?.module, null);
  assert.equal(system.store.modules.goalModuleOf(GOAL), undefined, 'a goal with a Feature is not asked');

  const section = supervisorSection(system.store, system.config);
  assert.equal(system.store.supervisor.get(UNSUPERVISED), null, 'no supervisor was born for #20');
  assert.deepEqual(section.placedGoals, [
    { goal: ORPHAN, module: 'billing' },
    { goal: UNSUPERVISED, module: 'billing' },
  ]);
  assert.deepEqual(
    section.modules.map((m) => [m.name, m.features]),
    [['billing', [FEATURE]]],
  );
  assert.ok(
    !system.store.supervisor.undeliveredEvents(MODULE).some((e) => e.summary.includes(`#${ORPHAN}`)),
    'its module supervisor is not told of it',
  );
  const off = supervisorSection(system.store, { supervisor: { ...system.config.supervisor, module: false } });
  assert.deepEqual(off.placedGoals, [], 'modules off: nothing is placed');
});

test('a goal placed in a module with no Feature is not its module supervisor’s: no news, no question, no tool', async () => {
  const { system, brain } = await orphans();
  const results: Record<string, ToolCallResult> = {};
  scripted(brain, {
    [MODULE]: async (input, call) => {
      if (!heard(input, 'feature_joined')) return void (await call('hold', { reason: 'nothing' }));
      results.orphan = await call('notify_goal', {
        basis: [{ from: 'judgement', quote: 'nothing written says it' }],
        goal: ORPHAN,
        note: 'x',
        reason: 'r',
      });
    },
    [ORPHAN]: async (input, call) => {
      if (heard(input, 'goal_opened'))
        json(
          await call('ask_operator', {
            prompt: 'Retry a failed charge?',
            reason: 'ticket silent',
            situation: 'The ticket leaves this open.',
            expected: 'Pick one',
          }),
        );
      else await call('hold', { reason: 'waiting' });
    },
  });
  await wakeAll(system);

  assert.match(results.orphan!.content[0]!.text, /#16 is not a live goal under a feature in module billing/);
  assert.deepEqual(system.store.modules.allOpenQuestions(), [], 'its question is not passed to the module');
  assert.ok(
    system.store.escalations.listOpenEscalations().some((e) => e.context.originRef === `issue:${ORPHAN}`),
    'its question reaches the operator',
  );
  tellModuleOfGoal(system.supervisor.deps, ORPHAN, {
    kind: 'pr_merged',
    summary: 'merged',
    payload: {},
    dedupeKey: 'orphan:merged',
  });
  assert.ok(
    !system.store.supervisor.undeliveredEvents(MODULE).some((e) => e.dedupeKey === 'orphan:merged'),
    'its merge reaches no module',
  );
});

test('a feature’s ask that chases an open ask is refused before it reaches its module', async () => {
  const { system, brain } = await placed();
  const open = system.store.escalations.createEscalation({
    type: 'answer_question',
    prompt: 'Which retry window applies?',
    context: { originRef: `issue:${FEATURE}` },
    agentId: null,
    taskId: null,
  });
  let refused: ToolCallResult | undefined;
  scripted(brain, {
    [FEATURE]: async (input, call) => {
      if (refused === undefined)
        refused = await call('ask_operator', {
          prompt: `Please answer ${open.id}`,
          reason: 'it blocks the feature',
          situation: 'A question is open.',
          expected: 'Answer it',
        });
      else await call('hold', { reason: 'nothing' });
    },
  });
  await wakeAll(system);
  assert.equal(refused?.isError, true);
  assert.match(refused?.content[0]?.text ?? '', new RegExp(open.id));
  assert.doesNotMatch(refused?.content[0]?.text ?? '', /shelve_worker/, 'a feature has no worker to shelve');
  assert.equal(system.store.modules.recentQuestions(10).length, 0, 'nothing went up to the module');
});
